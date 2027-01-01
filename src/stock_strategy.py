"""Forward research for public stock rankings. No account data or orders."""
from __future__ import annotations

import json
from datetime import date, datetime, time, timedelta
from math import isfinite
from pathlib import Path
from statistics import mean, median
from urllib.parse import urlparse
from zoneinfo import ZoneInfo

STATE_PATH = Path("research-state/stock-state.json")
HORIZONS = (1, 5, 20)
MIN_TRAIN_DAYS = 20
MIN_VALIDATION_WINDOWS = 6
COST_PCT = 0.3  # Simulated round-trip friction, in percentage points.
ZONES = {"kr": ZoneInfo("Asia/Seoul"), "us": ZoneInfo("America/New_York")}
FEATURE_LABELS = {
    "trend": "이동평균 정배열", "momentum": "MACD 상승", "rsi": "RSI 45~65",
    "volume": "거래량 증가", "heat": "단기 과열",
}
DECISIONS = {"분할매수 후보": 0, "관찰": 1, "보류": 2}


def number(value):
    try:
        val = float(value)
    except (TypeError, ValueError):
        return None
    return val if isfinite(val) else None


def features(row):
    price, ema20, ema50 = (number(row.get(key)) for key in ("price", "ema20", "ema50"))
    hist, rsi, vol, week, month = (number(row.get(key)) for key in
                                  ("macd_histogram", "rsi", "volume_ratio", "return_7d", "return_30d"))
    flags = {"trend": None if None in (price, ema20, ema50) else price > ema20 > ema50,
             "momentum": None if hist is None else hist > 0,
             "rsi": None if rsi is None else 45 <= rsi <= 65,
             "volume": None if vol is None else 1.15 <= vol <= 3,
             "heat": None if week is None or month is None else week > 20 or month > 45}
    return flags


def ordered(items, weights):
    def rank(item):
        score = item["score"] + adjustment(item["signals"], weights)
        return DECISIONS.get(item["decision"], 3), -score, item["rank"]
    return sorted(items, key=rank)


def adjustment(signals, weights):
    return max(-8, min(8, round(sum(value for key, value in weights.items() if signals.get(key) is True), 1)))


def fit_weights(cohorts):
    """Within-date differences reduce the influence of market-wide moves."""
    differences = {key: [] for key in FEATURE_LABELS}
    for cohort in cohorts:
        for key in differences:
            present, absent = [], []
            for item in cohort["items"]:
                flag = item["signals"].get(key)
                if flag is not None:
                    (present if flag else absent).append(item["outcomes"]["5"]["excess"])
            if present and absent:
                differences[key].append(mean(present) - mean(absent))
    return {key: round(max(-3, min(3, median(vals) * len(vals) / (len(vals) + 12))), 1)
            for key, vals in differences.items() if len(vals) >= 10}


def learn(cohorts, count):
    complete = [cohort for cohort in cohorts if cohort["items"] and
                all("5" in item["outcomes"] for item in cohort["items"])]
    model = {"status": "표본 수집 중", "completed_cohorts": len(complete), "training_cohorts": 0,
             "validation_windows": 0, "baseline_excess": None, "learned_excess": None, "weights": {}}
    # Holdout windows do not overlap. Train only on outcomes already settled
    # before the first holdout recommendation was issued.
    windows, boundary = [], None
    for cohort in reversed(complete):
        sample = cohort["items"][0]["outcomes"]["5"]
        if boundary is None or sample["exit_date"] < boundary:
            windows.append(cohort)
            boundary = sample["entry_date"]
        if len(windows) == MIN_VALIDATION_WINDOWS:
            break
    model["validation_windows"] = len(windows)
    if len(windows) < MIN_VALIDATION_WINDOWS:
        return model
    first = datetime.fromisoformat(windows[-1]["observed_at"])
    training = [cohort for cohort in complete if all(
        datetime.fromisoformat(item["outcomes"]["5"]["settled_at"]) < first for item in cohort["items"])]
    model["training_cohorts"] = len(training)
    if len(training) < MIN_TRAIN_DAYS:
        return model
    weights = fit_weights(training)
    def performance(weights):
        return mean(mean(item["outcomes"]["5"]["excess"] for item in ordered(cohort["items"], weights)[:count])
                    for cohort in windows)
    base, learned = performance({}), performance(weights)
    model.update(status="검증 통과 · 추천 순위에 반영" if learned - base >= 0.15 else "검증 대기 · 기존 순위 유지",
                 baseline_excess=round(base, 3), learned_excess=round(learned, 3),
                 weights={key: val for key, val in weights.items() if val} if learned - base >= 0.15 else {})
    return model


def positive(value):
    val = number(value)
    return val if val is not None and val > 0 else None


def bars_by_date(stock, today):
    return {bar["date"]: bar for bar in stock.get("history", []) if bar.get("date") and bar["date"] < today}


def settle(cohort, prices, benchmark, sessions, now):
    following = [day for day in sessions if day > cohort["entry_after"]]
    if not following:
        return
    entry_day = following[0]
    base_entry = positive(benchmark[entry_day].get("open"))
    for item in cohort["items"]:
        bars = prices.get(item["symbol"], {})
        entry = positive(bars.get(entry_day, {}).get("open"))
        missing = item.setdefault("missing", [])
        prior_volumes = [positive(bars[day].get("volume")) for day in sessions if day < entry_day and day in bars][-20:]
        prior_volumes = [v for v in prior_volumes if v]
        for horizon in HORIZONS:
            key = str(horizon)
            if key in item["outcomes"] or len(following) < horizon:
                continue
            dates = following[:horizon]
            exit_day = dates[-1]
            close = positive(bars.get(exit_day, {}).get("price"))
            base_close = positive(benchmark[exit_day].get("price"))
            if not entry or not base_entry or not close or not base_close:
                if len(following) >= horizon + 3 and key not in missing:
                    missing.append(key)
                continue
            if key in missing:
                missing.remove(key)
            net = (close / entry - 1) * 100 - COST_PCT
            market_return = (base_close / base_entry - 1) * 100
            volume = positive(bars[exit_day].get("volume"))
            ratio = round(volume / mean(prior_volumes), 2) if volume and len(prior_volumes) >= 10 else None
            item["outcomes"][key] = {"entry_date": entry_day, "exit_date": exit_day,
                "settled_at": now.isoformat(), "net": round(net, 4), "benchmark": round(market_return, 4),
                "excess": round(net - market_return, 4), "volume_ratio": ratio}


def record_events(cohort, public, market, today):
    for item in cohort["items"]:
        if not item["picked"] or len(item["outcomes"]) == len(HORIZONS):
            continue
        events = item.setdefault("events", [])
        for event in public.get("filings", []):
            day, url = event.get("date"), event.get("url") or ""
            host = urlparse(url).hostname or ""
            if (event.get("market") != market or item["symbol"] != event.get("symbol")
                or not day or not cohort["entry_after"] < day <= today
                or not url.startswith("https://") or host not in {"www.sec.gov", "dart.fss.or.kr"}):
                continue
            if len(events) < 12 and all(prior["url"] != url for prior in events):
                events.append({"date": day, "label": event.get("title") or event.get("form") or "공시", "url": url})


def evaluate(state, report, public, count, now):
    market = report["market"]
    local = now.astimezone(ZONES[market])
    today = local.date().isoformat()
    open_time = time(9, 30 if market == "us" else 0)
    entry_after = (local.date() - timedelta(days=local.time() < open_time)).isoformat()
    benchmark = bars_by_date(report.get("benchmark") or {}, today)
    sessions = sorted(benchmark)
    rankings = report.get("rankings", [])
    prices = {row["symbol"]: bars_by_date(row, today) for row in rankings}
    cohorts = state.setdefault(market, [])
    for cohort in cohorts:
        record_events(cohort, public, market, today)
        settle(cohort, prices, benchmark, sessions, now)
    cutoff = (date.fromisoformat(today) - timedelta(days=370)).isoformat()
    cohorts[:] = [cohort for cohort in cohorts if cohort["day"] >= cutoff]
    model = learn(cohorts, count)
    original = report.get("recommendations", [])
    items = [{"symbol": row["symbol"], "name": row["name"], "score": row["score"], "rank": row["rank"],
              "decision": row["decision"], "signals": features(row), "reasons": row["reasons"],
              "risks": row["risks"], "outcomes": {}} for row in rankings]
    if model["weights"]:
        by_symbol = {row["symbol"]: row for row in rankings}
        report["recommendations"] = [{**by_symbol[item["symbol"]],
            "learning_adjustment": adjustment(item["signals"], model["weights"])}
            for item in ordered(items, model["weights"])[:count]]
    if sessions and items:
        day = sessions[-1]
        if (date.fromisoformat(today) - date.fromisoformat(day)).days <= 5 and not any(c["day"] >= day for c in cohorts):
            picked = {row["symbol"] for row in report["recommendations"]}
            base = {row["symbol"] for row in original}
            for item in items:
                item.update(picked=item["symbol"] in picked, baseline=item["symbol"] in base,
                            adjustment=adjustment(item["signals"], model["weights"]))
            cohorts.append({"day": day, "observed_at": now.isoformat(), "entry_after": max(day, entry_after),
                            "regime": report.get("regime"), "items": items})
    report["strategy_research"] = model
    return summarize(cohorts, model)


def summarize(cohorts, model):
    picked = [item for cohort in cohorts for item in cohort["items"] if item["picked"]]
    summary = {}
    for horizon in HORIZONS:
        done = [item["outcomes"][str(horizon)] for item in picked if str(horizon) in item["outcomes"]]
        summary[str(horizon)] = {"count": len(done),
            "missing": sum(str(horizon) in item.get("missing", []) for item in picked), "mean_net": mean(o["net"] for o in done) if done else None,
            "mean_excess": mean(o["excess"] for o in done) if done else None,
            "win_pct": 100 * mean(o["net"] > 0 for o in done) if done else None}
    recent = []
    for cohort in reversed(cohorts[-30:]):
        recent.extend({**item, "day": cohort["day"], "observed_at": cohort["observed_at"], "regime": cohort["regime"]}
                      for item in cohort["items"] if item["picked"])
    return {"model": model, "tracked": len(picked), "outcomes": summary, "recent": recent}


def update_reports(reports, public, count, output):
    now = datetime.now(ZoneInfo("UTC"))
    state = json.loads(STATE_PATH.read_text(encoding="utf-8")) if STATE_PATH.exists() else {"schema_version": 1}
    if state.get("schema_version") != 1:
        raise ValueError("Invalid stock research ledger")
    markets = {market: evaluate(state, report, public, count, now) for market, report in reports.items()}
    STATE_PATH.parent.mkdir(parents=True, exist_ok=True)
    temporary = STATE_PATH.with_suffix(".tmp")
    temporary.write_text(json.dumps(state, ensure_ascii=False, allow_nan=False), encoding="utf-8")
    temporary.replace(STATE_PATH)
    (output / "stock-strategy.json").write_text(json.dumps(
        {"updated_at": now.isoformat(), "cost_pct": COST_PCT, "features": FEATURE_LABELS, "markets": markets},
        ensure_ascii=False, allow_nan=False), encoding="utf-8")
