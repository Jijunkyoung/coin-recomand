import unittest
from datetime import datetime, timedelta, timezone
from unittest.mock import patch

from src import forward_performance as performance
from src.market_extras import DAY_MS, HOUR_MS, liquidity, okx_derivatives
from src.research import COSTS, net_return, timestamp


class ForwardPerformanceTest(unittest.TestCase):
    def setUp(self):
        self.at = datetime(2026, 12, 14, 1, 2, tzinfo=timezone.utc)
        self.entry = self.at.replace(minute=5)
        self.exit = self.entry + timedelta(days=1)
        self.state = {}
        a = {"market": "KRW-A", "name": "A"}
        b = {"market": "KRW-B", "name": "B"}
        self.report = {"surge_research": {"final_recommendations": [a], "candidates": [a, b]}}
        performance.capture(self.state, self.report, self.at, "window")

    def test_final_and_watch_are_frozen_once_and_have_disjoint_cohorts(self):
        performance.capture(self.state, self.report, self.at + timedelta(hours=1), "window")
        records = self.state["forward_performance"]
        self.assertEqual([(r["market"], r["cohort"]) for r in records], [("KRW-A", "final"), ("KRW-B", "watch")])
        self.assertEqual(records[0]["entry_at"], self.entry.isoformat())
        at_boundary = {}
        performance.capture(at_boundary, self.report, self.entry, "next")
        self.assertEqual(at_boundary["forward_performance"][0]["entry_at"], self.entry.isoformat())

    @patch("src.forward_performance.time.sleep")
    @patch("src.forward_performance.candles")
    def test_exact_cutoff_and_missing_boundaries(self, candles, _sleep):
        def fixture(market, start, end, _parse):
            self.assertEqual((start, end), (self.entry, self.exit))
            rows = {start: {"opening_price": 100, "high_price": 106}}
            if market != "KRW-B":
                rows[end - performance.BAR] = {"trade_price": 104, "high_price": 111}
            return rows

        candles.side_effect = fixture
        performance.settle(self.state, self.exit - timedelta(seconds=1), timestamp, net_return, COSTS)
        candles.assert_not_called()
        performance.settle(self.state, self.exit, timestamp, net_return, COSTS)
        final, watch = performance.summary(self.state)["groups"]
        self.assertEqual((final["completed"], final["hits"], final["excess_btc_pct"]), (1, 1, 0))
        self.assertAlmostEqual(final["mean_net_pct"], net_return(100, 104, COSTS))
        self.assertEqual((watch["completed"], watch["missing"], watch["settled"]), (0, 1, 1))

    @patch("src.market_extras.public_json")
    def test_okx_compares_coin_oi_to_the_matching_contract_near_24h(self, fetch):
        contract = "BTC-USDT-SWAP"
        now = 1800000000000
        fetch.side_effect = [
            {"code": "0", "data": [{"instId": contract, "fundingRate": ".0001"}]},
            {"code": "0", "data": [{"instId": contract, "oiCcy": "120", "oiUsd": "1000", "ts": str(now)}]},
            {"code": "0", "data": [
                [str(now - DAY_MS + 2 * HOUR_MS), "5", "2", "10"],
                [str(now - DAY_MS - HOUR_MS // 2), "500", "100", "700"],
            ]},
        ]
        result = okx_derivatives("BTCUSDT")
        self.assertAlmostEqual(result["change_24h_pct"], 20)
        self.assertEqual(result["open_interest"], 120)
        self.assertEqual(fetch.call_args.args[1]["instId"], contract)

    def test_orderbook_depth_uses_amount_and_labels_partial_coverage(self):
        orderbook = {"timestamp": 42, "orderbook_units": [
            {"bid_price": 99, "ask_price": 101, "bid_size": 2, "ask_size": 3},
            {"bid_price": 98, "ask_price": 102, "bid_size": 10, "ask_size": 10},
        ]}
        result = liquidity(orderbook)
        self.assertEqual((result["spread_pct"], result["bid_depth_krw"], result["ask_depth_krw"]), (2, 198, 303))
        self.assertTrue(result["bid_coverage"])
        orderbook["orderbook_units"] = [{"bid_price": 99.5, "ask_price": 100.5, "bid_size": 2, "ask_size": 3}]
        self.assertFalse(liquidity(orderbook)["ask_coverage"])
