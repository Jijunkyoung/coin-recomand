const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const { createContext, runInContext } = require("node:vm");
const { parseHTML } = require("linkedom");

(async () => {
  const { document, window } = parseHTML(readFileSync("docs/stocks.html", "utf8"));
  const find = selector => document.querySelector(selector);
  const panel = find("#stockValueHistory");
  const market = find("#stockValueMarket"), period = find("#stockValuePeriod");
  Object.defineProperty(period, "value", { value: "", writable: true });
  const valueButton = key => market.querySelector(`[data-value-market="${key}"]`);
  const canvas = find("#stockValueChart");
  const strokes = [];
  canvas.getBoundingClientRect = () => ({ width: 480, height: 225, left: 0 });
  canvas.getContext = () => new Proxy({}, { get: (_, method) => (...args) => strokes.push([method, ...args]) });
  const tick = () => new Promise(resolve => setImmediate(resolve));
  const dates = ["2026-11-24", "2026-11-25", "2026-11-26", "2026-11-27", "2026-11-28", "2026-11-29"];
  const archived = { snapshot_date: dates[0], totals: { kr: { evaluation_amount: 500 }, us: { evaluation_amount: 2 } } };
  const base = { fx_rate: 1400, totals: { kr: 1000, us: 2, coin: 800000 }, complete: true };
  const data = { history: [archived], asset_history: [
    { ...base, snapshot_date: dates[1], complete: false, warnings: ["업비트: 조회 실패"] },
    { ...base, snapshot_date: dates[2], warnings: ["toss: 이전 조회자료 사용"] },
    { ...base, snapshot_date: dates[3], fx_rate: null },
    { ...base, snapshot_date: dates[4], totals: { kr: 3000, us: 0 } },
    { ...base, snapshot_date: dates[5], fx_rate: 1500, captured_at: "2026-11-29T03:00:00Z" },
  ]};
  let user = null, response = async () => data;
  window.CoinAuth = { get user() { return user; }, assetExport: () => response() };
  runInContext(readFileSync("docs/stock-value-history.js", "utf8"), createContext({ window, document, Intl }));
  const changeUser = id => {
    user = id ? { id } : null;
    window.dispatchEvent(new window.CustomEvent("coin-auth-change", { detail: { user } }));
  };
  const amount = date => [...find("tbody").children].find(row => row.firstChild.textContent === date)?.children[1].textContent;
  const digits = value => value.replace(/[^0-9]/g, "");

  assert.equal(panel.hidden, true);
  changeUser("owner");
  await tick();
  assert.equal(panel.hidden, false);
  assert.equal(digits(amount(dates[5])), "4000", "Uses saved FX and excludes coins");
  assert.equal(digits(amount(dates[4])), "3000", "A genuine zero US balance does not require FX");
  assert.equal(amount(dates[3]), "미확정");
  assert.equal(amount(dates[2]), "미확정", "Stale account data stays a gap");
  assert.equal(digits(amount(dates[1])), "3800", "An Upbit outage alone does not invalidate stock totals");
  assert.equal(amount(dates[0]), "미확정", "Legacy US balances have no historical FX");
  assert.match(find("#stockValueSummary").textContent, /\+₩1,000/);
  assert.ok(strokes.some(([method]) => method === "arc"), "Canvas renders observations");

  assert.equal(digits(valueButton("total").querySelector("strong").textContent), "4000");
  valueButton("kr").click();
  assert.equal(valueButton("kr").getAttribute("aria-pressed"), "true");
  assert.equal(digits(amount(dates[0])), "500");
  valueButton("us").click();
  window.dispatchEvent(new window.CustomEvent("stock-holdings-market-change", { detail: "kr" }));
  assert.equal(valueButton("us").getAttribute("aria-pressed"), "true");
  assert.match(amount(dates[0]), /US\$2\.00|\$2\.00/);

  const older = { ...base, snapshot_date: dates[5], captured_at: "2026-11-29T02:00:00Z", totals: { kr: 100, us: 99 } };
  window.dispatchEvent(new window.CustomEvent("kis-portfolio-sync", { detail: { asset_history: [older] } }));
  assert.match(amount(dates[5]), /\$2\.00/, "Cached, older snapshots cannot replace newer records");

  let complete;
  response = () => new Promise(resolve => { complete = resolve; });
  window.dispatchEvent(new window.CustomEvent("asset-history-restored"));
  changeUser(null);
  complete(data);
  await tick();
  assert.equal(panel.hidden, true);
  assert.equal(find("tbody").children.length, 0, "An in-flight response cannot restore signed-out data");

  response = async () => { throw new Error("permission denied"); };
  changeUser("another-user");
  await tick();
  assert.equal(panel.hidden, true, "An unlinked subscriber cannot see the portfolio");
  console.log("Stock value chart: FX, stale and legacy data, ownership, and account changes passed.");
})().catch(error => { console.error(error); process.exitCode = 1; });
