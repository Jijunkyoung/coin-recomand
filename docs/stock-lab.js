(() => {
  const $ = id => document.getElementById(id);
  const escape = value => String(value ?? '').replace(/[&<>"']/g, c =>
    ({'&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;'}[c]));
  const pct = (value, unit = '%') => Number.isFinite(value)
    ? `${value > 0 ? '+' : ''}${value.toFixed(2)}${unit}` : '—';
  const stamp = value => value ? new Date(value).toLocaleString('ko-KR', {timeZone:'Asia/Seoul'}) : '—';
  const horizons = ['1', '5', '20'];
  const sourceLink = event => /^https:\/\/(?:www\.sec\.gov|dart\.fss\.or\.kr)\//.test(event.url)
    ? `<a href="${escape(event.url)}" target="_blank" rel="noopener noreferrer">${escape(event.label)}</a>` : escape(event.label);
  const buttons = document.querySelectorAll('[data-lab-market]');
  const marketPreference = 'stock-page-market-v1';
  const requestedMarket = new URLSearchParams(location.search).get('market');
  let savedMarket;
  try { savedMarket = localStorage.getItem(marketPreference); } catch {}
  let market = requestedMarket === 'kr' || requestedMarket === 'us'
    ? requestedMarket : savedMarket === 'us' ? 'us' : 'kr';
  let data;

  function evidence(item) {
    const outcome = item.outcomes['5'] || item.outcomes['1'] || item.outcomes['20'];
    if (!outcome) return '<p>평가 기간이 끝나고 시세가 수집되면 결과를 표시합니다.</p>';
    const events = (item.events || []).filter(event => event.date >= outcome.entry_date && event.date <= outcome.exit_date);
    return `<p>${escape(outcome.entry_date)}~${escape(outcome.exit_date)} · ETF ${pct(outcome.benchmark)} · ETF 대비 ${pct(outcome.excess, '%p')}${outcome.volume_ratio == null ? '' : ` · 평가일 거래량 진입 전 평균 대비 ${outcome.volume_ratio.toFixed(2)}배`}</p>
      ${events.length ? `<ul>${events.map(event => `<li>${escape(event.date)} · ${sourceLink(event)}</li>`).join('')}</ul>` : '<p>해당 기간에 수집된 종목 공시가 없습니다.</p>'}`;
  }

  function render() {
    for (const button of buttons) {
      button.setAttribute('aria-pressed', String(button.dataset.labMarket === market));
    }
    const lab = data?.markets?.[market];
    if (!data) return;
    const marketName = market === 'us' ? '미국' : '국내';
    if (!lab) {
      $('labStatus').textContent = `${marketName} 시장의 주식 추천 추적자료가 없습니다.`;
      for (const id of ['labSummary', 'labModel', 'labWeights', 'labRecent']) $(id).replaceChildren();
      return;
    }
    $('labStatus').textContent = `${marketName} · 누적 추천 ${lab.tracked}건 · 갱신 ${stamp(data.updated_at)} KST`;
    $('labSummary').innerHTML = horizons.map(days => {
      const result = lab.outcomes[days];
      return `<tr><th scope="row">${days}거래일</th><td>${result.count}</td><td>${result.missing}</td>
        <td>${pct(result.mean_net)}</td><td>${result.win_pct == null ? '—' : result.win_pct.toFixed(1) + '%'}</td>
        <td>${pct(result.mean_excess, '%p')}</td></tr>`;
    }).join('');
    const model = lab.model;
    $('labModel').textContent = `${model.status} · 5거래일 평가 완료 ${model.completed_cohorts}개 추천일 · 학습 ${model.training_cohorts}개 · 검증 ${model.validation_windows}구간`
      + (model.baseline_excess == null ? '' : ` · 검증 구간 평균 초과수익 기존 ${pct(model.baseline_excess, '%p')}, 학습 ${pct(model.learned_excess, '%p')}`);
    $('labWeights').innerHTML = Object.entries(model.weights).map(([key, weight]) =>
      `<li>${escape(data.features[key])} ${weight > 0 ? '+' : ''}${weight}점</li>`).join('');
    $('labRecent').innerHTML = lab.recent.map(item => `<tr>
      <td>${escape(stamp(item.observed_at))}</td>
      <td><details><summary>${escape(item.name)} (${escape(item.symbol)})</summary>
        <p>${escape([item.regime, item.decision, ...item.reasons, ...item.risks].filter(Boolean).join(' · '))}</p>${evidence(item)}
      </details></td>
      <td>${item.score} / ${item.adjustment > 0 ? '+' : ''}${item.adjustment}</td>
      ${horizons.map(days => `<td>${item.outcomes[days] ? pct(item.outcomes[days].net) :
        item.missing?.includes(days) ? '시세 미수집' : '평가 대기'}</td>`).join('')}
    </tr>`).join('') || '<tr><td colspan="6">아직 기록된 추천이 없습니다.</td></tr>';
  }

  function saveMarket() {
    try { localStorage.setItem(marketPreference, market); } catch {}
  }

  if (requestedMarket === 'kr' || requestedMarket === 'us') saveMarket();
  for (const button of buttons) {
    button.addEventListener('click', () => {
      market = button.dataset.labMarket;
      saveMarket();
      const url = new URL(location.href);
      url.searchParams.set('market', market);
      history.replaceState(history.state, '', url);
      render();
    });
  }
  render();
  fetch('data/stock-strategy.json', {cache:'no-store'}).then(response => {
    if (!response.ok) throw new Error('Research unavailable');
    return response.json();
  }).then(result => { data = result; render(); })
    .catch(() => { $('labStatus').textContent = '아직 배포된 주식 추적자료가 없거나 새 자료를 불러오지 못했습니다.'; });
})();
