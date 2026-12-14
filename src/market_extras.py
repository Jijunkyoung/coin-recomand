"""Public liquidity and derivatives snapshots for the coin dashboard."""
import json
import math
from datetime import datetime, timezone

import requests

UPBIT = "https://api.upbit.com"
BYBIT = "https://api.bybit.com"
OKX = "https://www.okx.com"
DAY_MS = 86400000
HOUR_MS = 3600000


def numeric(value):
    try:
        parsed = float(value)
        return parsed if math.isfinite(parsed) else None
    except (ValueError, TypeError):
        return None


def public_json(url, params):
    response = requests.get(url, params=params, timeout=8)
    response.raise_for_status()
    return response.json()


def liquidity(book):
    units = book.get("orderbook_units") or []
    if not units:
        return None
    bid, ask = units[0]["bid_price"], units[0]["ask_price"]
    mid = (bid + ask) / 2
    if not 0 < bid <= ask or not mid:
        return None
    return {"bid": bid, "ask": ask, "spread_pct": (ask - bid) / mid * 100,
            "bid_depth_krw": sum(unit["bid_price"] * unit["bid_size"] for unit in units if unit["bid_price"] >= mid * .99),
            "ask_depth_krw": sum(unit["ask_price"] * unit["ask_size"] for unit in units if unit["ask_price"] <= mid * 1.01),
            "levels": len(units), "bid_coverage": units[-1]["bid_price"] <= mid * .99,
            "ask_coverage": units[-1]["ask_price"] >= mid * 1.01, "timestamp_ms": book.get("timestamp")}


def change_24h(current, stamp, history):
    if current is None or stamp is None:
        return None
    target = stamp - DAY_MS
    matches = [(abs(at - target), amount) for at, amount in history
               if at is not None and amount is not None and amount > 0 and abs(at - target) <= HOUR_MS]
    if not matches:
        return None
    _, reference = min(matches)
    return (current / reference - 1) * 100


def derivatives(symbol):
    params = {"category": "linear", "symbol": symbol}
    ticker = public_json(f"{BYBIT}/v5/market/tickers", params)
    if ticker.get("retCode") or not ticker.get("result", {}).get("list"):
        return None
    item = ticker["result"]["list"][0]
    if item.get("symbol") != symbol:
        return None
    output = {"source": "Bybit", "quote_currency": "USDT", "funding_pct": None, "open_interest": numeric(item.get("openInterest")),
              "open_interest_value": numeric(item.get("openInterestValue")),
              "change_24h_pct": None, "next_funding_ms": numeric(item.get("nextFundingTime")),
              "timestamp_ms": numeric(ticker.get("time"))}
    rate = numeric(item.get("fundingRate"))
    if rate is not None:
        output["funding_pct"] = rate * 100
    try:
        history = public_json(f"{BYBIT}/v5/market/open-interest", {**params, "intervalTime": "1h", "limit": 26})
        rows = history.get("result", {}).get("list", [])
        output["change_24h_pct"] = change_24h(output["open_interest"], output["timestamp_ms"], (
            (numeric(row.get("timestamp")), numeric(row.get("openInterest"))) for row in rows
        ))
    except (requests.RequestException, ValueError, KeyError, TypeError):
        pass
    return output


def okx_derivatives(symbol):
    instrument = symbol.removesuffix("USDT") + "-USDT-SWAP"
    fields = {"instId": instrument}
    funding = public_json(f"{OKX}/api/v5/public/funding-rate", fields)
    interest = public_json(f"{OKX}/api/v5/public/open-interest", {**fields, "instType": "SWAP"})
    if funding.get("code") != "0" or interest.get("code") != "0":
        return None
    rate = next((item for item in funding.get("data", []) if item.get("instId") == instrument), None)
    position = next((item for item in interest.get("data", []) if item.get("instId") == instrument), None)
    if not rate or not position:
        return None
    percent = numeric(rate.get("fundingRate"))
    output = {"source": "OKX", "quote_currency": "USD",
              "funding_pct": percent * 100 if percent is not None else None,
              "open_interest": numeric(position.get("oiCcy")),
              "open_interest_value": numeric(position.get("oiUsd")),
              "change_24h_pct": None, "next_funding_ms": numeric(rate.get("nextFundingTime")),
              "timestamp_ms": numeric(position.get("ts"))}
    try:
        history = public_json(f"{OKX}/api/v5/rubik/stat/contracts/open-interest-history",
                              {**fields, "period": "1H", "limit": "28"})
        if history.get("code") == "0":
            output["change_24h_pct"] = change_24h(output["open_interest"], output["timestamp_ms"], (
                (numeric(row[0]), numeric(row[2])) for row in history.get("data", []) if len(row) >= 3
            ))
    except (requests.RequestException, ValueError, KeyError, TypeError):
        pass
    return output


def write_snapshot(directory, report):
    markets = list(dict.fromkeys(["KRW-BTC", "KRW-ETH"] + [
        coin["market"] for coin in report.get("alt_rankings", [])[:28] if coin.get("market", "").startswith("KRW-")
    ]))
    output = {"generated_at": datetime.now(timezone.utc).isoformat(), "orderbooks": {}, "derivatives": {}}
    for start in range(0, len(markets), 15):
        try:
            books = public_json(f"{UPBIT}/v1/orderbook", {"markets": ",".join(markets[start:start + 15]), "count": 30})
            for book in books:
                if (row := liquidity(book)) is not None:
                    output["orderbooks"][book["market"]] = row
        except (requests.RequestException, ValueError, KeyError, TypeError):
            print("Upbit order book unavailable for one batch")
    for symbol in ("BTCUSDT", "ETHUSDT"):
        for provider in (derivatives, okx_derivatives):
            try:
                row = provider(symbol)
            except (requests.RequestException, ValueError, KeyError, TypeError):
                row = None
            if row and any(row.get(key) is not None for key in ("funding_pct", "open_interest")):
                output["derivatives"][symbol] = row
                break
        if symbol not in output["derivatives"]:
            print(f"Derivatives data unavailable for {symbol}")
    (directory / "market-extras.json").write_text(json.dumps(output, allow_nan=False))
