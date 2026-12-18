(() => {
  const chart = document.querySelector("#stockChartDialog");
  const picker = document.querySelector("#stockBenchmarkPicker");
  const comparison = document.querySelector("#stockBenchmarkResult");
  const agenda = document.querySelector("#portfolioAgenda");
  if (!chart || !agenda) return;

  const benchmarks = {
    kr: [["069500", "KODEX 200"], ["091160", "KODEX 반도체"]],
    us: [["SPY", "S&P 500 (SPY)"], ["QQQ", "나스닥 100 (QQQ)"], ["XLK", "기술주 (XLK)"],
         ["XLF", "금융주 (XLF)"], ["XLE", "에너지 (XLE)"], ["XLV", "헬스케어 (XLV)"]],
  };
  const benchmarkCache = new Map();
  let stockKey = "", comparisonRequest = 0, agendaRequest = 0, research;
  let currentStock;
  const dateIn = (zone, value = new Date()) => new Intl.DateTimeFormat("en-CA", {
    timeZone: zone, year: "numeric", month: "2-digit", day: "2-digit",
  }).format(value);

  function trendMetrics(rows, period = 14) {
    let range = 0, positive = 0, negative = 0, adx = null;
    const dxValues = [];
    rows.slice(1).forEach((row, index) => {
      const previous = rows[index];
      const up = row.high - previous.high, down = previous.low - row.low;
      const tr = Math.max(row.high - row.low, Math.abs(row.high - previous.price), Math.abs(row.low - previous.price));
      const plus = up > down && up > 0 ? up : 0, minus = down > up && down > 0 ? down : 0;
      if (index < period) {
        range += tr; positive += plus; negative += minus;
      } else {
        range += tr - range / period; positive += plus - positive / period; negative += minus - negative / period;
      }
      if (index + 1 < period) return;
      const dx = positive + negative ? 100 * Math.abs(positive - negative) / (positive + negative) : 0;
      if (dxValues.length < period) {
        dxValues.push(dx);
        if (dxValues.length === period) adx = dxValues.reduce((sum, value) => sum + value, 0) / period;
      } else adx = (adx * (period - 1) + dx) / period;
    });
    const close = rows.at(-1)?.price;
    return { atrPct: rows.length > period && close > 0 ? range / period / close * 100 : null, adx };
  }

  function relativeStrength(stock, benchmark, before, days) {
    const byDate = new Map(benchmark.filter(row => row.price > 0).map(row => [row.session || row.date, row.price]));
    const common = stock.filter(row => (row.session || row.date) < before && row.price > 0 && byDate.has(row.session || row.date));
    const last = common.at(-1), start = common.at(-days - 1);
    if (!start || !last) return null;
    return { date: last.session || last.date,
      value: (last.price / start.price - byDate.get(last.session || last.date) / byDate.get(start.session || start.date)) * 100 };
  }

  function daily(symbol, market) {
    const key = `${market}:${symbol}`;
    const cached = benchmarkCache.get(key);
    if (cached && Date.now() - cached.time < 300000) return cached.promise;
    if (benchmarkCache.size >= 50) benchmarkCache.delete(benchmarkCache.keys().next().value);
    const promise = window.ChartData.loadStock({symbol}, market, "1d")
      .catch(error => { if (benchmarkCache.get(key)?.promise === promise) benchmarkCache.delete(key); throw error; });
    benchmarkCache.set(key, { promise, time: Date.now() });
    return promise;
  }

  async function compare() {
    const id = ++comparisonRequest;
    const { stock, market } = currentStock;
    const symbol = picker.value;
    comparison.textContent = "상대강도 불러오는 중…";
    try {
      const [asset, index] = await Promise.all([daily(stock.symbol, market), daily(symbol, market)]);
      if (id !== comparisonRequest) return;
      const before = dateIn(market === "kr" ? "Asia/Seoul" : "America/New_York");
      const results = [20, 60].map(days => {
        const result = relativeStrength(asset.rows, index.rows, before, days);
        if (!result) return `${days}거래일 자료 부족`;
        const sign = result.value > 0 ? "+" : "";
        return `${days}거래일 ${sign}${result.value.toFixed(2)}%p`;
      });
      const last = relativeStrength(asset.rows, index.rows, before, 1)?.date;
      comparison.textContent = results.join(" · ") + (last ? ` · ${last} 기준` : "");
    } catch {
      if (id === comparisonRequest) comparison.textContent = "종목 또는 벤치마크 시세를 가져오지 못했습니다.";
    }
  }

  function open(stock, market) {
    currentStock = { stock, market };
    const key = `${market}:${stock.symbol}`;
    if (key !== stockKey) {
      stockKey = key;
      picker.replaceChildren(...benchmarks[market].map(([symbol, label]) => new Option(label, symbol)));
    }
    compare();
  }
  picker.addEventListener("change", compare);

  async function showAgenda(portfolio) {
    const id = ++agendaRequest;
    const owner = window.CoinAuth?.user?.id;
    agenda.hidden = !owner || !portfolio;
    const rows = agenda.querySelector("tbody"), status = agenda.querySelector("[role=status]");
    const sources = agenda.querySelector("#portfolioAgendaSources");
    rows.replaceChildren();
    sources.hidden = true;
    if (agenda.hidden) return;
    const market = agenda.dataset.holdingsMarket || "kr";
    const us = market === "us";
    agenda.querySelector("[data-agenda-note]").textContent = us
      ? "미국 발표 예정은 현지 날짜 기준입니다. 수집 범위 내 보유종목을 표시합니다."
      : "최근 수집한 국내 공시 중 보유종목을 표시합니다.";
    sources.querySelectorAll("[data-agenda-market]").forEach(link => { link.hidden = link.dataset.agendaMarket !== market; });
    const holdings = new Set((portfolio.positions || []).filter(item => item.market === market)
      .map(item => `${item.market}:${item.symbol}`));
    status.textContent = "보유종목 일정 조회 중…";
    try {
      research ??= fetch("data/stock-research.json", { cache: "no-store" }).then(response => {
        if (!response.ok) throw new Error("자료 미수집");
        return response.json();
      }).catch(error => { research = null; throw error; });
      const data = await research;
      if (id !== agendaRequest || owner !== window.CoinAuth?.user?.id) return;
      const todayET = dateIn("America/New_York");
      const filingsFrom = dateIn("Asia/Seoul", new Date(Date.now() - 7 * 86400000));
      const earnings = (data.earnings || []).filter(item => item.date >= todayET && holdings.has(`us:${item.symbol}`))
        .map(item => ({ ...item, label: `실적 발표 · ${item.session || "시간 미제공"}`, source: item.source_url }));
      const filings = (data.filings || []).filter(item => item.date >= filingsFrom && holdings.has(`${item.market}:${item.symbol}`))
        .map(item => ({ ...item, label: item.form || "공시", source: item.url }));
      function append(item) {
        const row = document.createElement("tr");
        for (const value of [item.date, `${item.name} (${item.symbol})`, item.label]) row.insertCell().textContent = value;
        if (/^https:\/\/(?:[\w-]+\.)?(?:nasdaq\.com|sec\.gov|dart\.fss\.or\.kr)\//i.test(item.source || "")) {
          const link = document.createElement("a");
          link.href = item.source;
          link.target = "_blank";
          link.rel = "noopener noreferrer";
          link.textContent = "원문";
          row.insertCell().append(link);
        } else row.insertCell().textContent = "—";
        rows.append(row);
      }
      earnings.sort((a, b) => a.date.localeCompare(b.date)).slice(0, 12).forEach(append);
      filings.sort((a, b) => b.date.localeCompare(a.date)).slice(0, 12).forEach(append);
      const warnings = (us ? ["earnings", "sec"] : ["dart"]).flatMap(key => {
        const source = data.sources?.[key];
        return source?.cached || !source || source.status !== "정상 수집" ? [source?.label || {earnings:"미국 실적",sec:"SEC",dart:"DART"}[key]] : [];
      });
      const observed = data.generated_at ? new Date(data.generated_at).toLocaleString("ko-KR", {timeZone:"Asia/Seoul"}) : "";
      sources.hidden = warnings.length === 0;
      status.textContent = [rows.children.length ? "" : "수집된 자료에서 일치하는 일정·공시가 없습니다.",
        observed ? `갱신 ${observed} KST` : "", warnings.length ? `수집 상태 확인 · ${warnings.join(", ")}` : ""].filter(Boolean).join(" · ");
    } catch {
      if (id === agendaRequest) {
        sources.hidden = false;
        status.textContent = "실적·공시 자료를 불러오지 못했습니다.";
      }
    }
  }

  window.addEventListener("kis-portfolio-sync", event => showAgenda(event.detail));
  window.addEventListener("coin-auth-change", () => showAgenda(window.CoinAuth?.portfolio));
  window.addEventListener("stock-holdings-market-change", () => showAgenda(window.CoinAuth?.portfolio));
  if (window.CoinAuth?.portfolio) showAgenda(window.CoinAuth.portfolio);
  window.StockInsights = { open, trendMetrics, relativeStrength };
})();
