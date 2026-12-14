(() => {
  const panel = document.querySelector("#coinMarketExtras");
  if (!panel) return;
  const picker = panel.querySelector("select"), note = panel.querySelector("[role=status]");
  const number = new Intl.NumberFormat("ko-KR", { maximumFractionDigits: 4 });
  const fmt = (value, unit = "") => Number.isFinite(value) ? number.format(value) + unit : "—";
  const koreaTime = stamp => Number.isFinite(stamp)
    ? new Date(stamp).toLocaleString("ko-KR", { timeZone: "Asia/Seoul" }) + " KST" : "—";
  let data;

  function drawBook() {
    const book = data?.orderbooks?.[picker.value];
    for (const [key, value] of Object.entries({
      bid: fmt(book?.bid, "원"), ask: fmt(book?.ask, "원"), spread: fmt(book?.spread_pct, "%"),
      bidDepth: fmt(book?.bid_depth_krw, "원") + (book && !book.bid_coverage ? " 이상" : ""),
      askDepth: fmt(book?.ask_depth_krw, "원") + (book && !book.ask_coverage ? " 이상" : ""),
      stamp: koreaTime(book?.timestamp_ms),
    })) panel.querySelector(`[data-liquidity="${key}"]`).textContent = value;
  }
  function drawDerivatives() {
    const rows = panel.querySelector("[data-derivatives]");
    rows.replaceChildren(...["BTCUSDT", "ETHUSDT"].map(symbol => {
      const item = data?.derivatives?.[symbol];
      const tr = document.createElement("tr");
      for (const value of [symbol, item?.source || "—", fmt(item?.funding_pct, "%"), fmt(item?.open_interest),
        fmt(item?.open_interest_value, " " + (item?.quote_currency || "")), fmt(item?.change_24h_pct, "%"), koreaTime(item?.timestamp_ms)]) {
        tr.appendChild(document.createElement("td")).textContent = value;
      }
      return tr;
    }));
  }
  async function load() {
    try {
      const response = await fetch("data/market-extras.json", { cache: "no-store" });
      if (!response.ok) throw new Error("unavailable");
      data = await response.json();
      const options = Object.keys(data.orderbooks || {});
      const selected = picker.value;
      picker.replaceChildren(...(options.length ? options : ["KRW-BTC", "KRW-ETH"]).map(market => new Option(market, market)));
      if (options.includes(selected)) picker.value = selected;
      const age = Date.now() - Date.parse(data.generated_at);
      const unavailable = [!options.length ? "업비트 호가 미수집" : "",
        !Object.keys(data.derivatives || {}).length ? "파생 시세 미수집" : ""].filter(Boolean);
      note.textContent = [`수집 ${koreaTime(Date.parse(data.generated_at))}`, age > 2 * 3600000 ? "2시간 이상 지난 자료" : "",
        ...unavailable].filter(Boolean).join(" · ");
    } catch {
      note.textContent = "호가·파생 시세 파일을 불러오지 못했습니다.";
    }
    drawBook();
    drawDerivatives();
  }
  picker.addEventListener("change", drawBook);
  load();
})();
