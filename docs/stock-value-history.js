(() => {
  const panel = document.querySelector("#stockValueHistory");
  if (!panel) return;

  const find = selector => panel.querySelector(selector);
  const market = find("#stockValueMarket"), period = find("#stockValuePeriod");
  const marketButtons = [...market.querySelectorAll("[data-value-market]")];
  let selectedMarket = "total";
  const summary = find("#stockValueSummary"), status = find("#stockValueStatus");
  const canvas = find("#stockValueChart"), point = find("#stockValuePoint");
  const details = find("#stockValueDetails"), table = find("tbody");
  const dayMs = 86400000;
  const format = (value, currency, compact = false) => new Intl.NumberFormat("ko-KR", {
    style: "currency", currency, notation: compact ? "compact" : "standard",
    maximumFractionDigits: compact ? 1 : currency === "USD" ? 2 : 0,
  }).format(value);
  const number = value =>
    (typeof value === "number" || (typeof value === "string" && value.trim())) && Number.isFinite(Number(value))
      ? Number(value) : null;
  const epoch = date => Date.parse(`${date}T00:00:00Z`);
  const captured = row => Date.parse(row.captured_at) || 0;
  let ownerId, request, records, visible = [], plot, currency = "KRW";
  let ready = false, fetchError = false, reloadAfterRequest = false;

  function stockAmounts(row) {
    const amounts = {};
    for (const key of ["kr", "us"]) {
      const positions = row.positions?.filter(position => position.market === key);
      if (positions?.some(position => number(position.evaluation_amount) === null)) {
        amounts[key] = null;
        continue;
      }
      const saved = row.totals?.[key];
      amounts[key] = number(saved?.evaluation_amount ?? saved)
        ?? (positions ? positions.reduce((sum, position) => sum + number(position.evaluation_amount), 0) : null);
    }
    return amounts;
  }

  function dailyValues(legacy, asset) {
    const source = asset || legacy;
    const warnings = asset?.warnings || [];
    const stockWarnings = warnings.filter(warning => !/^(업비트|환율)|누락일 수동복원/.test(warning));
    const incompleteStocks = asset && (stockWarnings.length ||
      (asset.complete === false && !warnings.some(warning => /^(업비트|환율)/.test(warning))));
    const { kr, us } = incompleteStocks ? { kr: null, us: null } : stockAmounts(source);
    const fx = warnings.some(warning => /^환율.*이전 환율/.test(warning)) ? null : number(asset?.fx_rate);
    const total = kr === null || us === null || (us !== 0 && !(fx > 0)) ? null : kr + us * (fx || 0);
    return { date: source.snapshot_date, kr, us, total };
  }

  function merge(data) {
    for (const [field, dayRecords] of Object.entries(records)) {
      for (const row of data[field] || []) {
        const date = row.snapshot_date;
        if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !Number.isFinite(epoch(date))) continue;
        const previous = dayRecords.get(date);
        if (!previous || captured(row) >= captured(previous)) dayRecords.set(date, row);
      }
    }
  }

  function clear() {
    panel.hidden = true;
    summary.textContent = status.textContent = point.textContent = "";
    point.hidden = details.hidden = canvas.hidden = true;
    for (const button of marketButtons) {
      button.querySelector("strong").textContent = "—";
      button.querySelector("small").textContent = "";
      button.setAttribute("aria-pressed", String(button.dataset.valueMarket === selectedMarket));
    }
    details.open = false;
    canvas.width = canvas.width;
    table.replaceChildren();
    visible = [];
    plot = null;
  }

  function setOwner(user) {
    if (user?.id === ownerId) return;
    ownerId = user?.id;
    request = null;
    records = { history: new Map(), asset_history: new Map() };
    ready = fetchError = reloadAfterRequest = false;
    selectedMarket = "total";
    period.value = "30";
    clear();
  }

  function difference(row) {
    if (row.value === null || !row.previous) return "—";
    const amount = row.value - row.previous.value;
    const ratio = row.previous.value > 0 ? ` (${new Intl.NumberFormat("ko-KR", {
      style: "percent", signDisplay: "exceptZero", maximumFractionDigits: 2,
    }).format(amount / row.previous.value)})` : "";
    return `${amount > 0 ? "+" : ""}${format(amount, currency)}${ratio}`;
  }

  function render() {
    if (!ownerId || !ready) return;
    panel.hidden = false;
    const dates = [...new Set([...records.history.keys(), ...records.asset_history.keys()])].sort();
    const key = selectedMarket;
    currency = key === "us" ? "USD" : "KRW";
    const values = dates.map(date => dailyValues(records.history.get(date), records.asset_history.get(date)));
    for (const button of marketButtons) {
      const scope = button.dataset.valueMarket;
      const latest = values.findLast(row => row[scope] !== null);
      button.setAttribute("aria-pressed", String(scope === key));
      button.querySelector("strong").textContent = latest
        ? format(latest[scope], scope === "us" ? "USD" : "KRW") : "—";
      button.querySelector("small").textContent = latest?.date || "기록 없음";
    }
    const end = epoch(dates.at(-1));
    const cutoff = period.value === "all" ? -Infinity : end - (Number(period.value) - 1) * dayMs;
    let previous = null;
    visible = [];
    for (const item of values) {
      const { date, [key]: value } = item;
      const row = { date, time: epoch(date), value, previous };
      if (row.time >= cutoff) visible.push(row);
      if (value !== null) previous = row;
    }
    const shown = visible.filter(row => row.value !== null);
    const latest = shown.at(-1);
    summary.textContent = latest ? `${latest.date}  ${format(latest.value, currency)}`
      + (latest.previous ? ` · ${latest.previous.date} 대비 ${difference(latest)}` : "") : "";
    const missing = visible.length - shown.length;
    const message = latest ? (missing ? `평가금액 미확정 ${missing}일 · 미확정 날짜와 기록이 없는 날짜는 그래프에서 비워 둡니다.` : "")
      : dates.length ? "이 기간의 평가금액을 확인할 수 없습니다. 국내·미국 개별 기록이나 다른 기간을 선택해 주세요."
      : "저장된 일별 주식 기록이 없습니다.";
    status.textContent = [message, fetchError ? "전체 이력 조회가 지연되어 현재 확보된 기록을 표시합니다." : ""].filter(Boolean).join(" ");
    canvas.hidden = !latest;
    point.hidden = true;
    details.hidden = !visible.length;
    table.replaceChildren(...visible.slice().reverse().map(row => {
      const tr = document.createElement("tr");
      for (const text of [row.date, row.value === null ? "미확정" : format(row.value, currency), difference(row)]) {
        tr.appendChild(document.createElement("td")).textContent = text;
      }
      return tr;
    }));
    draw();
  }

  function draw() {
    plot = null;
    if (canvas.hidden || panel.hidden) return;
    const { width, height } = canvas.getBoundingClientRect();
    if (width <= 0 || height <= 0) return;
    const context = canvas.getContext("2d");
    if (!context) return;
    const ratio = window.devicePixelRatio || 1;
    canvas.width = Math.round(width * ratio);
    canvas.height = Math.round(height * ratio);
    context.setTransform(ratio, 0, 0, ratio, 0, 0);
    const left = 86, right = width - 14, top = 15, bottom = height - 24;
    const values = visible.flatMap(row => row.value === null ? [] : [row.value]);
    const minimum = Math.min(...values), maximum = Math.max(...values);
    const padding = (maximum - minimum || Math.max(Math.abs(maximum) * 0.02, 1)) * 0.12;
    const low = Math.max(0, minimum - padding), high = maximum + padding;
    const start = visible[0].time, end = visible.at(-1).time;
    const x = time => start === end ? (left + right) / 2 : left + (time - start) / (end - start) * (right - left);
    const y = value => bottom - (value - low) / (high - low) * (bottom - top);
    plot = { x };
    context.font = "12px system-ui, sans-serif";
    context.textAlign = "right";
    context.textBaseline = "middle";
    context.fillStyle = "#a6b1c4";
    for (let tick = 0; tick <= 4; tick++) {
      const value = low + (high - low) * tick / 4;
      context.strokeStyle = "rgba(148, 163, 184, .24)";
      context.beginPath();
      context.moveTo(left, y(value));
      context.lineTo(right, y(value));
      context.stroke();
      context.fillText(format(value, currency, true), left - 8, y(value), left - 12);
    }
    context.textAlign = "left";
    context.fillText(visible[0].date, left, height - 8);
    if (start !== end && right - left > 140) {
      context.textAlign = "right";
      context.fillText(visible.at(-1).date, right, height - 8);
    }
    context.strokeStyle = context.fillStyle = "#5eead4";
    context.lineWidth = 2;
    context.beginPath();
    let priorTime = null;
    for (const row of visible) {
      if (row.value === null) {
        priorTime = null;
        continue;
      }
      if (priorTime !== null && row.time - priorTime === dayMs) context.lineTo(x(row.time), y(row.value));
      else context.moveTo(x(row.time), y(row.value));
      priorTime = row.time;
    }
    context.stroke();
    for (const row of visible) {
      if (row.value === null) continue;
      context.beginPath();
      context.arc(x(row.time), y(row.value), visible.length > 90 ? 1.4 : 2.8, 0, Math.PI * 2);
      context.fill();
    }
  }

  async function loadHistory() {
    if (!ownerId || !window.CoinAuth?.assetExport || request) return;
    const pending = { owner: ownerId };
    request = pending;
    try {
      const data = await window.CoinAuth.assetExport();
      if (request !== pending || window.CoinAuth.user?.id !== pending.owner) return;
      merge(data);
      ready = true;
      fetchError = false;
      render();
    } catch {
      if (request === pending) {
        fetchError = true;
        render();
      }
    } finally {
      if (request === pending) {
        request = null;
        if (reloadAfterRequest) {
          reloadAfterRequest = false;
          loadHistory();
        }
      }
    }
  }

  market.addEventListener("click", event => {
    const button = event.target.closest("[data-value-market]");
    if (!button || button.dataset.valueMarket === selectedMarket) return;
    selectedMarket = button.dataset.valueMarket;
    render();
  });
  period.addEventListener("change", () => {
    render();
    if (fetchError) loadHistory();
  });
  canvas.addEventListener("pointermove", event => {
    if (!plot) return;
    const x = event.clientX - canvas.getBoundingClientRect().left;
    const row = visible.reduce((best, item) =>
      Math.abs(plot.x(item.time) - x) < Math.abs(plot.x(best.time) - x) ? item : best);
    point.hidden = false;
    point.textContent = `${row.date} · ${row.value === null ? "미확정" : format(row.value, currency)}`;
  });
  canvas.addEventListener("pointerleave", () => { point.hidden = true; });
  if (window.ResizeObserver) new ResizeObserver(draw).observe(canvas);
  else window.addEventListener("resize", draw);

  window.addEventListener("coin-auth-change", event => {
    const changed = ownerId !== event.detail?.user?.id;
    setOwner(event.detail?.user);
    if (changed) loadHistory();
  });
  window.addEventListener("kis-portfolio-sync", event => {
    if (!ownerId || window.CoinAuth?.user?.id !== ownerId || !event.detail) return;
    merge(event.detail);
    ready = true;
    render();
  });
  window.addEventListener("asset-history-restored", () => {
    if (request) reloadAfterRequest = true;
    else loadHistory();
  });
  setOwner(window.CoinAuth?.user);
  const initial = window.CoinAuth?.portfolio;
  if (ownerId && initial) {
    merge(initial);
    ready = true;
    render();
  }
  loadHistory();
})();
