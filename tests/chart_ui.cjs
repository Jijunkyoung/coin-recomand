// Offline DOM integration: npm install --prefix /tmp/chart-dom linkedom
// NODE_PATH=/tmp/chart-dom/node_modules node tests/chart_ui.cjs
const {parseHTML}=require('linkedom'),vm=require('node:vm'),fs=require('node:fs'),assert=require('node:assert/strict');
const tick=()=>new Promise(resolve=>setTimeout(resolve,15));
(async()=>{
 for(const market of ['kr','us','coin']){
  const name=market==='coin'?'index.html':'stocks.html';
  const {window}=parseHTML(fs.readFileSync('docs/'+name,'utf8')),document=window.document,labels=[];
  window.location={href:'',hash:market==='coin'?'':'#investments'};window.HTMLElement.prototype.showModal=function(){this.open=true};window.HTMLElement.prototype.close=function(){this.open=false};
  window.HTMLElement.prototype.getBoundingClientRect=function(){return {width:900,height:620,left:0,top:0}};
  const ctx=new Proxy({fillText:text=>labels.push(String(text))},{get:(target,key)=>key in target?target[key]:()=>{},set:(target,key,value)=>(target[key]=value,true)});
  window.HTMLCanvasElement.prototype.getContext=()=>ctx;
  const makeRows=interval=>Array.from({length:200},(_,i)=>{const timestamp=Date.parse('2026-01-01T00:00:00Z')+i*(interval.endsWith('h')?3600000:86400000),session=new Date(timestamp).toISOString().slice(0,10),price=100+Math.sin(i/5)*10;return {timestamp,session,date:session,open:price-1,high:price+2,low:price-2,price,volume:1000+i}});
  let refreshes=0,checks=0,failRefresh=false;
  window.CoinAuth={user:{id:'owner'},stockChart:async body=>({rows:makeRows(body.interval),source:'fixture'}),coinChart:async body=>({rows:makeRows(body.interval),source:'fixture'}),syncBrokerageHoldings:async({force})=>{assert.equal(force,true);if(failRefresh)throw new Error('조회 오류 예시');refreshes++;return{}},tossSyncStatus:async()=>{checks++;return{synced_at:'2026-10-06T00:00:05Z'}}};
  const holdingSymbol=market==='kr'?'005930':'AAPL';
  window.StockThemeCatalog={
   symbolKey:symbol=>symbol,
   load:async()=>({bySymbol:new Map([[holdingSymbol,{themes:['test']}]]),labels:{test:'테스트 테마'}}),
  };
  const context=vm.createContext({window,document,CustomEvent:window.CustomEvent,Date,Intl,Map,console,devicePixelRatio:1,requestAnimationFrame:fn=>setTimeout(fn,0),setTimeout:(fn,ms)=>setTimeout(fn,Math.min(ms,20)),clearTimeout,setInterval:()=>0,fetch:()=>new Promise(()=>{}),URLSearchParams,localStorage:{getItem:()=>JSON.stringify({overview:market}),setItem:()=>{}},location:window.location});
  vm.runInContext(fs.readFileSync('docs/chart-data.js','utf8'),context);vm.runInContext(fs.readFileSync('docs/'+(name==='index.html'?'app.js':'stock.js'),'utf8'),context);
  if(name!=='index.html'){
   context.contextFixture={market_context:{sentiment:{kind:'proxy',label:'국내 공포·탐욕 · 자체 산출',score:0,rating:'극도의 공포',date:'2026-11-19',source:'Test source',source_url:'https://example.invalid',notice:'CNN 공표값 미수집',stale:true,history:[{date:'2026-11-18',value:10},{date:'2026-11-19',value:0}],components:[]},indicators:[{id:'vix',label:'VIX',value:null,unit:'pt',source:'<img src=x>',source_url:'javascript:alert(1)',note:'자료 없음'}]}};
   vm.runInContext('renderMarketContext(contextFixture)',context);await tick();
   const panel=document.querySelector('#stockMarketContext');
   assert.equal(panel.querySelector('[role="meter"]').getAttribute('aria-valuenow'),'0','genuine zero is a valid index value');
   assert.match(panel.textContent,/자체 산출/);assert.match(panel.textContent,/CNN 공표값 미수집/);assert.match(panel.textContent,/오래된 관측/);
   assert.match(panel.querySelector('.context-value').textContent,/미수집/);
   assert.equal(panel.querySelector('img'),null);assert.equal(panel.querySelector('a[href^="javascript:"]'),null);
   vm.runInContext('contextFixture.market_context.sentiment.score=null;renderMarketContext(contextFixture)',context);
   assert.equal(panel.querySelector('[role="meter"]'),null,'missing sentiment is not zero or neutral');
   assert.match(panel.querySelector('.stock-sentiment-score').textContent,/미수집/);
  }
  if(name==='index.html'){
   window.CoinAuth.user={id:'owner'};context.upbitFixture={source:'local_pc',configured:true,complete:false,observed_at:'2026-11-28T00:10:00Z',synced_at:'2026-11-28T00:10:00Z',positions:[{symbol:'UNKNOWN',quantity:1,current_price:null,evaluation_amount:null,profit_loss:null},{symbol:'BTC',quantity:1,current_price:100,evaluation_amount:100,profit_loss:10}]};
   vm.runInContext('renderUpbitPortfolio(upbitFixture)',context);assert.match(document.querySelector('#upbitPortfolio').textContent,/미확정/);assert.match(document.querySelector('.crypto-portfolio-row').textContent,/BTC/);
   window.CoinAuth.user=null;vm.runInContext('renderUpbitPortfolio(upbitFixture)',context);assert.equal(document.querySelector('#upbitPortfolio').hidden,true);
   vm.runInContext("openDetailChart({symbol:'BTC',market:'KRW-BTC',name:'BTC',price:100})",context);
  }
  else{
   context.sample={positions:[{broker:'toss',market,symbol:market==='kr'?'005930':'AAPL',name:'테스트종목',quantity:3,current_price:100,evaluation_amount:300,profit_loss:5,currency:market==='kr'?'KRW':'USD'}],synced_at:'2026-10-06T00:00:00Z',connections:{toss:{source:'direct',configured:true,ok:true}}};
   const find = selector => document.querySelector(selector);
   const visit = hash => {
    window.location.hash = hash;
    window.dispatchEvent(new window.Event('hashchange'));
   };
   assert.equal(find('#investments').hidden, false, 'investment direct link opens the investment tab');
   assert.equal(find('#stockExplore').hidden, true);
   assert.equal(find('#stockInvestmentsNav').getAttribute('aria-current'), 'page');
   assert.equal(find('#stockValueHistory').closest('main').id, 'investments');
   assert.equal(find('#accountPortfolio').closest('main').id, 'investments');
   window.CoinAuth.portfolio = context.sample;
   window.dispatchEvent(new window.CustomEvent('kis-portfolio-sync', { detail:context.sample }));
   assert.match(find('#accountPortfolio').textContent, /테스트종목/);
   await tick();
   assert.match(find('#stockHoldingsTheme').textContent, /테스트 테마 \(1\)/);
   assert.match(find('#accountPortfolio .portfolio-theme-cell').textContent, /테스트 테마/);
   const holding = context.sample.positions[0];
   context.sample.positions = [
    { ...holding, name:'가종목', current_price:9, daily_change_rate:0, evaluation_amount:100 },
    { ...holding, name:'나종목', current_price:'51', daily_change_rate:-2, evaluation_amount:300 },
    { ...holding, name:'다종목', current_price:null, daily_change_rate:null, evaluation_amount:200 },
   ];
   window.dispatchEvent(new window.CustomEvent('kis-portfolio-sync', { detail:context.sample }));
   const priceHeader = find('[data-portfolio-sort="current_price"]');
   const order = () => [...document.querySelectorAll('.portfolio-stock-name')].map(button => button.textContent);
   assert.deepEqual(order(), ['나종목','다종목','가종목'], 'holdings default to highest portfolio value');
   priceHeader.click();
   assert.deepEqual(order(), ['나종목','가종목','다종목'], 'prices sort numerically with missing prices last');
   assert.equal(priceHeader.parentElement.getAttribute('aria-sort'),'descending');
   priceHeader.click();
   assert.deepEqual(order(), ['가종목','나종목','다종목'], 'second click reverses price order');
   find('[data-portfolio-sort="daily_change_rate"]').click();
   assert.deepEqual(order(), ['가종목','나종목','다종목'], 'zero daily change remains sortable');
   find('[data-portfolio-sort="name"]').click();
   assert.deepEqual(order(), ['가종목','나종목','다종목']);
   find('[data-portfolio-sort="name"]').click();
   assert.deepEqual(order(), ['다종목','나종목','가종목']);
   context.sample.positions = [holding];
   window.dispatchEvent(new window.CustomEvent('kis-portfolio-sync', { detail:context.sample }));
   const selector = find('#stockHoldingsTheme');
   Object.defineProperty(selector,'value',{configurable:true,value:'test'});
   selector.dispatchEvent(new window.Event('change'));
   assert.match(find('#accountPortfolio').textContent, /테스트종목/);
   const otherMarket = market === 'kr' ? 'us' : 'kr';
   find(`[data-holdings-market="${otherMarket}"]`).click();
   assert.doesNotMatch(find('#accountPortfolio').textContent, /테스트종목/);
   find(`[data-holdings-market="${market}"]`).click();
   visit('#stockExplore');
   assert.equal(find('#investments').hidden, true);
   assert.equal(find('#stockExplore').hidden, false);
   assert.equal(find('#stockExploreNav').getAttribute('aria-current'), 'page');
   visit('#investments');
   assert.match(find('#accountPortfolio').textContent, /테스트종목/);
   const refresh = find('#portfolioRefresh');
   assert.ok(refresh.closest('.stock-investment-heading'));
   assert.equal(refresh.hidden,false);
   assert.equal(refresh.textContent,'새로고침');
   failRefresh=true;
   refresh.click();await tick();
   assert.match(find('#portfolioRefreshStatus').textContent,/조회 오류 예시/);
   assert.equal(refresh.disabled,false);
   failRefresh=false;
   refresh.click();refresh.click();await tick();assert.equal(refreshes,1);
   assert.match(find('#portfolioRefreshStatus').textContent,/갱신 완료/);
   window.PortfolioExcel={download:async()=>{throw new Error('엑셀 양식 조회 실패');}};
   document.querySelector('#portfolioDownloadExcel').click();await tick();
   assert.equal(document.querySelector('#portfolioDownloadExcel').disabled,false,'export failure restores the download button');
   assert.match(document.querySelector('#portfolioExportStatus').textContent,/엑셀 양식 조회 실패/);
   window.PortfolioExcel.download=async()=>({days:2,records:3});
   document.querySelector('#portfolioDownloadExcel').click();await tick();
   assert.match(document.querySelector('#portfolioExportStatus').textContent,/2일 · 3개/);
   find('.portfolio-stock-name').click();
  }
  if (name === 'stocks.html') {
   const change=(index,interval)=>vm.runInContext(`chartPeriodChange([{price:100,session:"2026-01-01"},{price:110,session:"2026-01-02"},{price:120,session:"2026-01-02"}],${index},"${interval}")`,context);
   assert.equal(change(0,'1d'),null,'no prior close');
   assert.ok(Math.abs(change(1,'1d')-10)<1e-8);
   assert.ok(Math.abs(change(1,'1w')-10)<1e-8);
   assert.ok(Math.abs(change(2,'1h')-20)<1e-8,'intraday bars use the previous trading day close');
   assert.ok(Math.abs(change(2,'4h')-20)<1e-8);
  }
  await tick();assert.equal(document.querySelector('#detailChart').hidden,false);assert.equal(document.querySelector('#'+(name==='index.html'?'chartDialog':'stockChartDialog')).open,true);
  if (name === 'stocks.html') {
   const hover = new window.Event('pointermove');
   Object.assign(hover,{clientX:450});
   document.querySelector('#detailChart').dispatchEvent(hover);
   assert.match(document.querySelector('#chartTooltip').textContent,/전 거래일 종가 대비 [+-]?[0-9.]+%/);
  }
  for(const interval of ['1h','4h','1w','1d']){
   document.querySelector(`[data-interval="${interval}"]`).click();await tick();assert.match(document.querySelector('#chartDataStatus').textContent,name==='index.html'?/업비트/:/fixture/);assert.match(document.querySelector('#detailStats').textContent,/MACD/);
  }
  for(const value of ['0','30','50','70','100'])assert.ok(labels.includes(value),name+' RSI scale '+value);assert.ok(labels.includes('MACD(12,26,9)'));
  const canvas=document.querySelector('#detailChart'),tabs=document.querySelector('#periodTabs');
  const timestamps=()=>vm.runInContext('detailPlot.rows.map(row=>row.timestamp)',context);
  let captured=null;
  canvas.setPointerCapture=id=>{captured=id;};
  canvas.hasPointerCapture=id=>captured===id;
  canvas.releasePointerCapture=()=>{captured=null;};
  const pointer=(type,clientX,extra={})=>{
   const event=new window.Event(type,{bubbles:true,cancelable:true});
   Object.assign(event,{clientX,pointerId:1,pointerType:'mouse',button:0,buttons:1,...extra});
   canvas.dispatchEvent(event);
   return event.defaultPrevented;
  };
  const wheel=(deltaY, clientX, extra={})=>{
   const event=new window.Event('wheel',{bubbles:true,cancelable:true});
   Object.assign(event,{deltaY,deltaX:0,deltaMode:0,clientX,...extra});
   canvas.dispatchEvent(event);
   return event.defaultPrevented;
  };
  tabs.querySelector('[data-days="all"]').click();await tick();
  const full=timestamps(),anchor=.25;
  const cursor=vm.runInContext('detailPlot.pad.left+(detailPlot.width-detailPlot.pad.left-detailPlot.pad.right)*.25',context);
  assert.equal(full.length,200);
  assert.equal(wheel(-120,5),false,'axis margin should still scroll normally');
  assert.equal(wheel(-120,cursor,{ctrlKey:true}),false,'browser zoom remains available');
  assert.equal(wheel(-120,cursor),true);await tick();
  const zoomed=timestamps();
  assert.ok(zoomed.length<full.length);
  assert.ok(zoomed.at(-1)<full.at(-1),'zoomed range may end before the latest candle');
  assert.equal(vm.runInContext('(detailPlot.macdLine ?? detailPlot.macd).length',context),zoomed.length,'indicators end at the zoomed candle');
  const anchored=full.indexOf(zoomed[Math.floor(zoomed.length*anchor)]);
  assert.ok(Math.abs(anchored-Math.floor(full.length*anchor))<=1,'wheel zoom follows the pointer');
  assert.equal(tabs.querySelector('.active'),null,'custom range deselects the preset');
  assert.equal(wheel(120,cursor),true);await tick();
  assert.ok(timestamps().length>zoomed.length);
  for(let i=0;i<18;i++)wheel(-120,cursor);
  await tick();assert.equal(timestamps().length,3,'fast wheel input is bounded');
  tabs.querySelector('[data-days="30"]').click();await tick();
  assert.equal(timestamps().length,31);
  assert.equal(timestamps().at(-1),full.at(-1));
  const original=timestamps();
  assert.equal(pointer('pointerdown',cursor,{button:2}),false);
  assert.equal(pointer('pointerdown',cursor),true);
  assert.equal(captured,1);
  pointer('pointermove',cursor+160);await tick();
  assert.equal(timestamps().length,original.length);
  assert.ok(timestamps()[0]<original[0],'dragging right reveals earlier candles');
  assert.equal(document.querySelector('#chartTooltip').hidden,true);
  pointer('pointermove',cursor+10000);await tick();
  assert.equal(timestamps()[0],full[0],'drag bounds stop at the earliest candle');
  pointer('pointermove',cursor-160);await tick();
  assert.equal(timestamps().at(-1),full.at(-1),'dragging left returns to the newest candles');
  pointer('pointerup',cursor,{buttons:0});assert.equal(captured,null);
  pointer('pointermove',cursor+200,{buttons:0});await tick();
  assert.equal(timestamps()[0],original[0],'hover after release does not pan');
  pointer('pointerdown',cursor);
  pointer('pointercancel',cursor,{buttons:0});assert.equal(captured,null);
  wheel(-120,cursor);await tick();
  document.querySelector('[data-interval="1w"]').click();await tick();
  assert.equal(vm.runInContext('detailZoom',context),null,'switching the interval clears the zoom');
  assert.equal(tabs.querySelector('.active').dataset.days,'30');
  if(name!=='index.html'){
   vm.runInContext("sample.connections.toss={source:'local_pc',configured:true,ok:true,synced_at:'2026-10-06T00:00:00Z'};renderPortfolio(sample)",context);document.querySelector('#portfolioRefresh').click();await new Promise(resolve=>setTimeout(resolve,80));assert.equal(window.location.href,'coin-toss-sync://run');assert.equal(checks,1);assert.equal(refreshes,2);assert.match(document.querySelector('#portfolioRefreshStatus').textContent,/갱신 완료/);
   // A newer selected timeframe must win when earlier responses arrive late.
   let resolveOld;window.CoinAuth.stockChart=body=>body.interval==='1h'?new Promise(resolve=>resolveOld=resolve):Promise.resolve({rows:makeRows(body.interval),source:'new-selection'});
   vm.runInContext("detailStock={...detailStock,symbol:'NEW'};selectStockInterval('1h');selectStockInterval('4h')",context);await tick();resolveOld({rows:makeRows('1h'),source:'stale-response'});await tick();assert.match(document.querySelector('#chartDataStatus').textContent,/new-selection/);
   window.CoinAuth.user = null;
   window.dispatchEvent(new window.CustomEvent('coin-auth-change', { detail:{user:null} }));
   assert.equal(document.querySelector('#portfolioRefresh').hidden,true);
   assert.equal(document.querySelector('#stockInvestmentLogin').hidden, false);
   assert.equal(document.querySelector('#stockHoldingsSection').hidden, true);
   assert.equal(document.querySelector('#accountPortfolio').textContent, '');

  }
  console.log(market+': chart intervals, wheel zoom, horizontal drag and range reset passed');
 }
})().catch(error=>{console.error(error);process.exitCode=1});
