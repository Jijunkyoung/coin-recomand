import unittest
from datetime import date, datetime, timedelta, timezone

from src.stock_strategy import evaluate, learn


def row(symbol, rank, history, trend=True):
    return {"symbol": symbol, "name": symbol, "rank": rank, "score": 70,
            "decision": "관찰", "reasons": ["기술 신호"], "risks": [],
            "price": 100 if trend else 80, "ema20": 90, "ema50": 85, "history": history}


def candle(day, close, open_price=100):
    return {"date": day, "open": open_price, "price": close, "volume": 200}


class StockStrategyTests(unittest.TestCase):
    def test_record_once_evaluate_real_next_session_and_keep_frozen_result(self):
        state = {}
        prior = candle("2027-01-04", 100)
        stock = row("ABC", 1, [prior])
        report = {"market": "us", "regime": "상승", "benchmark": {"history": [prior]},
                  "rankings": [stock], "recommendations": [stock]}
        first = datetime(2027, 1, 5, 13, tzinfo=timezone.utc)  # Before the regular open in New York.
        public = {"filings": [{"date": "2027-01-05", "market": "us", "symbol": "ABC",
                               "form": "8-K", "url": "https://www.sec.gov/example"}]}
        evaluate(state, report, {}, 1, first)
        evaluate(state, report, {}, 1, first + timedelta(hours=1))
        self.assertEqual(len(state["us"]), 1)
        self.assertEqual(state["us"][0]["entry_after"], "2027-01-04")
        stock["history"].append(candle("2027-01-05", 120))
        report["benchmark"]["history"].append(candle("2027-01-05", 105))
        same_day = evaluate(state, report, public, 1, first + timedelta(hours=6))
        self.assertEqual(same_day["outcomes"]["1"]["count"], 0)  # Current-market date stays provisional.
        result = evaluate(state, report, public, 1, first + timedelta(days=1))
        original = state["us"][0]["items"][0]
        self.assertEqual(original["outcomes"]["1"]["entry_date"], "2027-01-05")
        self.assertAlmostEqual(result["outcomes"]["1"]["mean_net"], 19.7)
        self.assertAlmostEqual(original["outcomes"]["1"]["excess"], 14.7)
        self.assertEqual(original["events"][0]["label"], "8-K")
        stock["history"][1]["price"] = 90
        evaluate(state, report, public, 1, first + timedelta(days=2))
        self.assertEqual(original["outcomes"]["1"]["net"], 19.7)

    def test_learning_uses_separated_validation_and_requires_demonstrated_improvement(self):
        first = date(2026, 1, 1)
        cohorts = []
        for offset in range(26):
            day = first + timedelta(days=offset * 8)
            observed = day.isoformat() + "T00:00:00+00:00"
            items = []
            for rank, signal in enumerate((False, True), 1):
                edge = 2 if signal else -2
                items.append({"rank": rank, "score": 70, "decision": "관찰", "signals": {"trend": signal},
                    "outcomes": {"5": {"excess": edge, "entry_date": (day + timedelta(days=1)).isoformat(),
                                      "exit_date": (day + timedelta(days=5)).isoformat(),
                                      "settled_at": (day + timedelta(days=6)).isoformat() + "T00:00:00+00:00"}}})
            cohorts.append({"observed_at": observed, "items": items})
        self.assertEqual(learn(cohorts[:25], 1)["weights"], {})
        model = learn(cohorts, 1)
        self.assertEqual((model["training_cohorts"], model["validation_windows"]), (20, 6))
        self.assertGreater(model["weights"]["trend"], 0)
        self.assertGreater(model["learned_excess"], model["baseline_excess"])
        for cohort in cohorts[-6:]:
            for item in cohort["items"]:
                item["outcomes"]["5"]["excess"] *= -1
        self.assertEqual(learn(cohorts, 1)["weights"], {})


if __name__ == "__main__":
    unittest.main()
