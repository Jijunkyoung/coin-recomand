const $ = (selector, root = document) => root.querySelector(selector);
const marketLabels = { kr: "국내", us: "미국" };
const marketPicker = $("#stockPageMarket");
const marketPreferences = "stock-page-market-v1";
const requestedMarket = new URLSearchParams(window.location.search).get("market");
const supportedMarket = value => value === "kr" || value === "us";
let savedMarket;
try {
  savedMarket = localStorage.getItem(marketPreferences);
  if (!supportedMarket(savedMarket)) savedMarket = JSON.parse(localStorage.getItem("stock-card-markets-v1"))?.overview;
} catch {}
let market = supportedMarket(requestedMarket) ? requestedMarket : savedMarket === "us" ? "us" : "kr";
const holdingsPicker = $("#stockHoldingsMarket");
const holdingsPreference = "stock-holdings-market-v1";
let holdingsMarket = market;
try {
  const savedHoldingsMarket = localStorage.getItem(holdingsPreference);
  if (supportedMarket(savedHoldingsMarket)) holdingsMarket = savedHoldingsMarket;
} catch {}
const marketReports = new Map();
const holdingsThemeSelect = $("#stockHoldingsTheme");
const holdingsCatalogs = new Map();
const holdingsCatalogStatus = new Map();
let holdingsTheme = "";
let portfolio = window.CoinAuth?.portfolio;
let detailMarket;
let report = null, detailStock = null, detailDays = 30, detailZoom = null, detailPlot = null, detailFrame = null, detailHoverIndex = null;
let detailHistory = [], detailInterval = "1d", detailRequest = 0, manualRefreshRunning = false;
const sectorFallback = [{id:"defense",label:"방산"},{id:"semiconductor",label:"반도체"},{id:"energy",label:"에너지"},{id:"ai_platform",label:"AI·플랫폼"},{id:"mobility",label:"자동차·모빌리티"},{id:"bio",label:"바이오·헬스케어"},{id:"finance",label:"금융"},{id:"consumer",label:"소비·유통"},{id:"shipbuilding",label:"조선·기계"}];
const escapeHTML = value => String(value ?? "").replace(/[&<>'"]/g, char => ({"&":"&amp;","<":"&lt;",">":"&gt;","'":"&#39;",'"':"&quot;"}[char]));
const fmt = (value, digits = 2) => value == null || !Number.isFinite(Number(value)) ? "—" : Intl.NumberFormat("ko-KR", {maximumFractionDigits:digits}).format(Number(value));
const pct = value => value == null ? "—" : `${Number(value) > 0 ? "+" : ""}${fmt(value, 1)}%`;
const currency = (value, stockMarket) => stockMarket === "us" ? `$${fmt(value, 2)}` : `₩${fmt(value, 0)}`;
const metric = (label, value) => `<div><span>${label}</span><strong>${value}</strong></div>`;

function drawLine(canvas, values, color = "#31d8c5") {
  const ratio = window.devicePixelRatio || 1, rect = canvas.getBoundingClientRect(), width = Math.max(rect.width, 180), height = Math.max(rect.height, 58);
  canvas.width = Math.round(width * ratio); canvas.height = Math.round(height * ratio);
  const ctx = canvas.getContext("2d"); ctx.setTransform(ratio,0,0,ratio,0,0); ctx.clearRect(0,0,width,height);
  if (!values?.length) return;
  const min = Math.min(...values), max = Math.max(...values), spread = max - min || 1, x = i => i * width / Math.max(1, values.length - 1), y = v => 6 + (max - v) / spread * (height - 12);
  ctx.beginPath(); values.forEach((value,index) => index ? ctx.lineTo(x(index),y(value)) : ctx.moveTo(x(index),y(value))); ctx.strokeStyle=color; ctx.lineWidth=2; ctx.stroke();
}

function ema(values, period) { const k=2/(period+1), out=[values[0]]; for(let i=1;i<values.length;i++) out.push((values[i]-out[i-1])*k+out[i-1]); return out; }
function rsi(values, period=14) { const out=Array(values.length).fill(null); if(values.length<=period)return out; let gain=0,loss=0; for(let i=1;i<=period;i++){const d=values[i]-values[i-1];gain+=Math.max(d,0);loss+=Math.max(-d,0)} let ag=gain/period,al=loss/period; const calc=()=>al===0?100:100-100/(1+ag/al); out[period]=calc(); for(let i=period+1;i<values.length;i++){const d=values[i]-values[i-1];ag=(ag*(period-1)+Math.max(d,0))/period;al=(al*(period-1)+Math.max(-d,0))/period;out[i]=calc()} return out; }
function macd(values){const fast=ema(values,12),slow=ema(values,26),line=values.map((_,i)=>fast[i]-slow[i]),signal=ema(line,9);return{line,signal,hist:line.map((v,i)=>v-signal[i])}}
function bands(values, period=20){const middle=Array(values.length).fill(null),upper=[...middle],lower=[...middle];for(let i=period-1;i<values.length;i++){const part=values.slice(i-period+1,i+1),avg=part.reduce((a,b)=>a+b,0)/period,sd=Math.sqrt(part.reduce((s,v)=>s+(v-avg)**2,0)/period);middle[i]=avg;upper[i]=avg+2*sd;lower[i]=avg-2*sd}return{middle,upper,lower}}

function decisionClass(value){return value==="분할매수 후보"?"buy":value==="보류"?"hold":"watch"}
function renderCard(stock, index, stockMarket) {
  const card=document.createElement("article"); card.className="coin-card stock-card clickable-card"; card.tabIndex=0; card.setAttribute("role","button");
  card.innerHTML=`<div class="coin-top"><div><span class="rank">#${index+1}</span><h3>${escapeHTML(stock.name)}</h3><p class="ticker">${escapeHTML(stock.symbol)} · ${currency(stock.price, stockMarket)} <span class="price-change ${Number(stock.return_1d)>=0?"up":"down"}">${pct(stock.return_1d)}</span></p></div><span class="decision ${decisionClass(stock.decision)}">${escapeHTML(stock.decision)}</span></div><div class="coin-score"><strong>${stock.score}</strong><span>점</span><div class="score-bar"><i style="width:${stock.score}%"></i></div></div><canvas height="58"></canvas><div class="coin-metrics">${metric("일간",pct(stock.return_1d))}${metric("RSI",fmt(stock.rsi,1))}${metric("MACD",fmt(stock.macd_histogram,3))}${metric("7일",pct(stock.return_7d))}${metric("30일",pct(stock.return_30d))}${metric("거래량",stock.volume_ratio==null?"—":`${fmt(stock.volume_ratio,2)}×`)}${metric("변동성",pct(stock.volatility))}</div><div class="coin-copy">${stock.learning_adjustment ? `<p>추적학습 보정 ${stock.learning_adjustment > 0 ? '+' : ''}${fmt(stock.learning_adjustment, 1)}점</p>` : ""}<h4>선정 근거</h4><ul>${(stock.reasons||[]).slice(0,4).map(x=>`<li>${escapeHTML(x)}</li>`).join("")}</ul><h4 class="risk-title">위험 확인</h4><ul>${(stock.risks?.length?stock.risks:["뚜렷한 정량 위험 신호 없음"]).slice(0,3).map(x=>`<li>${escapeHTML(x)}</li>`).join("")}</ul></div><span class="detail-hint">상세차트 보기 ↗</span>`;
  const open=()=>openChart(stock, stockMarket); card.addEventListener("click",open); card.addEventListener("keydown",e=>{if(e.key==="Enter"||e.key===" "){e.preventDefault();open()}});
  requestAnimationFrame(()=>drawLine($("canvas",card),stock.sparkline,stock.return_30d>=0?"#31d8c5":"#ff6b78")); return card;
}

function renderRanking(stock, stockMarket){return `<button class="stock-rank-row" data-symbol="${escapeHTML(stock.symbol)}"><span class="stock-rank-number">#${stock.rank}</span><span class="stock-rank-name"><strong>${escapeHTML(stock.name)}</strong><small>${escapeHTML(stock.symbol)} · ${currency(stock.price, stockMarket)} <i class="price-change ${Number(stock.return_1d)>=0?"up":"down"}">${pct(stock.return_1d)}</i></small></span><span class="stock-rank-metric"><span>RSI</span><strong>${fmt(stock.rsi,1)}</strong></span><span class="stock-rank-metric"><span>MACD</span><strong>${fmt(stock.macd_histogram,3)}</strong></span><span class="stock-rank-metric"><span>30일</span><strong>${pct(stock.return_30d)}</strong></span><strong class="stock-rank-score">${stock.score}</strong></button>`}

function portfolioCurrency(value, code) { return code === "USD" ? `$${fmt(value,2)}` : `₩${fmt(value,0)}`; }
function brokerLabel(value) { return value === "toss" ? "토스증권" : "한국투자증권"; }
function positionThemes(item, stockMarket = holdingsMarket) {
  const catalog = holdingsCatalogs.get(stockMarket);
  if (!catalog) return [];
  const themes = catalog.bySymbol.get(window.StockThemeCatalog.symbolKey(item.symbol))?.themes;
  return themes?.length ? themes : ["unclassified"];
}

function matchesHoldingsTheme(item) {
  return !holdingsTheme || positionThemes(item).includes(holdingsTheme);
}

function positionThemeLabels(item) {
  const catalog = holdingsCatalogs.get(holdingsMarket);
  return positionThemes(item).map(id => catalog.labels[id] || "미분류");
}

function positionThemeTags(item) {
  return positionThemeLabels(item).map(label =>
    `<small class="stock-holding-theme-tag">${escapeHTML(label)}</small>`).join("");
}

function renderHoldingsThemeOptions(profile = window.CoinAuth?.profile) {
  const block = $("#stockHoldingsThemeView");
  const marketCatalog = holdingsCatalogs.get(holdingsMarket);
  block.hidden = !window.CoinAuth?.user || !window.StockThemeCatalog;
  if (block.hidden) return;
  const symbols = new Map();
  const items = [...(portfolio?.positions || []).filter(item => item.market === holdingsMarket),
    ...parseManualHoldings(profile?.[holdingsMarket === "us" ? "holdings_us" : "holdings_kr"])];
  for (const item of items) symbols.set(window.StockThemeCatalog.symbolKey(item.symbol), item);
  const counts = new Map();
  for (const item of symbols.values()) {
    for (const id of positionThemes(item)) counts.set(id, (counts.get(id) || 0) + 1);
  }
  const options = [...counts].map(([id, count]) => ({ id, count, label: marketCatalog.labels[id] || "미분류" }))
    .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label, "ko"));
  if (!counts.has(holdingsTheme)) holdingsTheme = "";
  holdingsThemeSelect.innerHTML = `<option value="">전체 종목</option>${options.map(({ id, label, count }) =>
    `<option value="${escapeHTML(id)}"${id === holdingsTheme ? " selected" : ""}>${escapeHTML(label)} (${count})</option>`).join("")}`;
  holdingsThemeSelect.disabled = !options.length;
  $("#stockHoldingsThemeStatus").textContent = marketCatalog ? ""
    : holdingsCatalogStatus.get(holdingsMarket) === "error" ? "테마 분류 자료를 불러오지 못했습니다." : "테마 분류 자료를 불러오는 중…";
}

function redrawHoldings(profile = window.CoinAuth?.profile) {
  renderHoldingsThemeOptions(profile);
  renderPortfolio(portfolio);
  renderManualHoldings(profile);
}

function loadHoldingsCatalog() {
  if (!window.CoinAuth?.user || !window.StockThemeCatalog) return;
  const stockMarket = holdingsMarket;
  if (holdingsCatalogs.has(stockMarket) || holdingsCatalogStatus.get(stockMarket) === "loading") return;
  holdingsCatalogStatus.set(stockMarket, "loading");
  window.StockThemeCatalog.load(stockMarket).then(catalog => {
    holdingsCatalogs.set(stockMarket, catalog);
    holdingsCatalogStatus.delete(stockMarket);
  }).catch(() => {
    holdingsCatalogStatus.set(stockMarket, "error");
  }).finally(() => {
    if (stockMarket === holdingsMarket) redrawHoldings();
  });
}

const portfolioColumns = [
  ["name", "종목"],
  ["current_price", "현재가"],
  ["daily_change_rate", "일간 등락률"],
  ["quantity", "보유수"],
  ["theme", "분류"],
  ["evaluation_amount", "평가금액"],
  ["profit_loss", "평가손익"],
];
const portfolioCollator = new Intl.Collator("ko-KR", { numeric: true });
let portfolioSortKey = "evaluation_amount";
let portfolioSortDirection = -1;

function holdingNumber(value) {
  if (value == null || (typeof value === "string" && !value.trim())) return null;
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
}

function portfolioPositionTable(positions) {
  return `<p class="portfolio-table-hint">좌우로 밀어 전체 항목 보기</p>
    <div class="portfolio-table-scroll" role="region" aria-label="통합 보유종목 목록" tabindex="0">
      <table class="portfolio-table">
        <colgroup><col class="portfolio-col-name"><col class="portfolio-col-price"><col class="portfolio-col-change"><col class="portfolio-col-quantity"><col class="portfolio-col-theme"><col class="portfolio-col-value"><col class="portfolio-col-profit"></colgroup>
        <thead><tr>${portfolioColumns.map(([key, label]) =>
          `<th scope="col"><button type="button" data-portfolio-sort="${key}">${label}<span aria-hidden="true"></span></button></th>`).join("")}
        </tr></thead>
        <tbody>${positions.map((item, index) => {
          const amount = key => holdingNumber(item[key]) === null ? "—" : portfolioCurrency(item[key], item.currency);
          const change = holdingNumber(item.daily_change_rate);
          const profit = holdingNumber(item.profit_loss);
          const rate = holdingNumber(item.profit_rate);
          const quantity = holdingNumber(item.quantity);
          const name = escapeHTML(item.name || item.symbol);
          const themes = escapeHTML(positionThemeLabels(item).join(" · "));
          return `<tr data-position="${index}">
            <td><div class="portfolio-identity">
              <button type="button" class="portfolio-stock-name" aria-label="${name} 상세차트 열기" title="${name}">${name}</button>
              <span class="portfolio-ticker">${escapeHTML(item.symbol)}</span>
              <small class="broker-badge ${item.broker === "toss" ? "toss" : "kis"}">${brokerLabel(item.broker)}</small>
            </div></td>
            <td>${amount("current_price")}</td>
            <td><span class="${change === null ? "" : "price-change " + (change >= 0 ? "up" : "down")}">${pct(change)}</span></td>
            <td>${quantity === null ? "—" : fmt(quantity, 4) + "주"}</td>
            <td><span class="portfolio-theme-cell" title="${themes}">${themes || "—"}</span></td>
            <td>${amount("evaluation_amount")}</td>
            <td><span class="${profit === null ? "" : "price-change " + (profit >= 0 ? "up" : "down")}">${amount("profit_loss")}
              ${rate === null ? "" : `<small class="portfolio-profit-rate">${pct(rate)}</small>`}</span></td>
          </tr>`;
        }).join("")}</tbody>
      </table>
    </div>`;
}

function bindPortfolioTable(panel, positions, stockMarket) {
  const body = $(".portfolio-table tbody", panel);
  if (!body) return;
  const entries = [...body.querySelectorAll("tr")].map((row, index) => ({
    row, item: positions[index], name: positions[index].name || positions[index].symbol || "",
    theme: positionThemeLabels(positions[index]).join(" · "),
  }));
  const buttons = [...panel.querySelectorAll("[data-portfolio-sort]")];
  const sort = () => {
    const key = portfolioSortKey;
    const textual = key === "name" || key === "theme";
    const value = entry => textual ? entry[key] || null : holdingNumber(entry.item[key]);
    entries.sort((left, right) => {
      const a = value(left), b = value(right);
      if (a === null && b !== null) return 1;
      if (b === null && a !== null) return -1;
      const result = a === null ? 0 : textual ? portfolioCollator.compare(a, b) : a - b;
      return portfolioSortDirection * result || portfolioCollator.compare(left.name, right.name);
    });
    for (const entry of entries) body.appendChild(entry.row);
    for (const button of buttons) {
      const direction = portfolioSortDirection === 1 ? "ascending" : "descending";
      const active = button.dataset.portfolioSort === key;
      if (active) button.parentElement.setAttribute("aria-sort", direction);
      else button.parentElement.removeAttribute("aria-sort");
      button.querySelector("span").textContent = active ? (portfolioSortDirection === 1 ? "▲" : "▼") : "↕";
    }
  };
  for (const button of buttons) {
    button.addEventListener("click", () => {
      const key = button.dataset.portfolioSort;
      portfolioSortDirection = key === portfolioSortKey ? -portfolioSortDirection
        : key === "name" || key === "theme" ? 1 : -1;
      portfolioSortKey = key;
      sort();
    });
  }
  for (const { row, item } of entries) {
    row.addEventListener("click", () => openChart({
      ...rankedStock(item.symbol, stockMarket), ...item, price: item.current_price, return_1d: item.daily_change_rate,
    }, stockMarket));
  }
  sort();
}

function renderPortfolio(data) {
  const panel=$("#accountPortfolio"); if(!panel)return;
  $("#stockHoldingsEmpty").hidden = Boolean(data);
  if (!data) {
    panel.hidden = true;
    panel.replaceChildren();
    return;
  }
  const selectedMarket = holdingsMarket;
  const positions=(data.positions||[]).filter(item=>item.market===selectedMarket && matchesHoldingsTheme(item)), label=selectedMarket==="us"?"미국":"국내", currencyCode=selectedMarket==="us"?"USD":"KRW";
  const evaluation=positions.reduce((sum,item)=>sum+Number(item.evaluation_amount||0),0), profit=positions.reduce((sum,item)=>sum+Number(item.profit_loss||0),0), cost=evaluation-profit, rate=cost?profit/cost*100:0;
  const brokers=[...new Set(positions.map(item=>item.broker||"kis"))];
  const changes=data.changes||{}, changeItems=[];
  for(const item of changes.added||[])if(item.market===selectedMarket && matchesHoldingsTheme(item))changeItems.push(`<span class="portfolio-change added">${brokerLabel(item.broker)} 신규 ${escapeHTML(item.name||item.symbol)}</span>`);
  for(const item of changes.removed||[])if(item.market===selectedMarket && matchesHoldingsTheme(item))changeItems.push(`<span class="portfolio-change removed">${brokerLabel(item.broker)} 전량매도 ${escapeHTML(item.name||item.symbol)}</span>`);
  for(const item of changes.quantity_changes||[])if(item.market===selectedMarket && matchesHoldingsTheme(item))changeItems.push(`<span class="portfolio-change quantity">${brokerLabel(item.broker)} ${escapeHTML(item.name||item.symbol)} ${Number(item.difference)>=0?"+":""}${fmt(item.difference,4)}주</span>`);
  const comparison=changes.baseline_at?`${escapeHTML(new Date(changes.baseline_at).toLocaleString("ko-KR"))} 대비`:`첫 계좌 기록`;
  const tossConnection=data.connections?.toss||{}, tossReady=Boolean(tossConnection.configured&&tossConnection.ok);
  const tossNote=tossConnection.source==="local_pc"
    ? `<p class="portfolio-connect-note"><b>토스증권 집 PC 동기화 ${tossReady?"완료":"대기"}</b>${tossConnection.synced_at?` · ${escapeHTML(new Date(tossConnection.synced_at).toLocaleString("ko-KR"))}`:" · PC 동기화 프로그램을 실행해 주세요."} · 매일 07:10 자동 동기화 · <a href="downloads/toss-browser-sync.zip" download>자동 엑셀·버튼 업데이트</a> · 업데이트 압축 해제 후 enable-daily-excel.cmd 실행</p>`
    : !tossReady?`<p class="portfolio-connect-note"><b>토스증권 연결 대기</b> · <a href="https://corp.tossinvest.com/ko/open-api" target="_blank" rel="noopener">공식 Open API 키 발급</a> 후 저장소 Secret을 등록하면 이 목록에 자동 합산됩니다.</p>`:"";
  panel.hidden=false;
  panel.innerHTML=`<div class="section-head portfolio-section-head"><div class="portfolio-head-actions"><p>${escapeHTML(new Date(data.synced_at).toLocaleString("ko-KR"))} 기준</p><button type="button" class="secondary-button" id="portfolioRestore">누락일 기록 복원</button><button type="button" class="secondary-button" id="portfolioDownloadExcel">자산기록 엑셀 다운로드</button></div></div><div class="portfolio-summary">${metric("표시 증권사",`${brokers.length}개`)}${metric("평가금액",portfolioCurrency(evaluation,currencyCode))}${metric("평가손익",`<span class="price-change ${profit>=0?"up":"down"}">${portfolioCurrency(profit,currencyCode)}</span>`)}${metric("수익률",`<span class="price-change ${rate>=0?"up":"down"}">${pct(rate)}</span>`)}</div><div class="portfolio-changes"><b>${comparison}</b>${changeItems.length?changeItems.join(""):`<span class="portfolio-change unchanged">보유수량 변동 없음</span>`}</div>${positions.length ? portfolioPositionTable(positions) :`<p class="portfolio-empty">${holdingsTheme ? "이 테마에 해당하는 증권사 보유종목이 없습니다." : `조회된 ${label}주식 보유잔고가 없습니다.`}</p>`}${tossNote}${(data.warnings||[]).length?`<p class="portfolio-warning">계좌 조회 경고: ${escapeHTML(data.warnings.join(" · "))}</p>`:""}<p id="portfolioExportStatus" class="portfolio-export-status" aria-live="polite"></p>`;
  bindPortfolioTable(panel, positions, selectedMarket);
  $("#portfolioRestore")?.addEventListener("click",()=>window.PortfolioHistory.open());
  $("#portfolioDownloadExcel")?.addEventListener("click",async event=>{const button=event.currentTarget,status=$("#portfolioExportStatus"),original=button.textContent;button.disabled=true;button.textContent="엑셀 생성 중…";status.textContent="";status.classList.remove("error");try{const result=await window.PortfolioExcel.download(data);status.textContent=`최근 ${result.days}일 · ${result.records}개 종목 기록을 다운로드했습니다.`;}catch(error){status.textContent=error.message;status.classList.add("error");}finally{button.disabled=false;button.textContent=original;}});
}

async function refreshPortfolio() {
  const userId = window.CoinAuth?.user?.id;
  if (!userId || manualRefreshRunning) return;
  const button = $("#portfolioRefresh");
  const message = $("#portfolioRefreshStatus");
  const status = (text, error = false) => {
    if (window.CoinAuth?.user?.id !== userId) return;
    message.textContent = text;
    message.classList.toggle("error", error);
  };
  const toss = portfolio?.connections?.toss;
  manualRefreshRunning = true;
  button.disabled = true;
  button.textContent = "새로고침 중…";
  status("보유종목과 평가금액을 불러오는 중입니다.");
  try {
    if (toss?.source === "local_pc") {
      window.location.href = "coin-toss-sync://run";
      status("집 PC 동기화 프로그램의 실행을 허용해 주세요. 완료된 수량·가격을 기다리고 있습니다.");
      const until = Date.now() + 90000;
      let complete = false;
      while (Date.now() < until) {
        await new Promise(resolve => setTimeout(resolve, 3000));
        if (window.CoinAuth?.user?.id !== userId) return;
        const result = await window.CoinAuth.tossSyncStatus();
        if (result.synced_at && (!toss.synced_at || Date.parse(result.synced_at) > Date.parse(toss.synced_at))) {
          complete = true;
          break;
        }
      }
      if (!complete) throw new Error("집 PC에서 토스증권 동기화가 완료되지 않았습니다. PC 프로그램을 확인해 주세요.");
    }
    const result = await window.CoinAuth.syncBrokerageHoldings({ force: true });
    status(result?.warnings?.length
      ? "조회 완료 · 일부 계좌나 시세의 갱신 상태를 통합 보유현황에서 확인해 주세요."
      : "보유수량·가격 갱신 완료");
  } catch (error) {
    status(error.message || "새로고침에 실패했습니다.", true);
  } finally {
    manualRefreshRunning = false;
    button.disabled = false;
    button.textContent = "새로고침";
  }
}

function parseManualHoldings(value) {
  return String(value || "").split(/\r?\n/).map(line => line.trim()).filter(Boolean).map(line => {
    const [symbol, ...nameParts] = line.split("|");
    return { symbol: symbol.trim().toUpperCase(), name: nameParts.join("|").trim() || symbol.trim().toUpperCase() };
  }).filter(item => item.symbol);
}

function rankedStock(symbol, stockMarket) {
  return stockMarket === market ? report?.rankings?.find(stock => stock.symbol === symbol) : undefined;
}

function renderManualHoldings(profile, signedIn = Boolean(window.CoinAuth?.user)) {
  const panel = $("#manualPortfolio"); if (!panel) return;
  if (!signedIn) { panel.hidden = true; panel.innerHTML = ""; return; }
  const selectedMarket = holdingsMarket;
  const key = selectedMarket === "us" ? "holdings_us" : "holdings_kr";
  const registered = parseManualHoldings(profile?.[key]);
  const items = registered.filter(matchesHoldingsTheme);
  const label = selectedMarket === "us" ? "미국" : "국내";
  panel.hidden = false;
  panel.innerHTML = `<div class="section-head"><h3>수동 등록 종목</h3><button type="button" class="secondary-button" id="manualHoldingsEdit">${registered.length ? "수정" : "종목 등록"}</button></div>${items.length ? `<div class="manual-holdings-list">${items.map((item,index) => `<span class="clickable-portfolio" role="button" tabindex="0" data-manual-position="${index}"><strong>${escapeHTML(item.name)}</strong><small>${escapeHTML(item.symbol)} · 상세차트 ↗</small>${positionThemeTags(item)}</span>`).join("")}</div>` : `<p class="portfolio-empty">${holdingsTheme ? "이 테마에 해당하는 수동 등록 종목이 없습니다." : `직접 등록한 종목이 없습니다. 종목 등록을 눌러 ${label} 보유주식을 추가할 수 있습니다.`}</p>`}`;
  panel.querySelectorAll("[data-manual-position]").forEach(row=>{
    const open=()=>{const item=items[Number(row.dataset.manualPosition)];openChart({...item,...rankedStock(item.symbol, selectedMarket)}, selectedMarket);};
    row.addEventListener("click",open);row.addEventListener("keydown",event=>{if(event.key==="Enter"||event.key===" "){event.preventDefault();open();}});
  });
  $("#manualHoldingsEdit")?.addEventListener("click", () => { renderStockSettings(selectedMarket); settingsDialog.showModal(); });
}

function showSetup(){
  const panel=$("#setupPanel"); panel.hidden=false; panel.innerHTML=`<h2>주식 데이터 연결을 위한 최초 설정이 필요합니다</h2><p>API 키는 대시보드에 저장하지 않으며 GitHub Actions에서만 사용합니다. 주문 기능은 연결하지 않습니다.</p><ol><li><a href="https://apiportal.koreainvestment.com/" target="_blank" rel="noopener">한국투자증권 Open API</a>에서 API 서비스를 신청합니다.</li><li>GitHub 저장소의 <b>Settings → Secrets and variables → Actions</b>로 이동합니다.</li><li><code>KIS_APP_KEY</code>와 <code>KIS_APP_SECRET</code>을 각각 Repository secret으로 등록합니다.</li><li>Actions에서 <b>Analyze, email and deploy → Run workflow</b>를 한 번 실행합니다.</li></ol>`;
  if(report?.configured&&report?.selected_sectors?.length){panel.innerHTML=`<h2>선택한 종목의 데이터를 수집하지 못했습니다</h2><p>한국투자증권 API는 연결됐지만 선택 섹터의 시세가 비어 있습니다. 아래 데이터 상태에서 종목별 오류를 확인해 주세요.</p>`;}
  else if(report?.configured){panel.innerHTML=`<h2>맞춤 수집 범위를 선택해 주세요</h2><p>한국투자증권 API는 연결됐습니다. 위의 <b>맞춤 수집 설정</b>에서 섹터를 선택하고 <code>STOCK_SECTORS</code> Secret에 저장하면 해당 그룹만 분석합니다. 보유종목은 추천 순위가 아니라 맞춤 뉴스 수집에만 사용합니다.</p>`;}
}

function renderMarketContext(data) {
  const panel = $("#stockMarketContext"); if (!panel) return;
  const context = data.market_context;
  if (!context) { panel.innerHTML = '<p class="context-note">시장심리 자료를 아직 수집하지 못했습니다.</p>'; return; }
  const sentiment = context.sentiment || {}, raw = sentiment.score;
  const score = raw == null ? null : Number(raw), available = score != null && Number.isFinite(score) && score >= 0 && score <= 100;
  const mood = !available ? "missing" : score < 25 ? "extreme-fear" : score < 45 ? "fear" : score < 55 ? "neutral" : score < 75 ? "greed" : "extreme-greed";
  const sourceLink = (label, url) => /^https:\/\//.test(String(url || "")) ? `<a href="${escapeHTML(url)}" target="_blank" rel="noopener noreferrer">${escapeHTML(label)} ↗</a>` : escapeHTML(label);
  const delta = (value, unit) => value == null || !Number.isFinite(Number(value)) ? "" : `${Number(value) > 0 ? "+" : ""}${fmt(value, 2)}${escapeHTML(unit)}`;
  const history = (sentiment.history || []).filter(row => Number.isFinite(Number(row.value)));
  panel.innerHTML = `<div class="section-head"><div><span class="eyebrow">MARKET SENTIMENT & CONTEXT</span><h2>공포·탐욕과 시장 참고지표</h2></div><p>공표값·자체 산출 구분 · 일별 관측</p></div>
    <div class="stock-context-grid"><article class="stock-sentiment ${mood}">
      <div class="context-card-heading"><h3>${escapeHTML(sentiment.label || "공포·탐욕")}</h3><span class="context-badge">${sentiment.kind === "published" ? "공표 지수" : "자체 산출"}</span></div>
      <div class="stock-sentiment-score"><strong>${available ? fmt(score, 1) : "—"}</strong><span>/ 100</span><b>${available ? escapeHTML(sentiment.rating) : "미수집"}</b></div>
      <div class="sentiment-scale" ${available ? `role="meter" aria-label="공포·탐욕 점수" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${score}"` : ""}>${available ? `<i style="left:${score}%"></i>` : ""}</div><div class="sentiment-scale-labels"><span>극도의 공포 0</span><span>중립 50</span><span>100 극도의 탐욕</span></div>
      <p class="context-observation">관측 ${escapeHTML(sentiment.date || "확인 불가")}${sentiment.stale ? ' <b class="context-stale">오래된 관측</b>' : ""}${sentiment.change != null ? ` · 이전 관측 대비 ${delta(sentiment.change, "pt")}` : ""}</p>
      <p class="context-source">${sourceLink(sentiment.source || "출처 미확인", sentiment.source_url)}${sentiment.benchmark ? ` · ${escapeHTML(sentiment.benchmark)}` : ""}</p>
      ${history.length > 1 ? '<canvas id="stockSentimentHistory" height="72" aria-label="공포·탐욕지수의 관측 추이"></canvas><p class="context-history-range">'+escapeHTML(history[0].date)+' → '+escapeHTML(history.at(-1).date)+'</p>' : ""}
      <p class="context-note">${escapeHTML(sentiment.note || "")}</p>${sentiment.notice ? `<p class="context-warning">${escapeHTML(sentiment.notice)} ${sourceLink("CNN 원문", sentiment.published_source_url)}</p>` : ""}${sentiment.reason ? `<p class="context-warning">${escapeHTML(sentiment.reason)}</p>` : ""}
      <details class="context-method"><summary>산출 방식과 구성지표</summary><p>${escapeHTML(sentiment.methodology || "출처에서 산출 방식을 확인하세요.")}</p>${(sentiment.components || []).length ? `<ul>${sentiment.components.map(item => `<li>${escapeHTML(item.label)} ${fmt(item.value, 2)}${escapeHTML(item.unit)} → ${fmt(item.score, 1)}점</li>`).join("")}</ul>` : ""}<p>점수가 낮다고 매수, 높다고 매도 신호가 되는 것은 아닙니다.</p></details>
    </article><div class="stock-context-indicators">${(context.indicators || []).map(item => `<article class="context-indicator"><h3>${escapeHTML(item.label)}</h3><p class="context-value">${item.value == null ? '<strong>미수집</strong>' : `<strong>${fmt(item.value, 2)}</strong><span>${escapeHTML(item.unit)}</span>`}</p><p class="context-observation">${item.date ? `관측 ${escapeHTML(item.date)}` : "관측 자료 없음"}${item.stale ? ' <b class="context-stale">오래된 관측</b>' : ""}</p>${item.change == null ? "" : `<p class="context-change">이전 관측 대비 ${delta(item.change, item.change_unit)}</p>`}<p class="context-note">${escapeHTML(item.note)}</p><p class="context-source">${sourceLink(item.source, item.source_url)}</p></article>`).join("")}</div></div><p class="context-note context-footnote">${escapeHTML(context.note || "")}</p>`;
  if (history.length > 1) requestAnimationFrame(() => {
    const canvas = $("#stockSentimentHistory"); if (canvas) drawLine(canvas, history.map(row => Number(row.value)), mood.includes("fear") ? "#ff8e9b" : "#31d8c5");
  });
}

function renderOverview(data) {
  report = data;
  $("#generatedAt").textContent = data.generated_at_kst || "—";
  $("#stockStatus").textContent = `${marketLabels[market]} · ${data.status === "정상" ? "데이터 정상" : data.status || "자료 없음"}`;
  $("#stockStatus").className = `stock-status ${data.status === "정상" ? "ok" : "error"}`;
  renderMarketContext(data);
  const warnings = data.warnings || [];
  $("#warnings").innerHTML = warnings.length
    ? warnings.map(item => `<p>• ${escapeHTML(item)}</p>`).join("")
    : '<p class="ok">모든 대상 종목의 핵심 데이터가 정상 수집됐습니다.</p>';
  $("#sources").innerHTML = (data.sources || []).filter(item => /^https?:\/\//i.test(item.url || "")).map(item =>
    `<a href="${escapeHTML(item.url)}" target="_blank" rel="noopener">${escapeHTML(item.name)}</a>`).join("");
  $("#methodologyIntro").textContent = data.methodology?.intro || "";
  $("#methodologyItems").innerHTML = (data.methodology?.items || []).map(item => `<li>${escapeHTML(item)}</li>`).join("");
  $("#methodologyDecision").textContent = data.methodology?.decisions || "";
  if (data.disclaimer) $("#disclaimer").textContent = data.disclaimer;

  const benchmark = data.benchmark;
  if (!data.configured || !data.rankings?.length || !benchmark) {
    showSetup();
    const label = data.market_name || `${marketLabels[market]}주식`;
    $("#marketTitle").textContent = !data.configured ? `${label} API 설정 필요`
      : data.selected_sectors?.length ? `${label} 데이터 수집 실패` : `${label} 수집범위 선택 필요`;
    $("#marketSummary").textContent = warnings[0] || "주식 데이터를 아직 수집하지 못했습니다.";
    return;
  }

  const stockMarket = market;
  $("#marketTitle").textContent = `${data.regime} 국면`;
  $("#marketSummary").textContent = data.regime === "상승" ? "대표지수 추세가 우호적입니다. 종목별 과열 여부를 함께 확인하세요."
    : data.regime === "하락" ? "대표지수가 약세입니다. 신규 매수보다 위험 관리를 우선합니다." : "대표지수 방향이 혼조입니다. 강한 종목만 선별적으로 관찰합니다.";
  $("#marketScore").textContent = data.market_score;
  $("#scoreRing").style.background = `conic-gradient(${data.regime === "상승" ? "var(--green)" : data.regime === "하락" ? "var(--red)" : "var(--blue)"} ${data.market_score * 3.6}deg,var(--line) 0)`;
  $("#marketReasons").innerHTML = `<p>${benchmark.price > benchmark.ema20 && benchmark.ema20 > benchmark.ema50 ? "대표지수 EMA 정배열" : "대표지수 EMA 혼조·역배열"}</p><p>30일 수익률 ${pct(benchmark.return_30d)}</p><p>MACD ${benchmark.macd_histogram > 0 ? "상승" : "약세"} 모멘텀</p>`;
  $("#benchmarkSymbol").textContent = `${benchmark.name} · ${benchmark.symbol}`;
  $("#benchmarkPrice").innerHTML = `${currency(benchmark.price, stockMarket)} <span class="price-change ${Number(benchmark.return_1d) >= 0 ? "up" : "down"}">${pct(benchmark.return_1d)}</span>`;
  $("#benchmarkMetrics").innerHTML = metric("일간", pct(benchmark.return_1d)) + metric("RSI", fmt(benchmark.rsi, 1))
    + metric("30일", pct(benchmark.return_30d)) + metric("EMA20", currency(benchmark.ema20, stockMarket))
    + metric("EMA50", currency(benchmark.ema50, stockMarket));
  drawLine($("#benchmarkChart"), benchmark.sparkline, "#4d8dff");
  $("#benchmarkCard").onclick = () => openChart(benchmark, stockMarket);
  $("#benchmarkCard").onkeydown = event => {
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      openChart(benchmark, stockMarket);
    }
  };
  $("#benchmarkCard").setAttribute("tabindex", "0");
}

function renderRecommendations(data, stockMarket) {
  const cards = $("#recommendations");
  $("#screenedCount").textContent = data.screened ?? 0;
  const learningStatus = $("#stockLearningStatus");
  if (learningStatus) learningStatus.textContent = data.strategy_research?.status || "";
  const strategyLink = $("#stockStrategyLink");
  if (strategyLink) strategyLink.href = `stock-lab.html?market=${stockMarket}`;
  const stocks = data.recommendations || [];
  cards.replaceChildren(...stocks.map((stock, index) => renderCard(stock, index, stockMarket)));
  if (!stocks.length) {
    cards.innerHTML = `<p class="search-empty">${escapeHTML(data.warnings?.[0] || "수집된 추천 종목이 없습니다.")}</p>`;
  }
}

function renderStockRanking(data, stockMarket) {
  const list = $("#rankingList"), stocks = data.rankings || [];
  list.innerHTML = stocks.length ? stocks.map(stock => renderRanking(stock, stockMarket)).join("")
    : '<p class="search-empty">수집된 순위가 없습니다.</p>';
  list.querySelectorAll("[data-symbol]").forEach((button, index) => {
    button.addEventListener("click", () => openChart(stocks[index], stockMarket));
  });
}

function openChart(stock, stockMarket = market) {
  if(stock.chart_symbol)stock={...stock,symbol:stock.chart_symbol};
  detailStock=stock;detailMarket=stockMarket;detailDays=30;
  $("#chartTitle").textContent=`${stock.name || stock.symbol} 상세차트`;
  $("#chartPrice").innerHTML=`조회가 ${currency(stock.price, stockMarket)} · <span class="price-change ${stock.return_1d==null?"":Number(stock.return_1d)>=0?"up":"down"}">일간 ${pct(stock.return_1d)}</span>`;
  if(!$("#stockChartDialog").open)$("#stockChartDialog").showModal();
  window.StockInsights?.open(stock, stockMarket);
  const alert = $("#stockChartAlert");
  if (alert) alert.onclick = () => {
    if (window.location.hash === "#investments") {
      window.location.hash = "stockExplore";
      showStockView();
    }
    window.MarketAlerts?.setContext(stockMarket, stock.symbol);
  };
  selectStockInterval("1d");
}
async function selectStockInterval(interval) {
  detailNavigation.cancelDrag();
  const request=++detailRequest, stock=detailStock;detailInterval=interval;detailHistory=[];detailPlot=null;detailZoom=null;
  $("#periodTabs").querySelectorAll("button").forEach(button=>button.classList.toggle("active",button.dataset.days===String(detailDays)));
  $("#chartTooltip").hidden=true;$("#detailChart").hidden=true;$("#detailStats").innerHTML="";
  $("#candleTabs").querySelectorAll("button").forEach(button=>button.classList.toggle("active",button.dataset.interval===interval));
  $("#chartSymbol").textContent=`${stock.symbol} · ${window.ChartData.labels[interval]}`;
  $("#chartDataStatus").textContent=`${window.ChartData.labels[interval]} 불러오는 중…`;
  try {
    const data=await window.ChartData.loadStock(stock,detailMarket,interval);if(request!==detailRequest)return;
    detailHistory=data.rows;$("#detailChart").hidden=false;
    $("#chartDataStatus").textContent=`${data.source} · ${data.rows.length}개 ${window.ChartData.labels[interval]} · 시세 지연 가능 · 진행 중인 봉은 미확정`;
    scheduleChart();
  } catch(error) {
    if(request!==detailRequest)return;
    if((interval==="1d"||interval==="1w")&&stock.history?.length){detailHistory=window.ChartData.aggregate(stock.history.map(row=>({...row,timestamp:Date.parse(row.date),session:row.date})),interval);$("#detailChart").hidden=false;$("#chartDataStatus").textContent=`저장된 분석 시세 · ${window.ChartData.labels[interval]} · 최신 조회 실패: ${error.message}`;scheduleChart();}
    else $("#chartDataStatus").textContent=error.message;
  }
}
$("#candleTabs").addEventListener("click",event=>{const button=event.target.closest("button");if(button)selectStockInterval(button.dataset.interval)});
function chartPeriodChange(rows, index, interval) {
  const row = rows[index];
  if (!row) return null;
  let previous = index - 1;
  if (interval === "1h" || interval === "4h") {
    const sessionOf = item => item.session || String(item.date).slice(0, 10);
    const currentSession = sessionOf(row);
    while (previous >= 0 && sessionOf(rows[previous]) === currentSession) previous--;
  }
  const base = Number(rows[previous]?.price), close = Number(row.price);
  return Number.isFinite(base) && base > 0 && Number.isFinite(close) && close > 0
    ? (close / base - 1) * 100 : null;
}

function scheduleChart(hover=null){detailHoverIndex=hover;if(detailFrame!=null)return;detailFrame=requestAnimationFrame(()=>{detailFrame=null;drawChart(detailHoverIndex)})}
function drawChart(hover=null){
  if(!detailHistory.length)return;
  const all=detailHistory,{start,end}=detailZoom??window.ChartData.visibleRange(all,detailDays),rows=all.slice(start,end);
  if(!rows.length)return;
  const prices=rows.map(x=>+x.price),opens=rows.map(x=>+x.open||+x.price),highs=rows.map(x=>+x.high||+x.price),lows=rows.map(x=>+x.low||+x.price),volumes=rows.map(x=>+x.volume||0),full=all.map(x=>+x.price),e20=ema(full,20).map((v,i)=>i<19?null:v).slice(start, end),e50=ema(full,50).map((v,i)=>i<49?null:v).slice(start, end),bb=bands(full),upper=bb.upper.slice(start, end),lower=bb.lower.slice(start, end),middle=bb.middle.slice(start, end),rs=rsi(full).slice(start, end),mc=macd(full),ml=mc.line.map((v,i)=>i<34?null:v).slice(start, end),ms=mc.signal.map((v,i)=>i<34?null:v).slice(start, end),mh=mc.hist.map((v,i)=>i<34?null:v).slice(start, end);
  const canvas=$("#detailChart"),ratio=devicePixelRatio||1,rect=canvas.getBoundingClientRect(),width=Math.max(280,rect.width),height=Math.max(520,rect.height);canvas.width=Math.round(width*ratio);canvas.height=Math.round(height*ratio);const ctx=canvas.getContext("2d");ctx.setTransform(ratio,0,0,ratio,0,0);ctx.clearRect(0,0,width,height);const pad={left:64,right:18,top:20,bottom:22},priceBottom=height*.47,volTop=priceBottom+8,volBottom=height*.57,macdTop=height*.64,macdBottom=height*.77,rsiTop=height*.82,rsiBottom=height-pad.bottom,plotWidth=width-pad.left-pad.right,rangeValues=[...highs,...lows,...upper.filter(Boolean),...lower.filter(Boolean)],lo=Math.min(...rangeValues),hi=Math.max(...rangeValues),margin=(hi-lo||1)*.08,min=lo-margin,max=hi+margin,spread=max-min||1,space=plotWidth/rows.length,x=i=>pad.left+(i+.5)*space,y=v=>pad.top+(max-v)/spread*(priceBottom-pad.top);
  ctx.font="10px system-ui";ctx.textAlign="right";ctx.textBaseline="middle";for(let i=0;i<=4;i++){const gy=pad.top+i*(priceBottom-pad.top)/4;ctx.beginPath();ctx.moveTo(pad.left,gy);ctx.lineTo(width-pad.right,gy);ctx.strokeStyle="rgba(143,162,189,.13)";ctx.stroke();ctx.fillStyle="#7f93af";ctx.fillText(fmt(max-i*spread/4,2),pad.left-7,gy)}
  const plot=(values,color,map=y)=>{ctx.beginPath();let begun=false;values.forEach((v,i)=>{if(v==null)return;if(begun)ctx.lineTo(x(i),map(v));else{ctx.moveTo(x(i),map(v));begun=true}});ctx.strokeStyle=color;ctx.lineWidth=1.2;ctx.stroke()};plot(upper,"#a98bff");plot(lower,"#a98bff");plot(middle,"rgba(169,139,255,.45)");plot(e20,"#31d8c5");plot(e50,"#ffbf47");
  rows.forEach((_,i)=>{const up=prices[i]>=opens[i],color=up?"#ff6b78":"#4d8dff",cx=x(i),oy=y(opens[i]),cy=y(prices[i]);ctx.beginPath();ctx.moveTo(cx,y(highs[i]));ctx.lineTo(cx,y(lows[i]));ctx.strokeStyle=color;ctx.stroke();ctx.fillStyle=color;ctx.fillRect(cx-Math.max(1,space*.28),Math.min(oy,cy),Math.max(2,space*.56),Math.max(1.5,Math.abs(cy-oy)))});
  const vmax=Math.max(...volumes,1);rows.forEach((_,i)=>{ctx.fillStyle=prices[i]>=opens[i]?"rgba(255,107,120,.35)":"rgba(77,141,255,.35)";const h=volumes[i]/vmax*(volBottom-volTop);ctx.fillRect(x(i)-Math.max(1,space*.28),volBottom-h,Math.max(2,space*.56),h)});
  const macdRange=Math.max(...ml.map(Math.abs),...ms.map(Math.abs),...mh.map(Math.abs),1e-8),ym=v=>(macdTop+macdBottom)/2-v/macdRange*(macdBottom-macdTop)/2;ctx.beginPath();ctx.moveTo(pad.left,ym(0));ctx.lineTo(width-pad.right,ym(0));ctx.strokeStyle="rgba(143,162,189,.2)";ctx.stroke();mh.forEach((v,i)=>{if(v==null)return;ctx.fillStyle=v>=0?"rgba(49,216,197,.55)":"rgba(255,107,120,.55)";ctx.fillRect(x(i)-Math.max(1,space*.25),Math.min(ym(v),ym(0)),Math.max(2,space*.5),Math.max(1,Math.abs(ym(v)-ym(0))))});ctx.textAlign="right";ctx.textBaseline="middle";ctx.fillStyle="#7f93af";[-macdRange,0,macdRange].forEach(value=>ctx.fillText(window.ChartData.axisNumber(value),pad.left-7,ym(value)));plot(ml,"#4d8dff",ym);plot(ms,"#ffbf47",ym);
  const yr=v=>rsiTop+(100-v)/100*(rsiBottom-rsiTop);[0,30,50,70,100].forEach(v=>{ctx.beginPath();ctx.moveTo(pad.left,yr(v));ctx.lineTo(width-pad.right,yr(v));ctx.strokeStyle="rgba(143,162,189,.15)";ctx.stroke();ctx.fillStyle="#7f93af";ctx.textAlign="right";ctx.textBaseline="middle";ctx.fillText(String(v),pad.left-7,yr(v))});plot(rs,"#d481ff",yr);
  ctx.textAlign="left";ctx.textBaseline="top";ctx.fillStyle="#a8b8ce";ctx.fillText("MACD(12,26,9)",pad.left+5,macdTop+3);ctx.fillText("RSI(14)",pad.left+5,rsiTop+3);
  [0,Math.floor((rows.length-1)/2),rows.length-1].forEach((index,i)=>{ctx.textAlign=i===0?"left":i===2?"right":"center";ctx.fillText(rows[index].date,x(index),volBottom+5)});
  detailPlot={rows,start,pad,width,rsi:rs,macd:ml,signal:ms,hist:mh};$("#detailStats").innerHTML=metric("EMA20",currency(e20.at(-1),detailMarket))+metric("EMA50",currency(e50.at(-1),detailMarket))+metric("RSI",fmt(rs.at(-1),1))+metric("MACD",fmt(ml.at(-1),4))+metric("Signal",fmt(ms.at(-1),4))+metric("Histogram",fmt(mh.at(-1),4));
  if (window.StockInsights) {
    const { atrPct, adx } = window.StockInsights.trendMetrics(all.slice(0, end));
    $("#detailStats").insertAdjacentHTML("beforeend", metric("ATR% (14)", atrPct == null ? "—" : fmt(atrPct, 2) + "%")
      + metric("ADX (14)", fmt(adx, 1)));
  }
  if(hover!=null&&rows[hover]){const cx=x(hover);ctx.beginPath();ctx.moveTo(cx,pad.top);ctx.lineTo(cx,rsiBottom);ctx.strokeStyle="rgba(237,244,255,.3)";ctx.setLineDash([3,3]);ctx.stroke();ctx.setLineDash([])}
}

$("#chartClose").addEventListener("click",()=>$("#stockChartDialog").close());$("#stockChartDialog").addEventListener("click",e=>{if(e.target===e.currentTarget)e.currentTarget.close()});$("#periodTabs").addEventListener("click",e=>{const b=e.target.closest("button");if(!b)return;detailDays=b.dataset.days==="all"?"all":+b.dataset.days;detailZoom=null;detailNavigation.cancelDrag();$("#chartTooltip").hidden=true;$("#periodTabs").querySelectorAll("button").forEach(x=>x.classList.toggle("active",x===b));scheduleChart()});
const detailNavigation = window.ChartData.bindChartNavigation($("#detailChart"), () => ({
  plot: detailPlot, range: detailZoom ?? window.ChartData.visibleRange(detailHistory, detailDays), total: detailHistory.length,
}), range => {
  detailZoom = range;
  $("#periodTabs").querySelectorAll("button").forEach(button => button.classList.remove("active"));
  $("#chartTooltip").hidden = true;
  scheduleChart();
}, () => {
  $("#chartTooltip").hidden = true;
  scheduleChart();
});
$("#stockChartDialog").addEventListener("close", detailNavigation.cancelDrag);
$("#detailChart").addEventListener("pointermove",event=>{if(!detailPlot||detailNavigation.isDragging())return;const rect=event.currentTarget.getBoundingClientRect(),local=event.clientX-rect.left,index=Math.max(0,Math.min(detailPlot.rows.length-1,Math.round((local-detailPlot.pad.left)/(detailPlot.width-detailPlot.pad.left-detailPlot.pad.right)*(detailPlot.rows.length-1)))),row=detailPlot.rows[index],tip=$("#chartTooltip");const change = chartPeriodChange(detailHistory, detailPlot.start + index, detailInterval);
const changeLabel = detailInterval === "1w" ? "전주 종가 대비" : "전 거래일 종가 대비";
const changeClass = change === null ? "" : `price-change ${change >= 0 ? "up" : "down"}`;
scheduleChart(index);tip.innerHTML=`<strong>${row.date}</strong><span>${changeLabel} <b class="${changeClass}">${pct(change)}</b></span><span>시가 ${currency(+row.open,detailMarket)} · 고가 ${currency(+row.high,detailMarket)}</span><span>저가 ${currency(+row.low,detailMarket)} · 종가 ${currency(+row.price,detailMarket)}</span><span>거래량 ${fmt(+row.volume,0)} · RSI ${fmt(detailPlot.rsi[index],1)}</span><span>MACD ${fmt(detailPlot.macd[index],4)} · Signal ${fmt(detailPlot.signal[index],4)}</span>`;tip.hidden=false;tip.style.left=`${Math.max(8,Math.min(rect.width-234,local+13))}px`;tip.style.top="18px"});$("#detailChart").addEventListener("pointerleave",()=>{$("#chartTooltip").hidden=true;scheduleChart()});window.addEventListener("resize",()=>{if($("#stockChartDialog").open)scheduleChart()});

const settingsDialog=$("#stockSettingsDialog"), sectorsKey="stock-sectors-v1", emailKey="stock-email-recipients-v1";
function selectedSectorIds(){return [...$("#stockSectorOptions").querySelectorAll("input:checked")].map(input=>input.value)}
function setSettingsStatus(message,error=false){const node=$("#stockSettingsStatus");node.textContent=message;node.classList.toggle("error",error)}
function validEmailList(value){const addresses=value.split(/[,;\n]+/).map(item=>item.trim()).filter(Boolean);return addresses.length>0&&addresses.every(item=>/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(item))}
let settingsMarket;
function renderStockSettings(stockMarket = market){
  settingsMarket = stockMarket;
  const options=report?.sector_options?.length?report.sector_options:sectorFallback;
  const member=window.CoinAuth?.profile, stored=localStorage.getItem(sectorsKey), selected=member?.sector_ids||(stored!==null?stored.split(",").filter(Boolean):(report?.selected_sectors||[]));
  $("#stockSectorOptions").innerHTML=options.map(item=>`<label><input type="checkbox" value="${escapeHTML(item.id)}" ${selected.includes(item.id)?"checked":""}><span>${escapeHTML(item.label)}</span></label>`).join("");
  const us = stockMarket === "us", term = us ? "티커" : "종목코드";
  $("#stockHoldingsLabel").textContent = `${marketLabels[stockMarket]} 보유종목`;
  $("#stockHoldings").placeholder = us ? "AAPL|애플\nNVDA|엔비디아" : "005930|삼성전자\n000660|SK하이닉스";
  $("#stockHoldingsHelp").innerHTML = `${term}만 입력하거나 <code>${term}|표시명</code> 형식으로 입력하세요. 보유목록은 뉴스 검색에만 사용하며 대시보드 JSON에는 공개하지 않습니다.`;
  $("#stockHoldings").value=(member?.[stockMarket==="us"?"holdings_us":"holdings_kr"]??localStorage.getItem(`stock-holdings-${stockMarket}-v1`))||"";
  $("#stockEmailRecipients").value=(member?.stock_email??localStorage.getItem(emailKey))||"";
  $("#saveStockSettings").disabled=!window.CoinAuth?.user;
  setSettingsStatus(window.CoinAuth?.user?"저장하면 GitHub Actions 설정 없이 다음 자동 분석과 오전 7시 30분 메일부터 적용됩니다.":"자동 적용하려면 먼저 로그인해 주세요.",!window.CoinAuth?.user);
}
$("#stockSettingsOpen").addEventListener("click",()=>{renderStockSettings();settingsDialog.showModal()});
$("#stockSettingsClose").addEventListener("click",()=>settingsDialog.close());
settingsDialog.addEventListener("click",event=>{if(event.target===settingsDialog)settingsDialog.close()});
$("#saveStockSettings").addEventListener("click",async event=>{if(!window.CoinAuth?.user){setSettingsStatus("자동 적용하려면 먼저 로그인해 주세요.",true);return}const holdings=$("#stockHoldings").value.trim(),sector_ids=selectedSectorIds(),stock_email=$("#stockEmailRecipients").value.trim();if(!validEmailList(stock_email)){setSettingsStatus("수신 메일 주소를 올바르게 입력해 주세요. 여러 주소는 쉼표나 줄바꿈으로 구분할 수 있습니다.",true);return}const button=event.currentTarget,original=button.textContent;button.disabled=true;button.textContent="저장 중…";try{const saved=await window.CoinAuth.savePreferences({[settingsMarket==="us"?"holdings_us":"holdings_kr"]:holdings,sector_ids,stock_email});redrawHoldings(saved);setSettingsStatus("저장 완료. GitHub Actions 설정 없이 다음 자동 분석과 오전 7시 30분 메일부터 적용됩니다.")}catch(error){setSettingsStatus(`회원 설정 저장 실패: ${error.message}`,true)}finally{button.disabled=false;button.textContent=original}});
document.addEventListener("keydown",event=>{if(event.key==="Escape"&&settingsDialog.open)settingsDialog.close()});
function renderHoldingsMarket() {
  holdingsPicker.querySelectorAll("[data-holdings-market]").forEach(button => {
    button.setAttribute("aria-pressed", String(button.dataset.holdingsMarket === holdingsMarket));
  });
  $("#portfolioAgenda").dataset.holdingsMarket = holdingsMarket;
  if (activeView) loadHoldingsCatalog();
  redrawHoldings();
  window.dispatchEvent(new CustomEvent("stock-holdings-market-change", { detail: holdingsMarket }));
}

function renderInvestmentAccess(user) {
  $("#stockInvestmentLogin").hidden = Boolean(user);
  $("#stockHoldingsSection").hidden = !user;
  $("#portfolioRefresh").hidden = !user;
  if (!user) $("#portfolioRefreshStatus").textContent = "";
}

holdingsPicker.addEventListener("click", event => {
  const next = event.target.closest("[data-holdings-market]")?.dataset.holdingsMarket;
  if (!supportedMarket(next) || next === holdingsMarket) return;
  holdingsMarket = next;
  holdingsTheme = "";
  try { localStorage.setItem(holdingsPreference, next); } catch {}
  renderHoldingsMarket();
});
$("#portfolioRefresh").addEventListener("click", refreshPortfolio);
$("#stockInvestmentLoginOpen").addEventListener("click", () => window.CoinAuth?.open("login"));
window.addEventListener("coin-auth-change", event => {
  const { user, profile } = event.detail || {};
  renderInvestmentAccess(user);
  if (!user) holdingsTheme = "";
  portfolio = user ? window.CoinAuth?.portfolio : null;
  if (activeView) loadHoldingsCatalog();
  redrawHoldings(profile);
});
window.addEventListener("kis-portfolio-sync", event => {
  portfolio = window.CoinAuth?.user ? event.detail : null;
  redrawHoldings();
});
holdingsThemeSelect.addEventListener("change", () => {
  holdingsTheme = holdingsThemeSelect.value;
  renderPortfolio(portfolio);
  renderManualHoldings(window.CoinAuth?.profile);
});
let activeView;
renderInvestmentAccess(window.CoinAuth?.user);
renderHoldingsMarket();

const workbenchHost = $("#stockWorkbenchHost");
const workbenchTemplate = $("#stockWorkbench").cloneNode(true);
const marketResearchHost = $("#stockMarketResearchHost");
const marketResearchTemplate = $("#stockMarketResearchTemplate");
const workbenches = new Map();

function showWorkbench(stockMarket) {
  if (!window.StockLookup || !window.StockWorkbench) return null;
  let view = workbenches.get(stockMarket);
  if (!view) {
    const root = workbenchTemplate.cloneNode(true);
    const research = document.createElement("div");
    research.append(marketResearchTemplate.content.cloneNode(true));
    if (stockMarket === "us") {
      $("[data-lookup-title]", root).textContent = "개별검색 · 미국주식";
      $("[data-lookup-help]", root).textContent = "NASDAQ·NYSE·NYSE American 종목을 한글·영문명 또는 티커로 검색하세요.";
      $("#stockSearchInput", root).placeholder = "예: 엔비디아, NVDA";
    }
    let workbench;
    const open = stock => openChart(stock, stockMarket);
    const lookup = window.StockLookup.create(root, stockMarket, () => workbench.openLookup());
    workbench = window.StockWorkbench.create(root, stockMarket, lookup, research);
    view = { root, research, workbench, open, data: {} };
    workbenches.set(stockMarket, view);
    workbenchHost.replaceChildren(root);
    marketResearchHost.replaceChildren(research);
    workbench.render(view.data, open);
    lookup.bind({ getReport: () => view.data, openChart: open });
  } else {
    workbenchHost.replaceChildren(view.root);
    marketResearchHost.replaceChildren(view.research);
  }
  return view;
}

function loadReport(stockMarket) {
  if (!marketReports.has(stockMarket)) {
    marketReports.set(stockMarket, fetch(`data/stocks-${stockMarket}.json?v=${Date.now()}`).then(response => {
      if (!response.ok) throw new Error(`${marketLabels[stockMarket]} 주식 분석 파일을 불러오지 못했습니다.`);
      return response.json();
    }).catch(error => {
      marketReports.delete(stockMarket);
      throw error;
    }));
  }
  return marketReports.get(stockMarket);
}

function resetOverview(stockMarket) {
  report = null;
  $("#setupPanel").hidden = true;
  $("#stockStatus").textContent = "데이터 확인 중";
  $("#stockStatus").className = "stock-status";
  $("#generatedAt").textContent = "—";
  $("#marketEyebrow").textContent = stockMarket === "us" ? "US MARKET REGIME" : "KOREA MARKET REGIME";
  $("#marketTitle").textContent = `${marketLabels[stockMarket]} 시장 분석 중`;
  $("#marketSummary").textContent = "주식 분석자료를 불러오고 있습니다.";
  $("#benchmarkSymbol").textContent = stockMarket === "us" ? "SPY" : "KODEX 200";
  $("#benchmarkPrice").textContent = "—";
  $("#marketScore").textContent = "—";
  $("#scoreRing").style.background = "";
  for (const id of ["marketReasons", "benchmarkMetrics", "stockMarketContext", "methodologyIntro", "methodologyItems", "methodologyDecision", "warnings", "sources"]) {
    $("#" + id).replaceChildren();
  }
  const benchmark = $("#benchmarkCard");
  benchmark.onclick = benchmark.onkeydown = null;
  benchmark.setAttribute("tabindex", "-1");
  const canvas = $("#benchmarkChart");
  canvas.width = canvas.width; // Reset the previous benchmark drawing.
}

let marketRequest = 0;
async function updateMarket(stockMarket) {
  const request = ++marketRequest;
  market = stockMarket;
  document.body.dataset.stockMarket = stockMarket;
  marketPicker.querySelectorAll("[data-market]").forEach(button => {
    button.setAttribute("aria-pressed", String(button.dataset.market === stockMarket));
  });
  resetOverview(stockMarket);

  const message = '<p class="search-empty">분석자료를 불러오는 중…</p>';
  $("#recommendations").innerHTML = message;
  $("#rankingList").innerHTML = message;
  $("#screenedCount").textContent = "—";
  const view = showWorkbench(stockMarket);
  try {
    const data = await loadReport(stockMarket);
    if (request !== marketRequest) return;
    if ($("#stockExplore").hidden) return;
    renderOverview(data);
    renderRecommendations(data, stockMarket);
    renderStockRanking(data, stockMarket);
    if (view && view.data !== data) {
      view.data = data;
      view.workbench.render(data, view.open);
    }
  } catch {
    if (request !== marketRequest) return;
    const error = `${marketLabels[stockMarket]} 주식 분석자료를 불러오지 못했습니다.`;
    for (const id of ["recommendations", "rankingList"]) {
      $("#" + id).innerHTML = `<p class="search-empty">${escapeHTML(error)}</p>`;
    }
    $("#stockStatus").textContent = "데이터 오류";
    $("#stockStatus").className = "stock-status error";
    $("#marketTitle").textContent = `${marketLabels[stockMarket]} 시장`;
    $("#marketSummary").textContent = error;
  }
}

marketPicker.addEventListener("click", event => {
  const next = event.target.closest("[data-market]")?.dataset.market;
  if (!supportedMarket(next) || (next === market && !$("#stockStatus").classList.contains("error"))) return;
  try { localStorage.setItem(marketPreferences, next); } catch {}
  updateMarket(next);
});
function showStockView() {
  const investments = window.location.hash === "#investments";
  if (activeView === investments) return;
  activeView = investments;
  $("#stockExplore").hidden = investments;
  $("#investments").hidden = !investments;
  $("#stockSettingsOpen").hidden = investments;
  $("#stockTimestamp").hidden = investments;
  const links = [$("#stockExploreNav"), $("#stockInvestmentsNav")];
  links.forEach((link, index) => {
    const active = index === Number(investments);
    link.classList.toggle("active", active);
    if (active) link.setAttribute("aria-current", "page");
    else link.removeAttribute("aria-current");
  });
  document.title = `${investments ? "내투자현황" : "주식탐색"} · Market Signal Desk`;
  if (investments) loadHoldingsCatalog();
  else if (!report) updateMarket(market);
}

window.addEventListener("hashchange", showStockView);
showStockView();

if (supportedMarket(requestedMarket)) {
  const url = new URL(window.location.href);
  url.searchParams.delete("market");
  try { localStorage.setItem(marketPreferences, market); } catch {}
  window.history.replaceState(null, "", url);
}
