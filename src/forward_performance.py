"""Record published recommendations and settle fixed 24-hour paper outcomes."""
from datetime import timedelta
from statistics import mean
import time

import requests

BAR = timedelta(minutes=5)
HOLD = timedelta(hours=24)


def capture(state, report, signal_at, window):
    if state.get("forward_performance_window") == window:
        return
    research = report.get("surge_research") or {}
    final = {coin["market"]: coin for coin in research.get("final_recommendations", []) if coin.get("market")}
    watch = {coin["market"]: coin for coin in research.get("candidates", [])[:10] if coin.get("market")}
    if not (final or watch):
        return
    boundary = signal_at.replace(second=0, microsecond=0) - timedelta(minutes=signal_at.minute % 5)
    if boundary < signal_at:
        boundary += BAR
    for market, coin in (watch | final).items():
        state.setdefault("forward_performance", []).append({
            "market": market, "name": coin.get("name") or market,
            "cohort": "final" if market in final else "watch",
            "signal_at": signal_at.isoformat(), "entry_at": boundary.isoformat(),
            "status": "pending",
        })
    state["forward_performance_window"] = window


def candles(market, start, end, parse_timestamp):
    rows, cursor = {}, end
    # A 24-hour window contains at most 288 five-minute candles.
    for _ in range(2):
        response = requests.get("https://api.upbit.com/v1/candles/minutes/5", params={
            "market": market, "to": cursor.isoformat(), "count": 200,
        }, timeout=6)
        response.raise_for_status()
        items = response.json()
        if not items:
            break
        timestamps = [(parse_timestamp(item["candle_date_time_utc"] + "Z"), item) for item in items]
        rows.update((stamp, item) for stamp, item in timestamps if start <= stamp < end)
        cursor = min(stamp for stamp, _ in timestamps)
        if cursor <= start or len(items) < 200:
            break
        time.sleep(.15)
    return rows


def outcome(rows, start, end, net_return, costs):
    first = rows.get(start)
    last = rows.get(end - BAR)
    if not first or not last:
        return {"status": "missing"}
    entry, exit_price = first["opening_price"], last["trade_price"]
    peak = max(row["high_price"] for row in rows.values())
    if not 0 < entry or not 0 < exit_price:
        return {"status": "missing"}
    return {"status": "complete", "peak_pct": (peak / entry - 1) * 100,
            "net_pct": net_return(entry, exit_price, costs)}


def settle(state, now, parse_timestamp, net_return, costs):
    due = []
    for record in state.get("forward_performance", []):
        start = parse_timestamp(record["entry_at"])
        if record["status"] != "pending" or now < start + HOLD:
            continue
        if now > start + HOLD + timedelta(days=7):
            record["status"] = "missing"
        else:
            due.append((record, start))
    cache = {}
    for record, start in due[:16]:
        end = start + HOLD
        try:
            key = (record["market"], start)
            if key not in cache:
                cache[key] = candles(record["market"], start, end, parse_timestamp)
                time.sleep(.15)
            result = outcome(cache[key], start, end, net_return, costs)
        except requests.HTTPError as error:
            if error.response is not None and error.response.status_code in {400, 404}:
                record["status"] = "missing"
                continue
            break
        except (requests.RequestException, ValueError, KeyError, TypeError):
            break  # Retry provider failures next run rather than delaying every record.
        if result["status"] == "complete":
            btc_key = ("KRW-BTC", start)
            try:
                if btc_key not in cache:
                    cache[btc_key] = candles("KRW-BTC", start, end, parse_timestamp)
                    time.sleep(.15)
                reference = outcome(cache[btc_key], start, end, net_return, costs)
                result["excess_btc_pct"] = (result["net_pct"] - reference["net_pct"]
                                             if reference["status"] == "complete" else None)
            except (requests.RequestException, ValueError, KeyError, TypeError):
                result["excess_btc_pct"] = None
        record.update(result)


def summary(state):
    records = state.get("forward_performance", [])
    output = []
    for cohort in ("final", "watch"):
        group = [record for record in records if record["cohort"] == cohort]
        done = [record for record in group if record["status"] == "complete"]
        missing = sum(record["status"] == "missing" for record in group)
        settled = len(done) + missing
        excess = [record["excess_btc_pct"] for record in done if record.get("excess_btc_pct") is not None]
        output.append({"cohort": cohort, "signals": len(group), "settled": settled, "completed": len(done),
                       "hits": sum(record["peak_pct"] >= 10 for record in done),
                       "missing": missing, "mean_net_pct": mean(record["net_pct"] for record in done) if done else None,
                       "excess_btc_pct": mean(excess) if excess else None})
    return {"groups": output, "recent": list(reversed(records[-30:]))}
