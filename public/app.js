/* global LightweightCharts */
(() => {
  const LC = LightweightCharts;
  const $ = (id) => document.getElementById(id);
  const TF_LABEL = { '1m': '1 Minute', '5m': '5 Minute', '15m': '15 Minute', '1h': 'Hourly', '1d': 'Daily', '1wk': 'Weekly' };
  const COLORS = { up: '#22c55e', down: '#ef4444', ema20: '#0ea5e9', ema50: '#d97706', ema200: '#8b5cf6', vwap: '#db2777', bb: '#64748b', entry: '#3b82f6' };

  // ---------------- State ----------------
  const saved = JSON.parse(localStorage.getItem('sg:state') || '{}');
  const state = {
    symbol: 'AAPL', tf: '1d', preset: 'us', scanTf: '1d', dir: 'all', sort: 'edge',
    refreshSec: 10, watchlist: ['AAPL', 'NVDA', '7203.T', 'RELIANCE.NS', 'SHEL.L', 'BTC-USD'],
    toggles: { ema20: true, ema50: true, ema200: true, vwap: true, bb: false, levels: true, plan: true },
    acct: 10000, riskPct: 1,
    ...saved,
  };
  const fromHash = decodeURIComponent(location.hash.slice(1)).split('@');
  if (fromHash[0]) state.symbol = fromHash[0].toUpperCase();
  if (fromHash[1] && TF_LABEL[fromHash[1]]) state.tf = fromHash[1];
  const persist = () => {
    const { symbol, tf, preset, scanTf, dir, sort, refreshSec, watchlist, toggles, acct, riskPct } = state;
    localStorage.setItem('sg:state', JSON.stringify({ symbol, tf, preset, scanTf, dir, sort, refreshSec, watchlist, toggles, acct, riskPct }));
    history.replaceState(null, '', `#${encodeURIComponent(symbol)}@${tf}`);
  };

  let current = null; // last /api/chart response
  let presets = [];
  let lastScan = [];
  const prevSignals = new Map();
  const prevPrices = new Map();

  // ---------------- Formatting ----------------
  const decimalsFor = (v) => { const a = Math.abs(v); return a >= 1000 ? 2 : a >= 10 ? 2 : a >= 1 ? 3 : a >= 0.01 ? 4 : 6; };
  const fmt = (v, d) => (v == null || !Number.isFinite(v) ? '—' : v.toLocaleString(undefined, { minimumFractionDigits: d ?? decimalsFor(v), maximumFractionDigits: d ?? decimalsFor(v) }));
  const pct = (v, sign = true) => (v == null ? '—' : `${sign && v > 0 ? '+' : ''}${v.toFixed(2)}%`);
  const compact = (v) => (v == null ? '—' : Intl.NumberFormat(undefined, { notation: 'compact', maximumFractionDigits: 2 }).format(v));
  const money = (v, cur) => {
    if (v == null || !Number.isFinite(v)) return '—';
    try { return v.toLocaleString(undefined, { style: 'currency', currency: cur || 'USD', maximumFractionDigits: 2 }); } catch { return fmt(v, 2); }
  };
  const cls = (v) => (v > 0 ? 'up' : v < 0 ? 'down' : '');
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  async function api(path) {
    const res = await fetch(path);
    const body = await res.json();
    if (!res.ok) throw new Error(body.error || res.statusText);
    return body;
  }

  // ---------------- Chart ----------------
  const chart = LC.createChart($('chart'), {
    autoSize: true,
    layout: { background: { type: 'solid', color: '#0e131a' }, textColor: '#8592a3', fontSize: 11, panes: { separatorColor: '#1f2833', separatorHoverColor: '#2b3746' } },
    grid: { vertLines: { color: '#131a22' }, horzLines: { color: '#131a22' } },
    crosshair: { mode: LC.CrosshairMode.Normal },
    rightPriceScale: { borderColor: '#1f2833' },
    timeScale: { borderColor: '#1f2833', timeVisible: true, secondsVisible: false, rightOffset: 6 },
  });
  const line = (color, pane = 0, extra = {}) => chart.addSeries(LC.LineSeries, {
    color, lineWidth: 2, priceLineVisible: false, lastValueVisible: false, crosshairMarkerVisible: false, ...extra,
  }, pane);

  const candle = chart.addSeries(LC.CandlestickSeries, {
    upColor: COLORS.up, downColor: COLORS.down, wickUpColor: COLORS.up, wickDownColor: COLORS.down, borderVisible: false,
  }, 0);
  candle.priceScale().applyOptions({ scaleMargins: { top: 0.08, bottom: 0.22 } });
  const volume = chart.addSeries(LC.HistogramSeries, { priceFormat: { type: 'volume' }, priceScaleId: 'vol', lastValueVisible: false, priceLineVisible: false }, 0);
  volume.priceScale().applyOptions({ scaleMargins: { top: 0.82, bottom: 0 } });
  const ov = {
    ema20: line(COLORS.ema20), ema50: line(COLORS.ema50), ema200: line(COLORS.ema200), vwap: line(COLORS.vwap),
    bbUpper: line(COLORS.bb, 0, { lineWidth: 1, lineStyle: LC.LineStyle.Dashed }),
    bbLower: line(COLORS.bb, 0, { lineWidth: 1, lineStyle: LC.LineStyle.Dashed }),
  };
  const rsiS = line('#a3b1c2', 1, { lastValueVisible: true });
  rsiS.createPriceLine({ price: 70, color: '#ef444488', lineStyle: LC.LineStyle.Dashed, lineWidth: 1, axisLabelVisible: false, title: '70' });
  rsiS.createPriceLine({ price: 30, color: '#22c55e88', lineStyle: LC.LineStyle.Dashed, lineWidth: 1, axisLabelVisible: false, title: '30' });
  const macdHist = chart.addSeries(LC.HistogramSeries, { priceLineVisible: false, lastValueVisible: false }, 2);
  const macdLine = line(COLORS.ema20, 2);
  const macdSig = line(COLORS.ema50, 2);
  chart.panes()[0].setStretchFactor(4);
  chart.panes()[1].setStretchFactor(1);
  chart.panes()[2].setStretchFactor(1);
  const markers = LC.createSeriesMarkers(candle, []);
  let priceLines = [];

  function applyToggles() {
    const t = state.toggles;
    ov.ema20.applyOptions({ visible: t.ema20 });
    ov.ema50.applyOptions({ visible: t.ema50 });
    ov.ema200.applyOptions({ visible: t.ema200 });
    ov.vwap.applyOptions({ visible: t.vwap });
    ov.bbUpper.applyOptions({ visible: t.bb });
    ov.bbLower.applyOptions({ visible: t.bb });
    if (current) drawPriceLines(current.analysis);
  }

  function drawPriceLines(a) {
    priceLines.forEach((pl) => candle.removePriceLine(pl));
    priceLines = [];
    if (!a || a.error) return;
    const add = (price, color, title, style = LC.LineStyle.Solid, width = 1) => {
      if (price == null) return;
      priceLines.push(candle.createPriceLine({ price, color, lineWidth: width, lineStyle: style, axisLabelVisible: true, title }));
    };
    if (state.toggles.levels) {
      a.levels.supports.slice(0, 3).forEach((l) => add(l.price, '#64748baa', `S ×${l.touches}`, LC.LineStyle.Dotted));
      a.levels.resistances.slice(0, 3).forEach((l) => add(l.price, '#64748baa', `R ×${l.touches}`, LC.LineStyle.Dotted));
    }
    if (state.toggles.plan && a.plan.actionable) {
      add(a.plan.stop, COLORS.down, 'STOP', LC.LineStyle.Dashed, 2);
      add(a.plan.target1, COLORS.up, 'T1', LC.LineStyle.Dashed, 2);
      add(a.plan.target2, COLORS.up, 'T2', LC.LineStyle.Dashed, 1);
    }
  }

  function renderChart(data, fresh) {
    const off = data.gmtoffset || 0; // show bars in the exchange's local time
    const sh = (arr) => arr.map((p) => ({ ...p, time: p.time + off }));
    const candles = sh(data.candles);
    const a = data.analysis;
    const prec = decimalsFor(data.candles.at(-1)?.close ?? 1);
    candle.applyOptions({ priceFormat: { type: 'price', precision: prec, minMove: 1 / 10 ** prec } });
    candle.setData(candles);
    volume.setData(candles.map((c) => ({ time: c.time, value: c.volume, color: c.close >= c.open ? '#22c55e40' : '#ef444440' })));
    const s = a.series || {};
    ov.ema20.setData(sh(s.ema20 || []));
    ov.ema50.setData(sh(s.ema50 || []));
    ov.ema200.setData(sh(s.ema200 || []));
    ov.vwap.setData(sh(s.vwap || []));
    ov.bbUpper.setData(sh(s.bbUpper || []));
    ov.bbLower.setData(sh(s.bbLower || []));
    rsiS.setData(sh(s.rsi || []));
    macdLine.setData(sh(s.macd || []));
    macdSig.setData(sh(s.macdSignal || []));
    macdHist.setData(sh(s.macdHist || []).map((p) => ({ ...p, color: p.value >= 0 ? '#22c55e88' : '#ef444488' })));
    markers.setMarkers(sh(a.markers || []));
    drawPriceLines(a);
    if (fresh) {
      const n = candles.length;
      chart.timeScale().setVisibleLogicalRange({ from: Math.max(0, n - 160), to: n + 6 });
    }
    updateLegend();
  }

  function updateLegend(param) {
    if (!current) return;
    let bar = param?.seriesData?.get(candle);
    if (!bar) { const c = current.candles.at(-1); bar = c; }
    if (!bar) return;
    const idx = param?.logical;
    const prev = idx != null ? current.candles[idx - 1] : current.candles.at(-2);
    const chg = prev ? ((bar.close - prev.close) / prev.close) * 100 : 0;
    const vol = idx != null ? current.candles[idx]?.volume : current.candles.at(-1)?.volume;
    const val = (series) => param?.seriesData?.get(series)?.value;
    const sn = current.analysis.snapshot || {};
    const e = (k, color, label, live) => (state.toggles[k] && (val(ov[k]) ?? live) != null
      ? `<span><i style="background:${color}"></i>${label} <b>${fmt(val(ov[k]) ?? live)}</b></span>` : '');
    $('legend').innerHTML = `
      <span>O <b>${fmt(bar.open)}</b></span><span>H <b>${fmt(bar.high)}</b></span>
      <span>L <b>${fmt(bar.low)}</b></span><span>C <b class="${cls(chg)}">${fmt(bar.close)}</b></span>
      <span class="${cls(chg)}">${pct(chg)}</span><span>Vol <b>${compact(vol)}</b></span>
      ${e('ema20', COLORS.ema20, 'EMA20', sn.ema20)}${e('ema50', COLORS.ema50, 'EMA50', sn.ema50)}
      ${e('ema200', COLORS.ema200, 'EMA200', sn.ema200)}${e('vwap', COLORS.vwap, 'VWAP', sn.vwap)}`;
  }
  chart.subscribeCrosshairMove(updateLegend);

  // ---------------- Analysis panel ----------------
  function renderHeader(data) {
    const q = data.quote || {};
    $('symTitle').textContent = data.symbol;
    $('symName').textContent = [q.name, q.exchange, q.currency].filter(Boolean).join(' · ');
    const st = $('mktState');
    st.textContent = data.state === 'OPEN' ? 'MARKET OPEN' : data.state === 'PRE' ? 'PRE-MARKET' : data.state === 'POST' ? 'AFTER HOURS' : 'CLOSED';
    st.className = `badge ${data.state}`;
    const priceEl = $('price');
    const prevP = prevPrices.get(`hdr:${data.symbol}`);
    priceEl.textContent = fmt(q.price);
    priceEl.classList.remove('tick-up', 'tick-down');
    if (prevP != null && q.price !== prevP) {
      void priceEl.offsetWidth;
      priceEl.classList.add(q.price > prevP ? 'tick-up' : 'tick-down');
    }
    prevPrices.set(`hdr:${data.symbol}`, q.price);
    $('change').innerHTML = `<span class="${cls(q.change)}">${q.change > 0 ? '+' : ''}${fmt(q.change)} (${pct(q.changePct)})</span>`;
    const stat = (l, v) => `<div>${l}<b>${v}</b></div>`;
    $('symStats').innerHTML = stat('Day range', `${fmt(q.dayLow)} – ${fmt(q.dayHigh)}`)
      + stat('52W range', `${fmt(q.low52)} – ${fmt(q.high52)}`)
      + stat('Volume', compact(q.volume))
      + stat('Prev close', fmt(q.prevClose));
    $('starBtn').classList.toggle('on', state.watchlist.includes(data.symbol));
    $('starBtn').textContent = state.watchlist.includes(data.symbol) ? '★' : '☆';
    document.title = `${data.symbol} ${fmt(q.price)} ${pct(q.changePct)} | Stocks Guru`;
  }

  function renderAnalysis(data) {
    const a = data.analysis;
    $('tfLabel').textContent = TF_LABEL[data.tf];
    if (a.error) {
      $('signalLabel').textContent = 'N/A';
      $('planBody').innerHTML = `<div class="muted">${esc(a.error)}</div>`;
      return;
    }
    const cur = data.quote?.currency;
    $('signalLabel').textContent = a.signal;
    $('signalLabel').className = `signal-label ${a.tone}`;
    $('grade').textContent = a.plan.grade;
    $('grade').className = `grade ${a.plan.grade}`;
    $('gaugeNeedle').style.left = `${(a.score + 100) / 2}%`;
    $('scoreTxt').textContent = `Score ${a.score > 0 ? '+' : ''}${a.score}`;
    $('components').innerHTML = a.components.map((c) => {
      const w = (Math.abs(c.score) / c.max) * 50;
      const left = c.score >= 0 ? 50 : 50 - w;
      return `<div class="comp"><span>${c.name}</span><div class="bar" title="${c.name}: ${c.score} of ±${c.max}">
        <div class="fill" style="left:${left}%;width:${w}%;background:${c.score >= 0 ? COLORS.up : COLORS.down}"></div></div>
        <b>${c.score > 0 ? '+' : ''}${c.score}</b></div>`;
    }).join('');

    // Trade plan
    const p = a.plan;
    const dirLabel = !p.actionable ? 'WATCH ONLY' : p.direction === 'long' ? 'LONG / BUY' : 'SHORT / SELL';
    $('planDir').textContent = dirLabel;
    $('planDir').className = `pill ${p.actionable ? p.direction : 'watch'}`;
    const horizon = horizonText(p.estBars, data.tf);
    $('planBody').innerHTML = `
      <div class="big">
        <div><small>Potential gain</small><b class="up">${pct(p.gainPct1, false)}</b></div>
        <div><small>Risk</small><b class="down">${pct(p.riskPct, false)}</b></div>
        <div><small>Reward : Risk</small><b>${p.rr1}:1</b></div>
      </div>
      <div class="row"><span>Entry (current)</span><b>${fmt(p.entry)}</b></div>
      <div class="row"><span>Stop-loss</span><b class="down">${fmt(p.stop)}</b></div>
      <div class="row"><span>Target 1</span><b class="up">${fmt(p.target1)} <span class="muted">(${pct(p.gainPct1, false)})</span></b></div>
      <div class="row"><span>Target 2 (stretch)</span><b class="up">${fmt(p.target2)} <span class="muted">(${pct(p.gainPct2, false)}, ${p.rr2}R)</span></b></div>
      <div class="row"><span>Est. time to T1</span><b>${horizon}</b></div>
      <div class="row"><span>Volatility (ATR)</span><b>${fmt(a.snapshot.atr)} <span class="muted">(${pct(a.snapshot.atrPct, false)})</span></b></div>
      ${!p.actionable ? '<div class="caveat">No confirmed edge: levels shown for planning only. Wait for the score to clear ±20.</div>' : ''}
      ${p.actionable && p.direction === 'short' ? '<div class="caveat">Short setup: profit if price falls. Requires a margin account; use the stop strictly.</div>' : ''}`;
    renderSizer();

    // Notes
    $('notes').innerHTML = a.notes.map((n) => `<li class="${n.type}">${esc(n.text)}</li>`).join('') || '<li class="info">No notable signals.</li>';

    // Levels
    const lv = (arr) => arr.map((l) => `<div><span>${fmt(l.price)}</span><em>${l.touches} touch${l.touches > 1 ? 'es' : ''}</em></div>`).join('') || '<div class="muted">—</div>';
    $('levels').innerHTML = `<div><h4 class="down">Resistance ▲</h4>${lv(a.levels.resistances)}</div><div><h4 class="up">Support ▼</h4>${lv(a.levels.supports)}</div>`;

    // Indicators
    const sn = a.snapshot;
    const rsiTag = sn.rsi >= 70 ? ' (OB)' : sn.rsi <= 30 ? ' (OS)' : '';
    const kv = (k, v, c = '') => `<div><span>${k}</span><b class="${c}">${v}</b></div>`;
    $('indicators').innerHTML = [
      kv('RSI (14)', `${fmt(sn.rsi, 1)}${rsiTag}`, sn.rsi >= 50 ? 'up' : 'down'),
      kv('MACD hist', fmt(sn.macdHist), cls(sn.macdHist)),
      kv('Stoch %K', fmt(sn.stochK, 1)),
      kv('Rel. volume', sn.rvol != null ? `${sn.rvol}x` : '—', sn.rvol >= 1.5 ? 'up' : ''),
      kv('EMA 20', fmt(sn.ema20), sn.price > sn.ema20 ? 'up' : 'down'),
      kv('EMA 50', fmt(sn.ema50), sn.price > sn.ema50 ? 'up' : 'down'),
      kv('EMA 200', fmt(sn.ema200), sn.ema200 == null ? '' : sn.price > sn.ema200 ? 'up' : 'down'),
      kv('VWAP', fmt(sn.vwap), sn.vwap == null ? '' : sn.price > sn.vwap ? 'up' : 'down'),
      kv('BB position', sn.bbPos != null ? `${sn.bbPos}%` : '—'),
      kv('ATR %', pct(sn.atrPct, false)),
    ].join('');
    $('sizerOut').dataset.cur = cur || '';
  }

  function horizonText(bars, tf) {
    const per = { '1m': 1, '5m': 5, '15m': 15, '1h': 60 }[tf];
    if (per) {
      const mins = bars * per;
      return `~${bars} bars (${mins < 60 ? `${mins} min` : mins < 60 * 7 ? `${(mins / 60).toFixed(1)} hrs` : `${Math.round(mins / 390)} sessions`})`;
    }
    return tf === '1wk' ? `~${bars} weeks` : `~${bars} trading days`;
  }

  function renderSizer() {
    if (!current || current.analysis.error) return;
    const p = current.analysis.plan;
    const cur = current.quote?.currency;
    const acct = Number($('acct').value) || 0;
    const riskPct = Number($('riskPct').value) || 0;
    const riskAmt = acct * (riskPct / 100);
    const perShare = Math.abs(p.entry - p.stop);
    const shares = perShare > 0 ? Math.floor(riskAmt / perShare) : 0;
    const posVal = shares * p.entry;
    const g1 = shares * Math.abs(p.target1 - p.entry);
    const g2 = shares * Math.abs(p.target2 - p.entry);
    const kv = (k, v, c = '') => `<div><span>${k}</span><b class="${c}">${v}</b></div>`;
    $('sizerOut').innerHTML = [
      kv('Max loss at stop', money(riskAmt, cur), 'down'),
      kv('Position size', `${shares.toLocaleString()} units`),
      kv('Position value', `${money(posVal, cur)}${acct ? ` (${((posVal / acct) * 100).toFixed(0)}% of acct)` : ''}`, posVal > acct ? 'down' : ''),
      kv('Profit at T1', money(g1, cur), 'up'),
      kv('Profit at T2', money(g2, cur), 'up'),
      posVal > acct ? '<div class="caveat" style="color:var(--warn);font-size:11px">Position exceeds account: this needs margin. Lower the risk %; a pro never over-leverages.</div>' : '',
    ].join('');
    state.acct = acct; state.riskPct = riskPct; persist();
  }

  // ---------------- Loading ----------------
  let loadToken = 0;
  async function loadChart(fresh = false) {
    const token = ++loadToken;
    const { symbol, tf } = state;
    if (fresh) { $('chartMsg').hidden = false; $('chartMsg').textContent = `Loading ${symbol}…`; }
    try {
      const data = await api(`/api/chart?symbol=${encodeURIComponent(symbol)}&tf=${tf}`);
      if (token !== loadToken) return;
      current = data;
      $('chartMsg').hidden = true;
      renderHeader(data);
      renderChart(data, fresh);
      renderAnalysis(data);
      $('liveDot').classList.toggle('on', state.refreshSec > 0 && (data.state === 'OPEN' || data.quote?.type === 'CRYPTOCURRENCY'));
    } catch (e) {
      if (token !== loadToken) return;
      if (fresh || !current) { $('chartMsg').hidden = false; $('chartMsg').textContent = `Could not load ${symbol}: ${e.message}`; }
    }
  }

  function selectSymbol(sym, tf) {
    state.symbol = sym.toUpperCase();
    if (tf) state.tf = tf;
    document.querySelectorAll('#tfSeg button').forEach((b) => b.classList.toggle('on', b.dataset.tf === state.tf));
    persist();
    loadChart(true);
    highlightScanRow();
  }

  // ---------------- Scanner ----------------
  function spark(values, up) {
    if (!values?.length) return '';
    const w = 54; const h = 18;
    const min = Math.min(...values); const max = Math.max(...values);
    const pts = values.map((v, i) => `${((i / (values.length - 1)) * w).toFixed(1)},${(h - ((v - min) / (max - min || 1)) * h).toFixed(1)}`).join(' ');
    return `<svg width="${w}" height="${h}" aria-hidden="true"><polyline fill="none" stroke="${up ? COLORS.up : COLORS.down}" stroke-width="1.5" points="${pts}"/></svg>`;
  }

  function scanSymbols() {
    if (state.preset === 'watch') return state.watchlist;
    return presets.find((p) => p.id === state.preset)?.symbols || [];
  }

  let scanToken = 0;
  async function runScan() {
    const syms = scanSymbols();
    const token = ++scanToken;
    if (!syms.length) { $('scanList').innerHTML = '<div class="muted" style="padding:16px">Your watchlist is empty. Click ☆ next to a symbol to add it.</div>'; return; }
    $('scanStatus').textContent = 'scanning…';
    try {
      const rows = await api(`/api/scan?tf=${state.scanTf}&symbols=${syms.map(encodeURIComponent).join(',')}`);
      if (token !== scanToken) return;
      for (const r of rows) {
        if (!r.signal) continue;
        const key = `${r.symbol}@${state.scanTf}`;
        const prev = prevSignals.get(key);
        if (prev && prev !== r.signal) {
          toast(`${r.symbol}: ${prev} → ${r.signal}`, `Score ${r.score} · upside ${pct(r.plan.gainPct1, false)} · ${r.plan.rr1}:1`, r.score >= 0 ? 'bull' : 'bear', r.symbol);
        }
        prevSignals.set(key, r.signal);
      }
      lastScan = rows;
      renderScan();
      $('scanStatus').textContent = `updated ${new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })}`;
    } catch (e) {
      if (token === scanToken) $('scanStatus').textContent = `scan failed: ${e.message}`;
    }
  }

  function renderScan() {
    let rows = [...lastScan];
    if (state.dir !== 'all') rows = rows.filter((r) => r.plan?.actionable && r.plan.direction === state.dir);
    const key = {
      edge: (r) => r.plan?.edge ?? -1,
      score: (r) => (r.score == null ? -999 : state.dir === 'short' ? -r.score : r.score),
      gain: (r) => (r.plan?.actionable ? r.plan.gainPct1 : -1),
      chg: (r) => r.quote?.changePct ?? -999,
    }[state.sort];
    rows.sort((a, b) => key(b) - key(a));
    $('scanList').innerHTML = rows.map((r) => {
      const q = r.quote || {};
      if (r.error && !r.signal) {
        return `<div class="scan-row" data-s="${esc(r.symbol)}"><div><div class="s">${esc(r.symbol)}</div><div class="n">${esc(r.name || '')}</div></div><div class="err">${esc(r.error)}</div></div>`;
      }
      const pk = `scan:${r.symbol}`;
      const prev = prevPrices.get(pk);
      const flash = prev != null && prev !== q.price ? (q.price > prev ? 'flash-up' : 'flash-down') : '';
      prevPrices.set(pk, q.price);
      const p = r.plan;
      return `<div class="scan-row ${flash}" data-s="${esc(r.symbol)}" title="${esc(r.name)}">
        <div><div class="s">${esc(r.symbol)}</div><div class="n">${esc(r.name)}</div></div>
        <div><div class="p">${fmt(q.price)}</div><div class="c ${cls(q.changePct)}">${pct(q.changePct)}</div></div>
        <div><span class="sig ${r.tone}">${r.signal}</span>${spark(r.spark, (r.spark?.at(-1) ?? 0) >= (r.spark?.[0] ?? 0))}</div>
        <div>${p.actionable ? `<div class="${p.direction === 'long' ? 'up' : 'down'} num">${p.direction === 'long' ? '▲' : '▼'} ${p.gainPct1.toFixed(1)}%</div><div class="rr">${p.rr1}:1 · ${p.grade}</div>` : '<div class="muted">—</div><div class="rr">wait</div>'}</div>
      </div>`;
    }).join('') || '<div class="muted" style="padding:16px">No setups match this filter right now.</div>';
    highlightScanRow();
  }

  function highlightScanRow() {
    document.querySelectorAll('.scan-row').forEach((el) => el.classList.toggle('active', el.dataset.s === state.symbol));
  }

  function toast(title, body, tone, sym) {
    const el = document.createElement('div');
    el.className = `toast ${tone}`;
    el.innerHTML = `<b>${esc(title)}</b><div class="muted small">${esc(body)}</div>`;
    el.onclick = () => { if (sym) selectSymbol(sym); el.remove(); };
    $('toasts').appendChild(el);
    setTimeout(() => el.remove(), 9000);
  }

  // ---------------- Search ----------------
  let searchTimer; let results = []; let sel = -1;
  function renderResults() {
    const box = $('searchResults');
    box.hidden = !results.length;
    box.innerHTML = results.map((r, i) => `<div data-i="${i}" class="${i === sel ? 'sel' : ''}"><b>${esc(r.symbol)}</b><span>${esc(r.name)}</span><em>${esc(r.exchange)} · ${esc(r.type)}</em></div>`).join('');
  }
  function pick(sym) {
    $('search').value = ''; results = []; renderResults(); $('search').blur();
    selectSymbol(sym);
  }
  $('search').addEventListener('input', (e) => {
    clearTimeout(searchTimer);
    const q = e.target.value.trim();
    if (!q) { results = []; renderResults(); return; }
    searchTimer = setTimeout(async () => {
      try { results = await api(`/api/search?q=${encodeURIComponent(q)}`); sel = results.length ? 0 : -1; renderResults(); } catch { /* ignore */ }
    }, 220);
  });
  $('search').addEventListener('keydown', (e) => {
    if (e.key === 'ArrowDown') { sel = Math.min(sel + 1, results.length - 1); renderResults(); e.preventDefault(); }
    if (e.key === 'ArrowUp') { sel = Math.max(sel - 1, 0); renderResults(); e.preventDefault(); }
    if (e.key === 'Escape') { results = []; renderResults(); }
    if (e.key === 'Enter') {
      const v = e.target.value.trim();
      if (results[sel]) pick(results[sel].symbol);
      else if (v) pick(v);
    }
  });
  $('searchResults').addEventListener('mousedown', (e) => {
    const d = e.target.closest('[data-i]');
    if (d) pick(results[Number(d.dataset.i)].symbol);
  });
  $('search').addEventListener('blur', () => setTimeout(() => { results = []; renderResults(); }, 150));
  document.addEventListener('keydown', (e) => {
    if (e.key === '/' && document.activeElement.tagName !== 'INPUT') { e.preventDefault(); $('search').focus(); }
  });

  // ---------------- Controls ----------------
  document.querySelectorAll('#tfSeg button').forEach((b) => {
    b.classList.toggle('on', b.dataset.tf === state.tf);
    b.onclick = () => selectSymbol(state.symbol, b.dataset.tf);
  });
  document.querySelectorAll('#toggles input').forEach((cb) => {
    cb.checked = !!state.toggles[cb.dataset.k];
    cb.onchange = () => { state.toggles[cb.dataset.k] = cb.checked; persist(); applyToggles(); updateLegend(); };
  });
  document.querySelectorAll('#dirFilter button').forEach((b) => {
    b.classList.toggle('on', b.dataset.v === state.dir);
    b.onclick = () => {
      state.dir = b.dataset.v; persist();
      document.querySelectorAll('#dirFilter button').forEach((x) => x.classList.toggle('on', x === b));
      renderScan();
    };
  });
  $('sortSel').value = state.sort;
  $('sortSel').onchange = (e) => { state.sort = e.target.value; persist(); renderScan(); };
  $('scanTf').value = state.scanTf;
  $('scanTf').onchange = (e) => { state.scanTf = e.target.value; persist(); runScan(); };
  $('presetSel').onchange = (e) => { state.preset = e.target.value; persist(); lastScan = []; $('scanList').innerHTML = ''; runScan(); };
  $('scanList').addEventListener('click', (e) => {
    const row = e.target.closest('.scan-row');
    if (row) selectSymbol(row.dataset.s, state.scanTf);
  });
  $('starBtn').onclick = () => {
    const s = state.symbol;
    state.watchlist = state.watchlist.includes(s) ? state.watchlist.filter((x) => x !== s) : [...state.watchlist, s];
    persist();
    if (current) renderHeader(current);
    if (state.preset === 'watch') runScan();
  };
  $('acct').value = state.acct;
  $('riskPct').value = state.riskPct;
  $('acct').oninput = renderSizer;
  $('riskPct').oninput = renderSizer;

  let chartTimer; let scanTimer;
  function schedule() {
    clearInterval(chartTimer); clearInterval(scanTimer);
    $('refreshSel').value = String(state.refreshSec);
    if (state.refreshSec > 0) {
      chartTimer = setInterval(() => { if (!document.hidden) loadChart(false); }, state.refreshSec * 1000);
      scanTimer = setInterval(() => { if (!document.hidden) runScan(); }, Math.max(30, state.refreshSec * 3) * 1000);
    }
    if (current) $('liveDot').classList.toggle('on', state.refreshSec > 0 && current.state === 'OPEN');
  }
  $('refreshSel').onchange = (e) => { state.refreshSec = Number(e.target.value); persist(); schedule(); };
  document.addEventListener('visibilitychange', () => { if (!document.hidden) { loadChart(false); runScan(); } });

  function tickClock() {
    const now = new Date();
    let txt = now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
    const tz = current?.quote?.timezone;
    if (tz) {
      try { txt += `  ·  ${current.quote.exchange || 'Exch'} ${now.toLocaleTimeString([], { timeZone: tz, hour: '2-digit', minute: '2-digit' })}`; } catch { /* bad tz */ }
    }
    $('clock').textContent = txt;
  }
  setInterval(tickClock, 1000);

  // ---------------- Boot ----------------
  (async () => {
    try { presets = await api('/api/presets'); } catch { presets = []; }
    $('presetSel').innerHTML = `<option value="watch">★ My Watchlist</option>${presets.map((p) => `<option value="${p.id}">${esc(p.name)}</option>`).join('')}`;
    if (state.preset !== 'watch' && !presets.some((p) => p.id === state.preset)) state.preset = 'us';
    $('presetSel').value = state.preset;
    applyToggles();
    persist();
    loadChart(true);
    runScan();
    schedule();
    tickClock();
  })();
})();
