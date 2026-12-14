(() => {
  const panel = document.querySelector("#marketAlerts");
  if (!panel) return;
  const storageKey = "market-alert-rules-v1";
  const pollMs = 5 * 60000;
  const form = panel.querySelector("form"), list = panel.querySelector("ul");
  const status = panel.querySelector("[role=status]"), kind = form.elements.kind;
  const labels = { kr: "국내", us: "미국", coin: "코인" };
  const typeLabels = { above: "가격 이상", below: "가격 이하", turnover: "거래대금 배수 이상" };
  let editing, checking = false;
  const nf = new Intl.NumberFormat("ko-KR", { maximumFractionDigits: 4 });

  function rules() {
    try {
      const value = JSON.parse(localStorage.getItem(storageKey) || "[]");
      return Array.isArray(value) ? value.filter(rule => rule && labels[rule.market] && typeLabels[rule.kind]) : [];
    } catch { return []; }
  }
  function save(rows) {
    try { localStorage.setItem(storageKey, JSON.stringify(rows)); return true; }
    catch { status.textContent = "브라우저 저장 공간을 사용할 수 없습니다."; return false; }
  }
  function render() {
    list.replaceChildren(...rules().map(rule => {
      const row = document.createElement("li"), description = document.createElement("span");
      description.textContent = `${labels[rule.market]} ${rule.symbol} · ${typeLabels[rule.kind]} ${nf.format(rule.target)}`
        + (rule.kind === "turnover" ? "배" : rule.market === "us" ? " USD" : " 원")
        + ` · 재알림 ${rule.cooldown}분`
        + (rule.lastAlert ? ` · 최근 알림 ${new Date(rule.lastAlert).toLocaleString("ko-KR")}` : "");
      row.append(description);
      for (const [action, label] of [["edit", "수정"], ["remove", "삭제"]]) {
        const button = document.createElement("button");
        button.type = "button";
        button.dataset.rule = rule.id;
        button.dataset.action = action;
        button.textContent = label;
        row.append(button);
      }
      return row;
    }));
  }
  function adjustInput() {
    const label = form.querySelector("[data-threshold-label]");
    label.textContent = kind.value === "turnover" ? "20봉 평균 대비 배수" : "조건 가격";
  }
  function setContext(market, symbol) {
    const dialog = document.querySelector(market === "coin" ? "#chartDialog" : "#stockChartDialog");
    if (dialog?.open) dialog.close();
    panel.open = true;
    editing = undefined;
    form.elements.market.value = market;
    form.elements.symbol.value = symbol.replace(/^KRW-/, "");
    form.elements.target.focus();
    panel.scrollIntoView({ block: "nearest" });
  }
  function cleanSymbol(value, market) {
    const input = value.trim().toUpperCase();
    const symbol = market === "coin" ? input.replace(/^KRW-/, "") : input;
    const pattern = market === "kr" ? /^[A-Z0-9]{6}$/ : market === "coin" ? /^[A-Z0-9]{1,20}$/ : /^[A-Z0-9][A-Z0-9.-]{0,15}$/;
    return pattern.test(symbol) ? symbol : "";
  }
  function observation(rows, market, daily = true) {
    const last = rows.at(-1);
    if (!last || !(last.price > 0) || !Number.isFinite(last.timestamp)) return null;
    const age = Date.now() - last.timestamp;
    if (age < -300000 || age > (market === "coin" ? 48 : 120) * 3600000) return null;
    const turnover = row => market === "coin" ? row.volume : row.price * row.volume;
    const recent = rows.slice(-21, -1).map(turnover);
    const volume = turnover(last);
    const average = recent.length === 20 && recent.every(value => Number.isFinite(value) && value > 0)
      ? recent.reduce((sum, v) => sum + v, 0) / 20 : null;
    return { price: last.price, turnover: daily && average > 0 && volume > 0 ? volume / average : null,
      key: `${last.timestamp}:${last.price}:${last.volume}` };
  }

  async function getObservation(rule) {
    const interval = rule.kind === "turnover" || rule.market === "coin" ? "1d" : "1h";
    const data = rule.market === "coin"
      ? await window.ChartData.loadCoin({market: `KRW-${rule.symbol}`}, interval)
      : await window.ChartData.loadStock({symbol: rule.symbol}, rule.market, interval);
    return observation(data.rows, rule.market, interval === "1d");
  }
  function checkRule(rule, quote, now) {
    if (!quote) return false;
    const current = rule.kind === "turnover" ? quote.turnover : quote.price;
    const matches = current != null && (rule.kind === "below" ? current <= rule.target : current >= rule.target);
    if (!matches || rule.lastQuote === quote.key || now - (rule.lastAlert || 0) < rule.cooldown * 60000) return false;
    return true;
  }
  async function check() {
    const active = rules();
    if (!active.length || checking || !window.ChartData || document.visibilityState === "hidden") return;
    checking = true;
    let checked = 0;
    try {
      const requested = new Map();
      for (const rule of active) {
        const key = `${rule.market}:${rule.symbol}:${rule.kind === "turnover"}`;
        if (!requested.has(key)) requested.set(key, await getObservation(rule).catch(() => null));
        const quote = requested.get(key);
        if (quote && (rule.kind !== "turnover" || quote.turnover != null)) checked++;
        const now = Date.now(), latest = rules(), saved = latest.find(item => item.id === rule.id);
        if (!saved || saved.updatedAt !== rule.updatedAt || !checkRule(saved, quote, now)) continue;
        saved.lastAlert = now;
        saved.lastQuote = quote.key;
        if (!save(latest)) continue;
        const value = saved.kind === "turnover" ? quote.turnover : quote.price;
        const message = `${labels[saved.market]} ${saved.symbol} · ${typeLabels[saved.kind]} · 관측값 ${nf.format(value)}${saved.kind === "turnover" ? "배" : ""}`;
        const item = document.createElement("p");
        item.textContent = `${new Date(now).toLocaleTimeString("ko-KR")} · ${message}`;
        const log = panel.querySelector("[data-alert-log]");
        log.prepend(item);
        while (log.children.length > 5) log.lastElementChild.remove();
        if (window.Notification?.permission === "granted") {
          try { new Notification("관심종목 알림", { body: message, tag: saved.id }); }
          catch { /* The dashboard also displays the same alert. */ }
        }
      }
      status.textContent = `${new Date().toLocaleTimeString("ko-KR")} · ${active.length}개 중 ${checked}개 확인`;
      render();
    } finally { checking = false; }
  }

  form.addEventListener("submit", event => {
    event.preventDefault();
    const market = form.elements.market.value, symbol = cleanSymbol(form.elements.symbol.value, market);
    const target = Number(form.elements.target.value), cooldown = Number(form.elements.cooldown.value);
    const rows = rules();
    if (!symbol || !(target > 0) || !Number.isInteger(cooldown) || cooldown < 5 || cooldown > 1440) {
      status.textContent = "종목 코드, 기준값, 재알림 간격(5~1,440분)을 확인해 주세요.";
      return;
    }
    const item = { id: editing || crypto.randomUUID(), market, symbol, kind: kind.value, target, cooldown, updatedAt: Date.now() };
    const index = rows.findIndex(rule => rule.id === editing);
    if (index < 0 && rows.length >= 12) { status.textContent = "최대 12개까지 등록할 수 있습니다."; return; }
    if (index < 0) rows.push(item);
    else rows[index] = item;
    if (save(rows)) {
      editing = undefined;
      form.reset();
      adjustInput();
      status.textContent = "알림 조건을 저장했습니다.";
      render();
      check();
    }
  });
  list.addEventListener("click", event => {
    const button = event.target.closest("button[data-rule]");
    if (!button) return;
    const rows = rules(), selected = rows.find(rule => rule.id === button.dataset.rule);
    if (!selected) return;
    if (button.dataset.action === "remove") {
      if (save(rows.filter(rule => rule.id !== selected.id))) render();
      if (editing === selected.id) {
        editing = undefined;
        form.reset();
        adjustInput();
      }
    } else {
      editing = selected.id;
      for (const field of ["market", "symbol", "kind", "target", "cooldown"]) form.elements[field].value = selected[field];
      adjustInput();
      form.elements.target.focus();
    }
  });
  kind.addEventListener("change", adjustInput);
  panel.querySelector("[data-notify]").addEventListener("click", async () => {
    if (!window.Notification?.requestPermission) { status.textContent = "이 브라우저에서는 화면 내 알림만 지원합니다."; return; }
    const result = await Notification.requestPermission().catch(() => "denied");
    status.textContent = result === "granted" ? "브라우저 알림이 켜졌습니다." : "화면 내 알림을 표시합니다.";
  });
  panel.querySelector("[data-check-alerts]").addEventListener("click", check);
  window.addEventListener("storage", event => { if (event.key === storageKey) render(); });
  document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") check(); });
  window.setInterval(check, pollMs);
  window.MarketAlerts = {setContext, checkRule, observation};
  form.elements.market.value = document.body.dataset.stockMarket ? "kr" : "coin";
  adjustInput();
  render();
  check();
})();
