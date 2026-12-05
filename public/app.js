/* global LightweightCharts */
(() => {
  const LC = LightweightCharts;
  const $ = (id) => document.getElementById(id);
  const TF_LABEL = { '1m': '1-minute', '5m': '5-minute', '15m': '15-minute', '1h': 'Hourly', '1d': 'Daily', '1wk': 'Weekly' };
  const TF_UNIT = { '1m': 'minute', '5m': '5-min candle', '15m': '15-min candle', '1h': 'hour', '1d': 'trading day', '1wk': 'week' };
  const COLORS = { up: '#22c55e', down: '#ef4444', ema20: '#0ea5e9', ema50: '#d97706', ema200: '#8b5cf6', vwap: '#db2777', bb: '#64748b', entry: '#3b82f6' };

  // ---------------- State ----------------
  const DEFAULTS = {
    symbol: 'SM.PS', tf: '1d', preset: 'ph', scanTf: '1d', dir: 'all', sort: 'edge',
    refreshSec: 10, mode: 'beginner', onboarded: false,
    watchlist: ['SM.PS', 'BDO.PS', 'JFC.PS', 'ICT.PS', 'ALI.PS', 'AAPL'],
    stateVersion: 2,
    toggles: { ema20: true, ema50: true, ema200: false, vwap: true, bb: false, levels: true, plan: true },
    acct: 10000, riskPct: 1, alerts: [],
    rug: { on: true, level: 'elevated' },
    newsAlerts: true,
  };
  const saved = JSON.parse(localStorage.getItem('sg:state') || '{}');
  const state = { ...DEFAULTS, ...saved };
  state.toggles = { ...DEFAULTS.toggles, ...state.toggles };
  state.rug = { ...DEFAULTS.rug, ...state.rug };
  // v2: the Philippines became the default market. Move earlier saved settings over once.
  if (saved.stateVersion !== DEFAULTS.stateVersion) {
    state.stateVersion = DEFAULTS.stateVersion;
    state.preset = 'ph';
    if (!/\.PS$/i.test(state.symbol)) state.symbol = 'SM.PS';
  }
  const fromHash = decodeURIComponent(location.hash.slice(1)).split('@');
  if (fromHash[0]) state.symbol = fromHash[0].toUpperCase();
  if (fromHash[1] && TF_LABEL[fromHash[1]]) state.tf = fromHash[1];
  const KEYS = Object.keys(DEFAULTS);
  const persist = () => {
    localStorage.setItem('sg:state', JSON.stringify(Object.fromEntries(KEYS.map((k) => [k, state[k]]))));
    history.replaceState(null, '', `#${encodeURIComponent(state.symbol)}@${state.tf}`);
  };

  let current = null; // last /api/chart response
  let presets = [];
  let lastScan = [];
  const prevActions = new Map();
  const prevPrices = new Map();

  // ---------------- Helpers ----------------
  const isPse = (s) => /\.PS$/i.test(s || '');
  const DAILY_ONLY = ['1d', '1wk'];
  const decimalsFor = (v) => { const a = Math.abs(v); return a >= 10 ? 2 : a >= 1 ? 3 : a >= 0.01 ? 4 : 6; };
  const fmt = (v, d) => (v == null || !Number.isFinite(v) ? '—' : v.toLocaleString(undefined, { minimumFractionDigits: d ?? decimalsFor(v), maximumFractionDigits: d ?? decimalsFor(v) }));
  const pct = (v, sign = true) => (v == null ? '—' : `${sign && v > 0 ? '+' : ''}${v.toFixed(2)}%`);
  const compact = (v) => (v == null ? '—' : Intl.NumberFormat(undefined, { notation: 'compact', maximumFractionDigits: 2 }).format(v));
  const curOf = () => current?.quote?.currency;
  // Price in the stock's currency with sensible decimals (₱1.96, $345.87, ¥3,474).
  const px = (v, cur = curOf()) => {
    if (v == null || !Number.isFinite(v)) return '—';
    const d = decimalsFor(v);
    try { return v.toLocaleString(undefined, { style: 'currency', currency: cur || 'USD', minimumFractionDigits: d, maximumFractionDigits: d }); } catch { return fmt(v); }
  };
  const money = (v, cur = curOf()) => {
    if (v == null || !Number.isFinite(v)) return '—';
    try { return v.toLocaleString(undefined, { style: 'currency', currency: cur || 'USD', maximumFractionDigits: 0 }); } catch { return fmt(v, 0); }
  };
  const cls = (v) => (v > 0 ? 'up' : v < 0 ? 'down' : '');
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const tipI = (text) => `<span class="tip-i" data-tip="${esc(text)}">?</span>`;

  async function api(path) {
    const res = await fetch(path);
    const body = await res.json();
    if (!res.ok) throw new Error(body.error || res.statusText);
    return body;
  }

  // PSE board lot table (minimum order size by price band).
  function pseBoardLot(price) {
    if (price < 0.01) return 1000000;
    if (price < 0.05) return 100000;
    if (price < 0.5) return 10000;
    if (price < 5) return 1000;
    if (price < 50) return 100;
    if (price < 1000) return 10;
    return 5;
  }

  function sizing(plan, symbol) {
    const acct = Number(state.acct) || 0;
    const riskAmt = acct * ((Number(state.riskPct) || 0) / 100);
    const perShare = Math.abs(plan.entry - plan.stop);
    const lot = isPse(symbol) ? pseBoardLot(plan.entry) : 1;
    const shares = perShare > 0 ? Math.floor(riskAmt / perShare / lot) * lot : 0;
    const posVal = shares * plan.entry;
    return {
      acct, riskAmt, perShare, lot, shares, posVal,
      g1: shares * Math.abs(plan.target1 - plan.entry),
      g2: shares * Math.abs(plan.target2 - plan.entry),
      loss: shares * perShare,
    };
  }

  // ---------------- Tooltips ----------------
  const tipEl = $('tooltip');
  document.addEventListener('mouseover', (e) => {
    const t = e.target.closest('[data-tip]');
    if (!t) { tipEl.hidden = true; return; }
    tipEl.textContent = t.dataset.tip;
    tipEl.hidden = false;
    const r = t.getBoundingClientRect();
    const w = tipEl.offsetWidth; const h = tipEl.offsetHeight;
    let left = Math.min(Math.max(8, r.left + r.width / 2 - w / 2), innerWidth - w - 8);
    let top = r.top - h - 8;
    if (top < 8) top = r.bottom + 8;
    tipEl.style.left = `${left}px`; tipEl.style.top = `${top}px`;
  });
  document.addEventListener('scroll', () => { tipEl.hidden = true; }, true);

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
  const markers = LC.createSeriesMarkers(candle, []);
  let priceLines = [];

  // RSI + MACD panes exist only in Pro mode.
  let osc = null;
  function setOscillators(on) {
    if (on && !osc) {
      const rsi = line('#a3b1c2', 1, { lastValueVisible: true });
      rsi.createPriceLine({ price: 70, color: '#ef444488', lineStyle: LC.LineStyle.Dashed, lineWidth: 1, axisLabelVisible: false, title: '70' });
      rsi.createPriceLine({ price: 30, color: '#22c55e88', lineStyle: LC.LineStyle.Dashed, lineWidth: 1, axisLabelVisible: false, title: '30' });
      const hist = chart.addSeries(LC.HistogramSeries, { priceLineVisible: false, lastValueVisible: false }, 2);
      osc = { rsi, hist, macd: line(COLORS.ema20, 2), sig: line(COLORS.ema50, 2) };
      chart.panes()[0].setStretchFactor(4);
      chart.panes()[1].setStretchFactor(1);
      chart.panes()[2].setStretchFactor(1);
      if (current) fillOscillators(current);
    } else if (!on && osc) {
      Object.values(osc).forEach((s) => chart.removeSeries(s));
      while (chart.panes().length > 1) chart.removePane(chart.panes().length - 1);
      osc = null;
    }
  }
  function fillOscillators(data) {
    if (!osc) return;
    const off = data.gmtoffset || 0;
    const sh = (arr) => (arr || []).map((p) => ({ ...p, time: p.time + off }));
    const s = data.analysis.series || {};
    osc.rsi.setData(sh(s.rsi));
    osc.macd.setData(sh(s.macd));
    osc.sig.setData(sh(s.macdSignal));
    osc.hist.setData(sh(s.macdHist).map((p) => ({ ...p, color: p.value >= 0 ? '#22c55e88' : '#ef444488' })));
  }

  function applyToggles() {
    const t = state.toggles;
    const pro = state.mode === 'pro';
    ov.ema20.applyOptions({ visible: t.ema20 });
    ov.ema50.applyOptions({ visible: t.ema50 });
    ov.ema200.applyOptions({ visible: pro && t.ema200 });
    ov.vwap.applyOptions({ visible: pro && t.vwap });
    ov.bbUpper.applyOptions({ visible: pro && t.bb });
    ov.bbLower.applyOptions({ visible: pro && t.bb });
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
    const v = a.verdict?.action;
    if (state.toggles.plan && (v === 'BUY' || v === 'SELL')) {
      if (a.plan.entryType !== 'market') add(a.plan.entry, COLORS.entry, a.plan.entryType === 'limit' ? 'ENTRY (limit)' : 'ENTRY (on break)', LC.LineStyle.Dashed, 2);
      add(a.plan.stop, COLORS.down, 'STOP-LOSS', LC.LineStyle.Dashed, 2);
      add(a.plan.target1, COLORS.up, 'TARGET 1', LC.LineStyle.Dashed, 2);
      add(a.plan.target2, COLORS.up, 'TARGET 2', LC.LineStyle.Dashed, 1);
    }
    state.alerts.filter((x) => x.symbol === current?.symbol).forEach((x) => add(x.price, '#facc15', '🔔', LC.LineStyle.SparseDotted, 1));
  }

  function renderChart(data, fresh) {
    const off = data.gmtoffset || 0; // show bars in the exchange's local time
    const sh = (arr) => (arr || []).map((p) => ({ ...p, time: p.time + off }));
    const candles = sh(data.candles);
    const a = data.analysis;
    const prec = decimalsFor(data.candles.at(-1)?.close ?? 1);
    candle.applyOptions({ priceFormat: { type: 'price', precision: prec, minMove: 1 / 10 ** prec } });
    candle.setData(candles);
    volume.setData(candles.map((c) => ({ time: c.time, value: c.volume, color: c.close >= c.open ? '#22c55e40' : '#ef444440' })));
    const s = a.series || {};
    ov.ema20.setData(sh(s.ema20));
    ov.ema50.setData(sh(s.ema50));
    ov.ema200.setData(sh(s.ema200));
    ov.vwap.setData(sh(s.vwap));
    ov.bbUpper.setData(sh(s.bbUpper));
    ov.bbLower.setData(sh(s.bbLower));
    fillOscillators(data);
    markers.setMarkers(sh(a.markers));
    drawPriceLines(a);
    if (fresh) {
      const n = candles.length;
      chart.timeScale().setVisibleLogicalRange({ from: Math.max(0, n - 140), to: n + 6 });
    }
    updateLegend();
  }

  function updateLegend(param) {
    if (!current) return;
    const bar = param?.seriesData?.get(candle) || current.candles.at(-1);
    if (!bar) return;
    const idx = param?.logical;
    const prev = idx != null ? current.candles[idx - 1] : current.candles.at(-2);
    const chg = prev ? ((bar.close - prev.close) / prev.close) * 100 : 0;
    const vol = idx != null ? current.candles[idx]?.volume : current.candles.at(-1)?.volume;
    const val = (series) => param?.seriesData?.get(series)?.value;
    const sn = current.analysis.snapshot || {};
    const pro = state.mode === 'pro';
    const e = (k, color, label, live, show) => (show && (val(ov[k]) ?? live) != null
      ? `<span><i style="background:${color}"></i>${label} <b>${fmt(val(ov[k]) ?? live)}</b></span>` : '');
    $('legend').innerHTML = `
      <span>O (open) <b>${fmt(bar.open)}</b></span><span>H (high) <b>${fmt(bar.high)}</b></span>
      <span>L (low) <b>${fmt(bar.low)}</b></span><span>C (close) <b class="${cls(chg)}">${fmt(bar.close)}</b></span>
      <span class="${cls(chg)}">${pct(chg)}</span><span>Vol (shares traded) <b>${compact(vol)}</b></span>
      ${e('ema20', COLORS.ema20, 'EMA20', sn.ema20, state.toggles.ema20)}${e('ema50', COLORS.ema50, 'EMA50', sn.ema50, state.toggles.ema50)}
      ${e('ema200', COLORS.ema200, 'EMA200', sn.ema200, pro && state.toggles.ema200)}${e('vwap', COLORS.vwap, 'VWAP', sn.vwap, pro && state.toggles.vwap)}`;
  }
  chart.subscribeCrosshairMove(updateLegend);

  // ---------------- Header ----------------
  function renderHeader(data) {
    const q = data.quote || {};
    $('symTitle').textContent = data.symbol;
    $('symName').textContent = [q.name, q.exchange, q.currency].filter(Boolean).join(' · ');
    const st = $('mktState');
    const states = {
      OPEN: ['MARKET OPEN', 'Prices are updating live.'],
      PRE: ['PRE-MARKET (before opening)', 'Before the regular session. Prices may jump at the open.'],
      POST: ['AFTER HOURS (after closing)', 'The regular session has ended.'],
      CLOSED: ['MARKET CLOSED', 'Showing the last session\'s prices. Use this time to plan your trades.'],
    };
    const [label, tip] = states[data.state] || ['—', ''];
    st.textContent = label;
    st.dataset.tip = tip;
    st.className = `badge ${data.state}`;
    const priceEl = $('price');
    const prevP = prevPrices.get(`hdr:${data.symbol}`);
    priceEl.textContent = px(q.price, q.currency);
    priceEl.classList.remove('tick-up', 'tick-down');
    if (prevP != null && q.price !== prevP) {
      void priceEl.offsetWidth;
      priceEl.classList.add(q.price > prevP ? 'tick-up' : 'tick-down');
    }
    prevPrices.set(`hdr:${data.symbol}`, q.price);
    $('change').innerHTML = `<span class="${cls(q.change)}">${q.change > 0 ? '+' : ''}${fmt(q.change, decimalsFor(q.price ?? 1))} (${pct(q.changePct)}) today</span>`;
    const stat = (l, v, tip) => `<div data-tip="${esc(tip)}">${l}<b>${v}</b></div>`;
    $('symStats').innerHTML = stat('Day range (today\'s low – high)', `${fmt(q.dayLow)} – ${fmt(q.dayHigh)}`, 'Lowest and highest price today.')
      + stat('52-week range (1-year low – high)', `${fmt(q.low52)} – ${fmt(q.high52)}`, 'Lowest and highest price over the past year.')
      + stat('Volume (shares traded)', compact(q.volume), 'Number of shares traded today.')
      + stat('Prev close (last session\'s final price)', fmt(q.prevClose), 'Closing price of the previous session.');
    const starred = state.watchlist.includes(data.symbol);
    $('starBtn').classList.toggle('on', starred);
    $('starBtn').textContent = starred ? '★' : '☆';
    document.title = `${data.symbol} ${fmt(q.price)} ${pct(q.changePct)} | Stocks Guru`;
  }

  // ---------------- "What to do now" ----------------
  const ACTION_META = {
    BUY: { icon: '▲', cls: 'buy', label: 'BUY' },
    SELL: { icon: '▼', cls: 'sell', label: 'SELL' },
    AVOID: { icon: '✕', cls: 'avoid', label: 'AVOID' },
    WAIT: { icon: '⏸', cls: 'wait', label: 'WAIT' },
  };
  const bell = (price, label) => `<button class="bell" data-alert="${price}" data-label="${esc(label)}" data-tip="Alert me when price reaches ${esc(fmt(price))}">🔔</button>`;

  function renderAction(data) {
    const a = data.analysis;
    $('tfLabel').textContent = TF_LABEL[data.tf];
    if (a.error) {
      $('actionWord').textContent = 'N/A';
      $('actionWord').className = 'action-word wait';
      $('actionHeadline').textContent = a.error;
      ['actionSteps', 'actionContext', 'actionWhy', 'confidence'].forEach((id) => { $(id).innerHTML = ''; });
      renderRugBanner(null);
      return;
    }
    const v = a.verdict;
    const p = a.plan;
    const sym = data.symbol;
    const m = ACTION_META[v.action];
    $('actionWord').innerHTML = `<span>${m.icon}</span> ${m.label}`;
    $('actionWord').className = `action-word ${m.cls}`;
    $('actionCard').className = `action-card ${m.cls}`;
    renderRugBanner(a);

    // Confidence
    if (v.confidence) {
      const dots = { High: 3, Medium: 2, Low: 1 }[v.confidence];
      $('confidence').innerHTML = `<span class="dots">${'●'.repeat(dots)}${'○'.repeat(3 - dots)}</span> ${v.confidence} confidence`;
      $('confidence').dataset.tip = 'Based on signal strength, reward vs. risk, whether the bigger trend agrees, and how these signals did on this stock in the past.';
      $('confidence').className = `confidence c-${v.confidence.toLowerCase()}`;
    } else {
      $('confidence').innerHTML = ''; $('confidence').className = 'confidence';
    }

    const sz = sizing(p, sym);
    const isLong = p.direction === 'long';
    const res = a.levels.resistances[0]?.price;
    const sup = a.levels.supports[0]?.price;
    let headline = '';
    let steps = [];

    if (v.action === 'BUY' || v.action === 'SELL') {
      const verb = isLong ? 'Buy' : 'Short (bet against)';
      const orderName = {
        market: isLong ? 'Market order (buy right away at the current price)' : 'Market sell-short order (bet on a fall, starting now)',
        limit: isLong ? 'Buy limit order (buys only at your price or lower)' : 'Sell-short limit order (bet on a fall, only at your price or higher)',
        stop: isLong ? 'Buy-stop order (buys automatically once price rises to your price)' : 'Sell-stop order (bets on a fall once price drops to your price)',
      }[p.entryType];
      headline = {
        market: `${verb} ${sym} now, around <b>${px(p.entry)}</b>.`,
        limit: isLong
          ? `The trend is up, but price has run up too fast. <b>Don't chase it.</b> Wait for a pullback (a small dip) to <b>${px(p.entry)}</b>.`
          : `The trend is down, but price has fallen too fast. Wait for a bounce to <b>${px(p.entry)}</b> before shorting (betting the price will fall).`,
        stop: isLong
          ? `Price is just under a ceiling (resistance). Buy <b>only if it breaks above ${px(p.entry)}</b>. That confirms the buyers won.`
          : `Price is sitting on a floor (support). Short (bet against it) <b>only if it breaks below ${px(p.entry)}</b>.`,
      }[p.entryType];
      steps = [
        `<b>Enter:</b> ${orderName} at <b>${px(p.entry)}</b> ${bell(p.entry, `${sym} entry`)}`
          + `${p.entryType !== 'market' ? `<div class="sub">Price now: ${px(p.price)}. If it doesn't get there within about 5 ${TF_UNIT[data.tf]}s, cancel the order.</div>` : ''}`,
        `<b>Protect:</b> stop-loss (an automatic sell order that caps your loss) at <b class="down">${px(p.stop)}</b> (${isLong ? '−' : '+'}${p.riskPct}%) ${bell(p.stop, `${sym} stop-loss`)}`
          + `<div class="sub">Your safety net. Place it right after you enter. If price gets here the idea was wrong, so get out with a small loss.</div>`,
        `<b>Take profit:</b> Target 1 (first profit goal) <b class="up">${px(p.target1)}</b> (${pct(p.gainPct1, false)}), then Target 2 (stretch goal) <b class="up">${px(p.target2)}</b> (${pct(p.gainPct2, false)}) ${bell(p.target1, `${sym} target 1`)}`
          + `<div class="sub">Sell half at Target 1 and move your stop-loss up to your entry price (so the rest can no longer lose money). The rest is a free ride to Target 2. Expect about ${p.estBars} ${TF_UNIT[data.tf]}${p.estBars > 1 ? 's' : ''} to reach Target 1.</div>`,
        sz.shares > 0
          ? `<b>Size (how much to buy):</b> ${sz.shares.toLocaleString()} shares (≈ ${money(sz.posVal)} total cost). If the stop hits you lose about <b>${money(sz.loss)}</b>; at Target 1 you make about <b class="up">${money(sz.g1)}</b>.`
            + `<div class="sub">Based on risking ${state.riskPct}% of a ${money(sz.acct)} account. Change it in the calculator below.</div>`
          : `<b>Size (how much to buy):</b> <span class="warn-t">Even the smallest position${sz.lot > 1 ? ` (1 board lot, the minimum order size = ${sz.lot.toLocaleString()} shares)` : ''} risks more than ${state.riskPct}% of your account.</span> Skip it, or raise your risk % in the calculator.`,
      ];
      if (!isLong) steps.push('<span class="warn-t">Short selling (borrowing shares to sell now and buy back cheaper) profits when price falls. It needs a margin account (money borrowed from your broker) and carries more risk. Beginners should skip shorts.</span>');
    } else if (v.action === 'AVOID') {
      const holderStop = sup != null ? sup - a.snapshot.atr * 0.25 : p.price - a.snapshot.atr * 2;
      headline = `The trend is <b class="down">down</b>. Don't buy ${sym} now. Buying a falling stock is the most common beginner mistake.`;
      steps = [
        `<b>If you own it:</b> consider selling, or protect it with a stop-loss (automatic sell order) at <b class="down">${px(holderStop)}</b> ${bell(holderStop, `${sym} holder stop`)}`
          + '<div class="sub">The PSE doesn\'t generally allow retail short selling (betting on a price fall), so the move here is to step aside.</div>',
        res != null ? `<b>Wait for a turn:</b> watch for a break back above <b>${px(res)}</b> (a sign the downtrend may be over) ${bell(res, `${sym} breakout`)}` : '<b>Wait</b> for the signal to turn positive before buying.',
      ];
    } else {
      headline = esc(v.why || 'No clear edge right now.') + ' Pros wait for the setup (a clear trading opportunity) to come to them.';
      steps = [
        res != null ? `<b>Bullish (likely to rise) if</b> it breaks above <b>${px(res)}</b> ${bell(res, `${sym} breakout`)}` : '',
        sup != null ? `<b>Bearish (likely to fall) if</b> it falls below <b>${px(sup)}</b> ${bell(sup, `${sym} breakdown`)}` : '',
        '<div class="sub">Tap 🔔 to get alerted, then come back for a fresh plan.</div>',
      ].filter(Boolean);
    }
    $('actionHeadline').innerHTML = headline;
    $('actionSteps').innerHTML = steps.map((s) => `<li>${s}</li>`).join('');

    // Context: bigger trend + track record
    const ctx = [];
    if (a.htf) {
      const al = a.htf.alignment;
      const icon = al === 'aligned' ? '<span class="up">✔</span>' : al === 'against' ? '<span class="warn-t">⚠</span>' : '<span class="muted">•</span>';
      const word = al === 'aligned' ? 'agrees' : al === 'against' ? 'disagrees: smaller size or skip' : al === 'neutral' ? 'is neutral' : '';
      ctx.push(`<div data-tip="The trend on the next bigger timeframe. Trading with it raises your odds.">${icon} Bigger trend (the ${a.htf.label} chart's overall direction): <b>${a.htf.signal}</b> ${word ? `· ${word}` : ''}</div>`);
    }
    const t = a.track;
    if (t && t.trades > 0) {
      const good = t.avgR > 0;
      ctx.push(`<div data-tip="We replayed these exact rules on this stock's past ${t.bars} candles.">${good ? '<span class="up">✔</span>' : '<span class="warn-t">⚠</span>'} Past signals on ${sym}: won <b>${Math.round((t.winRate / 100) * t.trades)} of ${t.trades}</b> trades, ${good ? 'net profitable' : '<span class="warn-t">net losing: be extra careful</span>'}</div>`);
    }
    for (const l of a.lessons || []) {
      ctx.push(`<div class="lesson-note" data-tip="${esc(l.fix)} Evidence: ${l.live ? `${l.live} live` : ''}${l.live && l.replay ? ' + ' : ''}${l.replay ? `${l.replay} replayed` : ''} calls.">${l.type === 'mistake' ? '🧠 Lesson from past mistakes' : '🧠 Past calls like this'}: ${esc(l.text)}${l.type === 'mistake' && v.lessonAdjusted ? ' <b>Confidence lowered.</b>' : ''}</div>`);
    }
    $('actionContext').innerHTML = ctx.join('');
    $('actionWhy').innerHTML = (v.reasons || []).map((r) => `<li class="${noteType(a, r)}">${esc(r)}</li>`).join('') || '<li class="info">Mixed signals.</li>';
  }
  // Rug-pull warning banner on the "What to do now" card.
  const RUG_LEVEL = { high: 'High risk', elevated: 'Warning signs', low: 'Minor signs' };
  const RUG_ADVICE = {
    dump: "Don't buy. If you own it, sell or keep a tight stop-loss (automatic sell order): dumped stocks rarely recover fully.",
    pump: "Don't chase it. If you own it, consider taking some profit and raising your stop-loss.",
    distribution: 'Be careful buying here. If you own it, tighten your stop-loss.',
  };
  function renderRugBanner(a) {
    const r = a?.risk;
    const el = $('rugBanner');
    if (!r || (r.level !== 'high' && r.level !== 'elevated')) { el.hidden = true; return; }
    el.hidden = false;
    el.className = `rug-banner ${r.level}`;
    el.innerHTML = `<div class="rug-head"><b>⚠ ${esc(r.headline)}</b><span class="rug-chip ${r.level}">${RUG_LEVEL[r.level]}</span></div>
      <ul>${r.flags.slice(0, 4).map((f) => `<li data-tip="${esc(f.text)}">${esc(f.title)}</li>`).join('')}</ul>
      <div class="sub"><b>What to do:</b> ${RUG_ADVICE[r.phase] || RUG_ADVICE.distribution}</div>`;
  }
  const noteType = (a, text) => a.notes.find((n) => n.text === text)?.type || 'info';

  // ---------------- Analysis cards ----------------
  function renderAnalysis(data) {
    const a = data.analysis;
    if (a.error) return;
    $('signalLabel').textContent = a.signal;
    $('signalLabel').className = `signal-label ${a.tone}`;
    $('grade').textContent = a.plan.grade;
    $('grade').className = `grade ${a.plan.grade}`;
    $('gaugeNeedle').style.left = `${(a.score + 100) / 2}%`;
    $('scoreTxt').textContent = `Score ${a.score > 0 ? '+' : ''}${a.score}`;
    const compPlain = { Trend: 'direction', Momentum: 'speed', Volume: 'activity', Structure: 'chart shape' };
    const compTips = {
      Trend: 'Is price above its moving averages, and are they pointing up?',
      Momentum: 'Is buying/selling pressure speeding up? (RSI, MACD, Stochastic)',
      Volume: 'Are big players behind the move? Heavy volume confirms it.',
      Structure: 'Breakouts, support/resistance and candlestick patterns.',
    };
    $('components').innerHTML = a.components.map((c) => {
      const w = (Math.abs(c.score) / c.max) * 50;
      const left = c.score >= 0 ? 50 : 50 - w;
      return `<div class="comp" data-tip="${compTips[c.name]}"><span>${c.name} (${compPlain[c.name]})</span><div class="bar">
        <div class="fill" style="left:${left}%;width:${w}%;background:${c.score >= 0 ? COLORS.up : COLORS.down}"></div></div>
        <b>${c.score > 0 ? '+' : ''}${c.score}</b></div>`;
    }).join('');

    // Pro: plan details
    const p = a.plan;
    const dirLabel = !p.actionable ? 'WATCH ONLY' : p.direction === 'long' ? 'LONG (buy)' : p.canShort ? 'SHORT (bet on a fall)' : 'AVOID';
    $('planDir').textContent = dirLabel;
    $('planDir').className = `pill ${p.actionable ? p.direction : 'watch'}`;
    const row = (k, v, tip = '') => `<div class="row"${tip ? ` data-tip="${esc(tip)}"` : ''}><span>${k}</span><b>${v}</b></div>`;
    $('planBody').innerHTML = `
      <div class="big">
        <div data-tip="Gain from entry to Target 1."><small>Potential (gain)</small><b class="up">${pct(p.gainPct1, false)}</b></div>
        <div data-tip="Loss from entry to the stop-loss."><small>Risk (loss)</small><b class="down">${pct(p.riskPct, false)}</b></div>
        <div data-tip="Reward ÷ risk. Pros want 2:1 or better."><small>Reward:Risk (gain vs. loss)</small><b>${p.rr1}:1</b></div>
      </div>
      ${row('Entry type (how to buy)', { market: 'Market (buy now)', limit: 'Limit (wait for a dip)', stop: 'Stop (buy when it breaks higher)' }[p.entryType])}
      ${row('Entry (buy price)', fmt(p.entry))}
      ${row('Stop-loss (exit if wrong)', `<span class="down">${fmt(p.stop)}</span>`)}
      ${row('Target 1 (first profit goal)', `<span class="up">${fmt(p.target1)}</span> <span class="muted">(${pct(p.gainPct1, false)})</span>`)}
      ${row('Target 2 (stretch goal)', `<span class="up">${fmt(p.target2)}</span> <span class="muted">(${pct(p.gainPct2, false)}, ${p.rr2}R)</span>`)}
      ${row('ATR (typical price swing per candle)', `${fmt(a.snapshot.atr)} <span class="muted">(${pct(a.snapshot.atrPct, false)})</span>`, 'Average True Range: how much the price typically moves per candle.')}
      ${a.patterns?.length ? row('Candle pattern (price shape)', esc(a.patterns.join(', '))) : ''}`;

    renderSizer();
    renderTrack(a.track);

    $('notes').innerHTML = a.notes.map((n) => `<li class="${n.type}">${esc(n.text)}</li>`).join('') || '<li class="info">No notable signals.</li>';

    const lv = (arr) => arr.map((l) => `<div><span>${fmt(l.price)}</span><em>${l.touches}×</em></div>`).join('') || '<div class="muted">—</div>';
    $('levels').innerHTML = `<div><h4 class="down">Resistance (ceilings)</h4>${lv(a.levels.resistances)}</div><div><h4 class="up">Support (floors)</h4>${lv(a.levels.supports)}</div>`;

    const sn = a.snapshot;
    const kv = (k, v, c = '', tip = '') => `<div${tip ? ` data-tip="${esc(tip)}"` : ''}><span>${k}</span><b class="${c}">${v}</b></div>`;
    $('indicators').innerHTML = [
      kv('RSI (buying pressure, 0–100)', `${fmt(sn.rsi, 1)}${sn.rsi >= 70 ? ' (overbought)' : sn.rsi <= 30 ? ' (oversold)' : ''}`, sn.rsi >= 50 ? 'up' : 'down', 'Relative Strength Index: above 70 = overbought, below 30 = oversold.'),
      kv('MACD histogram (momentum)', fmt(sn.macdHist), cls(sn.macdHist), 'Positive = upward momentum building.'),
      kv('Stochastic %K (position in recent range)', fmt(sn.stochK, 1), '', 'Where the close sits in the recent range (0–100).'),
      kv('Relative volume (vs. usual trading)', sn.rvol != null ? `${sn.rvol}x` : '—', sn.rvol >= 1.5 ? 'up' : '', 'Volume vs. its 20-period average (projected for the live candle).'),
      kv('EMA 20 (short-term average)', fmt(sn.ema20), sn.price > sn.ema20 ? 'up' : 'down'),
      kv('EMA 50 (medium-term average)', fmt(sn.ema50), sn.price > sn.ema50 ? 'up' : 'down'),
      kv('EMA 200 (long-term average)', fmt(sn.ema200), sn.ema200 == null ? '' : sn.price > sn.ema200 ? 'up' : 'down'),
      kv('VWAP (today\'s average price)', fmt(sn.vwap), sn.vwap == null ? '' : sn.price > sn.vwap ? 'up' : 'down'),
      kv('Bollinger position (place in normal range)', sn.bbPos != null ? `${sn.bbPos}%` : '—', '', '0% = lower band, 100% = upper band.'),
      kv('ATR % (typical swing per candle)', pct(sn.atrPct, false)),
    ].join('');
  }

  function renderTrack(t) {
    const el = $('trackBody');
    if (!t || !t.trades) { el.innerHTML = '<div class="muted">Not enough past signals on this timeframe to judge.</div>'; return; }
    const good = t.avgR > 0;
    const date = (s) => new Date(s * 1000).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: '2-digit' });
    const outcome = { target: '<span class="up">Target hit (profit taken)</span>', stop: '<span class="down">Stopped out (small loss taken)</span>', time: '<span class="muted">Timed out (closed after 20 candles)</span>' };
    el.innerHTML = `
      <div class="track-sum ${good ? 'good' : 'bad'}">
        <div><small>Win rate (% of winning trades)</small><b>${t.winRate}%</b></div>
        <div data-tip="Average result per trade in multiples of the risk taken. +0.5R = on average you made half of what you risked."><small>Avg / trade (in R, times the risk)</small><b class="${cls(t.avgR)}">${t.avgR > 0 ? '+' : ''}${t.avgR}R</b></div>
        <div data-tip="Gross wins ÷ gross losses. Above 1.5 is good."><small>Profit factor (wins ÷ losses)</small><b>${t.profitFactor ?? '—'}</b></div>
      </div>
      <div class="muted small">${t.trades} trades since ${date(t.from)} · ${good ? 'these signals have made money on this stock' : '<span class="warn-t">these signals have lost money on this stock: trade smaller or skip</span>'}</div>
      <table class="trades pro-only"><tbody>
        ${t.recent.map((x) => `<tr><td>${date(x.time)}</td><td>${x.direction === 'long' ? '▲ Buy' : '▼ Short'}</td><td>${outcome[x.outcome]}</td><td class="${cls(x.r)}">${x.r > 0 ? '+' : ''}${x.r}R</td></tr>`).join('')}
      </tbody></table>`;
  }

  function renderSizer() {
    if (!current || current.analysis.error) return;
    const p = current.analysis.plan;
    state.acct = Number($('acct').value) || 0;
    state.riskPct = Number($('riskPct').value) || 0;
    persist();
    const s = sizing(p, current.symbol);
    const kv = (k, v, c = '') => `<div><span>${k}</span><b class="${c}">${v}</b></div>`;
    $('sizerOut').innerHTML = [
      kv('Max loss if stopped (if the stop-loss is hit)', money(s.riskAmt), 'down'),
      kv('Shares to buy', `${s.shares.toLocaleString()}${s.lot > 1 ? ` <span class="muted">(${(s.shares / s.lot).toLocaleString()} × ${s.lot.toLocaleString()}-share board lots)</span>` : ''}`),
      kv('Cost of position (total money needed)', `${money(s.posVal)}${s.acct ? ` <span class="muted">(${((s.posVal / s.acct) * 100).toFixed(0)}%)</span>` : ''}`, s.posVal > s.acct ? 'down' : ''),
      kv('Profit at Target 1', money(s.g1), 'up'),
      kv('Profit at Target 2', money(s.g2), 'up'),
      s.shares === 0 && s.lot > 1 ? `<div class="warn-t small">One board lot (${s.lot.toLocaleString()} shares) risks ${money(s.lot * s.perShare)}, more than your limit (board lot = minimum order size).</div>` : '',
      s.posVal > s.acct ? '<div class="warn-t small">This costs more than your account and would need margin (borrowed money). Lower your risk %.</div>' : '',
    ].join('');
    if (current) renderAction(current); // keep the "Size" step in sync
  }

  // ---------------- Alerts ----------------
  function addAlert(symbol, price, label) {
    const ref = symbol === current?.symbol ? current.quote?.price : lastScan.find((r) => r.symbol === symbol)?.quote?.price;
    if (!Number.isFinite(price) || price <= 0) return;
    const dir = ref != null && price < ref ? 'below' : 'above';
    state.alerts.push({ id: Date.now() + Math.random(), symbol, price, dir, label: label || `${symbol} ${dir} ${fmt(price)}` });
    persist();
    renderAlerts();
    if (current) drawPriceLines(current.analysis);
    toast('Alert set', `${symbol}: when price goes ${dir} ${fmt(price)}`, 'info');
    if ('Notification' in window && Notification.permission === 'default') Notification.requestPermission();
  }
  function renderAlerts() {
    $('alertList').innerHTML = state.alerts.length
      ? state.alerts.map((x) => `<div class="alert-row"><span class="sym" data-go="${esc(x.symbol)}">${esc(x.symbol)}</span><span>${x.dir === 'above' ? '≥' : '≤'} <b>${fmt(x.price)}</b></span><span class="muted small">${esc(x.label.replace(`${x.symbol} `, ''))}</span><button data-del="${x.id}" aria-label="Delete alert">✕</button></div>`).join('')
      : '<div class="muted small">No alerts yet. Tap 🔔 next to any price in the plan.</div>';
  }
  function beep(freq = 880) {
    try {
      const ctx = new AudioContext(); const o = ctx.createOscillator(); const g = ctx.createGain();
      o.frequency.value = freq; o.connect(g); g.connect(ctx.destination);
      g.gain.setValueAtTime(0.15, ctx.currentTime); g.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.6);
      o.start(); o.stop(ctx.currentTime + 0.6);
    } catch { /* audio blocked */ }
  }
  function checkAlerts(symbol, price) {
    if (price == null) return;
    const hit = state.alerts.filter((x) => x.symbol === symbol && (x.dir === 'above' ? price >= x.price : price <= x.price));
    if (!hit.length) return;
    for (const x of hit) {
      const msg = `${x.label}: price is now ${fmt(price)}`;
      toast(`🔔 ${symbol} hit ${fmt(x.price)}`, msg, x.dir === 'above' ? 'bull' : 'bear', symbol, 30000);
      if ('Notification' in window && Notification.permission === 'granted') new Notification(`Stocks Guru: ${symbol} hit ${fmt(x.price)}`, { body: msg });
    }
    beep();
    state.alerts = state.alerts.filter((x) => !hit.includes(x));
    persist(); renderAlerts();
    if (current) drawPriceLines(current.analysis);
  }
  // Alerts on symbols that are neither on screen nor in the scanner still get checked.
  async function checkOffscreenAlerts() {
    const seen = new Set([current?.symbol, ...lastScan.map((r) => r.symbol)]);
    const syms = [...new Set(state.alerts.map((x) => x.symbol))].filter((s) => !seen.has(s));
    for (const s of syms) {
      try { const q = await api(`/api/quote?symbol=${encodeURIComponent(s)}`); checkAlerts(s, q.price); } catch { /* ignore */ }
    }
  }
  document.addEventListener('click', (e) => {
    const b = e.target.closest('[data-alert]');
    if (b && current) addAlert(current.symbol, Number(b.dataset.alert), b.dataset.label);
    const d = e.target.closest('[data-del]');
    if (d) { state.alerts = state.alerts.filter((x) => String(x.id) !== d.dataset.del); persist(); renderAlerts(); if (current) drawPriceLines(current.analysis); }
    const g = e.target.closest('[data-go]');
    if (g) selectSymbol(g.dataset.go);
  });
  $('alertAddBtn').onclick = () => {
    const v = Number($('alertPrice').value);
    if (current && v > 0) { addAlert(current.symbol, v); $('alertPrice').value = ''; }
  };

  // ---------------- Rug-pull watch ----------------
  // Checks the watchlist, the scanner list, the open stock and alert symbols on the daily chart.
  let rugRows = []; let rugChecked = 0;
  const rugSeen = JSON.parse(localStorage.getItem('sg:rugSeen') || '{}');
  const RUG_RANK = { none: 0, low: 1, elevated: 2, high: 3 };
  function rugSymbols() {
    return [...new Set([state.symbol, ...state.watchlist, ...scanSymbols(), ...state.alerts.map((x) => x.symbol)])]
      .filter((s) => s && !/[=^]/.test(s)).slice(0, 60);
  }
  // Once per stock, level and phase every 3 days; getting worse (e.g. warning to high) notifies again.
  const rugKey = (r) => `${r.symbol}:${r.risk.level}:${r.risk.phase}`;
  const isNewRug = (r) => !(rugSeen[rugKey(r)] && Date.now() - rugSeen[rugKey(r)] < 3 * 86_400_000);
  const desktop = (title, body) => { if ('Notification' in window && Notification.permission === 'granted') new Notification(`Stocks Guru ${title}`, { body }); };
  function notifyRug(list) {
    if (!list.length) return;
    list.forEach((r) => { rugSeen[rugKey(r)] = Date.now(); });
    list.sort((a, b) => b.risk.score - a.risk.score);
    if (list.length <= 2) {
      for (const r of list) {
        const title = `⚠ ${RUG_LEVEL[r.risk.level]}: ${r.symbol}`;
        const body = `${r.risk.headline}. ${r.risk.flags.slice(0, 2).map((f) => f.title).join(' · ')}`;
        toast(title, body, 'bear', r.symbol, 45000);
        desktop(title, body);
      }
    } else {
      // Many at once (e.g. a market-wide crash): one grouped notice instead of a pile of pop-ups.
      const high = list.filter((r) => r.risk.level === 'high').length;
      const title = `⚠ Crash / rug-pull warnings on ${list.length} stocks${high ? ` (${high} high risk)` : ''}`;
      const body = `${list.slice(0, 6).map((r) => `${r.symbol} ${pct(r.changePct)}`).join(', ')}${list.length > 6 ? '…' : ''}. See the Rug-pull alerts card for details.`;
      toast(title, body, 'bear', list[0].symbol, 60000);
      desktop(title, body);
    }
    beep(440); setTimeout(() => beep(330), 250);
  }
  async function runRugWatch() {
    const syms = rugSymbols();
    if (!syms.length) return;
    try {
      const rows = await api(`/api/risk?symbols=${syms.map(encodeURIComponent).join(',')}`);
      rugRows = rows.filter((r) => r.risk);
      rugChecked = Date.now();
      if (state.rug.on) {
        notifyRug(rugRows.filter((r) => RUG_RANK[r.risk.level] >= RUG_RANK[state.rug.level] && isNewRug(r)));
        for (const k of Object.keys(rugSeen)) if (Date.now() - rugSeen[k] > 7 * 86_400_000) delete rugSeen[k];
        localStorage.setItem('sg:rugSeen', JSON.stringify(rugSeen));
      }
      renderRug();
    } catch (e) {
      $('rugStatus').textContent = `Could not check: ${e.message}`;
    }
  }
  function renderRug() {
    $('rugOn').checked = state.rug.on;
    $('rugLevel').value = state.rug.level;
    $('rugLevel').disabled = !state.rug.on;
    const flagged = rugRows.filter((r) => RUG_RANK[r.risk.level] >= 2).sort((a, b) => b.risk.score - a.risk.score);
    const when = rugChecked ? new Date(rugChecked).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : '';
    $('rugStatus').innerHTML = !rugChecked ? 'Checking…'
      : `Watching ${rugRows.length} stocks (watchlist, scanner list and alerts) · checked ${when}${state.rug.on ? '' : ' · <span class="warn-t">notifications off</span>'}`;
    $('rugList').innerHTML = flagged.length
      ? flagged.map((r) => `<div class="rug-row" data-go="${esc(r.symbol)}" data-tip="${esc(r.risk.flags.map((f) => `${f.title}: ${f.text}`).join('\n'))}">
          <div><b class="mono">${esc(r.symbol.replace(/\.PS$/, ''))}</b> <span class="rug-chip ${r.risk.level}">${RUG_LEVEL[r.risk.level]}</span>
            <span class="c ${cls(r.changePct)} small mono">${pct(r.changePct)}</span></div>
          <div class="small">${esc(r.risk.headline)}</div>
          <div class="muted small">${esc(r.risk.flags.slice(0, 3).map((f) => f.title).join(' · '))}</div>
        </div>`).join('')
      : rugChecked ? '<div class="muted small"><span class="up">✔</span> No rug-pull warning signs right now.</div>' : '';
  }
  $('rugOn').onchange = (e) => {
    state.rug.on = e.target.checked; persist(); renderRug();
    if (state.rug.on && 'Notification' in window && Notification.permission === 'default') Notification.requestPermission();
    if (state.rug.on) runRugWatch();
  };
  $('rugLevel').onchange = (e) => { state.rug.level = e.target.value; persist(); runRugWatch(); };
  setInterval(runRugWatch, 3 * 60_000);

  // ---------------- Fundamentals agent card ----------------
  const STANCE_CLS = { Bullish: 'buy', 'Slightly bullish': 'consider', Neutral: 'wait', 'Slightly bearish': 'sellish', Bearish: 'avoid' };
  const STANCE_ICON = { Bullish: '▲', 'Slightly bullish': '↗', Neutral: '■', 'Slightly bearish': '↘', Bearish: '▼' };
  let fundSymbol = null;
  async function loadFund(sym) {
    fundSymbol = sym;
    $('fundLink').href = `/agent#${encodeURIComponent(sym)}`;
    if (/[=^]/.test(sym)) { $('fundBody').innerHTML = 'Indices, currencies and futures have no company fundamentals.'; return; }
    $('fundBody').innerHTML = '<span class="muted small">The agent is reading the business and the news…</span>';
    try {
      const r = await api(`/api/agent?symbol=${encodeURIComponent(sym)}`);
      if (fundSymbol !== sym) return;
      const next = (r.coming || []).find((e) => e.inDays != null);
      const conf = { High: 3, Medium: 2, Low: 1 }[r.confidence];
      $('fundBody').innerHTML = `
        <div class="stance-line"><span class="act ${STANCE_CLS[r.stance]} big">${STANCE_ICON[r.stance]} ${esc(r.stance)}</span>
          <span class="muted small"><span class="dots">${'●'.repeat(conf)}${'○'.repeat(3 - conf)}</span> ${esc(r.confidence)} confidence · next 1–3 months</span></div>
        <div class="fsum">${r.parts.map((p) => `${esc(p.label.split(' (')[0])} <b class="${cls(p.score)}">${p.score > 0 ? '+' : ''}${p.score}</b>`).join(' · ')}</div>
        ${r.good.length ? `<ul>${r.good.slice(0, 2).map((x) => `<li><span class="up">▲</span> ${esc(x.title)}</li>`).join('')}</ul>` : ''}
        ${r.bad.length ? `<ul>${r.bad.slice(0, 2).map((x) => `<li><span class="down">▼</span> ${esc(x.title)}</li>`).join('')}</ul>` : ''}
        ${next ? `<div class="next">📅 Next: <b>${esc(next.title)}</b> <span class="muted">in ${next.inDays} days${next.estimate ? ' (estimate)' : ''}</span></div>` : ''}
        ${r.lessonsApplied.filter((l) => !l.good).map((l) => `<div class="lesson-note">🧠 ${esc(l.text)}</div>`).join('')}`;
    } catch (e) {
      if (fundSymbol === sym) $('fundBody').innerHTML = `<span class="muted small">No fundamentals: ${esc(e.message)}</span>`;
    }
  }

  // ---------------- News & events radar (notifications) ----------------
  const newsSeen = JSON.parse(localStorage.getItem('sg:newsSeen') || '{}');
  async function runNewsRadar() {
    if (!state.newsAlerts) return;
    const syms = [...new Set([state.symbol, ...state.watchlist, ...state.alerts.map((x) => x.symbol)])].filter((s) => s && !/[=^]|-USD$/.test(s)).slice(0, 25);
    if (!syms.length) return;
    try {
      const rows = await api(`/api/agent/radar?symbols=${syms.map(encodeURIComponent).join(',')}`);
      const fresh = [];
      for (const r of rows) {
        if (r.error) continue;
        for (const n of r.news) {
          const key = `n:${n.url}`;
          if (newsSeen[key] || Date.now() - n.date > 24 * 3600_000) continue;
          newsSeen[key] = Date.now();
          fresh.push({ sym: r.symbol, tone: n.tone, title: `${n.tone === 'bad' ? '⚠ Bad news' : '✔ Good news'}: ${r.symbol}`, body: `${n.title} (${n.source})` });
        }
        for (const e of r.coming.filter((x) => x.inDays <= 2)) {
          const key = `e:${r.symbol}:${e.date}:${e.type}`;
          if (newsSeen[key]) continue;
          newsSeen[key] = Date.now();
          fresh.push({ sym: r.symbol, tone: 'info', title: `📅 ${r.symbol}: ${e.title}`, body: `${e.inDays === 0 ? 'Today' : `In ${e.inDays} day${e.inDays > 1 ? 's' : ''}`}. ${e.ifBad ? `If bad: ${e.ifBad}` : ''}` });
        }
      }
      for (const k of Object.keys(newsSeen)) if (Date.now() - newsSeen[k] > 14 * 86_400_000) delete newsSeen[k];
      localStorage.setItem('sg:newsSeen', JSON.stringify(newsSeen));
      if (!fresh.length) return;
      if (fresh.length <= 2) {
        for (const x of fresh) { toast(x.title, x.body, x.tone === 'bad' ? 'bear' : x.tone === 'good' ? 'bull' : 'info', x.sym, 45000); desktop(x.title, x.body); }
      } else {
        const bad = fresh.filter((x) => x.tone === 'bad').length;
        const title = `📰 ${fresh.length} news & event alerts${bad ? ` (${bad} bad)` : ''}`;
        // One line per stock: several outlets often cover the same story.
        const bySym = new Map();
        for (const x of fresh) if (!bySym.has(x.sym)) bySym.set(x.sym, { ...x, n: fresh.filter((y) => y.sym === x.sym).length });
        const body = [...bySym.values()].slice(0, 4).map((x) => `${x.sym.replace(/\.PS$/, '')}: ${x.body.slice(0, 80)}${x.n > 1 ? ` (+${x.n - 1} more)` : ''}`).join(' · ');
        toast(title, body, bad ? 'bear' : 'info', fresh[0].sym, 60000); desktop(title, body);
      }
      beep(660);
    } catch { /* try again next round */ }
  }
  $('newsOn').checked = state.newsAlerts;
  $('newsOn').onchange = (e) => {
    state.newsAlerts = e.target.checked; persist();
    if (state.newsAlerts && 'Notification' in window && Notification.permission === 'default') Notification.requestPermission();
    runNewsRadar();
  };
  setInterval(runNewsRadar, 15 * 60_000);

  // ---------------- Loading ----------------
  let loadToken = 0;
  async function loadChart(fresh = false) {
    const token = ++loadToken;
    const { symbol, tf } = state;
    if (fresh) { $('chartMsg').hidden = false; $('chartMsg').textContent = `Analyzing ${symbol}…`; }
    try {
      const data = await api(`/api/chart?symbol=${encodeURIComponent(symbol)}&tf=${tf}`);
      if (token !== loadToken) return;
      current = data;
      $('chartMsg').hidden = true;
      renderHeader(data);
      renderChart(data, fresh);
      renderAnalysis(data);
      renderAction(data);
      if (fundSymbol !== data.symbol) loadFund(data.symbol);
      $('alertPrice').placeholder = `Alert price for ${data.symbol}`;
      checkAlerts(data.symbol, data.quote?.price);
      $('liveDot').classList.toggle('on', state.refreshSec > 0 && (data.state === 'OPEN' || data.quote?.type === 'CRYPTOCURRENCY'));
    } catch (e) {
      if (token !== loadToken) return;
      if (fresh || !current) { $('chartMsg').hidden = false; $('chartMsg').textContent = `Could not load ${symbol}: ${e.message}`; }
    }
  }

  function syncTfButtons() {
    const pse = isPse(state.symbol);
    if (pse && !DAILY_ONLY.includes(state.tf)) state.tf = '1d';
    document.querySelectorAll('#tfSeg button').forEach((b) => {
      b.classList.toggle('on', b.dataset.tf === state.tf);
      b.disabled = pse && !DAILY_ONLY.includes(b.dataset.tf);
    });
  }

  function selectSymbol(sym, tf) {
    state.symbol = sym.toUpperCase();
    if (tf) state.tf = tf;
    syncTfButtons();
    persist();
    loadChart(true);
    highlightScanRow();
  }

  // ---------------- Scanner ----------------
  function spark(values, up) {
    if (!values?.length) return '';
    const w = 54; const h = 16;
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
    if (!syms.length) { $('scanList').innerHTML = '<div class="empty">Your watchlist is empty.<br>Open any stock and tap ☆ to add it.</div>'; return; }
    $('scanStatus').textContent = 'scanning…';
    if (!lastScan.length) $('scanList').innerHTML = `<div class="empty">Scanning ${syms.length} stocks…</div>`;
    try {
      const rows = await api(`/api/scan?tf=${state.scanTf}&symbols=${syms.map(encodeURIComponent).join(',')}`);
      if (token !== scanToken) return;
      for (const r of rows) {
        if (!r.verdict) continue;
        checkAlerts(r.symbol, r.quote?.price);
        const key = `${r.symbol}@${state.scanTf}`;
        const prev = prevActions.get(key);
        if (prev && prev !== r.verdict.action && (r.verdict.action === 'BUY' || r.verdict.action === 'SELL')) {
          toast(`New ${r.verdict.action} idea: ${r.symbol}`, `${r.verdict.confidence} confidence · potential ${pct(r.plan.gainPct1, false)} · reward ${r.plan.rr1}× risk`, r.verdict.action === 'BUY' ? 'bull' : 'bear', r.symbol);
        }
        prevActions.set(key, r.verdict.action);
      }
      lastScan = rows;
      renderScan();
      checkOffscreenAlerts();
      $('scanStatus').textContent = `updated ${new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`;
    } catch (e) {
      if (token === scanToken) $('scanStatus').textContent = `scan failed: ${e.message}`;
    }
  }

  function renderScan() {
    let rows = [...lastScan];
    if (state.dir === 'long') rows = rows.filter((r) => r.verdict?.action === 'BUY');
    if (state.dir === 'short') rows = rows.filter((r) => r.verdict?.action === 'SELL' || r.verdict?.action === 'AVOID');
    const rank = { BUY: 3, SELL: 2, AVOID: 1, WAIT: 0 };
    const key = {
      edge: (r) => (r.plan?.edge ?? -1) * 10 + (rank[r.verdict?.action] ?? -1) * 0.01,
      score: (r) => (r.score == null ? -999 : state.dir === 'short' ? -r.score : Math.abs(r.score)),
      gain: (r) => (r.plan?.tradeable ? r.plan.gainPct1 : -1),
      chg: (r) => Math.abs(r.quote?.changePct ?? 0),
    }[state.sort];
    rows.sort((a, b) => key(b) - key(a));
    const pro = state.mode === 'pro';
    $('scanList').innerHTML = rows.map((r) => {
      const q = r.quote || {};
      if (r.error && !r.verdict) {
        return `<div class="scan-row" data-s="${esc(r.symbol)}"><div><div class="s">${esc(r.symbol)}</div><div class="n">${esc(r.name || '')}</div></div><div class="err">${esc(r.error)}</div></div>`;
      }
      const pk = `scan:${r.symbol}`;
      const prev = prevPrices.get(pk);
      const flash = prev != null && prev !== q.price ? (q.price > prev ? 'flash-up' : 'flash-down') : '';
      prevPrices.set(pk, q.price);
      const v = r.verdict;
      const m = ACTION_META[v.action];
      const p = r.plan;
      const dots = v.confidence ? `<span class="dots" data-tip="${v.confidence} confidence">${'●'.repeat({ High: 3, Medium: 2, Low: 1 }[v.confidence])}${'○'.repeat(3 - { High: 3, Medium: 2, Low: 1 }[v.confidence])}</span>` : '';
      const potential = v.action === 'BUY' ? `<div class="up num">+${p.gainPct1.toFixed(1)}%</div><div class="rr" data-tip="Reward vs. risk">${p.rr1}× risk</div>`
        : v.action === 'SELL' ? `<div class="down num">−${p.gainPct1.toFixed(1)}%</div><div class="rr">${p.rr1}× risk</div>`
          : `<div class="muted">—</div><div class="rr">${v.action === 'AVOID' ? 'downtrend' : 'unclear'}</div>`;
      return `<div class="scan-row ${flash}" data-s="${esc(r.symbol)}" title="${esc(r.name)}">
        <div><div class="s">${esc(r.symbol.replace(/\.PS$/, ''))}${isPse(r.symbol) ? '<span class="xch">PSE</span>' : ''}${r.risk && (r.risk.level === 'high' || r.risk.level === 'elevated') ? `<span class="rug-chip ${r.risk.level}" data-tip="${esc(`${r.risk.headline}: ${r.risk.flags.map((f) => f.title).join(' · ')}`)}">⚠ rug risk</span>` : ''}</div><div class="n">${esc(r.name)}</div></div>
        <div><div class="p">${fmt(q.price)}</div><div class="c ${cls(q.changePct)}">${pct(q.changePct)}</div></div>
        <div><span class="act ${m.cls}">${m.icon} ${m.label}</span>${pro ? `<div class="rr" data-tip="${esc(r.signal)}">score ${r.score > 0 ? '+' : ''}${r.score}</div>` : dots}</div>
        <div>${potential}</div>
      </div>`;
    }).join('') || '<div class="empty">No stocks match this filter right now.<br>Try "All", or another market.</div>';
    highlightScanRow();
  }

  function highlightScanRow() {
    document.querySelectorAll('.scan-row').forEach((el) => el.classList.toggle('active', el.dataset.s === state.symbol));
  }

  function toast(title, body, tone, sym, ms = 9000) {
    const el = document.createElement('div');
    el.className = `toast ${tone}`;
    el.innerHTML = `<b>${esc(title)}</b><div class="muted small">${esc(body)}</div>`;
    el.onclick = () => { if (sym) selectSymbol(sym); el.remove(); };
    $('toasts').appendChild(el);
    setTimeout(() => el.remove(), ms);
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
    if (e.key === '/' && !['INPUT', 'SELECT'].includes(document.activeElement.tagName)) { e.preventDefault(); $('search').focus(); }
    if (e.key === 'Escape') closeModal();
  });

  // ---------------- Mode ----------------
  function applyMode() {
    const pro = state.mode === 'pro';
    document.body.classList.toggle('beginner', !pro);
    document.body.classList.toggle('pro', pro);
    document.querySelectorAll('#modeSeg button').forEach((b) => b.classList.toggle('on', b.dataset.mode === state.mode));
    setOscillators(pro);
    applyToggles();
    updateLegend();
    if (lastScan.length) renderScan();
  }
  document.querySelectorAll('#modeSeg button').forEach((b) => {
    b.onclick = () => { state.mode = b.dataset.mode; persist(); applyMode(); };
  });

  // ---------------- Modals: welcome + guide ----------------
  const GLOSSARY = [
    ['Stop-loss', 'A price where you exit automatically if the trade goes wrong. It keeps a small loss from becoming a big one. Always place it right after you buy.'],
    ['Target', 'The price where you take profit. Target 1 is the next ceiling; Target 2 is the stretch goal.'],
    ['Reward : Risk', 'How much you could make vs. how much you could lose. 2:1 means you risk ₱1 to make ₱2. Pros want 2:1 or better, so they can be wrong half the time and still profit.'],
    ['Support / Resistance', 'Support is a "floor" where buyers stepped in before. Resistance is a "ceiling" where sellers did. Prices often bounce off them, or move fast when they break.'],
    ['Market / Limit / Stop order', 'Market = buy now at the current price. Limit = buy only at your price or lower (for pullbacks). Buy-stop = buy only once the price rises to a level (for breakouts).'],
    ['Board lot (PSE)', 'The minimum number of shares per order on the Philippine Stock Exchange. It depends on price, e.g. 10 shares for stocks priced ₱50–999, or 100 shares for ₱5–49.'],
    ['EMA (moving average)', 'The average price over the last N candles. Price above a rising EMA = uptrend. EMA 20 = short term, 50 = medium, 200 = long term.'],
    ['RSI', 'Momentum from 0–100. Above 70 = overbought (may pull back), below 30 = oversold (may bounce).'],
    ['MACD', 'Momentum indicator. When the blue line crosses above the orange line, momentum is turning up.'],
    ['Volume', 'How many shares traded. Big moves on heavy volume are more trustworthy; big funds leave footprints.'],
    ['ATR', 'Average True Range: how much a stock typically moves per candle. Used to set stops that normal noise won\'t hit.'],
    ['Confidence', 'Combines signal strength, reward vs. risk, whether the bigger (weekly/daily) trend agrees, and how these signals performed on this stock before.'],
    ['Track record', 'We replay the exact rules on the stock\'s past chart. It shows if the signals suit this stock. Past results don\'t guarantee future ones.'],
    ['Short selling', 'Selling borrowed shares to profit when price falls. Risky, needs a margin account, and is generally not available to retail traders on the PSE.'],
  ];

  function openModal(html) { $('modalBody').innerHTML = html; $('modal').hidden = false; }
  function closeModal() { $('modal').hidden = true; if (!state.onboarded) { state.onboarded = true; persist(); } }
  $('modalClose').onclick = closeModal;
  $('modal').addEventListener('click', (e) => { if (e.target === $('modal')) closeModal(); });

  function showWelcome() {
    openModal(`
      <h2>Welcome to Stocks Guru 👋</h2>
      <p class="muted">Your personal trading desk. It reads the charts for you and tells you, in plain English, what a professional would do.</p>
      <h4>1. Which market do you trade?</h4>
      <div class="choice" id="wMarket">
        <button data-v="ph">Philippines (PSE)</button>
        <button data-v="us">US stocks</button>
        <button data-v="watch">★ My own list</button>
      </div>
      <h4>2. How experienced are you?</h4>
      <div class="choice" id="wMode">
        <button data-v="beginner">I'm new: keep it simple</button>
        <button data-v="pro">I know charts: show everything</button>
      </div>
      <h4>How it works</h4>
      <ol class="how">
        <li><b>Pick a stock</b> from <i>Today's Opportunities</i>. The best setups are at the top.</li>
        <li><b>Read "What to do now"</b>. It gives you the action (BUY / WAIT / AVOID), the exact prices and how many shares.</li>
        <li><b>Always set the stop-loss</b> (an automatic sell order that limits your loss). Even pros are wrong 40–50% of the time. Small losses and bigger wins are how they make money.</li>
      </ol>
      <button class="btn primary" id="wStart">Start trading smarter →</button>
      <p class="muted small">Tip: hover over anything with a <span class="tip-i">?</span> for a quick explanation. Press <b>?</b> at the top right for the full guide.</p>`);
    const pickOne = (id, key, value) => {
      document.querySelectorAll(`#${id} button`).forEach((b) => b.classList.toggle('on', b.dataset.v === value));
      state[key] = value;
    };
    pickOne('wMarket', 'preset', state.preset === 'us' || state.preset === 'watch' ? state.preset : 'ph');
    pickOne('wMode', 'mode', state.mode);
    document.querySelectorAll('#wMarket button').forEach((b) => { b.onclick = () => pickOne('wMarket', 'preset', b.dataset.v); });
    document.querySelectorAll('#wMode button').forEach((b) => { b.onclick = () => pickOne('wMode', 'mode', b.dataset.v); });
    $('wStart').onclick = () => {
      if (state.preset === 'ph' && !isPse(state.symbol)) state.symbol = 'SM.PS';
      if (state.preset === 'us' && isPse(state.symbol)) state.symbol = 'AAPL';
      closeModal();
      $('presetSel').value = state.preset;
      syncScanTf(); applyMode(); persist();
      lastScan = []; runScan(); selectSymbol(state.symbol);
    };
  }

  function showGuide() {
    openModal(`
      <h2>Guide &amp; glossary</h2>
      <h4>The 4 actions</h4>
      <div class="kv legend-actions">
        <div><span class="act buy">▲ BUY</span><span>A good setup: the signals agree and the reward beats the risk.</span></div>
        <div><span class="act sell">▼ SELL</span><span>A short-selling setup (betting the price will fall). Advanced; needs margin (money borrowed from your broker).</span></div>
        <div><span class="act avoid">✕ AVOID</span><span>Downtrend. Don't buy; if you own it, consider selling.</span></div>
        <div><span class="act wait">⏸ WAIT</span><span>No clear edge. Set an alert and be patient.</span></div>
      </div>
      <h4>Rules pros live by</h4>
      <ul class="how">
        <li>Risk only 1–2% of your account per trade (the calculator does this for you).</li>
        <li>Place the stop-loss immediately and never move it further away.</li>
        <li>Take half off at Target 1 and move your stop to your entry price.</li>
        <li>Trade with the bigger trend; be extra careful when it "disagrees".</li>
        <li>No setup is better than a bad setup. WAIT is a position too.</li>
      </ul>
      <h4>Glossary</h4>
      <dl class="glossary">${GLOSSARY.map(([k, v]) => `<dt>${k}</dt><dd>${v}</dd>`).join('')}</dl>
      <button class="btn" id="gWelcome">Change market / experience level</button>`);
    $('gWelcome').onclick = showWelcome;
  }
  $('helpBtn').onclick = showGuide;

  // ---------------- Controls ----------------
  document.querySelectorAll('#tfSeg button').forEach((b) => {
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
  $('scanTf').onchange = (e) => { state.scanTf = e.target.value; persist(); lastScan = []; runScan(); };
  function syncScanTf() {
    const syms = scanSymbols();
    const pseOnly = syms.length && syms.every(isPse);
    if (pseOnly && !DAILY_ONLY.includes(state.scanTf)) state.scanTf = '1d';
    $('scanTf').value = state.scanTf;
    $('scanTf').querySelectorAll('option').forEach((o) => { o.disabled = pseOnly && !DAILY_ONLY.includes(o.value); });
  }
  $('presetSel').onchange = (e) => { state.preset = e.target.value; syncScanTf(); persist(); lastScan = []; runScan(); runRugWatch(); };
  $('scanList').addEventListener('click', (e) => {
    const row = e.target.closest('.scan-row');
    if (!row) return;
    const s = row.dataset.s;
    selectSymbol(s, isPse(s) && !DAILY_ONLY.includes(state.scanTf) ? '1d' : state.scanTf);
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
    }
    // The scanner also drives alerts, so it keeps running (slower) even in the background.
    scanTimer = setInterval(runScan, Math.max(30, state.refreshSec * 3 || 60) * 1000);
    if (current) $('liveDot').classList.toggle('on', state.refreshSec > 0 && current.state === 'OPEN');
  }
  $('refreshSel').onchange = (e) => { state.refreshSec = Number(e.target.value); persist(); schedule(); };
  document.addEventListener('visibilitychange', () => { if (!document.hidden) { loadChart(false); runScan(); } });

  function tickClock() {
    const now = new Date();
    let txt = now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    const tz = current?.quote?.timezone;
    if (tz) {
      try { txt = `${current.quote.exchange || 'Exchange'}: ${now.toLocaleTimeString([], { timeZone: tz, hour: '2-digit', minute: '2-digit' })}`; } catch { /* bad tz */ }
    }
    $('clock').textContent = txt;
  }
  setInterval(tickClock, 1000);

  // ---------------- Boot ----------------
  (async () => {
    try { presets = await api('/api/presets'); } catch { presets = []; }
    $('presetSel').innerHTML = `<option value="watch">★ My Watchlist</option>${presets.map((p) => `<option value="${p.id}">${esc(p.name)}</option>`).join('')}`;
    if (state.preset !== 'watch' && !presets.some((p) => p.id === state.preset)) state.preset = 'ph';
    $('presetSel').value = state.preset;
    syncScanTf();
    syncTfButtons();
    applyMode();
    renderAlerts();
    persist();
    loadChart(true);
    runScan();
    schedule();
    tickClock();
    renderRug();
    setTimeout(runRugWatch, 2500);
    setTimeout(runNewsRadar, 8000);
    if (!state.onboarded) showWelcome();
  })();
})();
