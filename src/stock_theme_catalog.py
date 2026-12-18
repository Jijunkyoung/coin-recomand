"""Collect market-wide quotes and business classifications independently of KIS history."""
from __future__ import annotations

import csv
import gzip
import hashlib
import hmac
import io
import json
import math
import os
import re
import time
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta, timezone
from pathlib import Path
from zoneinfo import ZoneInfo

import requests

from .stock_symbols import PUBLIC_BASE, download


KR_DATA = "https://raw.githubusercontent.com/FinanceData/fdr_krx_data_cache/master/data/listing"
US_DATA = "https://api.nasdaq.com/api/screener"
US_HEADERS = {"Accept": "application/json", "Origin": "https://www.nasdaq.com",
              "Referer": "https://www.nasdaq.com/market-activity/stocks/screener",
              "User-Agent": "coin-recomand/1.0"}
US_PARAMS = {"tableonly": "false", "limit": 25, "download": "true"}
US_SEED = Path(__file__).resolve().parents[1] / "config" / "stock-theme-us-last-success.json.gz"
MAX_QUOTE_CACHE_AGE = timedelta(days=5)
SOURCES = {"kr": "KRX 시세·기업정보 (FinanceDataReader)", "us": "Nasdaq Stock Screener"}
# Match specific business descriptions and products. Broad provider sectors are
# retained as a fallback when the description does not support a finer theme.
THEMES = {
    "defense": ("방산", r"방산|방위산업|군수|전투기|유도무기|defense|military"),
    "semiconductor": ("반도체", r"반도체|웨이퍼|semiconductor|integrated circuit"),
    "energy": ("에너지", r"발전|원자력|원전|태양광|정유|석유|풍력|전력|energy|oil & gas|solar|electric utilit"),
    "ai_platform": ("AI·플랫폼", r"인공지능|생성형.?ai|클라우드|포털|artificial intelligence|generative ai|cloud computing|internet platforms"),
    "mobility": ("자동차·모빌리티", r"자동차|전기차|자율주행|automotiv|motor vehicle|auto manufactur"),
    "bio": ("바이오·헬스케어", r"바이오|의약|제약|의료기|신약|biotech|pharma|medical|health\s?care"),
    "finance": ("금융", r"금융|은행|증권 중개|자산운용|보험|bank|insurance|finance|asset management"),
    "consumer": ("소비·유통", r"소매|쇼핑|백화점|음식료|식품|유통|retail|consumer|beverage|grocery"),
    "shipbuilding": ("조선·기계", r"선박|조선업|건설기계|건설장비|공작기계|shipbuild|marine transport|industrial machinery"),
    "battery": ("2차전지", r"이차전지|2차전지|리튬이온|양극재|음극재|배터리|batteries|battery"),
    "robotics": ("로봇·자동화", r"로봇|공장자동화|산업.?자동화|robotic|factory automation"),
    "software": ("소프트웨어·보안", r"소프트웨어|정보보안|사이버보안|software|cybersecurity"),
    "real_estate": ("부동산·리츠", r"부동산|리츠|real estate|reits?\b"),
    "telecom": ("통신", r"통신업|이동통신|telecom|communications equipment"),
}


def amount(value):
    try:
        result = float(str(value).translate(str.maketrans("", "", ",$% ")))
        return result if math.isfinite(result) else None
    except (ValueError, TypeError):
        return None


def symbol_key(symbol):
    return re.sub(r"[/\-]", ".", str(symbol).strip().upper())


def get(url, timeout=12, **kwargs):
    response = requests.get(url, timeout=timeout, **kwargs)
    response.raise_for_status()
    return response


def kr_table(part, start):
    for offset in range(8):
        date = start - timedelta(days=offset)
        if date.weekday() >= 5:
            continue
        day = date.isoformat()
        try:
            response = get(f"{KR_DATA}/{part}/{day}.csv")
        except requests.HTTPError as error:
            if error.response is not None and error.response.status_code == 404:
                continue
            raise
        rows = list(csv.DictReader(io.StringIO(response.content.decode("utf-8-sig"))))
        if rows and "Code" in rows[0]:
            return day, rows
    return None, []


def collect_kr(now):
    today = now.astimezone(ZoneInfo("Asia/Seoul")).date()
    with ThreadPoolExecutor(max_workers=2) as pool:
        pending = [pool.submit(kr_table, part, today) for part in ("krx", "desc")]
        datasets = []
        for job in pending:
            try:
                datasets.append(job.result())
            except (requests.RequestException, ValueError):
                datasets.append((None, []))
    (day, prices), (_, profiles) = datasets
    result = {row["Code"]: {"industry": row.get("Industry"), "products": row.get("Products")}
              for row in profiles if row.get("Code")}
    for row in prices:
        if row.get("Code"):
            price = amount(row.get("Close"))
            volume = amount(row.get("Volume"))
            result.setdefault(row["Code"], {}).update(
                price=price, return_1d=amount(row.get("ChangeRatio") or row.get("ChagesRatio")),
                turnover=price * volume if price is not None and volume is not None and volume >= 0 else None)
    return day, result


def us_feed(feed, parse):
    base = os.getenv("SUPABASE_URL", "").strip().rstrip("/")
    secret = os.getenv("KIS_SCHEDULER_KEY", "").strip()
    if secret and re.fullmatch(r"https://[a-z0-9]+\.supabase\.co", base):
        stamp = str(int(time.time()))
        signature = hmac.new(secret.encode(), f"public-market-feed:{feed}:{stamp}".encode(), "sha256").hexdigest()
        headers = {"x-market-feed-time": stamp, "x-market-feed-signature": signature, "x-region": "ap-southeast-1"}
        try:
            response = requests.get(f"{base}/functions/v1/public-market-feed", params={"feed": feed},
                                    headers=headers, timeout=32, allow_redirects=False)
            if response.status_code != 200:
                reason = "invalid response"
                try:
                    error = response.json()
                    reported = error.get("reason")
                    if isinstance(reported, str) and reported in {
                        "scheduler authentication", "Nasdaq HTTP response", "Nasdaq response is not JSON",
                        "Nasdaq timeout", "Nasdaq connection",
                    }:
                        reason = reported
                    upstream = error.get("upstreamStatus")
                    if isinstance(upstream, int):
                        reason += f" · upstream HTTP {upstream}"
                except (ValueError, AttributeError):
                    pass
                raise ValueError(f"HTTP {response.status_code} · {reason}")
            result = parse(response.json())
            if not result[-1]:
                raise ValueError("empty feed")
            print(f"us: Nasdaq {feed} 수집 성공 · Supabase · {len(result[-1])}개")
            return result
        except (requests.RequestException, ValueError) as error:
            detail = str(error) if type(error) is ValueError else type(error).__name__
            print(f"us: Nasdaq {feed} 중계 미수집 · {detail}")
    response = get(f"{US_DATA}/{feed}", params=US_PARAMS, headers=US_HEADERS, timeout=25)
    result = parse(response.json())
    if result[-1]:
        print(f"us: Nasdaq {feed} 수집 성공 · 직접 연결 · {len(result[-1])}개")
    return result


def collect_us():
    return us_feed("stocks", parse_us_stocks)


def parse_us_stocks(payload):
    data = payload.get("data") or {}
    rows = data.get("rows") or (data.get("table") or {}).get("rows") or []
    total = amount(data.get("totalrecords"))
    if not rows or (total and len(rows) < total):
        raise ValueError("Incomplete Nasdaq screener snapshot")
    result = {}
    for row in rows:
        if row.get("symbol"):
            price, volume = amount(row.get("lastsale")), amount(row.get("volume"))
            result[symbol_key(row["symbol"])] = dict(
                industry=row.get("industry"), sector=row.get("sector"),
                price=price, return_1d=amount(row.get("pctchange")),
                turnover=price * volume if price is not None and volume is not None and volume >= 0 else None)
    # The screener response is a snapshot and does not guarantee a session date.
    return None, result


def collect_us_funds():
    return us_feed("etf", parse_us_funds)


def parse_us_funds(payload):
    data = payload.get("data") or {}
    at = str(data.get("dataAsOf") or "").split()
    if not at:
        return "Nasdaq ETF", None, {}
    day = datetime.strptime(at[0], "%m/%d/%Y").date().isoformat()
    rows = (data.get("data") or {}).get("rows") or []
    return "Nasdaq ETF", day, {
        symbol_key(row["symbol"]): (amount(row.get("lastSalePrice")), amount(row.get("percentageChange")))
        for row in rows if row.get("symbol")
    }


def collect_kr_funds():
    response = get("https://finance.naver.com/api/sise/etfItemList.nhn")
    rows = (response.json().get("result") or {}).get("etfItemList") or []
    return "네이버 금융 ETF", None, {
        row["itemcode"]: (amount(row.get("nowVal")), amount(row.get("changeRate")))
        for row in rows if row.get("itemcode")
    }


def add_fund_quotes(catalog, source, day, quotes):
    count = 0
    for stock in catalog["symbols"]:
        quote = quotes.get(symbol_key(stock["symbol"]))
        if not stock["is_fund"] or not quote or (stock["return_1d"] is not None and (stock["price"] or 0) > 0):
            continue
        price, change = quote
        if price is not None and price > 0 and change is not None:
            stock.update(price=price, return_1d=change, quote_date=day, quote_source=source)
            count += 1
    catalog["supplemental_count"] = count
    catalog["supplemental_date"] = day if count else None
    catalog["supplemental_source"] = source if count else None


def build_catalog(market, listed, settings, provider, day, now):
    labels = {key: label for key, (label, _) in THEMES.items()}
    definitions = settings.get("sectors", {})
    rows = []
    for item in listed:
        symbol = item["symbol"]
        data = provider.get(symbol if market == "kr" else symbol_key(symbol), {})
        industry = str(data.get("industry") or "").strip()
        sector = str(data.get("sector") or "").strip()
        is_fund = item.get("kind", "") in {"ETF", "ETN", "ETF·ETP", "상장펀드", "인프라펀드"}
        description = " ".join((industry, sector, str(data.get("products") or ""), item["name"] if is_fund else ""))
        ids = [key for key, definition in definitions.items() if symbol in definition.get(market, [])]
        for key, (_, pattern) in THEMES.items():
            if key not in ids and re.search(pattern, description, re.IGNORECASE):
                ids.append(key)
        # Use a provider sector for otherwise uncategorized US companies, and
        # the published business industry for otherwise uncategorized KR companies.
        fallback = (sector or industry) if market == "us" else industry
        if not ids and fallback and fallback not in {"N/A", "-", "—"}:
            key = "industry-" + hashlib.sha256(fallback.encode()).hexdigest()[:16]
            labels[key] = fallback
            ids.append(key)
        rows.append({"symbol": symbol, "name": item["name"], "exchange": item["exchange"],
                     "themes": ids, "is_fund": is_fund, **{key: data.get(key) for key in ("price", "return_1d", "turnover")}})
    labels.update({key: value["label"] for key, value in definitions.items()})
    used = {key for row in rows for key in row["themes"]}
    return {"market": market, "source": SOURCES[market], "session": day, "observed_at": now.isoformat(),
            "labels": {key: value for key, value in labels.items() if key in used}, "symbols": rows}


def read_previous(path, market):
    try:
        previous = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        try:
            previous = json.loads(download(PUBLIC_BASE + path.name))
        except (OSError, ValueError):
            return {}
    return previous if isinstance(previous, dict) and previous.get("market") == market else {}


def read_us_seed():
    try:
        with gzip.open(US_SEED, "rt", encoding="utf-8") as handle:
            seed = json.load(handle)
    except (OSError, ValueError):
        return {}
    rows = []
    fund_count = 0
    for symbol, themes, price, change, turnover, is_supplemental in seed["rows"]:
        row = dict(symbol=symbol, themes=themes, price=price, return_1d=change, turnover=turnover)
        if is_supplemental:
            row.update(quote_date=seed["supplemental_date"], quote_source=seed["supplemental_source"])
            fund_count += 1
        rows.append(row)
    return {**seed, "symbols": rows, "session": None, "supplemental_count": fund_count}


def recent_snapshot_at(snapshot, field, now):
    try:
        at = datetime.fromisoformat(snapshot.get(field) or snapshot["observed_at"])
        if timedelta(0) <= now - at <= MAX_QUOTE_CACHE_AGE:
            return at
    except (KeyError, TypeError, ValueError):
        pass
    return None


def restore_catalog_data(catalog, snapshots, now):
    rows = catalog["symbols"]
    previous_rows = [{row["symbol"]: row for row in snapshot.get("symbols", [])} for snapshot in snapshots]
    for row in rows:
        if not row["themes"]:
            for snapshot, index in zip(snapshots, previous_rows):
                saved = index.get(row["symbol"], {})
                if saved.get("themes"):
                    row["themes"] = saved["themes"]
                    for key in row["themes"]:
                        if key in snapshot.get("labels", {}):
                            catalog["labels"].setdefault(key, snapshot["labels"][key])
                    break
    for supplemental in (False, True):
        count_key = "supplemental_count" if supplemental else "quote_count"
        stamp_key = "supplemental_observed_at" if supplemental else "quote_observed_at"
        if catalog.get(count_key):
            continue
        candidates = []
        for snapshot, index in zip(snapshots, previous_rows):
            stamp = recent_snapshot_at(snapshot, stamp_key, now)
            if not stamp:
                continue
            available = {symbol: row for symbol, row in index.items()
                         if bool(row.get("quote_source")) == supplemental
                         and (amount(row.get("price")) or 0) > 0 and amount(row.get("return_1d")) is not None}
            if available:
                candidates.append((stamp, snapshot, available))
        if not candidates:
            continue
        stamp, snapshot, available = max(candidates, key=lambda item: item[0])
        restored = 0
        for row in rows:
            old = available.get(row["symbol"])
            if not old or (row.get("price") or 0) > 0 and row.get("return_1d") is not None:
                continue
            for key in ("price", "return_1d", "turnover", "quote_date", "quote_source"):
                if key in old:
                    row[key] = old[key]
            restored += 1
        if not restored:
            continue
        catalog.update({count_key: restored, stamp_key: stamp.isoformat()})
        if supplemental:
            catalog.update(supplemental_date=snapshot.get("supplemental_date"),
                           supplemental_source=snapshot.get("supplemental_source"), supplemental_cached=True)
        else:
            catalog.update(session=snapshot.get("session"), source=snapshot.get("source") or catalog["source"],
                           quote_cached=True)


def write_catalogs(output: Path, settings: dict) -> dict:
    now = datetime.now(timezone.utc)
    catalogs = {}
    with ThreadPoolExecutor(max_workers=4) as pool:
        pending = {"kr": pool.submit(collect_kr, now), "us": pool.submit(collect_us)}
        fund_jobs = {"kr": pool.submit(collect_kr_funds), "us": pool.submit(collect_us_funds)}
        for market, job in pending.items():
            try:
                master = json.loads((output / f"stock-symbols-{market}.json").read_text(encoding="utf-8"))
                listed = master["symbols"]
            except (OSError, ValueError, KeyError):
                listed = []
            master_count = len(listed)
            try:
                day, provider = job.result()
            except (requests.RequestException, ValueError) as error:
                print(f"{market}: 테마 시세 수집 실패 · {type(error).__name__}")
                day, provider = None, {}
            if not listed:
                listed = settings[market].get("universe", [])
            path = output / f"stock-themes-{market}.json"
            catalog = build_catalog(market, listed, settings, provider, day, now)
            previous = read_previous(path, market)
            catalog["master_count"] = master_count
            catalog["quote_count"] = sum(row["price"] is not None and row["price"] > 0
                                         and row["return_1d"] is not None for row in catalog["symbols"])
            try:
                add_fund_quotes(catalog, *fund_jobs[market].result())
            except (requests.RequestException, ValueError) as error:
                print(f"{market}: ETF 시세 수집 실패 · {type(error).__name__}")
            snapshots = [previous]
            if market == "us" and (not catalog["quote_count"] or not catalog.get("supplemental_count")):
                snapshots.append(read_us_seed())
            restore_catalog_data(catalog, snapshots, now)
            catalogs[market] = catalog
            path.write_text(json.dumps(catalog, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    return catalogs
