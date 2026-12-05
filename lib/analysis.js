import {
  ema, sma, rsi, macd, bollinger, atr, stochastic, obv, vwap, slopePct, swingPoints,
} from './indicators.js';

const last = (arr, k = 1) => arr[arr.length - k];
const clip = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const round = (v, d = 2) => (v == null || !Number.isFinite(v) ? null : Number(v.toFixed(d)));

export const SIGNALS = [
  { min: 50, label: 'STRONG BUY', tone: 'bull2' },
  { min: 20, label: 'BUY', tone: 'bull' },
  { min: -19, label: 'NEUTRAL', tone: 'flat' },
  { min: -49, label: 'SELL', tone: 'bear' },
  { min: -Infinity, label: 'STRONG SELL', tone: 'bear2' },
];

// Cluster swing points into support/resistance zones (merged when within ~0.6 ATR).
function keyLevels(highs, lows, closes, atrNow, intraday) {
  const n = closes.length;
  const lookback = Math.min(n, intraday ? 300 : 250);
  const start = n - lookback;
  const h = highs.slice(start);
  const l = lows.slice(start);
  const sw = swingPoints(h, l, intraday ? 4 : 5);
  const pts = [
    ...sw.highs.map((p) => ({ price: p.price, idx: p.index })),
    ...sw.lows.map((p) => ({ price: p.price, idx: p.index })),
  ];
  // Recent range extremes act as levels even before a swing is confirmed.
  const recent = Math.min(20, h.length);
  pts.push({ price: Math.max(...h.slice(-recent)), idx: h.length - 1 });
  pts.push({ price: Math.min(...l.slice(-recent)), idx: l.length - 1 });
  pts.sort((a, b) => a.price - b.price);

  const tol = atrNow * 0.6;
  const zones = [];
  for (const p of pts) {
    const z = zones[zones.length - 1];
    if (z && p.price - z.max <= tol) {
      z.sum += p.price; z.touches++; z.max = p.price; z.lastIdx = Math.max(z.lastIdx, p.idx);
    } else {
      zones.push({ sum: p.price, touches: 1, max: p.price, lastIdx: p.idx });
    }
  }
  const price = last(closes);
  const levels = zones.map((z) => ({ price: z.sum / z.touches, touches: z.touches, recency: z.lastIdx / h.length }));
  const supports = levels.filter((z) => z.price < price - atrNow * 0.05).sort((a, b) => b.price - a.price);
  const resistances = levels.filter((z) => z.price > price + atrNow * 0.05).sort((a, b) => a.price - b.price);
  return { supports, resistances };
}

// Fraction of the current bar/session that has elapsed, used to project partial volume.
function elapsedFraction(candles, meta, intervalSec, intraday) {
  const now = Date.now() / 1000;
  const reg = meta?.currentTradingPeriod?.regular;
  if (!reg || now < reg.start || now > reg.end) return 1;
  if (intraday) {
    const f = (now - last(candles).time) / intervalSec;
    return clip(f, 0.2, 1);
  }
  if (intervalSec > 86400) return 1; // weekly bars: don't project
  return clip((now - reg.start) / (reg.end - reg.start), 0.15, 1);
}

function crossedWithin(a, b, bars) {
  // +1 if a crossed above b within `bars`, -1 if crossed below, 0 otherwise.
  for (let i = a.length - 1; i >= Math.max(1, a.length - bars); i--) {
    if ([a[i], b[i], a[i - 1], b[i - 1]].some((v) => v == null)) continue;
    if (a[i - 1] <= b[i - 1] && a[i] > b[i]) return 1;
    if (a[i - 1] >= b[i - 1] && a[i] < b[i]) return -1;
  }
  return 0;
}

export function analyze(candles, meta, { intervalSec, intraday, includeSeries = true } = {}) {
  if (!candles || candles.length < 30) {
    return { error: 'Not enough price history to analyze (need 30+ bars).' };
  }
  const closes = candles.map((c) => c.close);
  const highs = candles.map((c) => c.high);
  const lows = candles.map((c) => c.low);
  const opens = candles.map((c) => c.open);
  const vols = candles.map((c) => c.volume || 0);
  const n = closes.length;
  const p = last(closes);

  const e20 = ema(closes, 20);
  const e50 = ema(closes, 50);
  const e200 = ema(closes, 200);
  const r = rsi(closes, 14);
  const m = macd(closes);
  const bb = bollinger(closes, 20, 2);
  const a = atr(highs, lows, closes, 14);
  const st = stochastic(highs, lows, closes);
  const ob = obv(closes, vols);
  const vw = intraday ? vwap(candles, meta?.gmtoffset || 0) : null;
  const volAvg = sma(vols, 20);

  const atrNow = last(a) || p * 0.02;
  const notes = [];
  const note = (type, text) => notes.push({ type, text });

  // ---------- TREND (±30) ----------
  let trend = 0;
  trend += p > last(e20) ? 5 : -5;
  if (last(e50) != null) {
    trend += p > last(e50) ? 7 : -7;
    trend += last(e20) > last(e50) ? 5 : -5;
    trend += slopePct(e50, 10) > 0 ? 5 : -5;
  }
  if (last(e200) != null) trend += p > last(e200) ? 8 : -8;
  if (vw) trend += p > last(vw) ? 4 : -4;
  trend = clip(trend, -30, 30);

  if (last(e50) != null && last(e200) != null) {
    if (last(e20) > last(e50) && last(e50) > last(e200) && p > last(e20)) note('bull', 'Full bullish EMA stack (price > 20 > 50 > 200): trend is your friend.');
    else if (last(e20) < last(e50) && last(e50) < last(e200) && p < last(e20)) note('bear', 'Full bearish EMA stack (price < 20 < 50 < 200): sellers in control.');
  }
  const gc = crossedWithin(e50, e200, 10);
  if (gc === 1) note('bull', 'Golden cross: 50 EMA crossed above 200 EMA recently.');
  if (gc === -1) note('bear', 'Death cross: 50 EMA crossed below 200 EMA recently.');
  if (vw) note(p > last(vw) ? 'bull' : 'bear', `Trading ${p > last(vw) ? 'above' : 'below'} session VWAP (${round(last(vw))}): ${p > last(vw) ? 'buyers' : 'sellers'} have intraday control.`);

  // ---------- MOMENTUM (±25) ----------
  let mom = 0;
  const rNow = last(r);
  const rPrev = last(r, 4);
  if (rNow != null) {
    if (rNow >= 70) { mom += 3; note('warn', `RSI ${rNow.toFixed(0)} is overbought: strong, but chasing here is risky. Wait for a pullback.`); }
    else if (rNow >= 55) mom += 8;
    else if (rNow >= 45) mom += 0;
    else if (rNow > 30) mom -= 8;
    else { mom -= 3; note('warn', `RSI ${rNow.toFixed(0)} is oversold: watch for a reversal candle before buying.`); }
    if (rPrev != null) mom += rNow > rPrev ? 3 : -3;
  }
  const hNow = last(m.hist);
  const hPrev = last(m.hist, 2);
  if (hNow != null && hPrev != null) {
    mom += hNow > 0 ? 5 : -5;
    mom += hNow > hPrev ? 4 : -4;
    const mc = crossedWithin(m.line, m.signal, 3);
    if (mc === 1) { mom += 5; note('bull', 'Fresh MACD bullish crossover: momentum turning up.'); }
    if (mc === -1) { mom -= 5; note('bear', 'Fresh MACD bearish crossover: momentum rolling over.'); }
  }
  const kNow = last(st.k);
  const sc = crossedWithin(st.k, st.d, 2);
  if (sc === 1 && kNow < 30) { mom += 4; note('bull', 'Stochastic bullish cross from oversold.'); }
  if (sc === -1 && kNow > 70) { mom -= 4; note('bear', 'Stochastic bearish cross from overbought.'); }
  mom = clip(mom, -25, 25);

  // ---------- VOLUME (±15) ----------
  let vol = 0;
  const frac = elapsedFraction(candles, meta, intervalSec, intraday);
  const projVol = last(vols) / frac;
  const avgV = last(volAvg, 2) || last(volAvg);
  const rvol = avgV ? projVol / avgV : null;
  const upBar = p >= last(opens);
  if (rvol != null && avgV > 0) {
    if (rvol >= 1.5) {
      vol += upBar ? 8 : -8;
      note(upBar ? 'bull' : 'bear', `Volume is running ${rvol.toFixed(1)}x average on a${upBar ? 'n up' : ' down'} bar: institutional ${upBar ? 'accumulation' : 'distribution'} likely.`);
    } else if (rvol >= 1) vol += upBar ? 3 : -3;
    else if (rvol < 0.6) note('info', `Light volume (${rvol.toFixed(1)}x avg): moves lack conviction.`);
  }
  if (n > 21) vol += ob[n - 1] > ob[n - 21] ? 5 : -5;
  vol = clip(vol, -15, 15);

  // ---------- STRUCTURE (±20) ----------
  let struct = 0;
  const levels = keyLevels(highs, lows, closes, atrNow, intraday);
  const prior20High = Math.max(...highs.slice(-21, -1));
  const prior20Low = Math.min(...lows.slice(-21, -1));
  const breakout = p > prior20High;
  const breakdown = p < prior20Low;
  if (breakout) {
    struct += 12 + (rvol >= 1.5 ? 3 : 0);
    note('bull', `Breakout above the 20-bar high (${round(prior20High)})${rvol >= 1.5 ? ' on strong volume' : ''}.`);
  }
  if (breakdown) {
    struct -= 12 + (rvol >= 1.5 ? 3 : 0);
    note('bear', `Breakdown below the 20-bar low (${round(prior20Low)}).`);
  }
  const sup = levels.supports[0];
  const res = levels.resistances[0];
  const upTrend = last(e50) != null ? p > last(e50) : p > last(e20);
  if (sup && upTrend && (p - sup.price) / atrNow <= 1) {
    struct += 6;
    note('bull', `Pulling back to support near ${round(sup.price)} inside an uptrend: classic buy-the-dip zone.`);
  }
  if (res && !upTrend && (res.price - p) / atrNow <= 1) {
    struct -= 6;
    note('bear', `Rallying into resistance near ${round(res.price)} inside a downtrend: classic sell-the-rip zone.`);
  }
  if (res && !breakout && (res.price - p) / atrNow <= 0.5) {
    struct -= 3;
    note('warn', `Overhead resistance at ${round(res.price)} is very close: needs a clean break.`);
  }
  if (last(bb.upper) != null) {
    if (p > last(bb.upper) && !breakout) { struct -= 3; note('warn', 'Price is outside the upper Bollinger Band: stretched, mean reversion risk.'); }
    if (p < last(bb.lower) && !breakdown) { struct += 3; note('info', 'Price is outside the lower Bollinger Band: stretched to the downside.'); }
    const widths = bb.width.slice(-120).filter((v) => v != null).sort((x, y) => x - y);
    if (widths.length > 40 && last(bb.width) <= widths[Math.floor(widths.length * 0.15)]) {
      note('info', 'Bollinger squeeze: volatility is compressed. A big move is likely; trade the direction of the break.');
    }
  }
  struct = clip(struct, -20, 20);

  // 52-week context (daily/weekly only)
  if (!intraday && meta?.fiftyTwoWeekHigh) {
    const fromHigh = (p / meta.fiftyTwoWeekHigh - 1) * 100;
    if (fromHigh > -3) note('bull', `Within ${Math.abs(fromHigh).toFixed(1)}% of the 52-week high: leaders make new highs.`);
    const fromLow = (p / meta.fiftyTwoWeekLow - 1) * 100;
    if (fromLow < 5) note('bear', `Only ${fromLow.toFixed(1)}% above the 52-week low: weak relative strength.`);
  }

  const score = Math.round(clip(trend + mom + vol + struct, -100, 100));
  const sig = SIGNALS.find((s) => score >= s.min);

  // ---------- TRADE PLAN ----------
  const direction = score >= 0 ? 'long' : 'short';
  const actionable = Math.abs(score) >= 20;
  const dir = direction === 'long' ? 1 : -1;
  const entry = p;
  const protectLevel = direction === 'long'
    ? levels.supports.find((s) => s.price < p - atrNow * 0.3)
    : levels.resistances.find((s) => s.price > p + atrNow * 0.3);
  // Stop goes just beyond the nearest structure, unless that is too far away;
  // then a 2x ATR volatility stop is used instead.
  let risk = protectLevel ? Math.abs(p - protectLevel.price) + atrNow * 0.25 : atrNow * 2;
  if (risk > atrNow * 2.5) risk = atrNow * 2;
  risk = Math.max(risk, atrNow);
  const stop = entry - dir * risk;
  const opposing = (direction === 'long' ? levels.resistances : levels.supports).map((z) => z.price);
  // Targets must pay at least 1R; nearer levels are hurdles to clear, not targets.
  const targets = opposing.filter((x) => Math.abs(x - p) >= risk);
  const hurdle = opposing.find((x) => Math.abs(x - p) < risk && Math.abs(x - p) > atrNow * 0.1);
  let t1 = targets[0] ?? entry + dir * risk * 2;
  let t2 = targets[1] ?? entry + dir * risk * 3.5;
  // Far-away historical levels are unrealistic targets: cap by R-multiple and ATR.
  const cap1 = Math.min(risk * 3, atrNow * 4);
  const cap2 = Math.min(risk * 5, atrNow * 6);
  if (Math.abs(t1 - entry) > cap1) t1 = entry + dir * cap1;
  if (Math.abs(t2 - entry) < Math.abs(t1 - entry) + atrNow) t2 = t1 + dir * atrNow * 1.5;
  if (Math.abs(t2 - entry) > cap2) t2 = entry + dir * Math.max(cap2, Math.abs(t1 - entry) + atrNow * 0.5);
  if (actionable && hurdle != null) {
    notes.push({ type: 'warn', text: `${direction === 'long' ? 'Resistance' : 'Support'} at ${round(hurdle)} sits before Target 1: the trade needs that level to break. Consider entering on the break.` });
  }
  if (direction === 'short') { t1 = Math.max(t1, 0); t2 = Math.max(t2, 0); }

  const gain1 = Math.abs(t1 - entry);
  const gain2 = Math.abs(t2 - entry);
  const rr1 = gain1 / risk;
  const rr2 = gain2 / risk;
  const absScore = Math.abs(score);
  let grade = 'C';
  if (!actionable) grade = '-';
  else if (rr1 < 1) grade = 'D';
  else if (absScore >= 50 && rr1 >= 2) grade = 'A';
  else if (absScore >= 35 && rr1 >= 1.5) grade = 'B';

  // Ranking metric: upside to T1, weighted by conviction and reward/risk.
  const edge = actionable ? (gain1 / entry) * 100 * (absScore / 100) * Math.min(rr1, 3) / 3 : 0;

  if (actionable && rr1 < 1.2) note('warn', `Reward/risk to first target is only ${rr1.toFixed(2)}:1: a pro would pass or wait for a better entry.`);
  if (!actionable) note('info', 'Mixed signals: no edge right now. Stay patient and wait for confirmation.');

  const plan = {
    direction,
    actionable,
    grade,
    entry: round(entry, 4),
    stop: round(stop, 4),
    target1: round(t1, 4),
    target2: round(t2, 4),
    riskPct: round((risk / entry) * 100),
    gainPct1: round((gain1 / entry) * 100),
    gainPct2: round((gain2 / entry) * 100),
    rr1: round(rr1),
    rr2: round(rr2),
    estBars: Math.max(1, Math.ceil(gain1 / (atrNow * 0.5))),
    edge: round(edge, 3),
  };

  const snapshot = {
    price: round(p, 4),
    atr: round(atrNow, 4),
    atrPct: round((atrNow / p) * 100),
    rsi: round(rNow, 1),
    macdHist: round(hNow, 4),
    stochK: round(kNow, 1),
    ema20: round(last(e20), 4),
    ema50: round(last(e50), 4),
    ema200: round(last(e200), 4),
    vwap: vw ? round(last(vw), 4) : null,
    rvol: round(rvol),
    bbPos: last(bb.upper) != null ? round(((p - last(bb.lower)) / (last(bb.upper) - last(bb.lower))) * 100, 0) : null,
  };

  const result = {
    score,
    signal: sig.label,
    tone: sig.tone,
    components: [
      { name: 'Trend', score: trend, max: 30 },
      { name: 'Momentum', score: mom, max: 25 },
      { name: 'Volume', score: vol, max: 15 },
      { name: 'Structure', score: struct, max: 20 },
    ],
    plan,
    snapshot,
    levels: {
      supports: levels.supports.slice(0, 4).map((z) => ({ price: round(z.price, 4), touches: z.touches })),
      resistances: levels.resistances.slice(0, 4).map((z) => ({ price: round(z.price, 4), touches: z.touches })),
    },
    notes,
  };

  if (includeSeries) {
    const ser = (arr) => arr.map((v, i) => (v == null ? null : { time: candles[i].time, value: v })).filter(Boolean);
    result.series = {
      ema20: ser(e20), ema50: ser(e50), ema200: ser(e200),
      bbUpper: ser(bb.upper), bbLower: ser(bb.lower),
      vwap: vw ? ser(vw) : [],
      rsi: ser(r), macd: ser(m.line), macdSignal: ser(m.signal), macdHist: ser(m.hist),
    };
    const markers = [];
    for (let i = 1; i < n; i++) {
      if ([e20[i], e50[i], e20[i - 1], e50[i - 1]].some((v) => v == null)) continue;
      if (e20[i - 1] <= e50[i - 1] && e20[i] > e50[i]) markers.push({ time: candles[i].time, position: 'belowBar', color: '#22c55e', shape: 'arrowUp', text: 'X↑' });
      if (e20[i - 1] >= e50[i - 1] && e20[i] < e50[i]) markers.push({ time: candles[i].time, position: 'aboveBar', color: '#ef4444', shape: 'arrowDown', text: 'X↓' });
    }
    result.markers = markers;
  }
  return result;
}
