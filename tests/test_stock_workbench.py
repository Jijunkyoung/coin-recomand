import hashlib
import hmac
import unittest
from datetime import datetime, timedelta, timezone
from email.utils import format_datetime
from unittest.mock import patch

from src.stock_analysis import KisDataClient
from src.stock_theme_catalog import add_fund_quotes, build_catalog, collect_us, restore_catalog_data
from src.stock_workbench import attach_themes, parse_theme_news, screening_metrics

NOW = datetime(2026, 11, 25, 2, tzinfo=timezone.utc)


def history(count=260):
    return [{"date": (NOW-timedelta(days=count-i)).date().isoformat(), "price": 100+i,
             "high": 102+i, "low": 98+i, "volume": 1000} for i in range(count)]


class StockWorkbenchTests(unittest.TestCase):
    def test_missing_history_is_not_a_fake_52_week_or_200_day_statistic(self):
        row = screening_metrics(history(100), NOW)
        self.assertIsNotNone(row["sma50"])
        self.assertIsNone(row["sma200"])
        self.assertIsNone(row["high_52w"])
        self.assertIsNone(row["return_126"])
        row = screening_metrics(history(), NOW)
        self.assertEqual(row["high_52w"], 361)
        self.assertAlmostEqual(row["return_21"], (359/338-1)*100)
        self.assertEqual(row["estimated_turnover"], 359000)

    def test_screening_skips_future_bad_and_duplicate_prices(self):
        rows = history(60)
        rows += [rows[-1], {"date": "invalid", "price": 50}, {"date": "2027-01-01", "price": 1}, {"date": "2026-01-01", "price": "NaN"}]
        self.assertEqual(screening_metrics(rows, NOW)["observations"], 60)

    def test_themes_use_same_date_denominator_and_leave_scores_unchanged(self):
        rows = history(60)
        report = {"market": "us", "benchmark": {"name": "SPY", "return_1d": 1, "history": rows}, "rankings": [
            {"symbol": "A", "name": "A", "history": rows, "return_1d": 2, "score": 60},
            {"symbol": "B", "name": "B", "history": rows, "return_1d": -2, "score": 30},
            {"symbol": "C", "name": "C", "history": rows[:-1], "return_1d": 50, "score": 90}]}
        settings = {"sectors": {"test": {"label": "Test", "us": ["A", "B", "C", "D"]}}}
        attach_themes(report, settings, [], NOW)
        theme = report["theme_board"]["themes"][0]
        self.assertEqual((theme["count"], theme["expected_count"]), (2, 4))
        self.assertEqual(theme["return_1d"], 0)
        self.assertEqual(theme["weekly_count"], 2)
        self.assertAlmostEqual(theme["return_5"], (159 / 154 - 1) * 100)
        self.assertEqual(report["theme_board"]["weekly_date"], rows[-1]["date"])
        self.assertEqual(theme["relative"], -1)
        self.assertEqual(theme["breadth"], 50)
        self.assertEqual([x["symbol"] for x in theme["leaders"]], ["A", "B"])
        self.assertEqual(report["rankings"][0]["score"], 60)

    def test_catalog_themes_include_unranked_listings_and_keep_missing_quotes_out_of_average(self):
        settings = {"sectors": {}}
        listed = [{"symbol": symbol, "name": symbol, "exchange": "KOSDAQ"} for symbol in ("A", "B", "C", "D")]
        listed[2]["kind"] = "ETF"
        source = {"A": {"industry": "반도체 제조업", "price": 20, "return_1d": 2, "turnover": 100},
                  "B": {"products": "반도체 설계", "price": 30, "return_1d": 4, "turnover": 300},
                  "C": {"industry": "반도체 장비"}, "D": {"price": 15, "return_1d": 0}}
        day = "2026-11-24"
        catalog = build_catalog("kr", listed, settings, source, day, NOW)
        catalog.update(master_count=4, quote_count=3)
        add_fund_quotes(catalog, "ETF test", None, {"C": (50, 99)})
        self.assertEqual(catalog["supplemental_count"], 1)
        report = {"market": "kr", "benchmark": {"name": "ETF", "history": [{"date": day}], "return_1d": 1},
                  "rankings": [{"symbol": "A", "history": history(6)}, {"symbol": "B", "history": history(4)}]}
        attach_themes(report, settings, [], NOW, catalog)
        by_id = {row["id"]: row for row in report["theme_board"]["themes"]}
        theme = by_id["semiconductor"]
        self.assertEqual((theme["count"], theme["expected_count"]), (2, 3))
        self.assertEqual((theme["return_1d"], theme["relative"]), (3, 2))
        self.assertEqual(theme["weekly_count"], 1)
        self.assertAlmostEqual(theme["return_5"], 5)
        self.assertIsNone(by_id["unclassified"]["return_5"])
        self.assertEqual([row["symbol"] for row in theme["leaders"]], ["B", "A"])
        self.assertEqual(by_id["unclassified"]["leaders"][0]["symbol"], "D")
        catalog["session"] = None
        attach_themes(report, settings, [], NOW, catalog)
        self.assertIsNone(report["theme_board"]["themes"][0]["relative"])

    def test_bulk_quote_fallback_preserves_observed_time_and_expires(self):
        listed = [{"symbol": "A", "name": "A", "exchange": "NAS"}]
        at = NOW - timedelta(days=2)
        previous = build_catalog("us", listed, {}, {"A": {"sector": "Energy", "price": 20, "return_1d": 2}}, None, at)
        catalog = build_catalog("us", listed, {}, {}, None, NOW)
        catalog.update(master_count=1, quote_count=0)
        restore_catalog_data(catalog, [previous], NOW)
        self.assertEqual(catalog["symbols"][0]["themes"], ["energy"])
        self.assertEqual(catalog["quote_count"], 1)
        self.assertEqual(catalog["quote_observed_at"], at.isoformat())
        self.assertTrue(catalog["quote_cached"])
        new = build_catalog("us", listed, {}, {}, None, NOW + timedelta(days=4))
        new.update(master_count=1, quote_count=0)
        restore_catalog_data(new, [catalog], NOW + timedelta(days=4))
        self.assertEqual(new["symbols"][0]["themes"], ["energy"])
        self.assertEqual(new["quote_count"], 0)
        self.assertIsNone(new["symbols"][0]["price"])

    @patch("src.stock_theme_catalog.time.time", return_value=1797600000)
    @patch("src.stock_theme_catalog.requests.get")
    @patch.dict("os.environ", {"SUPABASE_URL": "https://exampleproj.supabase.co", "KIS_SCHEDULER_KEY": "fixture"})
    def test_nasdaq_route_signs_the_request_and_falls_back_to_direct(self, fetch, clock):
        upstream = {"data": {"rows": [{"symbol": "A", "lastsale": "$20", "pctchange": "2%", "volume": "100"}]}}
        fetch.return_value.status_code = 200
        fetch.return_value.json.return_value = upstream
        self.assertEqual(collect_us()[1]["A"]["return_1d"], 2)
        self.assertEqual(fetch.call_count, 1)
        request = fetch.call_args
        headers = request.kwargs["headers"]
        expected = hmac.new(b"fixture", b"public-market-feed:stocks:1797600000", hashlib.sha256).hexdigest()
        self.assertEqual(headers["x-market-feed-signature"], expected)
        self.assertFalse(request.kwargs["allow_redirects"])
        fetch.reset_mock()
        fetch.return_value.status_code = 504
        fetch.return_value.json.side_effect = [{"reason": "Nasdaq timeout"}, upstream]
        self.assertEqual(collect_us()[1]["A"]["turnover"], 2000)
        self.assertEqual(fetch.call_count, 2)
        self.assertEqual(fetch.call_args.args[0], "https://api.nasdaq.com/api/screener/stocks")

    def test_public_news_has_strict_24h_window_and_requires_publication_time(self):
        valid = format_datetime(NOW-timedelta(hours=23))
        old = format_datetime(NOW-timedelta(hours=25))
        xml = f'<rss><channel><item><title>Fresh</title><link>https://example.com/f</link><pubDate>{valid}</pubDate></item><item><title>Old</title><link>https://example.com/o</link><pubDate>{old}</pubDate></item><item><title>No timestamp</title><link>https://example.com/n</link></item></channel></rss>'
        self.assertEqual([x["title"] for x in parse_theme_news(xml, "test", "Test", NOW)], ["Fresh"])

    @patch("src.stock_analysis.time.sleep")
    def test_overseas_history_pages_are_ordered_deduplicated_and_bounded(self, sleep):
        rows = history()
        def api_row(row):
            return {"xymd": row["date"].replace("-", ""), "clos": str(row["price"]), "open": "100", "high": "400", "low": "90", "tvol": "100"}
        pages = [list(reversed(rows[160:])), list(reversed(rows[60:161])), list(reversed(rows[:61]))]
        client = KisDataClient()
        with patch.object(client, "_get", side_effect=[{"output2": [api_row(x) for x in page]} for page in pages]) as get:
            result = client.overseas_daily("AAPL", "NAS", 260)
            self.assertEqual(len(result), 260)
            self.assertEqual(result[-1]["date"], rows[-1]["date"])
            self.assertEqual(get.call_count, 3)
            self.assertEqual(get.call_args_list[1].args[2]["BYMD"], (datetime.fromisoformat(rows[160]["date"])-timedelta(days=1)).strftime("%Y%m%d"))


if __name__ == "__main__": unittest.main()
