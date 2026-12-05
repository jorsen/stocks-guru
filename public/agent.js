(() => {
  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const pct = (v, d = 1) => (v == null || !Number.isFinite(v) ? '—' : `${v > 0 ? '+' : ''}${v.toFixed(d)}%`);
  const cls = (v) => (v > 0 ? 'up' : v < 0 ? 'down' : '');
  const fmtNum = (v) => (v == null || !Number.isFinite(v) ? '—' : v.toLocaleString(undefined, { maximumFractionDigits: Math.abs(v) >= 100 ? 2 : 3 }));
  const big = (v) => (v == null ? '—' : Intl.NumberFormat(undefined, { notation: 'compact', maximumFractionDigits: 2 }).format(v));
  const day = (t) => (t ? new Date(t).toLocaleDateString(undefined, { month: 'short', day: 'numeric' }) : '');
  const saved = JSON.parse(localStorage.getItem('sg:state') || '{}');
  const watchlist = saved.watchlist || ['SM.PS', 'BDO.PS', 'JFC.PS', 'ICT.PS', 'ALI.PS'];
  let symbol = (decodeURIComponent(location.hash.slice(1)) || saved.symbol || 'SM.PS').toUpperCase();
  let llm = null;

  const STANCE_CLS = { Bullish: 'buy', 'Slightly bullish': 'consider', Neutral: 'wait', 'Slightly bearish': 'sellish', Bearish: 'avoid' };
  const STANCE_ICON = { Bullish: '▲', 'Slightly bullish': '↗', Neutral: '■', 'Slightly bearish': '↘', Bearish: '▼' };
  const TONE = { good: '<span class="up">●</span>', bad: '<span class="down">●</span>', neutral: '<span class="muted">●</span>', uncertain: '<span class="warn-t">●</span>' };
  const stanceTag = (s, c) => `<span class="act ${STANCE_CLS[s] || 'wait'} big">${STANCE_ICON[s] || ''} ${esc(s)}</span>${c ? ` <span class="conf-tag c-${c.toLowerCase()}">${'●'.repeat({ High: 3, Medium: 2, Low: 1 }[c])}${'○'.repeat(3 - { High: 3, Medium: 2, Low: 1 }[c])} ${c} confidence</span>` : ''}`;

  async function api(path, opts) {
    const res = await fetch(path, opts);
    const body = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(body.error || res.statusText);
    return body;
  }

  // ---------------- Report ----------------
  async function load(sym, { fresh = false } = {}) {
    symbol = sym.toUpperCase();
    history.replaceState(null, '', `#${encodeURIComponent(symbol)}`);
    $('sym').value = symbol;
    renderChips();
    $('report').innerHTML = `<div class="empty">The agent is reading ${esc(symbol)}'s business, news and chart… (first time can take ~10 seconds)</div>`;
    ['coming', 'good', 'bad', 'scenarios', 'fund', 'news'].forEach((id) => { $(id).innerHTML = ''; });
    $('deep').hidden = true;
    try {
      const r = await api(`/api/agent?symbol=${encodeURIComponent(symbol)}${fresh ? '&fresh=1' : ''}`);
      if (r.symbol !== symbol) return;
      render(r);
      $('updated').textContent = `analyzed ${new Date(r.generatedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`;
    } catch (e) {
      $('report').innerHTML = `<div class="empty">Could not analyze ${esc(symbol)}: ${esc(e.message)}</div>`;
    }
  }

  function render(r) {
    const partBar = (p) => `<div class="part"><span>${esc(p.label)}</span><div class="pbar"><i class="${p.score >= 0 ? 'pos' : 'neg'}" style="width:${Math.min(50, Math.abs(p.score) / 2)}%;${p.score >= 0 ? 'left:50%' : `right:50%`}"></i></div><b class="${cls(p.score)}">${p.score > 0 ? '+' : ''}${p.score}</b><em class="muted small">${Math.round(p.weight * 100)}% weight</em></div>`;
    $('report').innerHTML = `
      <div class="rep-head">
        <div>
          <div class="rep-sym">${esc(r.symbol.replace(/\.PS$/, ''))}${/\.PS$/.test(r.symbol) ? '<span class="xch">PSE</span>' : ''} <span class="muted rep-name">${esc(r.name)}</span></div>
          <div class="rep-price mono">${fmtNum(r.price)} ${esc(r.currency)} <span class="${cls(r.change1m)} small">${pct(r.change1m)} 1 month</span> <span class="${cls(r.change3m)} small">${pct(r.change3m)} 3 months</span>
            ${r.bench ? `<span class="muted small">· ${esc(r.bench)} ${pct(r.benchRet3m)} 3 months</span>` : ''}</div>
        </div>
        <div class="rep-stance">
          <div class="muted small">My outlook for the next 1–3 months</div>
          ${stanceTag(r.stance, r.confidence)}
        </div>
      </div>
      <p class="rep-summary">${esc(r.summary)}</p>
      <div class="parts">${r.parts.map(partBar).join('')}</div>
      ${r.adjustments.length ? `<div class="muted small adj">Adjustments: ${r.adjustments.map(esc).join(' · ')}</div>` : ''}
      ${r.lessonsApplied.length ? `<div class="lesson-box"><b>🧠 Lessons applied to this call</b>${r.lessonsApplied.map((l) => `<div class="${l.good ? 'up' : 'warn-t'}">${l.good ? '✔' : '⚠'} ${esc(l.text)} <span class="muted">${esc(l.fix)}</span></div>`).join('')}</div>` : ''}
      ${r.pastMistakes.length ? `<div class="lesson-box bad"><b>Last time I was wrong on ${esc(r.symbol)}</b>${r.pastMistakes.slice(0, 2).map((m) => `<div>${esc(day(m.createdAt))}: ${esc(m.call)} → ${pct(m.resultPct)}. ${esc(m.causes[0].text)}</div>`).join('')}</div>` : ''}
      <div class="rep-foot muted small">
        ${r.recorded ? 'This outlook was saved and will be graded in about a month.' : 'My saved outlook on this stock is still being tracked (one open outlook at a time).'}
        <a href="/#${encodeURIComponent(r.symbol)}@1d">Open the chart →</a>
        <button class="linkbtn" id="refreshRep">Re-analyze now</button>
      </div>`;
    $('refreshRep').onclick = () => load(symbol, { fresh: true });

    // What's coming
    const coming = r.coming || [];
    $('coming').innerHTML = coming.length ? coming.map((e) => `
      <div class="event">
        <div class="ev-date">${e.date ? `<b>${esc(new Date(`${e.date}T00:00:00`).toLocaleDateString(undefined, { month: 'short', day: 'numeric' }))}</b><span class="muted small">${e.inDays === 0 ? 'today' : e.inDays != null ? `in ${e.inDays} days` : ''}${e.estimate ? ' (estimate)' : ''}</span>` : '<span class="muted small">news</span>'}</div>
        <div class="ev-body">
          <div>${TONE[e.expected] || ''} <b>${esc(e.title)}</b></div>
          ${e.detail ? `<div class="muted small">${e.url ? `<a href="${esc(e.url)}" target="_blank" rel="noopener">${esc(e.detail)}</a>` : esc(e.detail)}</div>` : ''}
          ${e.why ? `<div class="small">${esc(e.why)}</div>` : ''}
          ${e.ifGood ? `<div class="small"><span class="up">If good:</span> ${esc(e.ifGood)}</div>` : ''}
          ${e.ifBad ? `<div class="small"><span class="down">If bad:</span> ${esc(e.ifBad)}</div>` : ''}
        </div>
      </div>`).join('') : '<div class="muted small">No dated events found in the next few months. Watch the news below for surprises.</div>';

    const sign = (x) => `<li data-tip="${esc(x.text)}">${x.url ? `<a href="${esc(x.url)}" target="_blank" rel="noopener">${esc(x.title)}</a>` : esc(x.title)}<div class="muted small">${esc(x.from === 'news' ? x.text : x.text)}</div></li>`;
    $('good').innerHTML = r.good.map(sign).join('') || '<li class="muted">No clear good signs right now.</li>';
    $('bad').innerHTML = r.bad.map(sign).join('') || '<li class="muted">No clear red flags right now.</li>';
    $('scenarios').innerHTML = `<div class="scn good"><b>▲ Good case</b><p>${esc(r.scenarios.good)}</p></div><div class="scn bad"><b>▼ Bad case</b><p>${esc(r.scenarios.bad)}</p></div>`;

    renderFund(r);
    $('news').innerHTML = r.news.length ? r.news.map((n) => `
      <div class="news-row">
        ${TONE[n.tone] || TONE.neutral}
        <div><a href="${esc(n.url)}" target="_blank" rel="noopener">${esc(n.title)}</a>
          <div class="muted small">${esc(n.source)} · ${esc(day(n.date))}${n.impact !== 'low' ? ` · ${esc(n.impact)} impact` : ''}${n.tags?.length ? ` · ${esc(n.tags.join(', '))}` : ''}</div></div>
      </div>`).join('') : '<div class="muted small">No recent news found.</div>';

    if (r.deep) renderDeep(r.deep);
  }

  function renderFund(r) {
    const f = r.fundamentals;
    if (!f) { $('fund').innerHTML = `<div class="muted small">No fundamentals for this symbol${r.fundError ? ` (${esc(r.fundError)})` : ''}. Indices, currencies and crypto don't have company financials.</div>`; return; }
    const row = (k, v, tip) => (v == null || v === '—' ? '' : `<div data-tip="${esc(tip)}"><span>${k}</span><b>${v}</b></div>`);
    $('fund').innerHTML = `
      <div class="kv fund-kv">
        ${row('Market cap (company value)', big(f.marketCap), 'Share price × all shares.')}
        ${row('P/E (price ÷ yearly profit per share)', f.pe ?? '—', 'How many years of current profit you pay for. Lower = cheaper.')}
        ${row('Forward P/E (vs next year\'s profit)', f.forwardPe ?? '—', 'P/E using analysts\' profit forecast for next year.')}
        ${row('P/B (price ÷ net assets per share)', f.pb ?? '—', 'Under 1 means you pay less than the company\'s net assets.')}
        ${row('Sales growth (vs a year ago)', f.revenueGrowth != null ? pct(f.revenueGrowth) : '—', 'Change in revenue (total sales).')}
        ${row('Profit growth (vs a year ago)', f.earningsGrowth != null ? pct(f.earningsGrowth) : '—', 'Change in net income (profit after all costs).')}
        ${row('Profit margin (profit per 100 of sales)', f.profitMargin != null ? `${f.profitMargin}%` : '—', 'How much of each peso/dollar of sales is kept as profit.')}
        ${row('ROE (yearly profit on shareholders\' money)', f.roe != null ? `${f.roe}%` : '—', 'Above 15% is strong.')}
        ${row('Debt-to-equity (what it owes vs owns)', f.debtToEquity ?? '—', f.debtNote ? `Here: ${f.debtNote}. Banks naturally run high.` : 'Above 2.5 is heavy for most non-banks.')}
        ${row('Current ratio (short-term assets ÷ debts)', f.currentRatio ?? '—', 'Below 1: short-term debts exceed short-term assets.')}
        ${row('Dividend yield (yearly cash payout)', f.divYield ? `${f.divYield}%` : '—', 'Yearly dividends ÷ price.')}
        ${row('Free float (shares the public trades)', f.floatPct != null ? `${f.floatPct}%` : '—', 'Low float = easier to push the price around.')}
        ${row('52-week range (1-year low – high)', f.week52?.low != null ? `${fmtNum(f.week52.low)} – ${fmtNum(f.week52.high)}` : '—', '')}
        ${f.analyst?.count ? row('Analysts\' average target', `${fmtNum(f.analyst.target)} (${pct(f.analyst.upsidePct)})`, `${f.analyst.count} analysts: ${f.analyst.buy} buy, ${f.analyst.hold} hold, ${f.analyst.sell} sell.`) : ''}
      </div>
      ${r.fundCheck ? `<div class="muted small">Fundamentals score: <b class="${cls(r.fundCheck.score)}">${r.fundCheck.score > 0 ? '+' : ''}${r.fundCheck.score} (${esc(r.fundCheck.label)})</b> · source: ${esc(f.source)}${f.about ? ` · <span data-tip="${esc(f.about)}">about the company</span>` : ''}</div>` : ''}`;
  }

  function renderDeep(d) {
    $('deep').hidden = false;
    $('deep').innerHTML = `
      <h3>🔎 Deep research by Claude <span class="muted small">${esc(new Date(d.generatedAt).toLocaleString([], { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' }))} · ${d.usage?.searches ?? 0} web searches</span></h3>
      <div class="rep-stance-inline">${stanceTag(d.stance, d.confidence)}</div>
      <p class="rep-summary">${esc(d.summary)}</p>
      ${d.mistakes_reflection ? `<div class="lesson-box"><b>🧠 What my past mistakes taught me here</b><div>${esc(d.mistakes_reflection)}</div></div>` : ''}
      ${d.coming_up.length ? `<div class="deep-sec"><b>What's coming</b>${d.coming_up.map((e) => `<div class="event"><div class="ev-date"><b>${esc(e.date === 'unknown' ? '—' : e.date)}</b></div><div class="ev-body"><div>${TONE[e.expected]} <b>${esc(e.event)}</b></div><div class="small">${esc(e.why)}</div><div class="small"><span class="up">If good:</span> ${esc(e.if_good)}</div><div class="small"><span class="down">If bad:</span> ${esc(e.if_bad)}</div></div></div>`).join('')}</div>` : ''}
      <div class="agent-two">
        <div><b class="up">▲ Good signs</b><ul class="sign-list">${d.good_signs.map((x) => `<li>${esc(x)}</li>`).join('')}</ul></div>
        <div><b class="down">▼ Bad signs</b><ul class="sign-list">${d.bad_signs.map((x) => `<li>${esc(x)}</li>`).join('')}</ul></div>
      </div>
      <div class="scenarios"><div class="scn good"><b>▲ Good case</b><p>${esc(d.good_case)}</p></div><div class="scn bad"><b>▼ Bad case</b><p>${esc(d.bad_case)}</p></div></div>
      ${d.news_findings.length ? `<div class="deep-sec"><b>News Claude found</b>${d.news_findings.map((n) => `<div class="news-row">${TONE[n.tone]}<div><a href="${esc(n.url)}" target="_blank" rel="noopener">${esc(n.headline)}</a><div class="muted small">${esc(n.source)} · ${esc(n.date)}</div><div class="small">${esc(n.why_it_matters)}</div></div></div>`).join('')}</div>` : ''}
      ${d.sources?.length ? `<details><summary class="muted small">Sources searched (${d.sources.length})</summary>${d.sources.map((s) => `<div class="small"><a href="${esc(s.url)}" target="_blank" rel="noopener">${esc(s.title || s.url)}</a></div>`).join('')}</details>` : ''}`;
  }

  async function runDeep() {
    if (!llm || llm.state !== 'ready') { alert(llm?.text || 'Deep research is not set up.'); return; }
    const btn = $('deepBtn');
    btn.disabled = true; btn.textContent = '🔎 Claude is researching… (1–3 minutes)';
    try {
      const d = await api(`/api/agent/deep?symbol=${encodeURIComponent(symbol)}`, { method: 'POST' });
      renderDeep(d);
      $('deep').scrollIntoView({ behavior: 'smooth', block: 'start' });
    } catch (e) {
      alert(`Deep research failed: ${e.message}`);
    } finally {
      btn.disabled = false; btn.textContent = '🔎 Deep research with Claude';
    }
  }

  // ---------------- Memory: track record, lessons, mistakes ----------------
  async function loadMemory() {
    try {
      const m = await api('/api/agent/memory');
      llm = m.llm;
      $('llmNote').innerHTML = llm.state === 'ready' ? `Deep research: <span class="up">${esc(llm.text)}</span>` : `Deep research: <span class="warn-t">${esc(llm.text)}</span> The free agent works without it.`;
      $('deepBtn').classList.toggle('dim', llm.state !== 'ready');
      const tile = (label, s, sub) => `<div class="stat"><small>${label}</small><b class="${s.rate == null ? '' : s.rate >= 50 ? 'up' : 'down'}">${s.rate == null ? '—' : `${s.rate}%`}</b><span class="muted small">${sub}</span></div>`;
      $('scorecard').innerHTML = `
        <div class="stat-row mini">
          ${tile('My outlooks', m.agent, m.agent.finished ? `${m.agent.hits} of ${m.agent.finished} right` : `${m.agent.open} waiting to be graded`)}
          ${tile('Chart calls (live)', m.tech, m.tech.finished ? `${m.tech.hits} of ${m.tech.finished} right` : `${m.tech.total} still playing out`)}
          ${m.replay ? `<div class="stat"><small>Past-year replay</small><b class="${m.replay.hitRate >= 50 ? 'up' : 'down'}">${m.replay.hitRate}%</b><span class="muted small">of ${m.replay.calls} replayed chart calls</span></div>` : ''}
        </div>
        <div class="muted small">Outlooks are graded after ~1 month: bullish is right if the price rose, bearish if it fell, neutral if it stayed within ±5%.</div>`;
      $('lessons').innerHTML = m.lessons.length ? m.lessons.map((l) => `
        <div class="lesson ${l.type}">
          <div>${l.type === 'mistake' ? '⚠' : '✔'} ${esc(l.text)}</div>
          <div class="small">${esc(l.fix)}</div>
          <div class="muted small">${l.kind === 'agent' ? 'my outlooks' : 'chart calls'} · evidence: ${l.live ? `${l.live} live` : ''}${l.live && l.replay ? ' + ' : ''}${l.replay ? `${l.replay} replayed` : ''} calls</div>
        </div>`).join('') : '<div class="muted small">No lessons yet. A lesson only forms when the same kind of call fails clearly more often than normal.</div>';
      $('mistakes').innerHTML = m.reviews.length ? m.reviews.slice(0, 12).map((r) => `
        <div class="mistake" data-sym="${esc(r.symbol)}">
          <div><b class="mono">${esc(r.symbol.replace(/\.PS$/, ''))}</b> <span class="muted small">${esc(day(r.createdAt))} · ${esc(r.call)}</span> <b class="${cls(r.resultPct)}">${pct(r.resultPct)}</b></div>
          <div class="small">${esc(r.causes[0].text)}</div>
          <div class="muted small">Lesson: ${esc(r.lesson)}</div>
        </div>`).join('') : `<div class="muted small">No finished wrong calls yet. ${m.tech.total ? `${m.tech.total} chart calls and ${m.agent.open} outlooks are still playing out; each one that goes wrong will be reviewed here.` : ''}</div>`;
    } catch (e) {
      $('scorecard').innerHTML = `<div class="muted small">Could not load: ${esc(e.message)}</div>`;
    }
  }

  // ---------------- Radar ----------------
  async function loadRadar() {
    try {
      const rows = await api(`/api/agent/radar?symbols=${watchlist.map(encodeURIComponent).join(',')}`);
      const items = [];
      for (const r of rows) {
        if (r.error) continue;
        for (const e of r.coming) items.push({ sym: r.symbol, sort: e.inDays, html: `${TONE[e.expected] || TONE.uncertain} <b class="mono">${esc(r.symbol.replace(/\.PS$/, ''))}</b> ${esc(e.title)} <span class="muted small">${e.inDays === 0 ? 'today' : `in ${e.inDays} days`}${e.estimate ? ' (est.)' : ''}</span>` });
        for (const n of r.news) items.push({ sym: r.symbol, sort: -1, html: `${TONE[n.tone]} <b class="mono">${esc(r.symbol.replace(/\.PS$/, ''))}</b> <a href="${esc(n.url)}" target="_blank" rel="noopener">${esc(n.title)}</a> <span class="muted small">${esc(n.source)}</span>` });
      }
      items.sort((a, b) => a.sort - b.sort);
      const stances = rows.filter((r) => !r.error).map((r) => `<span class="radar-chip" data-sym="${esc(r.symbol)}">${esc(r.symbol.replace(/\.PS$/, ''))} <span class="act ${STANCE_CLS[r.stance]}">${STANCE_ICON[r.stance]}</span></span>`).join('');
      $('radar').innerHTML = `<div class="radar-stances">${stances}</div>${items.length ? items.map((i) => `<div class="radar-row">${i.html}</div>`).join('') : '<div class="muted small">Nothing scheduled in the next 3 weeks and no big news in the last 48 hours.</div>'}`;
    } catch (e) {
      $('radar').innerHTML = `<div class="muted small">Could not load: ${esc(e.message)}</div>`;
    }
  }

  function renderChips() {
    $('chips').innerHTML = watchlist.map((s) => `<button class="chip${s === symbol ? ' on' : ''}" data-sym="${esc(s)}">${esc(s.replace(/\.PS$/, ''))}</button>`).join('');
  }

  // ---------------- Controls ----------------
  $('goBtn').onclick = () => { const v = $('sym').value.trim(); if (v) load(v); };
  $('sym').onkeydown = (e) => { if (e.key === 'Enter') $('goBtn').click(); };
  $('deepBtn').onclick = runDeep;
  document.addEventListener('click', (e) => {
    const t = e.target.closest('[data-sym]');
    if (t && !e.target.closest('a')) load(t.dataset.sym);
  });
  window.addEventListener('hashchange', () => { const s = decodeURIComponent(location.hash.slice(1)).toUpperCase(); if (s && s !== symbol) load(s); });

  const tipEl = $('tooltip');
  document.addEventListener('mouseover', (e) => {
    const t = e.target.closest('[data-tip]');
    if (!t || !t.dataset.tip) { tipEl.hidden = true; return; }
    tipEl.textContent = t.dataset.tip;
    tipEl.hidden = false;
    const r = t.getBoundingClientRect();
    const left = Math.min(Math.max(8, r.left + r.width / 2 - tipEl.offsetWidth / 2), innerWidth - tipEl.offsetWidth - 8);
    let top = r.top - tipEl.offsetHeight - 8;
    if (top < 8) top = r.bottom + 8;
    tipEl.style.left = `${left}px`; tipEl.style.top = `${top}px`;
  });

  load(symbol);
  loadMemory();
  loadRadar();
  setInterval(loadMemory, 5 * 60_000);
})();
