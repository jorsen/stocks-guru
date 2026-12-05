(() => {
  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const money = (v) => (v == null ? '—' : v >= 1e9 ? `$${(v / 1e9).toFixed(1)}B` : v >= 1e6 ? `$${(v / 1e6).toFixed(0)}M` : `$${Math.round(v).toLocaleString()}`);
  const usd = (v) => (v == null ? '—' : `$${v.toFixed(2)}`);
  const pct = (v) => (v == null ? '—' : `${v > 0 ? '+' : ''}${v.toFixed(1)}%`);
  const cls = (v) => (v > 0 ? 'up' : v < 0 ? 'down' : '');

  const ACT = {
    BUY: { cls: 'buy', icon: '▲' },
    CONSIDER: { cls: 'consider', icon: '✔' },
    WATCH: { cls: 'watch', icon: '👁' },
    WAIT: { cls: 'wait', icon: '⏸' },
    AVOID: { cls: 'avoid', icon: '✕' },
  };
  const ICON = { good: '<span class="up">✔</span>', warn: '<span class="warn-t">⚠</span>', bad: '<span class="down">✕</span>', info: '<span class="muted">•</span>' };
  const NOTES = {
    upcoming: 'IPOs expected to set their price in the coming days or weeks. Note: US IPOs usually pause from mid-December to early January.',
    recent: 'Already trading. These get the IPO checklist plus a live chart verdict and their gain or loss since the IPO price.',
    filed: 'These companies have filed paperwork to go public but haven\'t set a price or date. Offer amounts at this stage are often placeholders.',
  };

  let data = null;
  const ui = { tab: 'recent', hideSpac: true, verdict: 'all', q: '' };

  function renderMood() {
    const m = data.mood;
    if (!m || m.label === 'Unknown') { $('moodCard').innerHTML = '<h3>IPO market mood</h3><div class="muted">Not enough recent IPOs to judge.</div>'; return; }
    $('moodCard').innerHTML = `
      <h3>IPO market mood (how recent IPOs are doing)</h3>
      <div class="mood ${m.tone}">${m.label === 'Hot' ? '🔥' : m.label === 'Cold' ? '🧊' : '〰'} ${m.label}</div>
      <p>${esc(m.text)}</p>
      <div class="kv">
        <div><span>Average return since listing</span><b class="${cls(m.avgReturn)}">${pct(m.avgReturn)}</b></div>
        <div><span>Trading above IPO price</span><b>${m.pctAbove.toFixed(0)}% of ${m.count}</b></div>
        <div><span>Best performer</span><b class="up">${esc(m.best.symbol)} ${pct(m.best.ret)}</b></div>
        <div><span>Worst performer</span><b class="down">${esc(m.worst.symbol)} ${pct(m.worst.ret)}</b></div>
      </div>
      <p class="muted small">A hot IPO market means investors are eager, but it can also mean prices are stretched. Don't chase first-day pops.</p>`;
  }

  function card(x) {
    const a = ACT[x.verdict.action];
    const price = x.kind === 'recent' ? usd(x.ipoPrice)
      : x.priceLow != null ? (x.priceLow === x.priceHigh ? usd(x.priceLow) : `${usd(x.priceLow)} – ${usd(x.priceHigh)}`) : 'not set yet';
    const dateLabel = { upcoming: 'Expected date', recent: 'Listed on', filed: 'Filed on' }[x.kind];
    const fact = (k, v, tip) => `<div${tip ? ` data-tip="${esc(tip)}"` : ''}><small>${k}</small><b>${v}</b></div>`;
    const checks = x.checks || [];
    const main = checks.filter((c) => c.level !== 'info');
    const info = checks.filter((c) => c.level === 'info');
    const live = x.kind === 'recent' && x.quote
      ? `<div class="ipo-live">
          <div><small>Price now</small><b>${usd(x.quote.price)}</b></div>
          <div><small>Since IPO</small><b class="${cls(x.returnPct)}">${pct(x.returnPct)}</b></div>
          <div data-tip="Chart verdict from the trading desk's technical analysis${x.tech?.tf ? ` (${x.tech.tf === '1h' ? 'hourly' : 'daily'} chart)` : ''}."><small>Chart verdict</small><b>${x.tech && !x.tech.error ? `${esc(x.tech.verdict?.action)} <span class="muted small">${x.tech.verdict?.confidence ? `(${esc(x.tech.verdict.confidence.toLowerCase())} confidence)` : `(${esc(x.tech.signal)})`}</span>` : '<span class="muted">too new</span>'}</b></div>
          <a class="btn" href="/#${encodeURIComponent(x.symbol)}@${x.tech?.tf || '1d'}">Open chart →</a>
        </div>` : '';
    return `<article class="ipo-card ${a.cls}">
      <header>
        <div>
          <div class="ipo-sym">${esc(x.symbol || 'TBA')}${x.spac ? '<span class="xch" data-tip="Special Purpose Acquisition Company: a shell with no business yet.">SPAC</span>' : ''}</div>
          <div class="ipo-name">${esc(x.name)}</div>
          <div class="muted small">${esc(x.exchange || 'Exchange not set')}</div>
        </div>
        <span class="act ${a.cls} big">${a.icon} ${x.verdict.action}</span>
      </header>
      <div class="ipo-facts">
        ${fact(x.kind === 'recent' ? 'IPO price' : 'Price range', price, 'The price per share the company sells at in the IPO.')}
        ${fact(dateLabel, esc(x.date || '—'))}
        ${fact('Raising', money(x.offerAmount), 'Total money raised in the IPO (offer amount).')}
        ${fact('Valuation', money(x.marketCap), 'Market cap: total shares × IPO price.')}
      </div>
      ${live}
      <p class="ipo-headline">${esc(x.verdict.headline)}</p>
      <ul class="ipo-checks">
        ${main.map((c) => `<li data-tip="${esc(c.text)}">${ICON[c.level]} ${esc(c.title)}</li>`).join('')}
      </ul>
      <details>
        <summary>More details${x.description ? ' &amp; company description' : ''}</summary>
        <ul class="ipo-checks">${info.map((c) => `<li>${ICON.info} <b>${esc(c.title)}</b><div class="muted small">${esc(c.text)}</div></li>`).join('')}
          ${main.map((c) => `<li>${ICON[c.level]} <b>${esc(c.title)}</b><div class="muted small">${esc(c.text)}</div></li>`).join('')}</ul>
        ${x.description ? `<p class="small">${esc(x.description)}${x.description.length >= 600 ? '…' : ''}</p>` : ''}
        <div class="muted small">${[x.ceo ? `CEO: ${esc(x.ceo)}` : '', x.employees ? `${x.employees.toLocaleString()} employees` : '', x.website ? `<a href="https://${esc(x.website.replace(/^https?:\/\//, ''))}" target="_blank" rel="noopener">${esc(x.website)}</a>` : ''].filter(Boolean).join(' · ')}</div>
      </details>
    </article>`;
  }

  function render() {
    if (!data) return;
    document.querySelectorAll('#tabSeg button').forEach((b) => {
      const n = (data[b.dataset.v] || []).filter((x) => !(ui.hideSpac && x.spac)).length;
      b.textContent = b.textContent.replace(/ \[\d+\]$/, '') + ` [${n}]`;
      b.classList.toggle('on', b.dataset.v === ui.tab);
    });
    $('tabNote').textContent = NOTES[ui.tab];
    const q = ui.q.trim().toLowerCase();
    const rows = (data[ui.tab] || []).filter((x) => !(ui.hideSpac && x.spac)
      && (ui.verdict === 'all' || x.verdict.action === ui.verdict)
      && (!q || (x.symbol || '').toLowerCase().includes(q) || x.name.toLowerCase().includes(q)));
    $('grid').innerHTML = rows.map(card).join('') || `<div class="empty">${ui.tab === 'upcoming'
      ? 'No US IPOs are scheduled to price right now. This is normal around the year-end holidays.<br>Check "Just filed" to see who is lining up to go public.'
      : 'Nothing matches these filters.'}</div>`;
  }

  async function load() {
    $('updated').textContent = 'loading IPO data… (first load can take ~10 seconds)';
    try {
      const res = await fetch('/api/ipos');
      if (!res.ok) throw new Error((await res.json()).error || res.statusText);
      data = await res.json();
      if (!data.upcoming.length && ui.tab === 'upcoming') ui.tab = 'recent';
      renderMood();
      render();
      $('updated').textContent = `updated ${new Date(data.updatedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`;
    } catch (e) {
      $('updated').textContent = `could not load IPO data: ${e.message}`;
      $('grid').innerHTML = `<div class="empty">Could not load IPO data (${esc(e.message)}). Try Refresh in a minute.</div>`;
    }
  }

  document.querySelectorAll('#tabSeg button').forEach((b) => { b.onclick = () => { ui.tab = b.dataset.v; render(); }; });
  $('hideSpac').onchange = (e) => { ui.hideSpac = e.target.checked; render(); };
  $('verdictSel').onchange = (e) => { ui.verdict = e.target.value; render(); };
  $('q').oninput = (e) => { ui.q = e.target.value; render(); };
  $('refreshBtn').onclick = load;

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
})();
