(function () {
  "use strict";

  const sectors = [
    ["defense", "방산"], ["semiconductor", "반도체"], ["energy", "에너지"],
    ["ai_platform", "AI·플랫폼"], ["mobility", "자동차·모빌리티"], ["bio", "바이오·헬스케어"],
    ["finance", "금융"], ["consumer", "소비·유통"], ["shipbuilding", "조선·기계"],
  ];
  const config = window.COIN_RECOMAND_SUPABASE || {};
  const configured = Boolean(config.url && config.anonKey && window.supabase?.createClient);
  const client = configured ? window.supabase.createClient(config.url, config.anonKey, {
    auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true },
  }) : null;
  let user = null;
  let profile = null;
  let portfolio = null;
  let portfolioSync = null;
  let upbitPortfolio = null;
  let upbitPortfolioSync = null;
  let upbitLocalRunning = false;

  const escapeHTML = value => String(value ?? "").replace(/[&<>'"]/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;","'":"&#39;",'"':"&quot;"}[c]));
  const local = key => localStorage.getItem(key) || "";
  const defaultProfile = () => ({
    holdings_us: local("stock-holdings-us-v1"),
    holdings_kr: local("stock-holdings-kr-v1"),
    sector_ids: local("stock-sectors-v1").split(",").filter(Boolean),
    coin_email: local("coin-signal-email-recipients"),
    stock_email: local("stock-email-recipients-v1"),
  });

  const actions = document.createElement("div");
  actions.id = "authActions";
  actions.className = "auth-actions";
  document.querySelector(".top-actions")?.prepend(actions);
  document.body.insertAdjacentHTML("beforeend", `
    <dialog id="authDialog" class="auth-dialog" aria-labelledby="authTitle">
      <div class="auth-shell">
        <div class="dialog-head"><div><span class="eyebrow">MEMBER ACCOUNT</span><h2 id="authTitle">회원 로그인</h2><p id="authSubtitle">회원별 보유주식과 관심분야를 안전하게 저장합니다.</p></div><button type="button" id="authClose" class="dialog-close" aria-label="닫기">×</button></div>
        <div id="authGuest">
          <div class="auth-tabs" role="tablist"><button type="button" data-auth-mode="login" class="active">로그인</button><button type="button" data-auth-mode="signup">회원가입</button></div>
          <form id="loginForm" class="auth-panel"><label class="auth-field">이메일<input id="loginEmail" type="email" autocomplete="email" required></label><label class="auth-field">비밀번호<input id="loginPassword" type="password" autocomplete="current-password" minlength="8" required></label><button class="auth-submit" type="submit">로그인</button></form>
          <form id="signupForm" class="auth-panel" hidden><label class="auth-field">이메일<input id="signupEmail" type="email" autocomplete="email" required></label><label class="auth-field">비밀번호<input id="signupPassword" type="password" autocomplete="new-password" minlength="8" required></label><label class="auth-field">비밀번호 확인<input id="signupPasswordConfirm" type="password" autocomplete="new-password" minlength="8" required></label><button class="auth-submit" type="submit">확인메일 받고 가입하기</button><p class="auth-help">메일의 인증 링크를 누른 뒤 이 페이지로 돌아오면 로그인이 완료됩니다.</p></form>
        </div>
        <form id="profileForm" class="auth-panel" hidden>
          <p id="profileAccountEmail" class="profile-email"></p>
          <div class="profile-grid"><label class="auth-field">코인 보고서 수신목록<textarea id="profileCoinEmail" rows="3" placeholder="coin@example.com&#10;team@example.com"></textarea></label><label class="auth-field">주식 보고서 수신목록<textarea id="profileStockEmail" rows="3" placeholder="stock@example.com&#10;team@example.com"></textarea></label></div>
          <div class="profile-grid"><label class="auth-field">미국 보유주식<textarea id="profileHoldingsUs" rows="4" placeholder="AAPL|애플&#10;NVDA|엔비디아"></textarea></label><label class="auth-field">국내 보유주식<textarea id="profileHoldingsKr" rows="4" placeholder="005930|삼성전자&#10;000660|SK하이닉스"></textarea></label></div>
          <div class="broker-sync-row"><div><strong>한국투자증권·토스증권 통합 동기화</strong><span id="brokerSyncStatus">주식 페이지에 로그인하면 두 계좌를 자동으로 합쳐 갱신합니다.</span></div><button type="button" id="brokerSyncButton">지금 동기화</button></div>
          <div class="broker-sync-row"><div><strong>업비트 계좌 자동 동기화</strong><span id="upbitSyncStatus">코인 페이지에 로그인하면 저장된 자료를 갱신합니다.</span><a href="upbit-setup.html" target="_blank" rel="noopener">업비트 연결 방법</a></div><button type="button" id="upbitSyncButton">저장자료 새로고침</button></div>
          <label class="auth-field">관심분야</label><div id="profileSectors" class="profile-sectors">${sectors.map(([id,label]) => `<label><input type="checkbox" value="${id}"><span>${label}</span></label>`).join("")}</div>
          <div class="auth-profile-actions"><button type="submit" class="auth-submit">내 설정 저장</button><button type="button" id="logoutButton" class="auth-logout">로그아웃</button></div>
          <p class="auth-help">설정은 로그인한 회원 본인만 읽고 수정할 수 있습니다.</p>
        </form>
        <div id="authConfigNote" class="auth-config-note" hidden>회원 인증 연결을 준비 중입니다. 잠시 후 새로고침해 주세요.</div>
        <p id="authStatus" class="auth-status" aria-live="polite"></p>
      </div>
    </dialog>`);

  const $ = selector => document.querySelector(selector);
  const dialog = $("#authDialog");
  function status(message, error = false) { const node = $("#authStatus"); node.textContent = message; node.classList.toggle("error", error); }
  function setBusy(form, busy, label = "처리 중…") {
    form.setAttribute("aria-busy", String(busy));
    form.querySelectorAll("input,textarea,button").forEach(node => node.disabled = busy);
    const submit = form.querySelector('button[type="submit"]');
    if (!submit) return;
    if (busy) { submit.dataset.idleLabel = submit.textContent; submit.textContent = label; }
    else { submit.textContent = submit.dataset.idleLabel || submit.textContent; delete submit.dataset.idleLabel; }
  }
  async function withTimeout(promise, milliseconds = 20000) {
    let timer;
    try {
      return await Promise.race([promise, new Promise((_, reject) => { timer = setTimeout(() => reject(new Error("요청 시간이 초과됐습니다. 네트워크 상태를 확인하고 다시 시도해 주세요.")), milliseconds); })]);
    } finally { clearTimeout(timer); }
  }
  function authErrorMessage(error) {
    const message = String(error?.message || "회원 인증 요청에 실패했습니다.");
    if (/invalid api key/i.test(message)) return "회원 인증 공개키가 올바르지 않습니다. 새로고침 후 다시 시도해 주세요.";
    if (/rate limit/i.test(message)) return "요청 횟수가 많습니다. 잠시 후 다시 시도해 주세요.";
    if (/failed to fetch|network/i.test(message)) return "Supabase 인증 서버에 연결하지 못했습니다. 네트워크 또는 보안 프로그램을 확인해 주세요.";
    return message;
  }
  function showMode(mode) {
    $("#loginForm").hidden = mode !== "login"; $("#signupForm").hidden = mode !== "signup";
    document.querySelectorAll("[data-auth-mode]").forEach(b => b.classList.toggle("active", b.dataset.authMode === mode));
    $("#authTitle").textContent = mode === "signup" ? "회원가입" : "회원 로그인"; status("");
  }
  function syncLocal(p) {
    if (!p) return;
    localStorage.setItem("stock-holdings-us-v1", p.holdings_us || ""); localStorage.setItem("stock-holdings-kr-v1", p.holdings_kr || "");
    localStorage.setItem("stock-sectors-v1", (p.sector_ids || []).join(","));
    if (p.coin_email) localStorage.setItem("coin-signal-email-recipients", p.coin_email);
    if (p.stock_email) localStorage.setItem("stock-email-recipients-v1", p.stock_email);
  }
  function portfolioCacheKey() { return user ? `kis-portfolio-${user.id}` : ""; }
  function dispatchPortfolio() { window.dispatchEvent(new CustomEvent("kis-portfolio-sync", { detail: portfolio })); }
  function upbitCacheKey() { return user ? `upbit-portfolio-${user.id}` : ""; }
  function dispatchUpbitPortfolio() { window.dispatchEvent(new CustomEvent("upbit-portfolio-sync", { detail: upbitPortfolio })); }
  function setBrokerStatus(message, error = false) { const node = $("#brokerSyncStatus"); if (!node) return; node.textContent = message; node.classList.toggle("error", error); }
  function brokerSyncSummary(data) {
    const kis = data?.connections?.kis, toss = data?.connections?.toss, parts = [];
    if (kis?.configured) parts.push(`한국투자 ${kis.ok ? "성공" : "실패"}`);
    if (toss?.configured) {
      const source = toss.source === "local_pc" ? "집 PC" : "서버";
      const time = toss.synced_at ? ` · ${new Date(toss.synced_at).toLocaleString("ko-KR")}` : "";
      parts.push(`토스 ${toss.ok ? `${source} 성공${time}` : `${source} 대기`}`);
    }
    const warnings = data?.warnings || [], fallback = data?.synced_at ? `${new Date(data.synced_at).toLocaleString("ko-KR")} 동기화 완료` : "계좌 동기화 상태를 확인할 수 없습니다.";
    return { message: parts.length ? parts.join(" · ") : fallback, error: Boolean(warnings.length || kis?.configured && !kis.ok || toss?.configured && !toss.ok) };
  }
  function cachedPortfolio() {
    try { return JSON.parse(sessionStorage.getItem(portfolioCacheKey()) || "null"); } catch { return null; }
  }
  async function functionErrorMessage(error) {
    try { const body = await error?.context?.json(); return body?.error || error.message; } catch { return error?.message || "계좌 동기화 실패"; }
  }
  async function syncBrokerageHoldings({ force = false } = {}) {
    if (!client || !user) throw new Error("로그인이 필요합니다.");
    const requestedUser=user.id;
    if (!document.body.dataset.stockMarket && !force) return null;
    const cached = cachedPortfolio();
    if (cached) { portfolio = cached; dispatchPortfolio(); }
    if (!force && cached?.synced_at && Date.now() - Date.parse(cached.synced_at) < 5 * 60 * 1000) {
      setBrokerStatus(`${new Date(cached.synced_at).toLocaleString("ko-KR")} 동기화 완료`); return cached;
    }
    if (portfolioSync) return portfolioSync;
    setBrokerStatus("연결된 주식 계좌를 불러오는 중입니다.");
    portfolioSync = (async () => {
      const { data, error } = await client.functions.invoke("kis-portfolio", { body: {} });
      if(user?.id!==requestedUser)throw new Error("로그인 계정이 변경되었습니다. 다시 조회해 주세요.");
      if (error) throw new Error(await functionErrorMessage(error));
      if (data?.error) throw new Error(data.error);
      portfolio = data;
      // A year's combined stock/coin history can exceed browser storage limits.
      // Keep the full response in memory; use only recent records for the UI cache.
      const cache = { ...data, history: (data.history || []).slice(-30), asset_history: (data.asset_history || []).slice(-30) };
      try { sessionStorage.setItem(portfolioCacheKey(), JSON.stringify(cache)); }
      catch { try { sessionStorage.removeItem(portfolioCacheKey()); } catch { /* caching is optional */ } }
      dispatchPortfolio();
      const summary = brokerSyncSummary(data); setBrokerStatus(summary.message, summary.error);
      return data;
    })().catch(error => { setBrokerStatus(error.message, true); throw error; }).finally(() => { portfolioSync = null; });
    return portfolioSync;
  }
  async function syncCryptoHoldings({ force = false } = {}) {
    if (!client || !user) throw new Error("로그인이 필요합니다.");
    const requestedUser=user.id;
    if (!document.querySelector("#upbitPortfolio") && !force) return null;
    let cached = null; try { cached = JSON.parse(sessionStorage.getItem(upbitCacheKey()) || "null"); } catch { /* ignore invalid cache */ }
    if (cached) { upbitPortfolio = cached; dispatchUpbitPortfolio(); }
    if (!force && cached?.synced_at && Date.now() - Date.parse(cached.synced_at) < 5 * 60 * 1000) {
      setUpbitStatus(`${new Date(cached.synced_at).toLocaleString("ko-KR")} 동기화 완료`); return cached;
    }
    if (upbitPortfolioSync) return upbitPortfolioSync;
    setUpbitStatus("업비트 계좌를 불러오는 중입니다.");
    upbitPortfolioSync = (async () => {
      const { data, error } = await withTimeout(client.functions.invoke("upbit-portfolio", { body: {} }));
      if(user?.id!==requestedUser)throw new Error("로그인 계정이 변경되었습니다. 다시 조회해 주세요.");
      if (error) throw new Error(await functionErrorMessage(error));
      if (data?.error) throw new Error(data.error);
      upbitPortfolio = data; try{sessionStorage.setItem(upbitCacheKey(), JSON.stringify(data));}catch{} dispatchUpbitPortfolio();
      setUpbitStatus(data.setup_required?"업비트 PC 연결을 먼저 완료해 주세요.":`${new Date(data.synced_at).toLocaleString("ko-KR")} 조회자료`); return data;
    })().catch(error => { setUpbitStatus(error.message, true); throw error; }).finally(() => { upbitPortfolioSync = null; });
    return upbitPortfolioSync;
  }
  async function refreshUpbitLocal(){
    if(!user)throw new Error("로그인이 필요합니다.");
    if(upbitLocalRunning)throw new Error("업비트 PC 동기화가 진행 중입니다.");
    if(upbitPortfolio?.source!=="local_pc")return await syncCryptoHoldings({force:true});
    const requestedUser=user.id,before=Date.parse(upbitPortfolio.synced_at||"");upbitLocalRunning=true;
    try{
      window.location.href="coin-upbit-sync://run";
      setUpbitStatus("설치한 PC에서 프로그램 실행을 허용해 주세요. 최신 잔고를 기다리고 있습니다.");
      const until=Date.now()+120000;
      while(Date.now()<until){
        await new Promise(resolve=>setTimeout(resolve,5000));
        if(user?.id!==requestedUser)throw new Error("로그인이 변경되어 동기화를 중단했습니다.");
        const data=await syncCryptoHoldings({force:true});
        if(data.synced_at&&Date.parse(data.synced_at)>before)return data;
      }
      throw new Error("PC 동기화를 확인하지 못했습니다. 설치한 PC에서 sync-upbit-now.cmd를 실행해 주세요. 기존 기록은 유지됩니다.");
    }finally{upbitLocalRunning=false;dispatchUpbitPortfolio();}
  }
  function setUpbitStatus(message, error = false) { const node = $("#upbitSyncStatus"); if (!node) return; node.textContent = message; node.classList.toggle("error", error); }
  function renderProfile() {
    $("#profileAccountEmail").textContent = `로그인 계정 · ${user?.email || ""}`;
    $("#profileCoinEmail").value = profile?.coin_email || user?.email || ""; $("#profileStockEmail").value = profile?.stock_email || user?.email || "";
    $("#profileHoldingsUs").value = profile?.holdings_us || ""; $("#profileHoldingsKr").value = profile?.holdings_kr || "";
    const selected = profile?.sector_ids || []; $("#profileSectors").querySelectorAll("input").forEach(input => input.checked = selected.includes(input.value));
    if (portfolio?.synced_at) { const summary = brokerSyncSummary(portfolio); setBrokerStatus(summary.message, summary.error); }
  }
  function renderActions() {
    if (user) actions.innerHTML = `<span class="auth-user" title="${escapeHTML(user.email)}">${escapeHTML(user.email)}</span><button type="button" class="auth-button primary" id="profileOpen">내 설정</button><button type="button" class="auth-button logout" id="logoutTop">로그아웃</button>`;
    else actions.innerHTML = `<button type="button" class="auth-button" id="loginOpen">로그인</button><button type="button" class="auth-button primary" id="signupOpen">회원가입</button>`;
    $("#loginOpen")?.addEventListener("click", () => openDialog("login")); $("#signupOpen")?.addEventListener("click", () => openDialog("signup")); $("#profileOpen")?.addEventListener("click", () => openDialog("profile"));
    $("#logoutTop")?.addEventListener("click", async event => { const button=event.currentTarget; button.disabled=true; button.textContent="로그아웃 중"; const { error }=await client.auth.signOut(); if(error){button.disabled=false;button.textContent="로그아웃";status(error.message,true);openDialog("profile");} });
  }
  function openDialog(mode) {
    $("#authConfigNote").hidden = configured;
    if (mode === "profile" && user) { $("#authGuest").hidden = true; $("#profileForm").hidden = false; $("#authTitle").textContent = "내 맞춤 설정"; renderProfile(); }
    else { $("#authGuest").hidden = false; $("#profileForm").hidden = true; showMode(mode); }
    dialog.showModal();
  }
  async function loadProfile() {
    if (!client || !user) return;
    const requestedUser=user.id;
    const { data, error } = await client.from("user_preferences").select("holdings_us,holdings_kr,sector_ids,coin_email,stock_email").eq("user_id", user.id).maybeSingle();
    if(user?.id!==requestedUser)return;
    if (error) { status(`회원 설정을 불러오지 못했습니다: ${error.message}`, true); return; }
    profile = data || defaultProfile(); syncLocal(profile); renderProfile();
    window.dispatchEvent(new CustomEvent("coin-auth-change", { detail: { user, profile } }));
    syncBrokerageHoldings().catch(() => {});
    syncCryptoHoldings().catch(() => {});
  }
  async function savePreferences(partial) {
    if (!client || !user) throw new Error("로그인이 필요합니다.");
    const next = { ...defaultProfile(), ...(profile || {}), ...partial, user_id: user.id, updated_at: new Date().toISOString() };
    const { data, error } = await client.from("user_preferences").upsert(next, { onConflict: "user_id" }).select("holdings_us,holdings_kr,sector_ids,coin_email,stock_email").single();
    if (error) throw error; profile = data; syncLocal(profile); renderProfile();
    window.dispatchEvent(new CustomEvent("coin-auth-change", { detail: { user, profile } })); return profile;
  }
  async function stockChart(body, action = "stock_chart") {
    if (!client) throw new Error("시세 연결 설정을 확인해 주세요.");
    const { data, error } = await client.functions.invoke("kis-portfolio", { body: { ...body, action } });
    if (error) throw new Error(await functionErrorMessage(error));
    if (data?.error) throw new Error(data.error); return data;
  }
  async function tossSyncStatus() {
    if (!client || !user) throw new Error("로그인이 필요합니다.");
    const { data, error } = await client.functions.invoke("kis-portfolio", { body: { action: "toss_sync_status" } });
    if (error) throw new Error(await functionErrorMessage(error));
    if (data?.error) throw new Error(data.error); return data;
  }
  async function restoreAssets(body, save = false) {
    if (!client || !user) throw new Error("로그인이 필요합니다.");
    const { data, error } = await client.functions.invoke("kis-portfolio", { body: { ...body, action: save ? "asset_restore_save" : "asset_restore_prepare" } });
    if (error) throw new Error(await functionErrorMessage(error));
    if (data?.error) throw new Error(data.error); return data;
  }
  async function assetExport() {
    if (!client || !user) throw new Error("로그인이 필요합니다.");
    const { data, error } = await client.functions.invoke("kis-portfolio", { body: { action: "asset_export" } });
    if (error) throw new Error(await functionErrorMessage(error));
    if (data?.error) throw new Error(data.error);
    return data;
  }
  window.CoinAuth = { get upbitSyncRunning(){return upbitLocalRunning;}, refreshUpbitLocal, restoreAssets, assetExport, stockChart, coinChart: body => stockChart(body, "coin_chart"), tossSyncStatus, configured, get user() { return user; }, get profile() { return profile; }, get portfolio() { return portfolio; }, get upbitPortfolio() { return upbitPortfolio; }, savePreferences, syncBrokerageHoldings, syncCryptoHoldings, open: openDialog };
  renderActions();
  $("#authClose").addEventListener("click", () => dialog.close()); dialog.addEventListener("click", e => { if (e.target === dialog) dialog.close(); });
  document.querySelectorAll("[data-auth-mode]").forEach(b => b.addEventListener("click", () => showMode(b.dataset.authMode)));
  $("#loginForm").addEventListener("submit", async event => { event.preventDefault(); const form=event.currentTarget;if(!configured)return status("회원 인증 연결이 준비되지 않았습니다. 페이지를 새로고침한 뒤 계속되면 관리자 설정을 확인해 주세요.",true);setBusy(form,true,"로그인 중…");status("로그인을 요청하고 있습니다.");try{const {error}=await withTimeout(client.auth.signInWithPassword({email:$("#loginEmail").value.trim(),password:$("#loginPassword").value}));if(error)throw error;status("로그인했습니다.");dialog.close()}catch(error){status(authErrorMessage(error),true)}finally{setBusy(form,false)} });
  $("#signupForm").addEventListener("submit", async event => { event.preventDefault(); const form=event.currentTarget,password=$("#signupPassword").value;if(password!==$("#signupPasswordConfirm").value)return status("비밀번호 확인이 일치하지 않습니다.",true);if(!configured)return status("회원 인증 연결이 준비되지 않았습니다. 페이지를 새로고침한 뒤 계속되면 관리자 설정을 확인해 주세요.",true);const redirect=`${location.origin}${location.pathname}`;setBusy(form,true,"확인메일 전송 중…");status("확인메일을 요청하고 있습니다. 잠시만 기다려 주세요.");try{const {data,error}=await withTimeout(client.auth.signUp({email:$("#signupEmail").value.trim(),password,options:{emailRedirectTo:redirect}}));if(error)throw error;status(data?.session?"가입과 로그인이 완료됐습니다.":"확인메일을 보냈습니다. 받은편지함과 스팸함을 확인해 주세요.")}catch(error){status(authErrorMessage(error),true)}finally{setBusy(form,false)} });
  $("#profileForm").addEventListener("submit", async event => { event.preventDefault(); setBusy(event.currentTarget, true); try { await savePreferences({ coin_email: $("#profileCoinEmail").value.trim() || null, stock_email: $("#profileStockEmail").value.trim() || null, holdings_us: $("#profileHoldingsUs").value.trim(), holdings_kr: $("#profileHoldingsKr").value.trim(), sector_ids: [...$("#profileSectors").querySelectorAll("input:checked")].map(x => x.value) }); status("회원별 맞춤 설정을 저장했습니다."); } catch (error) { status(error.message, true); } finally { setBusy(event.currentTarget, false); } });
  $("#logoutButton").addEventListener("click", async () => { await client?.auth.signOut(); dialog.close(); });
  $("#brokerSyncButton").addEventListener("click", async event => { const button=event.currentTarget; button.disabled=true; try { await syncBrokerageHoldings({force:true}); status("계좌 보유현황을 갱신했습니다."); } catch(error) { status(error.message,true); } finally { button.disabled=false; } });
  $("#upbitSyncButton").addEventListener("click", async event => { const button=event.currentTarget; button.disabled=true; try { await syncCryptoHoldings({force:true}); status("업비트 보유현황을 갱신했습니다."); } catch(error) { status(error.message,true); } finally { button.disabled=false; } });
  if (client) {
    client.auth.getSession().then(({ data }) => { user = data.session?.user || null; renderActions(); if (user) loadProfile(); });
    client.auth.onAuthStateChange((_event, session) => { const next=session?.user||null,changed=user?.id!==next?.id;if(changed){profile=null;portfolio=null;upbitPortfolio=null;} user=next; renderActions(); if (user) setTimeout(loadProfile, 0); window.dispatchEvent(new CustomEvent("coin-auth-change", { detail: { user, profile } })); if(changed){dispatchUpbitPortfolio();dispatchPortfolio();} });
  }
})();
