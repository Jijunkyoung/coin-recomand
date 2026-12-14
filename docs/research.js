const labels = {existing:"기존 추천",trend:"단순 추세",attention_news:"관심 확산·공식 뉴스",learned:"실험 학습 모델",universe:"관측 전체"};
const states = {pending_entry:"다음 관측 진입 대기",entry_missing:"진입 가격 누락",tracking:"추적 중",closed:"평가 종료"};
const percent = n => Number.isFinite(n) ? `${n.toFixed(2)}%` : "—";
const integer = n => Number.isFinite(n) ? n.toLocaleString("ko-KR") : "—";
function row(target, values) {
  const tr = document.createElement("tr");
  values.forEach(value => { const td=document.createElement("td"); td.textContent=String(value); tr.append(td); });
  target.append(tr);
}
async function loadSurge() {
  try {
    const response = await fetch("data/latest.json", {cache:"no-store"});
    if (!response.ok) throw new Error("unavailable");
    const report = await response.json();
    const data = report.surge_research;
    if (!data) throw new Error("missing");
    document.querySelector("#surgeStatus").textContent = `${data.status} · ${data.observed_days || 0}개 과거 날짜를 시간순으로 학습했습니다.`;
    document.querySelector("#surgeConfidence").textContent = `신뢰도 ${data.confidence || "낮음"}`;
    document.querySelector("#surgeSamples").textContent = integer(data.samples);
    document.querySelector("#surgePositives").textContent = integer(data.positive_samples);
    document.querySelector("#surgeAuc").textContent = Number.isFinite(data.validation?.auc) ? data.validation.auc.toFixed(3) : "—";
    document.querySelector("#surgePrecision").textContent = percent(data.validation?.precision_top_10pct);
    document.querySelector("#surgeTarget").textContent = `급등 판정: ${data.target}`;
    const feedback = data.forward_feedback || {};
    document.querySelector("#surgeFeedback").textContent = feedback.completed >= feedback.minimum_for_adjustment
      ? `실제 추적 ${feedback.completed}건 반영 · 10% 도달률 ${percent(feedback.hit_rate_pct)} · 완료 사례의 신호별 성과로 순위를 최대 ±5점 보정합니다.`
      : `실제 추적 ${feedback.completed || 0}건 축적 · ${feedback.minimum_for_adjustment || 20}건부터 완료 사례의 신호별 성과를 다음 후보 순위에 반영합니다.`;
    const selection = data.final_selection || {};
    const finalPicks = data.final_recommendations || [];
    const generated = report.generated_at ? new Date(report.generated_at).toLocaleString("ko-KR",{timeZone:"Asia/Seoul"}) : "시각 확인 불가";
    document.querySelector("#finalSurgeLearning").textContent = selection.learning_applied ? "추적학습 반영" : "예비 추천";
    document.querySelector("#finalSurgeStatus").textContent = `${selection.status || "자료 확인 중"} · ${generated} KST 기준 · 완료 추적 ${selection.completed || 0}건`;
    document.querySelector("#finalSurgeRule").textContent = selection.rule ? `선정 기준: ${selection.rule}` : "학습 자료와 현재 위험을 확인하고 있습니다.";
    const finalCards = document.querySelector("#finalSurgeCards"); finalCards.replaceChildren();
    finalPicks.forEach(candidate => {
      const card = document.createElement("article"); card.className="final-surge-card";
      const rank = document.createElement("div"); rank.className="final-surge-rank"; rank.textContent=`FINAL ${candidate.final_rank}`;
      const name = document.createElement("h4"); name.textContent=`${candidate.name} (${candidate.symbol})`;
      const score = document.createElement("div"); score.className="final-surge-score";
      const scoreValue = document.createElement("strong"); scoreValue.textContent=Number.isFinite(candidate.final_score)?candidate.final_score.toFixed(1):"—";
      const scoreLabel = document.createElement("span"); scoreLabel.textContent="최종점수 / 100"; score.append(scoreValue,scoreLabel);
      const meta = document.createElement("div"); meta.className="final-surge-meta"; meta.textContent=`가격모델 ${percent(candidate.model_probability_pct)} · 추적보정 ${candidate.feedback_adjustment_pct_points >= 0 ? "+" : ""}${Number(candidate.feedback_adjustment_pct_points || 0).toFixed(2)}점 · 신뢰도 ${candidate.recommendation_confidence || "낮음"}`;
      const reason = document.createElement("div"); reason.className="final-surge-reason"; reason.textContent=`선정 근거: ${candidate.selection_summary || "복합 기술신호"}`;
      const learning = document.createElement("div"); learning.className="final-surge-learning"; learning.textContent=(candidate.feedback_notes || []).join(" · ") || `추적 ${selection.minimum_for_adjustment || 20}건 완료 후 신호별 성과 보정`;
      card.append(rank,name,score,meta,reason,learning); finalCards.append(card);
    });
    if (!finalPicks.length) {
      const empty = document.createElement("p"); empty.className="final-surge-learning"; empty.textContent="현재 학습·위험 기준을 통과한 최종 후보가 없습니다."; finalCards.append(empty);
    }
    const body = document.querySelector("#surgeCandidates"); body.replaceChildren();
    data.candidates.forEach((candidate,index) => {
      const context = [candidate.development_signal, ...(candidate.related_events || []).map(event => `${event.title} [${event.impact?.startsWith("악재") ? "🚨 악재 · " : ""}중요도 ${event.importance}${event.score_penalty ? ` · -${event.score_penalty}점` : ""}]`)].filter(Boolean).join(" · ") || "확인된 보조 신호 없음";
      const risk = [candidate.watch_status, ...(candidate.risks || [])].filter(Boolean).join(" · ");
      const adjusted = Number.isFinite(candidate.feedback_adjusted_score) ? `${percent(candidate.model_probability_pct)} / ${candidate.feedback_adjusted_score.toFixed(1)}점` : percent(candidate.model_probability_pct);
      row(body,[index+1,`${candidate.name} (${candidate.symbol})`,adjusted,(candidate.reasons || []).join(" · "),`${candidate.volume_ratio_20d}×`,percent(candidate.relative_7d_pct),context,risk]);
    });
    if (!data.candidates.length) row(body,["—","학습 자료 축적 중","—","—","—","—","—","—"]);
    const limitations = document.querySelector("#surgeLimitations"); limitations.replaceChildren();
    (data.limitations || []).forEach(text=>{const li=document.createElement("li");li.textContent=text;limitations.append(li);});
  } catch {
    document.querySelector("#surgeStatus").textContent="급등 연구 결과가 아직 없거나 불러오지 못했습니다. 기존 추천에는 영향이 없습니다.";
    document.querySelector("#surgeConfidence").textContent="자료 확인 필요";
  }
}
async function loadResearch() {
  try {
    const response = await fetch("data/research.json", {cache:"no-store"});
    if (!response.ok) throw new Error("unavailable");
    const data = await response.json();
    const date = new Date(data.updated_at);
    const age = Date.now() - date.getTime();
    document.querySelector("#status").textContent = `관측 ${data.observed_days}일 · 마지막 기록 ${date.toLocaleString("ko-KR",{timeZone:"Asia/Seoul"})} KST${age > 6*3600000 ? " · 6시간 이상 지연: 수집 상태 확인 필요" : ""}`;
    const m = data.model || {};
    document.querySelector("#model").textContent = `학습: ${m.status || "자료 부족"} · 사용 가능 ${m.samples || 0}건 / ${m.days || 0}일 (최소 200건 / 60일)`;
    document.querySelector("#costs").textContent = `가정 비용(편도): 수수료 ${data.costs.fee_bps_per_side/100}% + 슬리피지 ${data.costs.slippage_bps_per_side/100}%. 실제 거래소·주문 크기에 따라 다릅니다.`;
    function render() {
      const body=document.querySelector("#comparisons"); body.replaceChildren();
      data.comparisons.filter(r=>r.days===Number(document.querySelector("#horizon").value)).forEach(r=>row(body,[labels[r.strategy],r.signals,r.completed,r.missing,percent(r.mean_net_pct),percent(r.win_rate),percent(r.excess_btc_pct),percent(r.double_cost_pct),percent(r.worst_sampled_drawdown_pct)]));
    }
    render(); document.querySelector("#horizon").addEventListener("change",render);
    const recent=document.querySelector("#recent");
    data.recent.forEach(r=>row(recent,[new Date(r.observed_at).toLocaleString("ko-KR",{timeZone:"Asia/Seoul"}),r.market,r.strategies.filter(s=>s!=="universe").map(s=>labels[s]).join(" · ") || "관측만",Number.isFinite(r.prediction)?percent(r.prediction*100):"자료 부족",states[r.status],percent(r.outcomes["3"]?.net_pct)]));
    renderForwardPerformance(data.forward_performance);
    const tracking = data.surge_tracking || {};
    const feedback = tracking.feedback || {};
    document.querySelector("#trackingStatus").textContent = `${feedback.status || "자료 축적 중"} · 완료된 24시간 결과만 다음 후보 학습 보정에 사용합니다.`;
    document.querySelector("#trackingSignals").textContent = integer(tracking.signals);
    document.querySelector("#trackingCompleted").textContent = integer(tracking.completed_24h);
    document.querySelector("#trackingHitRate").textContent = percent(tracking.hit_rate_pct);
    document.querySelector("#trackingPeak").textContent = percent(tracking.mean_peak_pct);
    document.querySelector("#trackingCauseNote").textContent = `* ${tracking.cause_note || "가격과 함께 관찰된 정황이며 인과관계를 확정하지 않습니다."}`;
    const trackingRows=document.querySelector("#trackingRows"); trackingRows.replaceChildren();
    (tracking.recent || []).slice(0,30).forEach(record=>{
      const result=hours=>record.outcomes?.[String(hours)]?.status==="complete"?percent(record.outcomes[String(hours)].gross_pct):record.outcomes?.[String(hours)]?.status==="price_missing"?"가격 누락":"추적 중";
      const drivers=(record.observed_drivers?.labels || []).join(" · ") || (record.status==="closed"?"단일 요인 미확인":"분석 대기");
      row(trackingRows,[new Date(record.observed_at).toLocaleString("ko-KR",{timeZone:"Asia/Seoul"}),`${record.name || record.symbol} (${record.symbol})`,percent(record.model_probability_pct),result(1),result(4),result(12),result(24),percent(record.peak_gross_pct),drivers]);
    });
    if (!(tracking.recent || []).length) row(trackingRows,["—","첫 추천 기록 대기","—","—","—","—","—","—","—"]);
    data.limitations.forEach(text=>{const li=document.createElement("li");li.textContent=text;document.querySelector("#limitations").append(li);});
  } catch {
    renderForwardPerformance();
    document.querySelector("#status").textContent="연구 기록이 아직 없거나 불러오지 못했습니다. 첫 수집 완료 후 표시됩니다. 성과를 0%로 간주하지 마세요.";
  }
}
function renderForwardPerformance(data) {
  const status = document.querySelector("#forwardPerformanceStatus");
  if (!status) return;
  const groups = document.querySelector("#forwardPerformanceRows"), recent = document.querySelector("#forwardPerformanceRecent");
  groups.replaceChildren();
  recent.replaceChildren();
  if (!data) {
    status.textContent = "분봉 성과 집계 자료를 아직 받지 못했습니다.";
    return;
  }
  status.textContent = data.groups.some(group => group.completed) ? "편도 수수료·슬리피지를 적용한 모의 성과" : "완료된 분봉 평가가 쌓이면 성과를 표시합니다.";
  const name = cohort => cohort === "final" ? "최종 추천" : "관찰 후보";
  const ratio = (count, total) => total ? `${count}/${total} · ${percent(count / total * 100)}` : "—";
  for (const group of data.groups) {
    row(groups, [name(group.cohort), group.signals, group.completed, group.signals - group.settled,
      ratio(group.hits, group.completed), percent(group.mean_net_pct), percent(group.excess_btc_pct),
      ratio(group.missing, group.settled)]);
  }
  for (const item of data.recent) {
    const stamp = new Date(item.entry_at).toLocaleString("ko-KR", {timeZone:"Asia/Seoul"});
    row(recent, [name(item.cohort), item.name || item.market, stamp,
      ({complete:"완료", missing:"자료 누락", pending:"대기"})[item.status] || "—", percent(item.peak_pct), percent(item.net_pct)]);
  }
}
Promise.all([loadSurge(),loadResearch()]);
