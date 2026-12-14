const $ = (selector, root = document) => root.querySelector(selector);
const fmt = (value, digits = 1) => value == null ? "미수집" : Number(value).toLocaleString("ko-KR", { maximumFractionDigits: digits });
const pct = value => value == null ? "—" : `${value > 0 ? "+" : ""}${fmt(value)}%`;
let detailCoin = null;
let detailDays = 30, detailZoom = null;
let detailInterval = "1d", detailHistory = [], detailRequest = 0;
let detailPlot = null;
let detailFrame = null;
let detailHoverIndex = null;
let altRankings = [];
let sentimentHistory = [];
let sentimentPlot = null;
let currentReport = null;
let majorEvents = [];
let activeMajorEventFilter = "all";
let activeRecommendationPeriod = "hourly";
let liveSocket = null;
let liveReconnectTimer = null;
let liveApplyTimer = null;
let liveCodeKey = "";
const liveTickerBuffer = new Map();
const recommendationPeriodMeta = {
  hourly: { label: "시간별", returnKey: null, note: "개 종목 · 매시간 수집한 종합점수 순위" },
  daily: { label: "일별", returnKey: "return_1d", note: "개 종목 · 종합점수에 일간 흐름을 ±6점 이내 반영" },
  weekly: { label: "주간별", returnKey: "return_7d", note: "개 종목 · 종합점수에 7일 흐름을 ±6점 이내 반영" },
};

const escapeHTML = value => String(value ?? "").replace(/[&<>'"]/g, character => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", "'": "&#39;", '"': "&quot;" })[character]);
const EMAIL_STORAGE_KEY = "coin-signal-email-recipients";
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function dailyChangeMarkup(value) {
  const direction = value == null ? "" : Number(value) >= 0 ? "up" : "down";
  return `<span class="price-change ${direction}">일간 ${pct(value)}</span>`;
}

function timeframeScore(coin, period) {
  const base = Math.max(0, Math.min(100, Math.round(Number(coin.score) || 0)));
  if (period === "hourly") return base;
  const value = Number(coin[recommendationPeriodMeta[period].returnKey]);
  if (!Number.isFinite(value)) return base;
  let adjustment = 0;
  if (period === "daily") {
    if (value < -10 || value > 15) adjustment = -6;
    else if (value < -3) adjustment = -4;
    else if (value < 0) adjustment = -2;
    else if (value === 0) adjustment = 0;
    else if (value <= 5) adjustment = 4;
    else if (value <= 10) adjustment = 2;
    else adjustment = -2;
  } else {
    if (value < -20 || value > 30) adjustment = -6;
    else if (value < -7) adjustment = -4;
    else if (value < 0) adjustment = -2;
    else if (value === 0) adjustment = 0;
    else if (value <= 12) adjustment = 4;
    else if (value <= 20) adjustment = 2;
    else adjustment = -2;
  }
  return Math.max(0, Math.min(100, base + adjustment));
}

function decisionForScore(score) {
  const regime = currentReport?.market?.regime;
  if (regime === "하락") return score >= 71 ? "관찰" : "보류";
  return score >= (regime === "중립" ? 94 : 87) ? "분할매수 후보" : score >= 68 ? "관찰" : "보류";
}

function recommendationView(coin, period) {
  const score = timeframeScore(coin, period), adjustment = score - Number(coin.score || 0);
  if (period === "hourly") return { ...coin, score, decision: decisionForScore(score) };
  const label = period === "daily" ? "일간" : "7일";
  const message = `${label} 수익률 ${pct(coin[recommendationPeriodMeta[period].returnKey])}에 따른 기간별 순위 보정 ${adjustment > 0 ? "+" : ""}${adjustment}점입니다.`;
  return {
    ...coin, score, decision: decisionForScore(score),
    reasons: adjustment > 0 ? [message, ...(coin.reasons || [])] : coin.reasons,
    risks: adjustment < 0 ? [message, ...(coin.risks || [])] : coin.risks,
  };
}


function parseEmailRecipients(value) {
  const seen = new Set();
  const valid = [], invalid = [];
  value.split(/[,;\n]+/).map(item => item.trim()).filter(Boolean).forEach(address => {
    const key = address.toLocaleLowerCase();
    if (seen.has(key)) return;
    seen.add(key);
    if (EMAIL_PATTERN.test(address)) valid.push(address); else invalid.push(address);
  });
  return { valid, invalid };
}

function updateEmailPreview() {
  const parsed = parseEmailRecipients($("#emailRecipients").value);
  $("#emailRecipientPreview").innerHTML = parsed.valid.length
    ? parsed.valid.map(address => `<span>${escapeHTML(address)}</span>`).join("")
    : `<small>등록할 주소를 입력해 주세요.</small>`;
  $("#emailSettingsStatus").textContent = parsed.invalid.length ? `형식이 잘못된 주소: ${parsed.invalid.join(", ")}` : `${parsed.valid.length}개 주소 입력됨`;
  $("#emailSettingsStatus").classList.toggle("error", Boolean(parsed.invalid.length));
  return parsed;
}

function openEmailSettings() {
  $("#emailRecipients").value = window.CoinAuth?.profile?.coin_email || localStorage.getItem(EMAIL_STORAGE_KEY) || "";
  $("#saveEmailRecipients").disabled = !window.CoinAuth?.user;
  updateEmailPreview();
  if (!window.CoinAuth?.user) {
    $("#emailSettingsStatus").classList.add("error");
    $("#emailSettingsStatus").textContent = "자동 적용하려면 먼저 로그인해 주세요.";
  }
  $("#emailDialog").showModal();
}

function renderUpbitPortfolio(data) {
  const panel = $("#upbitPortfolio"); if (!panel) return;
  if (!data || !window.CoinAuth?.user) { panel.hidden = true; panel.innerHTML = ""; return; }
  panel.hidden=false;
  const install=`<div data-upbit-install-scope><button type="button" class="secondary-button" data-upbit-install>업비트 연결 프로그램 다운로드</button> <a href="upbit-setup.html">발급·설치 순서</a><p data-upbit-install-status class="portfolio-export-status" aria-live="polite"></p></div>`;
  if(data.setup_required){
    panel.innerHTML=`<div class="section-head"><div><span class="eyebrow">MY UPBIT PORTFOLIO</span><h2>내 업비트 연결</h2></div><button id="cryptoReload" class="secondary-button">등록상태 다시 조회</button></div><p>토스 동기화를 설치한 Windows PC에서 조회 전용 키를 연결해 주세요. 키는 PC에 암호화 저장하며, 이 로그인 계정에서만 자산을 확인할 수 있습니다.</p>${install}<p id="cryptoSyncStatus" aria-live="polite"></p>`;
  }else{
    const positions=[...(data.positions||[])].sort((left,right)=>(right.evaluation_amount??-1)-(left.evaluation_amount??-1));
    const complete=data.complete!==false,evaluation=complete?positions.reduce((sum,item)=>sum+Number(item.evaluation_amount||0),0):null;
    const coins=positions.filter(item=>item.symbol!=="KRW"),profit=coins.every(item=>item.profit_loss!=null)?coins.reduce((sum,item)=>sum+Number(item.profit_loss),0):null;
    const coinName=item=>altRankings.find(coin=>String(coin.symbol).toUpperCase()===String(item.symbol).toUpperCase())?.name||item.name||item.symbol;
    const local=data.source==="local_pc",observed=data.observed_at||data.synced_at;
    panel.innerHTML=`<div class="section-head"><div><span class="eyebrow">MY UPBIT PORTFOLIO</span><h2>내 업비트 보유현황</h2></div><div><p>${escapeHTML(observed?new Date(observed).toLocaleString("ko-KR"):"조회시각 미확인")} 기준 · 평가금액순</p><button id="cryptoRefreshPC" class="secondary-button" ${window.CoinAuth.upbitSyncRunning?'disabled':''}>${window.CoinAuth.upbitSyncRunning?"동기화 중…":local?"PC에서 수량·가격 갱신":"수량·가격 갱신"}</button><button id="cryptoReload" class="secondary-button">저장자료 새로고침</button><button id="cryptoRestore" class="secondary-button">누락일 기록 복원</button><button id="cryptoDownloadExcel" class="secondary-button">자산기록 엑셀 다운로드</button></div></div>
      <div class="portfolio-summary"><div><span>보유 자산</span><strong>${positions.length}개</strong></div><div><span>총 평가금액</span><strong>${evaluation==null?"미확정":"₩"+fmt(evaluation,0)}</strong></div><div><span>평가손익</span><strong>${profit==null?"미확정":"₩"+fmt(profit,0)}</strong></div></div>
      ${local?'<p class="portfolio-connect-note">매일 07:10 · 설치한 PC가 켜져 있고 로그인되어 있어야 최신 조회가 가능합니다. 다른 PC에서는 저장자료를 확인합니다.</p>':''}
      ${positions.length?`<div class="portfolio-list">${positions.map(item=>`<div class="crypto-portfolio-row"><span><strong>${escapeHTML(coinName(item))}</strong><small>${escapeHTML(item.symbol)} · ${fmt(item.quantity,8)}</small></span><span><small>현재가</small><strong>₩${fmt(item.current_price,4)}</strong></span><span><small>일간 등락률</small><strong>${pct(item.daily_change_rate)}</strong></span><span><small>평가금액</small><strong>${item.evaluation_amount==null?"미확정":"₩"+fmt(item.evaluation_amount,0)}</strong></span><span><small>평가손익</small><strong>₩${fmt(item.profit_loss,0)} · ${pct(item.profit_rate)}</strong></span></div>`).join('')}</div>`:'<p class="portfolio-empty">조회된 보유자산이 없습니다.</p>'}
      ${(data.warnings||[]).length?`<p class="portfolio-warning">${escapeHTML(data.warnings.join(' · '))}</p>`:''}${install}<p id="cryptoSyncStatus" class="portfolio-export-status" aria-live="polite"></p>`;
  }
  const run=async(button,action)=>{button.disabled=true;const status=$("#cryptoSyncStatus");try{status.textContent="조회 중…";await action();const node=$("#cryptoSyncStatus");if(node)node.textContent="저장된 최신 조회자료를 불러왔습니다.";}catch(error){const node=$("#cryptoSyncStatus");if(node)node.textContent=error.message;}finally{button.disabled=false;}};
  $("#cryptoReload")?.addEventListener("click",event=>run(event.currentTarget,()=>window.CoinAuth.syncCryptoHoldings({force:true})));
  $("#cryptoRefreshPC")?.addEventListener("click",event=>run(event.currentTarget,()=>window.CoinAuth.refreshUpbitLocal()));
  $("#cryptoRestore")?.addEventListener("click",()=>window.PortfolioHistory.open());
  $("#cryptoDownloadExcel")?.addEventListener("click",event=>run(event.currentTarget,()=>window.PortfolioExcel.download()));
}

function toggleQualityNote(forceOpen) {
  const note = $("#dataQualityNote"), button = $("#dataQualityButton");
  const open = forceOpen ?? note.hidden;
  note.hidden = !open;
  button.setAttribute("aria-expanded", String(open));
}

function eventDday(daysUntil) {
  if (daysUntil == null) return "일정 확인";
  const days = Number(daysUntil);
  if (days === 0) return "D-DAY";
  return days > 0 ? `D-${days}` : `D+${Math.abs(days)}`;
}

function eventIsVisible(event) {
  if (activeMajorEventFilter === "soon") {
    const days = Number(event.days_until);
    return Number.isFinite(days) && days >= 0 && days <= 7;
  }
  if (activeMajorEventFilter === "verify") {
    return event.status === "확인 필요" || String(event.verification || "").includes("확인 필요");
  }
  return true;
}

function safeExternalURL(value) {
  try {
    const url = new URL(String(value || ""));
    return ["http:", "https:"].includes(url.protocol) ? url.href : null;
  } catch {
    return null;
  }
}

function renderMajorEvents() {
  const grid = $("#majorEventsGrid");
  const importanceOrder = { "매우 높음": 0, "높음": 1, "보통": 2 };
  const visible = majorEvents.filter(eventIsVisible).sort((left, right) => {
    const leftTime = Date.parse(left.date || "");
    const rightTime = Date.parse(right.date || "");
    if (Number.isFinite(leftTime) && Number.isFinite(rightTime) && leftTime !== rightTime) return rightTime - leftTime;
    if (Number.isFinite(leftTime) !== Number.isFinite(rightTime)) return Number.isFinite(leftTime) ? -1 : 1;
    const importanceDiff = (importanceOrder[left.importance] ?? 3) - (importanceOrder[right.importance] ?? 3);
    return importanceDiff || String(left.title || "").localeCompare(String(right.title || ""), "ko");
  });
  $("#majorEventCount").textContent = `${visible.length}/${majorEvents.length}건 표시`;
  if (!visible.length) {
    grid.innerHTML = `<p class="major-event-empty">조건에 맞는 주요 이벤트가 없습니다.</p>`;
    return;
  }
  grid.innerHTML = visible.map(event => {
    const importanceClass = event.importance === "매우 높음" ? "critical" : event.importance === "높음" ? "high" : "";
    const sourceURL = safeExternalURL(event.source_url);
    const source = sourceURL
      ? `<a class="major-event-source" href="${escapeHTML(sourceURL)}" target="_blank" rel="noopener">${escapeHTML(event.source || "출처 확인")} ↗</a>`
      : `<span class="major-event-source">${escapeHTML(event.source || "출처 미상")}</span>`;
    const symbols = event.related_symbols?.length ? event.related_symbols.join(" · ") : "시장 전체";
    return `<article class="major-event-card ${importanceClass}">
      <div class="major-event-date-block"><strong>${escapeHTML(event.date || "날짜 확인 중")}</strong><span>${escapeHTML(event.time_kst || "시각 미정")} KST</span><em>${escapeHTML(eventDday(event.days_until))}</em></div>
      <div class="major-event-body">
        <div class="major-event-badges"><span class="major-event-badge status">${escapeHTML(event.status || "확인 필요")}</span><span class="major-event-badge">${escapeHTML(event.event_kind || "일정")}</span><span class="major-event-badge">${escapeHTML(event.event_type || "시장 일정")}</span>${String(event.impact || "").startsWith("악재") ? `<span class="major-event-badge negative">🚨 악재 · -${escapeHTML(event.score_penalty || 0)}점</span>` : ""}</div>
        <h3>${escapeHTML(event.title || "제목 없는 일정")} <span class="major-event-badge importance">중요도 ${escapeHTML(event.importance || "보통")}</span></h3>
        <p class="major-event-date">관련 자산 · ${escapeHTML(symbols)}</p>
        <p class="major-event-summary">${escapeHTML(event.summary || "시장 영향을 확인 중입니다.")}</p>
        <div class="major-event-foot"><span>${escapeHTML(event.verification || "세부 일정 확인 필요")}${event.last_verified ? ` · 확인 ${escapeHTML(event.last_verified)}` : ""}</span>${source}</div>
      </div>
      <div class="major-event-scenarios"><p><b>긍정 시나리오</b>${escapeHTML(event.bull_case || "긍정적 결과 시 시장심리 개선 가능")}</p><p><b>부정 시나리오</b>${escapeHTML(event.bear_case || "부정적 결과 시 변동성 확대 가능")}</p></div>
    </article>`;
  }).join("");
}

function drawLine(canvas, values, color = "#4d8dff") {
  if (!values?.length) return;
  const ratio = window.devicePixelRatio || 1;
  const width = canvas.clientWidth || 300;
  const height = Number(canvas.getAttribute("height")) || 80;
  canvas.style.height = `${height}px`;
  const pixelWidth = Math.round(width * ratio), pixelHeight = Math.round(height * ratio);
  if (canvas.width !== pixelWidth || canvas.height !== pixelHeight) { canvas.width = pixelWidth; canvas.height = pixelHeight; }
  const ctx = canvas.getContext("2d"); ctx.setTransform(ratio, 0, 0, ratio, 0, 0); ctx.clearRect(0, 0, width, height);
  const min = Math.min(...values), max = Math.max(...values), spread = max - min || 1;
  const points = values.map((v, i) => [8 + i * (width - 16) / Math.max(1, values.length - 1), height - 8 - (v - min) / spread * (height - 18)]);
  const gradient = ctx.createLinearGradient(0, 0, 0, height); gradient.addColorStop(0, `${color}55`); gradient.addColorStop(1, `${color}00`);
  ctx.beginPath(); ctx.moveTo(points[0][0], height); points.forEach(([x,y]) => ctx.lineTo(x,y)); ctx.lineTo(points.at(-1)[0], height); ctx.fillStyle = gradient; ctx.fill();
  ctx.beginPath(); points.forEach(([x,y],i) => i ? ctx.lineTo(x,y) : ctx.moveTo(x,y)); ctx.strokeStyle = color; ctx.lineWidth = 2; ctx.stroke();
}

function drawSentimentChart(history, hoverIndex = null) {
  const canvas = $("#sentimentChart");
  if (!canvas || !history?.length) return;
  const ratio = window.devicePixelRatio || 1;
  const width = Math.max(260, Math.floor(canvas.clientWidth || 320));
  const height = Math.max(150, Math.floor(canvas.clientHeight || 180));
  const pixelWidth = Math.round(width * ratio), pixelHeight = Math.round(height * ratio);
  if (canvas.width !== pixelWidth || canvas.height !== pixelHeight) { canvas.width = pixelWidth; canvas.height = pixelHeight; }
  const ctx = canvas.getContext("2d"); ctx.setTransform(ratio, 0, 0, ratio, 0, 0); ctx.clearRect(0, 0, width, height);
  const pad = { left: 34, right: 12, top: 12, bottom: 27 }, plotWidth = width - 46, plotHeight = height - 39;
  const x = index => pad.left + index * plotWidth / Math.max(1, history.length - 1);
  const y = value => pad.top + (100 - value) / 100 * plotHeight;
  ctx.font = "10px system-ui"; ctx.textAlign = "right"; ctx.textBaseline = "middle";
  [75, 50, 25].forEach(level => {
    const lineY = y(level); ctx.beginPath(); ctx.moveTo(pad.left, lineY); ctx.lineTo(width - pad.right, lineY);
    ctx.strokeStyle = level === 50 ? "rgba(255,191,71,.24)" : "rgba(143,162,189,.14)"; ctx.lineWidth = 1; ctx.stroke();
    ctx.fillStyle = "#7f93af"; ctx.fillText(String(level), pad.left - 7, lineY);
  });
  const points = history.map((point, index) => [x(index), y(Number(point.value))]);
  const gradient = ctx.createLinearGradient(0, pad.top, 0, height - pad.bottom);
  gradient.addColorStop(0, "rgba(79,224,155,.28)"); gradient.addColorStop(.5, "rgba(255,191,71,.13)"); gradient.addColorStop(1, "rgba(255,107,120,.03)");
  ctx.beginPath(); ctx.moveTo(points[0][0], height - pad.bottom); points.forEach(point => ctx.lineTo(point[0], point[1])); ctx.lineTo(points.at(-1)[0], height - pad.bottom); ctx.closePath(); ctx.fillStyle = gradient; ctx.fill();
  ctx.beginPath(); points.forEach((point, index) => index ? ctx.lineTo(point[0], point[1]) : ctx.moveTo(point[0], point[1]));
  ctx.strokeStyle = "#ffbf47"; ctx.lineWidth = 2.2; ctx.lineJoin = "round"; ctx.lineCap = "round"; ctx.stroke();
  const latest = points.at(-1); ctx.beginPath(); ctx.arc(latest[0], latest[1], 3.5, 0, Math.PI * 2); ctx.fillStyle = "#fff1bd"; ctx.fill();
  const labels = [0, Math.floor((history.length - 1) / 2), history.length - 1];
  ctx.fillStyle = "#7f93af"; ctx.textBaseline = "bottom";
  labels.forEach((index, position) => { ctx.textAlign = position === 0 ? "left" : position === 2 ? "right" : "center"; ctx.fillText(history[index].date.slice(5), x(index), height - 3); });
  if (hoverIndex != null && history[hoverIndex]) {
    const point = points[hoverIndex]; ctx.beginPath(); ctx.moveTo(point[0], pad.top); ctx.lineTo(point[0], height - pad.bottom);
    ctx.strokeStyle = "rgba(237,244,255,.3)"; ctx.setLineDash([3, 3]); ctx.stroke(); ctx.setLineDash([]);
    ctx.beginPath(); ctx.arc(point[0], point[1], 4, 0, Math.PI * 2); ctx.fillStyle = "#edf4ff"; ctx.fill();
  }
  sentimentPlot = { history, pad, width };
}

function compact(value) {
  if (value == null) return "—";
  return Intl.NumberFormat("ko-KR", { notation: "compact", maximumFractionDigits: 1 }).format(value);
}

function historyFor(coin) {
  if (coin.history?.length) return coin.history;
  const end = new Date();
  return (coin.sparkline || []).map((price, index, array) => {
    const date = new Date(end); date.setDate(end.getDate() - (array.length - index - 1));
    return { date: date.toISOString().slice(0, 10), open: price, high: price, low: price, price, volume: 0 };
  });
}

function emaValues(values, period) {
  if (!values.length) return [];
  const multiplier = 2 / (period + 1), result = [values[0]];
  for (let i = 1; i < values.length; i += 1) result.push((values[i] - result[i - 1]) * multiplier + result[i - 1]);
  return result;
}

function bollingerValues(values, period = 20, multiplier = 2) {
  const middle = Array(values.length).fill(null), upper = Array(values.length).fill(null), lower = Array(values.length).fill(null);
  for (let index = period - 1; index < values.length; index += 1) {
    const windowValues = values.slice(index - period + 1, index + 1);
    const average = windowValues.reduce((sum, value) => sum + value, 0) / period;
    const deviation = Math.sqrt(windowValues.reduce((sum, value) => sum + (value - average) ** 2, 0) / period);
    middle[index] = average; upper[index] = average + multiplier * deviation; lower[index] = average - multiplier * deviation;
  }
  return { middle, upper, lower };
}

function rsiValues(values, period = 14) {
  const result = Array(values.length).fill(null);
  if (values.length <= period) return result;
  let gain = 0, loss = 0;
  for (let index = 1; index <= period; index += 1) {
    const change = values[index] - values[index - 1];
    gain += Math.max(change, 0); loss += Math.max(-change, 0);
  }
  let averageGain = gain / period, averageLoss = loss / period;
  const value = () => averageLoss === 0 ? 100 : 100 - 100 / (1 + averageGain / averageLoss);
  result[period] = value();
  for (let index = period + 1; index < values.length; index += 1) {
    const change = values[index] - values[index - 1];
    averageGain = (averageGain * (period - 1) + Math.max(change, 0)) / period;
    averageLoss = (averageLoss * (period - 1) + Math.max(-change, 0)) / period;
    result[index] = value();
  }
  return result;
}

function macdValues(values, fastPeriod = 12, slowPeriod = 26, signalPeriod = 9) {
  if (!values.length) return { line: [], signal: [], histogram: [] };
  const fast = emaValues(values, fastPeriod), slow = emaValues(values, slowPeriod);
  const line = values.map((_, index) => fast[index] - slow[index]);
  const signal = emaValues(line, signalPeriod);
  return { line, signal, histogram: line.map((value, index) => value - signal[index]) };
}

function liveTechnicalScore(metrics) {
  let points = 0;
  if (metrics.ema20 != null && metrics.ema50 != null) {
    if (metrics.price > metrics.ema20 && metrics.ema20 > metrics.ema50) points += 8;
    else if (metrics.price < metrics.ema20 && metrics.ema20 < metrics.ema50) points -= 10;
  }
  if (metrics.rsi != null) {
    if (metrics.rsi >= 45 && metrics.rsi <= 65) points += 4;
    else if (metrics.rsi >= 75) points -= 7;
    else if (metrics.rsi < 35) points -= 3;
  }
  points += metrics.macd_histogram == null ? 0 : metrics.macd_histogram > 0 ? 4 : -3;
  if (metrics.return_7d != null && metrics.return_30d != null) {
    if (metrics.return_7d > 0 && metrics.return_7d <= 15 && metrics.return_30d > 3 && metrics.return_30d <= 35) points += 6;
    if (metrics.return_7d > 25 || metrics.return_30d > 60) points -= 8;
  }
  const bounded = Math.max(-18, Math.min(22, points));
  return Math.round((bounded + 18) / 40 * 100);
}

function updateCoinWithLivePrice(coin, ticker) {
  if (!coin || !ticker?.trade_price) return coin;
  const price = Number(ticker.trade_price), today = new Date(Date.now() + 9 * 3600 * 1000).toISOString().slice(0, 10);
  const rows = historyFor(coin).map(row => ({ ...row }));
  if (!rows.length) return coin;
  const last = rows.at(-1);
  if (last.date === today) {
    last.price = price; last.high = Math.max(Number(last.high ?? price), price); last.low = Math.min(Number(last.low ?? price), price);
  } else {
    rows.push({ date: today, open: price, high: price, low: price, price, volume: Number(ticker.acc_trade_price_24h) || 0 });
    if (rows.length > 120) rows.shift();
  }
  const prices = rows.map(row => Number(row.price)), ema20 = emaValues(prices, 20), ema50 = emaValues(prices, 50);
  const rsi14 = rsiValues(prices), macd = macdValues(prices);
  const change = days => prices.length > days && prices.at(-days - 1) ? (price / prices.at(-days - 1) - 1) * 100 : null;
  Object.assign(coin, {
    price, history: rows, sparkline: prices.slice(-30), ema20: ema20.at(-1), ema50: ema50.at(-1),
    rsi: [...rsi14].reverse().find(value => value != null), macd: macd.line.at(-1), macd_signal: macd.signal.at(-1),
    macd_histogram: macd.histogram.at(-1), return_1d: Number.isFinite(Number(ticker.signed_change_rate)) ? Number(ticker.signed_change_rate) * 100 : change(1), return_7d: change(7), return_30d: change(30),
    trade_value_24h: Number(ticker.acc_trade_price_24h) || coin.trade_value_24h,
  });
  coin.live_technical_score = liveTechnicalScore(coin);
  return coin;
}

function renderLiveRankings() {
  const ranked = [...altRankings].map(coin => {
    if (coin.live_technical_score == null) coin.live_technical_score = liveTechnicalScore(coin);
    return coin;
  }).sort((a, b) => (b.live_technical_score - a.live_technical_score) || ((b.trade_value_24h || 0) - (a.trade_value_24h || 0)));
  ranked.forEach((coin, index) => { coin.live_rank = index + 1; });
  $("#liveRankingGrid").innerHTML = ranked.slice(0, 10).map(coin => `
    <button type="button" class="live-rank-card" data-live-symbol="${escapeHTML(coin.symbol)}" aria-label="${escapeHTML(coin.name)} 상세차트 열기">
      <span class="live-rank-number">#${coin.live_rank}</span><span class="live-rank-name"><strong>${escapeHTML(coin.name)}</strong><small>${escapeHTML(coin.symbol)} · ₩${fmt(coin.price, 4)} <i class="price-change ${Number(coin.return_1d) >= 0 ? "up" : "down"}">${pct(coin.return_1d)}</i></small></span>
      <span class="live-rank-metrics"><small>RSI ${fmt(coin.rsi, 1)}</small><small>MACD ${fmt(coin.macd_histogram, 4)}</small></span><strong class="live-rank-score">${coin.live_technical_score}<small>/100</small></strong>
    </button>`).join("");
  $("#liveRankingGrid").querySelectorAll("[data-live-symbol]").forEach(button => button.addEventListener("click", () => {
    const coin = altRankings.find(item => item.symbol === button.dataset.liveSymbol); if (coin) openDetailChart(coin);
  }));
}

function renderRecommendationCards() {
  if (!currentReport) return;
  const list = $("#recommendations"); list.innerHTML = "";
  const count = currentReport.recommendations.length || 5;
  const eligible = altRankings.filter(coin => coin.recommendation_eligible);
  const pool = eligible.length ? eligible : altRankings;
  const ranked = pool.map(coin => recommendationView(coin, activeRecommendationPeriod))
    .sort((a, b) => (b.score - a.score) || ((b.trade_value_24h || 0) - (a.trade_value_24h || 0)))
    .slice(0, count);
  ranked.forEach((coin, index) => list.appendChild(renderCoin(coin, index)));
  const meta = recommendationPeriodMeta[activeRecommendationPeriod];
  $("#recommendPeriodNote").innerHTML = `<strong id="screenedCount">${currentReport.screened}</strong>${meta.note}`;
}

function setLiveStatus(label, state = "connecting") {
  $("#liveStatus").textContent = label;
  $("#liveDot").className = `live-dot ${state}`;
}

function applyLiveMarket() {
  if (!currentReport || !liveTickerBuffer.size) return;
  altRankings.forEach(coin => updateCoinWithLivePrice(coin, liveTickerBuffer.get(coin.market || `KRW-${coin.symbol}`)));
  const bitcoin = currentReport.market.bitcoin;
  updateCoinWithLivePrice(bitcoin, liveTickerBuffer.get("KRW-BTC"));
  $("#btcPrice").textContent = `₩${fmt(bitcoin.price, 0)}`; $("#btcRsi").textContent = fmt(bitcoin.rsi); $("#btcReturn").textContent = pct(bitcoin.return_30d);
  drawLine($("#btcChart"), bitcoin.sparkline, "#4d8dff");
  renderLiveRankings(); renderRecommendationCards();
  const search = $("#altSearchInput").value.trim(); if (search && !$("#altSearchResult .search-empty")) searchAltcoin(search);
  if (detailCoin) { const liveCoin = detailCoin.symbol === "BTC" ? bitcoin : altRankings.find(item => item.symbol === detailCoin.symbol); if (liveCoin) detailCoin = liveCoin; if ($("#chartDialog").open) { $("#chartPrice").innerHTML = `현재 ₩${fmt(detailCoin.price, 4)} · ${dailyChangeMarkup(detailCoin.return_1d)}`; scheduleDetailedChart(); } }
  const updated = new Date().toLocaleTimeString("ko-KR", { timeZone: "Asia/Seoul", hour: "2-digit", minute: "2-digit", second: "2-digit" });
  $("#liveUpdatedAt").textContent = `${updated} 반영`; setLiveStatus("1분 기술순위 정상", "connected");
}

function scheduleLiveApply() {
  if (liveApplyTimer) clearTimeout(liveApplyTimer);
  const delay = 60000 - Date.now() % 60000;
  liveApplyTimer = setTimeout(() => { applyLiveMarket(); scheduleLiveApply(); }, delay);
}

function startLiveMarket(codes) {
  if (!("WebSocket" in window) || !codes.length) { setLiveStatus("실시간 기능 미지원", "error"); return; }
  const codeKey = [...codes].sort().join(",");
  if (liveSocket && liveCodeKey === codeKey && liveSocket.readyState <= WebSocket.OPEN) return;
  if (liveSocket) { liveSocket.intentionalClose = true; liveSocket.close(); }
  liveCodeKey = codeKey;
  clearTimeout(liveReconnectTimer); setLiveStatus("업비트 연결 중", "connecting");
  const socket = new WebSocket("wss://api.upbit.com/websocket/v1"); liveSocket = socket;
  socket.binaryType = "arraybuffer";
  socket.addEventListener("open", () => {
    socket.send(JSON.stringify([{ ticket: `coin-recomand-${Date.now()}` }, { type: "ticker", codes, isOnlyRealtime: true }, { format: "DEFAULT" }]));
    setLiveStatus("시세 수신 중", "connected"); scheduleLiveApply();
  });
  socket.addEventListener("message", event => {
    try {
      const text = typeof event.data === "string" ? event.data : new TextDecoder().decode(event.data);
      const ticker = JSON.parse(text); if (ticker.code) liveTickerBuffer.set(ticker.code, ticker);
    } catch { setLiveStatus("시세 해석 오류", "error"); }
  });
  socket.addEventListener("error", () => setLiveStatus("실시간 연결 오류", "error"));
  socket.addEventListener("close", () => { if (socket.intentionalClose) return; setLiveStatus("재연결 대기 중", "connecting"); liveSocket = null; liveReconnectTimer = setTimeout(() => startLiveMarket(codes), 5000); });
  setTimeout(applyLiveMarket, 3000);
}

function drawDetailedChart(crossIndex = null) {
  if (!detailCoin) return;
  const all = detailHistory;
  const { start, end } = detailZoom ?? window.ChartData.visibleRange(all, detailDays);
  const rows = all.slice(start, end);
  if (!rows.length) return;
  const prices = rows.map(row => Number(row.price));
  const opens = rows.map(row => Number(row.open ?? row.price));
  const highs = rows.map(row => Number(row.high ?? row.price));
  const lows = rows.map(row => Number(row.low ?? row.price));
  const volumes = rows.map(row => Number(row.volume) || 0);
  const allPrices = all.map(row => Number(row.price));
  const ema20 = emaValues(allPrices, 20).slice(start, end);
  const ema50 = emaValues(allPrices, 50).slice(start, end);
  const bands = bollingerValues(allPrices);
  const bandUpper = bands.upper.slice(start, end), bandMiddle = bands.middle.slice(start, end), bandLower = bands.lower.slice(start, end);
  const rsi14 = rsiValues(allPrices).slice(start, end);
  const macd = macdValues(allPrices);
  const macdLine = macd.line.slice(start, end), macdSignal = macd.signal.slice(start, end), macdHistogram = macd.histogram.slice(start, end);
  const canvas = $("#detailChart"), ratio = window.devicePixelRatio || 1;
  const bounds = canvas.getBoundingClientRect();
  const width = Math.max(280, Math.floor(bounds.width)), height = Math.max(280, Math.floor(bounds.height));
  const pixelWidth = Math.round(width * ratio), pixelHeight = Math.round(height * ratio);
  if (canvas.width !== pixelWidth || canvas.height !== pixelHeight) { canvas.width = pixelWidth; canvas.height = pixelHeight; }
  const ctx = canvas.getContext("2d"); ctx.setTransform(ratio, 0, 0, ratio, 0, 0); ctx.clearRect(0, 0, width, height);
  const pad = { left: width < 560 ? 49 : 68, right: 18, top: 21, bottom: 22 };
  const priceBottom = height * .47, volumeTop = priceBottom + 8, volumeBottom = height * .57;
  const dateY = volumeBottom + 4, macdTop = height * .635, macdBottom = height * .77;
  const rsiTop = height * .82, rsiBottom = height - pad.bottom;
  const plotWidth = width - pad.left - pad.right;
  const bandRange = [...bandUpper, ...bandLower].filter(value => value != null && Number.isFinite(value));
  const low = Math.min(...lows, ...bandRange), high = Math.max(...highs, ...bandRange), margin = (high - low || high * .02 || 1) * .09;
  const min = low - margin, max = high + margin, spread = max - min || 1;
  const candleSpace = plotWidth / Math.max(1, rows.length), candleWidth = Math.max(1.5, Math.min(26, candleSpace * .62));
  const x = index => pad.left + (index + .5) * candleSpace;
  const y = value => pad.top + (max - value) / spread * (priceBottom - pad.top);

  ctx.font = `${width < 560 ? 10 : 11}px system-ui`; ctx.textAlign = "right"; ctx.textBaseline = "middle";
  for (let i = 0; i <= 4; i += 1) {
    const gridY = pad.top + i * (priceBottom - pad.top) / 4, value = max - i * spread / 4;
    ctx.beginPath(); ctx.moveTo(pad.left, gridY); ctx.lineTo(width - pad.right, gridY); ctx.strokeStyle = "rgba(143,162,189,.13)"; ctx.lineWidth = 1; ctx.stroke();
    ctx.fillStyle = "#7f93af"; ctx.fillText(compact(value), pad.left - 8, gridY);
  }

  const bandIndexes = bandUpper.map((value, index) => value != null && bandLower[index] != null ? index : null).filter(index => index != null);
  if (bandIndexes.length > 1) {
    ctx.beginPath();
    bandIndexes.forEach((index, position) => position ? ctx.lineTo(x(index), y(bandUpper[index])) : ctx.moveTo(x(index), y(bandUpper[index])));
    [...bandIndexes].reverse().forEach(index => ctx.lineTo(x(index), y(bandLower[index])));
    ctx.closePath(); ctx.fillStyle = "rgba(169,139,255,.10)"; ctx.fill();
  }

  const plot = (values, color, lineWidth, mapY = y) => {
    ctx.beginPath(); let started = false;
    values.forEach((value, index) => {
      if (value == null || !Number.isFinite(value)) { started = false; return; }
      if (started) ctx.lineTo(x(index), mapY(value)); else { ctx.moveTo(x(index), mapY(value)); started = true; }
    });
    ctx.strokeStyle = color; ctx.lineWidth = lineWidth; ctx.lineJoin = "round"; ctx.lineCap = "round"; ctx.stroke();
  };
  plot(bandUpper, "rgba(169,139,255,.76)", 1.1); plot(bandLower, "rgba(169,139,255,.76)", 1.1); plot(bandMiddle, "rgba(169,139,255,.38)", 1);
  plot(ema50, "#ffbf47", 1.15); plot(ema20, "#31d8c5", 1.25);

  rows.forEach((row, index) => {
    const rising = prices[index] >= opens[index], color = rising ? "#ff6b78" : "#4d8dff";
    const center = x(index), openY = y(opens[index]), closeY = y(prices[index]);
    ctx.beginPath(); ctx.moveTo(center, y(highs[index])); ctx.lineTo(center, y(lows[index])); ctx.strokeStyle = color; ctx.lineWidth = 1; ctx.stroke();
    const bodyTop = Math.min(openY, closeY), bodyHeight = Math.max(1.5, Math.abs(closeY - openY));
    ctx.fillStyle = color; ctx.fillRect(center - candleWidth / 2, bodyTop, candleWidth, bodyHeight);
  });

  const maxVolume = Math.max(...volumes, 1), barWidth = Math.max(1, candleWidth * .82);
  volumes.forEach((volume, index) => {
    const barHeight = volume / maxVolume * (volumeBottom - volumeTop);
    ctx.fillStyle = prices[index] >= opens[index] ? "rgba(255,107,120,.24)" : "rgba(77,141,255,.25)";
    ctx.fillRect(x(index) - barWidth / 2, volumeBottom - barHeight, barWidth, barHeight);
  });

  const labels = [0, Math.floor((rows.length - 1) / 2), rows.length - 1];
  ctx.fillStyle = "#7f93af"; ctx.textBaseline = "top";
  labels.forEach((index, position) => { ctx.textAlign = position === 0 ? "left" : position === 2 ? "right" : "center"; ctx.fillText(rows[index]?.date || "", x(index), dateY); });

  const macdExtent = Math.max(...macdLine.map(Math.abs), ...macdSignal.map(Math.abs), ...macdHistogram.map(Math.abs), 1e-9);
  const macdY = value => macdTop + (macdExtent - value) / (macdExtent * 2) * (macdBottom - macdTop);
  const macdZeroY = macdY(0), macdBarWidth = Math.max(1, candleWidth * .78);
  ctx.beginPath(); ctx.moveTo(pad.left, macdZeroY); ctx.lineTo(width - pad.right, macdZeroY);
  ctx.strokeStyle = "rgba(143,162,189,.2)"; ctx.lineWidth = 1; ctx.stroke();
  macdHistogram.forEach((value, index) => {
    const valueY = macdY(value);
    ctx.fillStyle = value >= 0 ? "rgba(49,216,197,.48)" : "rgba(255,107,120,.45)";
    ctx.fillRect(x(index) - macdBarWidth / 2, Math.min(macdZeroY, valueY), macdBarWidth, Math.max(1, Math.abs(valueY - macdZeroY)));
  });
  ctx.textAlign = "right"; ctx.textBaseline = "middle"; ctx.fillStyle = "#7f93af";
  [-macdExtent, 0, macdExtent].forEach(value => ctx.fillText(window.ChartData.axisNumber(value), pad.left - 8, macdY(value)));
  plot(macdLine, "#4d8dff", 1.55, macdY); plot(macdSignal, "#ffbf47", 1.35, macdY);
  ctx.fillStyle = "#a8b8ce"; ctx.textAlign = "left"; ctx.textBaseline = "top"; ctx.fillText("MACD(12,26,9)", pad.left + 5, macdTop + 3);

  const rsiY = value => rsiTop + (100 - value) / 100 * (rsiBottom - rsiTop);
  ctx.fillStyle = "rgba(255,107,120,.035)"; ctx.fillRect(pad.left, rsiTop, plotWidth, rsiY(70) - rsiTop);
  ctx.fillStyle = "rgba(77,141,255,.035)"; ctx.fillRect(pad.left, rsiY(30), plotWidth, rsiBottom - rsiY(30));
  [100, 70, 50, 30, 0].forEach(level => {
    const lineY = rsiY(level); ctx.beginPath(); ctx.moveTo(pad.left, lineY); ctx.lineTo(width - pad.right, lineY);
    ctx.strokeStyle = level === 50 ? "rgba(143,162,189,.12)" : "rgba(212,129,255,.22)"; ctx.lineWidth = 1; ctx.stroke();
    ctx.fillStyle = "#7f93af"; ctx.textAlign = "right"; ctx.textBaseline = "middle"; ctx.fillText(String(level), pad.left - 8, lineY);
  });
  ctx.beginPath(); let rsiStarted = false;
  rsi14.forEach((value, index) => {
    if (value == null || !Number.isFinite(value)) { rsiStarted = false; return; }
    if (rsiStarted) ctx.lineTo(x(index), rsiY(value)); else { ctx.moveTo(x(index), rsiY(value)); rsiStarted = true; }
  });
  ctx.strokeStyle = "#d481ff"; ctx.lineWidth = 1.7; ctx.lineJoin = "round"; ctx.stroke();
  ctx.fillStyle = "#a8b8ce"; ctx.textAlign = "left"; ctx.textBaseline = "top"; ctx.fillText("RSI(14)", pad.left + 5, rsiTop + 4);

  if (crossIndex != null && rows[crossIndex]) {
    const pointX = x(crossIndex), pointY = y(prices[crossIndex]);
    ctx.beginPath(); ctx.moveTo(pointX, pad.top); ctx.lineTo(pointX, rsiBottom); ctx.strokeStyle = "rgba(237,244,255,.32)"; ctx.setLineDash([4,4]); ctx.stroke(); ctx.setLineDash([]);
    ctx.beginPath(); ctx.arc(pointX, pointY, 4, 0, Math.PI * 2); ctx.fillStyle = "#edf4ff"; ctx.fill();
  }
  detailPlot = { rows, rsi14, macdLine, macdSignal, macdHistogram, x, pad, width };
  const change = prices[0] ? (prices.at(-1) / prices[0] - 1) * 100 : null;
  const latestRsi = [...rsi14].reverse().find(value => value != null);
  $("#detailStats").innerHTML = metric("기간 수익률", pct(change)) + metric("기간 최고가", `₩${fmt(Math.max(...highs), 4)}`) + metric("기간 최저가", `₩${fmt(Math.min(...lows), 4)}`) + metric("EMA20", `₩${fmt(ema20.at(-1), 4)}`) + metric("EMA50", `₩${fmt(ema50.at(-1), 4)}`) + metric("RSI(14)", fmt(latestRsi, 1)) + metric("MACD", fmt(macdLine.at(-1), 4)) + metric("시그널", fmt(macdSignal.at(-1), 4)) + metric("히스토그램", fmt(macdHistogram.at(-1), 4));
}

function scheduleDetailedChart(crossIndex = null) {
  detailHoverIndex = crossIndex;
  if (detailFrame != null) return;
  detailFrame = requestAnimationFrame(() => {
    detailFrame = null;
    drawDetailedChart(detailHoverIndex);
  });
}

function openDetailChart(coin) {
  detailCoin = coin; detailDays = 30;
  $("#chartSymbol").textContent = `${coin.symbol || "BTC"} / KRW · DAILY`;
  $("#chartTitle").textContent = `${coin.name || "비트코인"} 상세차트`;
  $("#chartPrice").innerHTML = `현재 ₩${fmt(coin.price, 4)} · ${dailyChangeMarkup(coin.return_1d)}`;
  const dialog = $("#chartDialog"); dialog.showModal();
  const alert = $("#coinChartAlert");
  if (alert) alert.onclick = () => window.MarketAlerts?.setContext("coin", coin.market || coin.symbol || "BTC");
  selectCoinInterval("1d");
}

async function selectCoinInterval(interval) {
  detailNavigation.cancelDrag();
  const request = ++detailRequest, coin = detailCoin; detailInterval = interval; detailHistory = []; detailPlot = null; detailZoom = null;
  $("#periodTabs").querySelectorAll("button").forEach(button => button.classList.toggle("active", button.dataset.days === String(detailDays)));
  $("#chartTooltip").hidden = true; $("#detailChart").hidden = true; $("#detailStats").innerHTML = "";
  $("#chartDataStatus").textContent = `${window.ChartData.labels[interval]} 불러오는 중…`;
  $("#candleTabs").querySelectorAll("button").forEach(button => button.classList.toggle("active", button.dataset.interval === interval));
  $("#chartSymbol").textContent = `${coin.symbol || "BTC"} / KRW · ${window.ChartData.labels[interval]}`;
  try {
    const data = await window.ChartData.loadCoin(coin, interval); if (request !== detailRequest) return;
    detailHistory = data.rows; $("#detailChart").hidden = false;
    $("#chartDataStatus").textContent = `${data.source} · ${data.rows.length}개 ${window.ChartData.labels[interval]} · 진행 중인 봉은 미확정`;
    scheduleDetailedChart();
  } catch (error) {
    if (request !== detailRequest) return;
    if (interval === "1d" && coin.history?.length) {
      detailHistory = coin.history.map(row=>({...row,timestamp:Date.parse(row.date)})); $("#detailChart").hidden = false;
      $("#chartDataStatus").textContent = `저장된 분석 일봉 · 최신 조회 실패: ${error.message}`; scheduleDetailedChart();
    } else $("#chartDataStatus").textContent = error.message;
  }
}
$("#candleTabs").addEventListener("click", event => { const button = event.target.closest("button"); if (button) selectCoinInterval(button.dataset.interval); });

function metric(label, value) { return `<div><span>${label}</span><strong>${value}</strong></div>`; }

function renderMethodology(methodology) {
  if (!methodology?.groups) {
    const legacy = methodology ? Object.values(methodology) : [];
    $("#methodologyIntro").textContent = legacy.join(" · ");
    return;
  }
  $("#methodologyIntro").textContent = methodology.intro;
  $("#methodologyGroups").innerHTML = methodology.groups.map(group => `
    <article class="rule-group">
      <div class="rule-group-head"><h3>${group.title}</h3><strong>${group.range}</strong></div>
      <ul>${group.items.map(item => `<li>${item}</li>`).join("")}</ul>
    </article>`).join("");
  $("#methodologyDecisions").innerHTML = methodology.decisions.map(item => `<li>${item}</li>`).join("");
  $("#methodologyExecution").textContent = methodology.execution;
}

function renderCoin(coin, index) {
  const node = $("#coinTemplate").content.cloneNode(true);
  const card = $(".coin-card", node); card.setAttribute("aria-label", `${coin.name} 상세차트 열기`);
  card.addEventListener("click", () => openDetailChart(coin));
  card.addEventListener("keydown", event => { if (event.key === "Enter" || event.key === " ") { event.preventDefault(); openDetailChart(coin); } });
  $(".rank", node).textContent = `#${index + 1}`; $("h3", node).textContent = coin.name; $(".ticker", node).innerHTML = `${escapeHTML(coin.symbol)} · ₩${fmt(coin.price, 4)} <span class="price-change ${Number(coin.return_1d) >= 0 ? "up" : "down"}">${pct(coin.return_1d)}</span>`;
  const decision = $(".decision", node); decision.textContent = coin.decision; decision.classList.add(coin.decision === "분할매수 후보" ? "buy" : coin.decision === "보류" ? "hold" : "watch");
  $(".coin-score strong", node).textContent = coin.score; $(".score-bar i", node).style.width = `${coin.score}%`;
  const communityText = coin.community_sources ? `${coin.community_total || 0}회 · ${coin.community_sources}곳` : coin.trending_rank ? `인기 ${coin.trending_rank}위` : "미수집";
  const developmentText = coin.development?.status || "미수집";
  const unlockText = coin.tokenomics?.next_unlock?.date || (coin.tokenomics?.unlock_data_available ? "예정 없음" : "미수집");
  $(".coin-metrics", node).innerHTML = metric("RSI", fmt(coin.rsi)) + metric("7일", pct(coin.return_7d)) + metric("30일", pct(coin.return_30d)) + metric("거래량 비율", coin.volume_ratio == null ? "—" : `${fmt(coin.volume_ratio,2)}×`) + metric("변동성", pct(coin.volatility)) + metric("커뮤니티", communityText) + metric("개발 진척", developmentText) + metric("다음 언락", unlockText);
  $(".reasons", node).innerHTML = (coin.reasons?.length ? coin.reasons : ["정량 점수 상위 종목입니다."]).map(x => `<li>${escapeHTML(x)}</li>`).join("");
  const risks = coin.risks?.length ? coin.risks : ["뚜렷한 정량 위험 신호 없음 — 시장 변동성은 별도 관리 필요"];
  $(".risks", node).innerHTML = risks.map(x => `<li>${escapeHTML(x)}</li>`).join("");
  const canvas = $("canvas", node); requestAnimationFrame(() => drawLine(canvas, coin.sparkline, coin.return_30d >= 0 ? "#31d8c5" : "#ff6b78"));
  return node;
}

function renderAltSearchResult(coin) {
  const result = $("#altSearchResult");
  const decisionClass = coin.decision === "분할매수 후보" ? "buy" : coin.decision === "보류" ? "hold" : "watch";
  const mentions = coin.community_mentions || {};
  const community = coin.community_sources
    ? `최근 24시간 ${coin.community_total || 0}회 · Reddit ${mentions.reddit ?? "미수집"} / 디시 ${mentions.dcinside ?? "미수집"} / 코인판 ${mentions.coinpan ?? "미수집"} / 땡글 ${mentions.ddengle ?? "미수집"}`
    : "커뮤니티 데이터 미수집";
  const development = coin.development || {};
  const tokenomics = coin.tokenomics || {};
  const detailed = coin.analysis_scope === "정밀분석";
  const unlock = tokenomics.next_unlock;
  const unlockText = unlock
    ? `${unlock.date || "일정 확인 필요"}${unlock.days_until != null ? ` · ${unlock.days_until}일 후` : ""}${unlock.percent_circulating != null ? ` · 유통량의 ${fmt(unlock.percent_circulating, 2)}%` : " · 수량 미확인"}`
    : tokenomics.unlock_data_available ? "60일 이내 예정 없음" : "미수집";
  const reasons = coin.reasons?.length ? coin.reasons : ["현재 가산 근거가 확인되지 않았습니다."];
  const risks = coin.risks?.length ? coin.risks : ["뚜렷한 정량 위험 신호 없음 — 시장 변동성은 별도 관리 필요"];
  result.innerHTML = `
    <article class="search-result-card">
      <div class="search-result-top">
        <div><span class="search-rank">종합 #${escapeHTML(coin.rank)}${coin.live_rank ? ` · 실시간 기술 #${escapeHTML(coin.live_rank)}` : ""}</span><h3>${escapeHTML(coin.name)} <small>${escapeHTML(coin.symbol)}</small></h3><p>${escapeHTML(coin.english_name || "")} · 현재가 ₩${fmt(coin.price, 4)} <span class="price-change ${Number(coin.return_1d) >= 0 ? "up" : "down"}">${pct(coin.return_1d)}</span></p></div>
        <div class="search-score"><span class="decision ${decisionClass}">${escapeHTML(coin.decision)}</span><strong>${escapeHTML(coin.score)}</strong><small>/ 100점</small></div>
      </div>
      <div class="search-score-track"><i style="width:${Math.max(0, Math.min(100, Number(coin.score) || 0))}%"></i></div>
      <div class="search-metrics">
        ${metric("RSI(14)", fmt(coin.rsi))}${metric("MACD 히스토그램", fmt(coin.macd_histogram, 4))}${metric("EMA 추세", coin.ema20 != null && coin.ema50 != null ? (coin.ema20 > coin.ema50 ? "정배열" : "역배열") : "—")}${metric("7일 수익률", pct(coin.return_7d))}${metric("30일 수익률", pct(coin.return_30d))}${metric("거래량 비율", coin.volume_ratio == null ? "—" : `${fmt(coin.volume_ratio, 2)}×`)}${metric("변동성", pct(coin.volatility))}${metric("커뮤니티 노출", escapeHTML(community))}
      </div>
      <button type="button" class="search-chart-button" data-search-chart>캔들 차트·전체 지표 보기 <span aria-hidden="true">↗</span></button>
      <div class="search-context">
        <section><h4>점수 상승 근거</h4><ul>${reasons.map(item => `<li>${escapeHTML(item)}</li>`).join("")}</ul></section>
        <section class="search-risks"><h4>감점·확인할 위험</h4><ul>${risks.map(item => `<li>${escapeHTML(item)}</li>`).join("")}</ul></section>
      </div>
      <div class="search-updates">
        <div><span>개발 진척</span><strong>${escapeHTML(development.status || (detailed ? "미수집" : "정밀분석 대상 외"))}</strong><small>${development.commits_30d != null ? `최근 30일 ${escapeHTML(development.commits_30d)}개 커밋` : detailed ? "공개 활동 기준" : "현재 상위 25개 종목만 조회"}</small></div>
        <div><span>최근 릴리스</span><strong>${escapeHTML(development.latest_release_name || "확인된 릴리스 없음")}</strong><small>${development.latest_release_days != null ? `${escapeHTML(development.latest_release_days)}일 전` : "GitHub 공개 저장소 기준"}</small></div>
        <div><span>토큰 언락</span><strong>${escapeHTML(unlockText)}</strong><small>${tokenomics.circulating_ratio != null ? `현재 유통 비율 ${fmt(tokenomics.circulating_ratio)}%` : "유통량 미수집"}</small></div>
        <div><span>프로젝트 공지</span><strong>${escapeHTML(tokenomics.project_notice || "확인된 주요 공지 없음")}</strong><small>CoinGecko 공개 공지 기준</small></div>
      </div>
      <p class="search-note">순위는 유동성·거래이력 기준을 통과한 ${escapeHTML(altRankings.length)}개 종목 안에서 산정됩니다. 개발·언락 정밀자료는 기술 점수 상위 25개를 우선 조회하며, 데이터 생성 시각 이후의 뉴스나 공지는 반영되지 않을 수 있습니다.</p>
    </article>`;
  result.querySelector("[data-search-chart]").addEventListener("click", () => openDetailChart(coin));
}

function searchAltcoin(query) {
  const normalized = query.trim().toLocaleLowerCase("ko-KR");
  if (!normalized) {
    $("#altSearchResult").innerHTML = `<p class="search-empty">검색할 코인 이름이나 심볼을 입력해 주세요.</p>`;
    return;
  }
  const exact = altRankings.find(coin => [coin.symbol, coin.name, coin.english_name].some(value => String(value || "").toLocaleLowerCase("ko-KR") === normalized));
  const partial = altRankings.find(coin => [coin.symbol, coin.name, coin.english_name].some(value => String(value || "").toLocaleLowerCase("ko-KR").includes(normalized)));
  const coin = exact || partial;
  if (coin) renderAltSearchResult(coin);
  else $("#altSearchResult").innerHTML = `<p class="search-empty"><strong>${escapeHTML(query)}</strong>은 현재 유동성·거래이력 기준을 통과한 ${escapeHTML(altRankings.length)}개 분석 종목에서 찾지 못했습니다.</p>`;
}

function render(report) {
  currentReport = report;
  majorEvents = report.major_events || [];
  renderMajorEvents();
  const { market } = report, btc = market.bitcoin;
  $("#generatedAt").textContent = report.generated_at_kst;
  $("#qualityDot").style.background = report.data_quality.status === "정상" ? "var(--green)" : "var(--amber)";
  $("#marketTitle").textContent = `${market.regime} 국면`; $("#marketSummary").textContent = market.regime === "상승" ? "추세가 우호적입니다. 후보별 과열 여부를 확인하세요." : market.regime === "하락" ? "신규 매수보다 현금 비중과 손실 제한을 우선합니다." : "방향 확인 전 강한 종목만 선별적으로 관찰합니다.";
  $("#marketScore").textContent = market.score; $("#scoreRing").style.background = `conic-gradient(${market.regime === "하락" ? "var(--red)" : market.regime === "상승" ? "var(--green)" : "var(--blue)"} ${market.score * 3.6}deg, var(--line) 0)`;
  $("#marketReasons").innerHTML = market.reasons.map(x => `<p>${x}</p>`).join("");
  btc.symbol = "BTC"; btc.name = "비트코인"; btc.market = "KRW-BTC";
  $("#btcPrice").textContent = `₩${fmt(btc.price,0)}`; $("#mvrv").textContent = fmt(btc.mvrv_z,2); $("#mvrvLabel").textContent = btc.mvrv_source ? `MVRV Z · ${btc.mvrv_source}` : "MVRV Z"; $("#btcRsi").textContent = fmt(btc.rsi); $("#btcReturn").textContent = pct(btc.return_30d); $("#btcVolume").textContent = btc.volume_ratio == null ? "—" : `${fmt(btc.volume_ratio,2)}×`; drawLine($("#btcChart"), btc.sparkline, "#4d8dff");
  const btcCard = $("#btcDetailCard"); btcCard.onclick = () => openDetailChart(btc); btcCard.onkeydown = event => { if (event.key === "Enter" || event.key === " ") { event.preventDefault(); openDetailChart(btc); } };
  altRankings = report.alt_rankings?.length ? report.alt_rankings : report.recommendations.map((coin, index) => ({ ...coin, rank: index + 1 }));
  renderRecommendationCards(); renderLiveRankings();
  $("#altSearchOptions").innerHTML = altRankings.map(coin => `<option value="${escapeHTML(coin.symbol)}">${escapeHTML(coin.name)} · ${escapeHTML(coin.english_name || "")}</option>`).join("");
  const fear = market.fear_greed; $("#fearValue").textContent = fear.value ?? "—"; $("#fearClass").textContent = fear.classification; $("#fearGauge").style.left = `${fear.value ?? 50}%`;
  sentimentHistory = fear.history || [];
  if (sentimentHistory.length) {
    const change = Number(sentimentHistory.at(-1).value) - Number(sentimentHistory[0].value);
    $("#fearChange").textContent = `30일 ${change > 0 ? "+" : ""}${change}p`;
    requestAnimationFrame(() => drawSentimentChart(sentimentHistory));
  } else {
    $("#fearChange").textContent = "이력 미수집";
  }
  renderMethodology(report.methodology);
  const warnings = report.data_quality.warnings || [], notices = report.data_quality.notices || [];
  $("#qualityText").textContent = warnings.length ? "일부 보조자료 미수집" : "데이터 정상";
  $("#qualityNoteTitle").textContent = warnings.length ? "일부 보조자료를 가져오지 못했습니다" : "핵심 데이터가 정상 수집됐습니다";
  $("#qualityNoteSummary").textContent = warnings.length
    ? "가격·거래량·BTC 지표 전체의 오류를 뜻하지 않습니다. 아래 보조자료가 빠진 종목은 확인 가능한 데이터만으로 평가했습니다."
    : "가격·거래량·시장지표를 포함한 핵심 자료가 정상적으로 반영됐습니다.";
  $("#qualityNoteWarnings").innerHTML = warnings.length ? `<h3>미수집 항목</h3><ul>${warnings.map(item => `<li>${escapeHTML(item)}</li>`).join("")}</ul>` : "";
  $("#qualityNoteNotices").innerHTML = notices.length ? `<h3>분석 제외·참고</h3><ul>${notices.map(item => `<li>${escapeHTML(item)}</li>`).join("")}</ul>` : "";
  renderCoinDataHealth(warnings, notices, report.sources || []);
  $("#disclaimer").textContent = report.disclaimer;
  startLiveMarket(["KRW-BTC", ...altRankings.map(coin => coin.market || `KRW-${coin.symbol}`)]);
}

function renderCoinDataHealth(warnings, notices, sources) {
  const summary = $("#coinDataHealthSummary"), details = $("#coinDataHealthDetails");
  const openGroup = details.querySelector("details[open]")?.dataset.group;
  summary.textContent = warnings.length
    ? `일부 보조자료 미수집 · 수집 경고 ${warnings.length}건`
    : "핵심 데이터 정상 수집";
  summary.classList.toggle("has-warnings", warnings.length > 0);

  const warningGroups = [
    { id: "market", title: "시세·시장 지표", match: /^(?:MVRV|공포·탐욕|DefiLlama|CoinGecko)|^KRW-/ },
    { id: "project", title: "프로젝트·개발·언락·커뮤니티", match: /프로젝트|토크노믹스|언락|개발 진척|GitHub 저장소|언급 수/ },
    { id: "events", title: "뉴스·시장 이벤트", match: /주요 코인 이슈|규제기관|CoinMarketCal|주요 시장 이벤트/ },
    { id: "other", title: "기타 수집 경고" },
  ];
  const grouped = new Map(warningGroups.map(group => [group.id, []]));
  for (const warning of warnings) {
    const id = warningGroups.find(group => group.match?.test(warning))?.id || "other";
    grouped.get(id).push(warning);
  }

  const expandable = (id, title, count, unit, content) => count ? `
    <details name="coin-data-health" data-group="${id}" ${openGroup === id ? "open" : ""}>
      <summary><span>${title}</span><span class="coin-data-health-count">${count}${unit}</span></summary>
      ${content}
    </details>` : "";
  const items = rows => `<ul>${rows.map(item => `<li>${escapeHTML(item)}</li>`).join("")}</ul>`;
  const links = sources.filter(source => /^https?:\/\//i.test(source.url || "")).map(source =>
    `<a href="${escapeHTML(source.url)}" target="_blank" rel="noopener noreferrer">${escapeHTML(source.name)}</a>`);
  details.innerHTML = warningGroups.map(group => {
    const rows = grouped.get(group.id);
    return expandable(group.id, group.title, rows.length, "건", items(rows));
  }).join("") + expandable("notices", "분석 제외·참고", notices.length, "건", items(notices))
    + expandable("sources", "데이터 출처", links.length, "곳", `<div class="source-links">${links.join("")}</div>`);
}

$("#altSearchForm").addEventListener("submit", event => { event.preventDefault(); searchAltcoin($("#altSearchInput").value); });
$("#majorEventFilters").addEventListener("click", event => {
  const button = event.target.closest("button[data-event-filter]");
  if (!button || button.dataset.eventFilter === activeMajorEventFilter) return;
  activeMajorEventFilter = button.dataset.eventFilter;
  $("#majorEventFilters").querySelectorAll("button").forEach(item => {
    const selected = item === button;
    item.classList.toggle("active", selected);
    item.setAttribute("aria-selected", String(selected));
  });
  renderMajorEvents();
});
$("#recommendPeriodTabs").addEventListener("click", event => {
  const button = event.target.closest("button[data-period]");
  if (!button || button.dataset.period === activeRecommendationPeriod) return;
  activeRecommendationPeriod = button.dataset.period;
  $("#recommendPeriodTabs").querySelectorAll("button").forEach(item => {
    const selected = item === button; item.classList.toggle("active", selected); item.setAttribute("aria-selected", String(selected));
  });
  renderRecommendationCards();
});
$("#dataQualityButton").addEventListener("click", event => { event.stopPropagation(); toggleQualityNote(); });
$("#dataQualityNote").addEventListener("click", event => event.stopPropagation());
document.addEventListener("click", () => toggleQualityNote(false));
document.addEventListener("keydown", event => { if (event.key === "Escape") toggleQualityNote(false); });

$("#chartClose").addEventListener("click", () => $("#chartDialog").close());
$("#chartDialog").addEventListener("click", event => { if (event.target === event.currentTarget) event.currentTarget.close(); });
$("#periodTabs").addEventListener("click", event => {
  const button = event.target.closest("button"); if (!button) return;
  detailDays = button.dataset.days === "all" ? "all" : Number(button.dataset.days); detailZoom = null;
  detailNavigation.cancelDrag();
  $("#chartTooltip").hidden = true;
  $("#periodTabs").querySelectorAll("button").forEach(item => item.classList.toggle("active", item === button)); scheduleDetailedChart();
});
const detailNavigation = window.ChartData.bindChartNavigation($("#detailChart"), () => ({
  plot: detailPlot, range: detailZoom ?? window.ChartData.visibleRange(detailHistory, detailDays), total: detailHistory.length,
}), range => {
  detailZoom = range;
  $("#periodTabs").querySelectorAll("button").forEach(button => button.classList.remove("active"));
  $("#chartTooltip").hidden = true;
  scheduleDetailedChart();
}, () => {
  $("#chartTooltip").hidden = true;
  scheduleDetailedChart();
});
$("#chartDialog").addEventListener("close", detailNavigation.cancelDrag);
$("#detailChart").addEventListener("pointermove", event => {
  if (!detailPlot || detailNavigation.isDragging()) return;
  const rect = event.currentTarget.getBoundingClientRect(), localX = event.clientX - rect.left;
  const ratioX = (localX - detailPlot.pad.left) / Math.max(1, detailPlot.width - detailPlot.pad.left - detailPlot.pad.right);
  const index = Math.max(0, Math.min(detailPlot.rows.length - 1, Math.round(ratioX * (detailPlot.rows.length - 1))));
  scheduleDetailedChart(index); const row = detailPlot.rows[index], tooltip = $("#chartTooltip");
  const open = row.open ?? row.price, high = row.high ?? row.price, low = row.low ?? row.price, pointRsi = detailPlot.rsi14[index];
  const pointMacd = detailPlot.macdLine[index], pointSignal = detailPlot.macdSignal[index], pointHistogram = detailPlot.macdHistogram[index];
  tooltip.innerHTML = `<strong>${row.date}</strong><span>시가 ₩${fmt(open,4)} · 고가 ₩${fmt(high,4)}</span><span>저가 ₩${fmt(low,4)} · 종가 ₩${fmt(row.price,4)}</span><span>거래대금 ${compact(row.volume)}원 · RSI ${fmt(pointRsi,1)}</span><span>MACD ${fmt(pointMacd,4)} · Signal ${fmt(pointSignal,4)} · Hist ${fmt(pointHistogram,4)}</span>`; tooltip.hidden = false;
  tooltip.style.left = `${Math.max(8, Math.min(rect.width - 234, localX + 13))}px`; tooltip.style.top = "18px";
});
$("#detailChart").addEventListener("pointerleave", () => { $("#chartTooltip").hidden = true; scheduleDetailedChart(); });
$("#sentimentChart").addEventListener("pointermove", event => {
  if (!sentimentPlot) return;
  const rect = event.currentTarget.getBoundingClientRect(), localX = event.clientX - rect.left;
  const plotWidth = sentimentPlot.width - sentimentPlot.pad.left - sentimentPlot.pad.right;
  const ratioX = (localX - sentimentPlot.pad.left) / Math.max(1, plotWidth);
  const index = Math.max(0, Math.min(sentimentPlot.history.length - 1, Math.round(ratioX * (sentimentPlot.history.length - 1))));
  drawSentimentChart(sentimentHistory, index);
  const point = sentimentPlot.history[index], tooltip = $("#sentimentTooltip");
  tooltip.innerHTML = `<strong>${escapeHTML(point.date)}</strong><span>지수 ${escapeHTML(point.value)} · ${escapeHTML(point.classification || "분류 없음")}</span>`;
  tooltip.hidden = false; tooltip.style.left = `${Math.max(7, Math.min(rect.width - 154, localX + 10))}px`; tooltip.style.top = "9px";
});
$("#sentimentChart").addEventListener("pointerleave", () => { $("#sentimentTooltip").hidden = true; drawSentimentChart(sentimentHistory); });
window.addEventListener("resize", () => { if ($("#chartDialog").open) scheduleDetailedChart(); if (sentimentHistory.length) drawSentimentChart(sentimentHistory); });

$("#emailSettingsButton").addEventListener("click", openEmailSettings);
$("#emailDialogClose").addEventListener("click", () => $("#emailDialog").close());
$("#emailDialog").addEventListener("click", event => { if (event.target === event.currentTarget) event.currentTarget.close(); });
$("#emailRecipients").addEventListener("input", updateEmailPreview);
$("#saveEmailRecipients").addEventListener("click", async event => {
  const parsed = updateEmailPreview();
  if (parsed.invalid.length || !parsed.valid.length) return;
  if (!window.CoinAuth?.user) {
    $("#emailSettingsStatus").classList.add("error");
    $("#emailSettingsStatus").textContent = "자동 적용하려면 먼저 로그인해 주세요.";
    return;
  }
  const button=event.currentTarget, original=button.textContent; button.disabled=true; button.textContent="저장 중…";
  try {
    await window.CoinAuth.savePreferences({ coin_email: parsed.valid.join("\n") });
    $("#emailSettingsStatus").classList.remove("error");
    $("#emailSettingsStatus").textContent = "저장 완료. GitHub Actions 설정 없이 다음 오전 7시 30분 코인 메일부터 적용됩니다.";
  } catch (error) {
    $("#emailSettingsStatus").classList.add("error");
    $("#emailSettingsStatus").textContent = `회원 설정 저장 실패: ${error.message}`;
  } finally { button.disabled=false; button.textContent=original; }
});

window.addEventListener("upbit-portfolio-sync", event => renderUpbitPortfolio(event.detail));
window.addEventListener("coin-auth-change", event => { if (!event.detail?.user) renderUpbitPortfolio(null); });
if (window.CoinAuth?.upbitPortfolio) renderUpbitPortfolio(window.CoinAuth.upbitPortfolio);

async function loadLatestReport() {
  try {
    const response = await fetch(`data/latest.json?v=${Date.now()}`); if (!response.ok) throw new Error("분석 파일을 읽지 못했습니다.");
    const report = await response.json();
    if (!currentReport || report.generated_at !== currentReport.generated_at) render(report);
    else if ($("#qualityText").textContent === "새 종합자료 확인 지연") {
      const { warnings = [], notices = [] } = report.data_quality;
      $("#qualityText").textContent = warnings.length ? "일부 보조자료 미수집" : "데이터 정상";
      renderCoinDataHealth(warnings, notices, report.sources || []);
    }
  } catch (error) {
    if (!currentReport) $("#recommendations").innerHTML = `<div class="error-card">${error.message} 잠시 후 다시 시도하거나 GitHub Actions 실행 상태를 확인하세요.</div>`;
    $("#qualityText").textContent = currentReport ? "새 종합자료 확인 지연" : "데이터 오류";
    const summary = $("#coinDataHealthSummary");
    summary.textContent = currentReport ? "최신 자료 확인 지연 · 이전 수집 내역 표시 중" : "코인 분석자료를 불러오지 못했습니다.";
    summary.classList.add("has-warnings");
  }
}

loadLatestReport();
setInterval(loadLatestReport, 5 * 60 * 1000);
