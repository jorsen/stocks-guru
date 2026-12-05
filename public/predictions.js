(() => {
  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const decimalsFor = (v) => { const a = Math.abs(v); return a >= 10 ? 2 : a >= 1 ? 3 : a >= 0.01 ? 4 : 6; };
  const fmt = (v) => (v == null || !Number.isFinite(v) ? '—' : v.toLocaleString(undefined, { minimumFractionDigits: decimalsFor(v), maximumFractionDigits: decimalsFor(v) }));
  const pct = (v) => (v == null || !Number.isFinite(v) ? '—' : `${v > 0 ? '+' : ''}${v.toFixed(2)}%`);
  const cls = (v) => (v > 0 ? 'up' : v < 0 ? 'down' : '');
  const isPse = (s) => /\.PS$/i.test(s);
  const TF = { '15m': '15-min chart', '1h': 'hourly chart', '1d': 'daily chart', '1wk': 'weekly chart' };

  const STATUS = {
    waiting: { label: 'Waiting', plain: 'order not triggered yet', cls: 's-wait', group: 'active' },
    open: { label: 'Active', plain: 'still playing out', cls: 's-open', group: 'active' },
    won: { label: 'Won', plain: 'hit the profit target', cls: 's-good', group: 'good' },
    correct: { label: 'Correct', plain: 'price fell, as warned', cls: 's-good', group: 'good' },
    lost: { label: 'Lost', plain: 'hit the stop-loss', cls: 's-bad', group: 'bad' },
    wrong: { label: 'Wrong', plain: 'price rose instead', cls: 's-bad', group: 'bad' },
    closed: { label: 'Timed out', plain: 'closed after 20 candles', cls: 's-other', group: 'other' },
    expired: { label: 'Expired', plain: 'price never reached the buy price', cls: 's-other', group: 'other' },
  };
  const ACTION = {
    BUY: { cls: 'buy', icon: '▲', plain: 'expects a rise' },
    SELL: { cls: 'sell', icon: '▼', plain: 'expects a fall' },
    AVOID: { cls: 'avoid', icon: '✕', plain: 'stay away, likely to fall' },
  };

  let data = [];
  const filter = { status: 'all', action: 'all', market: 'pse', q: '' };

  // A finished call counts as a hit if it made money (or, for AVOID, the price fell).
  const finished = (p) => ['won', 'lost', 'closed', 'correct', 'wrong'].includes(p.status);
  const isHit = (p) => p.status === 'won' || p.status === 'correct' || (p.status === 'closed' && p.resultPct > 0);

  function summarize(arr) {
    const done = arr.filter(finished);
    const hits = done.filter(isHit).length;
    const trades = done.filter((p) => p.action !== 'AVOID' && p.resultPct != null);
    return {
      total: arr.length,
      done: done.length,
      hits,
      rate: done.length ? (hits / done.length) * 100 : null,
      avg: trades.length ? trades.reduce((s, p) => s + p.resultPct, 0) / trades.length : null,
      active: arr.filter((p) => p.status === 'open' || p.status === 'waiting').length,
    };
  }

  function renderStats() {
    const s = summarize(data);
    const tile = (label, value, sub, c = '') => `<div class="stat"><small>${label}</small><b class="${c}">${value}</b><span class="muted small">${sub}</span></div>`;
    $('stats').innerHTML = [
      tile('Total calls', s.total, 'every BUY / SELL / AVOID saved'),
      tile('Finished', s.done, 'calls that have played out'),
      tile('Hit rate (accuracy)', s.rate == null ? '—' : `${s.rate.toFixed(0)}%`, s.done ? `${s.hits} of ${s.done} were right` : 'no finished calls yet', s.rate == null ? '' : s.rate >= 50 ? 'up' : 'down'),
      tile('Average result per trade', pct(s.avg), 'gain or loss per BUY/SELL trade', cls(s.avg)),
      tile('Active now', s.active, 'still waiting or in progress'),
    ].join('');

    const bars = (groups) => groups.map(([label, arr]) => {
      const g = summarize(arr);
      const w = g.rate ?? 0;
      return `<div class="bar-row">
        <span>${label}</span>
        <div class="hbar" data-tip="${g.done ? `${g.hits} of ${g.done} finished calls were right` : 'No finished calls yet'}"><div style="width:${w}%" class="${g.rate == null ? '' : g.rate >= 50 ? 'good' : 'bad'}"></div></div>
        <b>${g.rate == null ? '—' : `${g.rate.toFixed(0)}%`}</b>
        <em class="muted small">${g.done}/${g.total}</em>
      </div>`;
    }).join('');
    $('byConf').innerHTML = bars(['High', 'Medium', 'Low'].map((c) => [`${c} confidence`, data.filter((p) => p.confidence === c)]));
    $('byAction').innerHTML = bars([
      ['BUY (expects a rise)', data.filter((p) => p.action === 'BUY')],
      ['SELL (expects a fall)', data.filter((p) => p.action === 'SELL')],
      ['AVOID (stay away)', data.filter((p) => p.action === 'AVOID')],
    ]);
    $('byMarket').innerHTML = bars([
      ['Philippines (PSE)', data.filter((p) => isPse(p.symbol))],
      ['Other markets', data.filter((p) => !isPse(p.symbol))],
    ]);
  }

  function renderRows() {
    const q = filter.q.trim().toUpperCase();
    const rows = data.filter((p) => (filter.status === 'all' || STATUS[p.status]?.group === filter.status)
      && (filter.action === 'all' || p.action === filter.action)
      && (filter.market === 'all' || (filter.market === 'pse') === isPse(p.symbol))
      && (!q || p.symbol.includes(q) || (p.name || '').toUpperCase().includes(q)));
    if (!rows.length) {
      $('rows').innerHTML = `<tr><td colspan="7" class="empty">${data.length
        ? 'No calls match these filters.'
        : 'No predictions yet. Open the <a href="/">trading desk</a>: every BUY / SELL / AVOID call is saved here automatically, then checked as prices move.'}</td></tr>`;
      return;
    }
    $('rows').innerHTML = rows.map((p) => {
      let st = STATUS[p.status] || { label: p.status, plain: '', cls: '' };
      if (p.status === 'waiting' && p.entryType === 'market') st = { ...st, plain: 'starts at the next market open' };
      const a = ACTION[p.action];
      const date = new Date(p.createdAt);
      const plan = p.action === 'AVOID'
        ? `<span class="muted">at</span> ${fmt(p.price)} <div class="muted small">right if lower after 10 candles</div>`
        : `${fmt(p.entry)} <span class="muted">→</span> <span class="down">${fmt(p.stop)}</span> / <span class="up">${fmt(p.target1)}</span>
           <div class="muted small">${(p.action === 'SELL'
    ? { market: 'sell short at market (right away)', limit: 'short with a limit order (wait for a bounce)', stop: 'short with a stop order (on the break lower)' }
    : { market: 'buy at market (right away)', limit: 'limit order (wait for a dip)', stop: 'stop order (buy on the break higher)' })[p.entryType] || ''}</div>`;
      const live = p.status === 'open' && p.livePct != null ? `<div class="small ${cls(p.action === 'AVOID' ? -p.livePct : p.livePct)}">${pct(p.livePct)} since call</div>` : '';
      const result = p.resultPct != null
        ? `<b class="${cls(p.resultPct)}">${pct(p.resultPct)}</b>${p.resultR != null ? `<div class="muted small">${p.resultR > 0 ? '+' : ''}${p.resultR.toFixed(2)}R (times the risk)</div>` : '<div class="muted small">loss avoided</div>'}`
        : '<span class="muted">pending</span>';
      return `<tr data-go="${esc(p.symbol)}@${esc(p.tf)}" data-tip="${esc((p.reasons || []).join(' · '))}">
        <td>${date.toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}<div class="muted small">${date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })} · ${TF[p.tf] || p.tf}</div></td>
        <td><b class="mono">${esc(p.symbol.replace(/\.PS$/, ''))}</b>${isPse(p.symbol) ? '<span class="xch">PSE</span>' : ''}<div class="muted small ell">${esc(p.name)}</div></td>
        <td><span class="act ${a.cls}">${a.icon} ${p.action}</span><div class="muted small">${a.plain}${p.confidence ? ` · ${p.confidence.toLowerCase()} confidence` : ''}</div></td>
        <td class="mono">${plan}</td>
        <td class="mono">${fmt(p.lastPrice ?? p.price)}${live}</td>
        <td><span class="status ${st.cls}">${st.label}</span><div class="muted small">(${st.plain})</div></td>
        <td class="mono">${result}</td>
      </tr>`;
    }).join('');
  }

  async function load() {
    $('checked').textContent = 'checking prices…';
    try {
      const res = await fetch('/api/predictions');
      const body = await res.json();
      data = body.predictions || [];
      renderStats();
      renderRows();
      $('checked').textContent = `prices checked ${new Date(body.checkedAt || Date.now()).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`;
    } catch (e) {
      $('checked').textContent = `could not load: ${e.message}`;
    }
  }

  // Controls
  document.querySelectorAll('#statusSeg button').forEach((b) => {
    b.onclick = () => {
      filter.status = b.dataset.v;
      document.querySelectorAll('#statusSeg button').forEach((x) => x.classList.toggle('on', x === b));
      renderRows();
    };
  });
  $('actionSel').onchange = (e) => { filter.action = e.target.value; renderRows(); };
  $('marketSel').onchange = (e) => { filter.market = e.target.value; renderRows(); };
  $('q').oninput = (e) => { filter.q = e.target.value; renderRows(); };
  $('refreshBtn').onclick = load;
  $('rows').addEventListener('click', (e) => {
    const tr = e.target.closest('tr[data-go]');
    if (tr && !e.target.closest('a')) location.href = `/#${tr.dataset.go}`;
  });
  $('clearBtn').onclick = async () => {
    if (!confirm('Delete all saved predictions? This cannot be undone.')) return;
    await fetch('/api/predictions/clear', { method: 'POST' });
    load();
  };

  // Tooltips (same behaviour as the trading desk)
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

  load();
  setInterval(load, 60_000);
})();
