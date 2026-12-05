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

// Classic reversal/continuation candles on the last 1-3 bars.
function candlePatterns(candles, atrNow, e20) {
  const n = candles.length;
  const [c2, c1, c0] = [candles[n - 3], candles[n - 2], candles[n - 1]];
  const out = [];
  if (!c2) return out;
  const body = (c) => Math.abs(c.close - c.open);
  const range = (c) => c.high - c.low || 1e-9;
  const upperWick = (c) => c.high - Math.max(c.open, c.close);
  const lowerWick = (c) => Math.min(c.open, c.close) - c.low;
  const bull = (c) => c.close > c.open;
  const bear = (c) => c.close < c.open;
  const falling = c1.close < (e20 ?? c1.close) || c0.close < c2.close;
  const rising = c1.close > (e20 ?? c1.close) || c0.close > c2.close;

  if (bear(c1) && bull(c0) && c0.close >= c1.open && c0.open <= c1.close && body(c0) > body(c1)) {
    out.push({ name: 'Bullish engulfing', bias: 1, text: 'Bullish engulfing candle (today\'s up-move completely covered yesterday\'s drop): buyers overwhelmed the sellers.' });
  } else if (bull(c1) && bear(c0) && c0.close <= c1.open && c0.open >= c1.close && body(c0) > body(c1)) {
    out.push({ name: 'Bearish engulfing', bias: -1, text: 'Bearish engulfing candle (today\'s drop completely covered yesterday\'s rise): sellers overwhelmed the buyers.' });
  }
  if (range(c0) > atrNow * 0.5) {
    if (lowerWick(c0) >= body(c0) * 2 && upperWick(c0) <= range(c0) * 0.25 && falling) {
      out.push({ name: 'Hammer', bias: 1, text: 'Hammer candle (price fell during the day but buyers pushed it back up) after a decline: possible bottom.' });
    } else if (upperWick(c0) >= body(c0) * 2 && lowerWick(c0) <= range(c0) * 0.25 && rising) {
      out.push({ name: 'Shooting star', bias: -1, text: 'Shooting star candle (price rose during the day but sellers pushed it back down) after a rise: possible top.' });
    }
  }
  const mid2 = (c2.open + c2.close) / 2;
  if (bear(c2) && body(c2) > atrNow * 0.6 && body(c1) < body(c2) * 0.4 && bull(c0) && c0.close > mid2) {
    out.push({ name: 'Morning star', bias: 1, text: 'Morning star (a 3-day pattern: big drop, pause, then strong rise): a strong sign the price is turning up.' });
  } else if (bull(c2) && body(c2) > atrNow * 0.6 && body(c1) < body(c2) * 0.4 && bear(c0) && c0.close < mid2) {
    out.push({ name: 'Evening star', bias: -1, text: 'Evening star (a 3-day pattern: big rise, pause, then strong drop): a strong sign the price is turning down.' });
  }
  if (!out.length && body(c0) <= range(c0) * 0.1 && range(c0) > atrNow * 0.3) {
    out.push({ name: 'Doji', bias: 0, text: 'Doji candle (price closed almost where it opened): buyers and sellers are evenly matched. This indecision often comes before a change in direction.' });
  }
  return out;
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

export function analyze(candles, meta, {
  intervalSec, intraday, includeSeries = true, historical = false, canShort = true,
} = {}) {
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
    if (last(e20) > last(e50) && last(e50) > last(e200) && p > last(e20)) note('bull', 'Full bullish EMA stack (price is above its short, medium and long-term average prices): a healthy uptrend.');
    else if (last(e20) < last(e50) && last(e50) < last(e200) && p < last(e20)) note('bear', 'Full bearish EMA stack (price is below its short, medium and long-term average prices): sellers are in control.');
  }
  const gc = crossedWithin(e50, e200, 10);
  if (gc === 1) note('bull', 'Golden cross (the medium-term average price just moved above the long-term average): a classic long-term buy sign.');
  if (gc === -1) note('bear', 'Death cross (the medium-term average price just fell below the long-term average): a classic long-term sell sign.');
  if (vw) note(p > last(vw) ? 'bull' : 'bear', `Trading ${p > last(vw) ? 'above' : 'below'} session VWAP (today's average price, ${round(last(vw))}): ${p > last(vw) ? 'buyers' : 'sellers'} are in control today.`);

  // ---------- MOMENTUM (±25) ----------
  let mom = 0;
  const rNow = last(r);
  const rPrev = last(r, 4);
  if (rNow != null) {
    if (rNow >= 70) { mom += 3; note('warn', `RSI ${rNow.toFixed(0)} (buying-pressure meter) is overbought (price rose too fast and may dip): strong, but chasing here is risky. Wait for a pullback (a small dip).`); }
    else if (rNow >= 55) mom += 8;
    else if (rNow >= 45) mom += 0;
    else if (rNow > 30) mom -= 8;
    else { mom -= 3; note('warn', `RSI ${rNow.toFixed(0)} (selling-pressure meter) is oversold (price fell too fast and may bounce): wait for signs of a turn before buying.`); }
    if (rPrev != null) mom += rNow > rPrev ? 3 : -3;
  }
  const hNow = last(m.hist);
  const hPrev = last(m.hist, 2);
  if (hNow != null && hPrev != null) {
    mom += hNow > 0 ? 5 : -5;
    mom += hNow > hPrev ? 4 : -4;
    const mc = crossedWithin(m.line, m.signal, 3);
    if (mc === 1) { mom += 5; note('bull', 'Fresh MACD bullish crossover (the momentum lines just crossed upward): momentum is turning up.'); }
    if (mc === -1) { mom -= 5; note('bear', 'Fresh MACD bearish crossover (the momentum lines just crossed downward): momentum is fading.'); }
  }
  const kNow = last(st.k);
  const sc = crossedWithin(st.k, st.d, 2);
  if (sc === 1 && kNow < 30) { mom += 4; note('bull', 'Stochastic bullish cross from oversold (a momentum gauge turning up after the price fell too far).'); }
  if (sc === -1 && kNow > 70) { mom -= 4; note('bear', 'Stochastic bearish cross from overbought (a momentum gauge turning down after the price rose too far).'); }
  mom = clip(mom, -25, 25);

  // ---------- VOLUME (±15) ----------
  let vol = 0;
  const frac = historical ? 1 : elapsedFraction(candles, meta, intervalSec, intraday);
  const projVol = last(vols) / frac;
  const avgV = last(volAvg, 2) || last(volAvg);
  const rvol = avgV ? projVol / avgV : null;
  const upBar = p >= last(opens);
  if (rvol != null && avgV > 0) {
    if (rvol >= 1.5) {
      vol += upBar ? 8 : -8;
      note(upBar ? 'bull' : 'bear', `Volume (number of shares traded) is ${rvol.toFixed(1)}x the usual amount on a${upBar ? 'n up' : ' down'} day: big investors are likely ${upBar ? 'buying (accumulation)' : 'selling (distribution)'}.`);
    } else if (rvol >= 1) vol += upBar ? 3 : -3;
    else if (rvol < 0.6) note('info', `Light volume (only ${rvol.toFixed(1)}x the usual number of shares traded): the move lacks conviction (few people are behind it).`);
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
    note('bull', `Breakout (price pushed above its highest point of the last 20 candles, ${round(prior20High)})${rvol >= 1.5 ? ' on strong volume (lots of shares traded)' : ''}.`);
  }
  if (breakdown) {
    struct -= 12 + (rvol >= 1.5 ? 3 : 0);
    note('bear', `Breakdown (price fell below its lowest point of the last 20 candles, ${round(prior20Low)}).`);
  }
  const sup = levels.supports[0];
  const res = levels.resistances[0];
  const upTrend = last(e50) != null ? p > last(e50) : p > last(e20);
  if (sup && upTrend && (p - sup.price) / atrNow <= 1) {
    struct += 6;
    note('bull', `Pulling back (dipping) to support (a price floor where buyers stepped in before) near ${round(sup.price)} inside an uptrend: a classic buy-the-dip zone.`);
  }
  if (res && !upTrend && (res.price - p) / atrNow <= 1) {
    struct -= 6;
    note('bear', `Rallying (bouncing up) into resistance (a price ceiling where sellers stepped in before) near ${round(res.price)} inside a downtrend: a classic sell-the-bounce zone.`);
  }
  if (res && !breakout && (res.price - p) / atrNow <= 0.5) {
    struct -= 3;
    note('warn', `Overhead resistance (a price ceiling) at ${round(res.price)} is very close: price needs to break clearly above it.`);
  }
  if (last(bb.upper) != null) {
    if (p > last(bb.upper) && !breakout) { struct -= 3; note('warn', 'Price is outside the upper Bollinger Band (above its normal range): stretched, and may fall back toward the average.'); }
    if (p < last(bb.lower) && !breakdown) { struct += 3; note('info', 'Price is outside the lower Bollinger Band (below its normal range): stretched to the downside, and may bounce.'); }
    const widths = bb.width.slice(-120).filter((v) => v != null).sort((x, y) => x - y);
    if (widths.length > 40 && last(bb.width) <= widths[Math.floor(widths.length * 0.15)]) {
      note('info', 'Bollinger squeeze (the price has been unusually calm): a big move is likely soon. Follow the direction it breaks.');
    }
  }
  const patterns = candlePatterns(candles, atrNow, last(e20));
  for (const pt of patterns) {
    struct += pt.bias * 5;
    note(pt.bias > 0 ? 'bull' : pt.bias < 0 ? 'bear' : 'info', pt.text + (frac < 1 ? ' (candle still forming)' : ''));
  }
  struct = clip(struct, -20, 20);

  // 52-week context (daily/weekly only)
  if (!intraday && !historical && meta?.fiftyTwoWeekHigh) {
    const fromHigh = (p / meta.fiftyTwoWeekHigh - 1) * 100;
    if (fromHigh > -3) note('bull', `Within ${Math.abs(fromHigh).toFixed(1)}% of the 52-week high (its highest price in a year): strong stocks tend to keep making new highs.`);
    const fromLow = (p / meta.fiftyTwoWeekLow - 1) * 100;
    if (fromLow < 5) note('bear', `Only ${fromLow.toFixed(1)}% above the 52-week low (its lowest price in a year): weak relative strength (doing worse than most stocks).`);
  }

  const score = Math.round(clip(trend + mom + vol + struct, -100, 100));
  const sig = SIGNALS.find((s) => score >= s.min);

  // ---------- TRADE PLAN ----------
  const direction = score >= 0 ? 'long' : 'short';
  const actionable = Math.abs(score) >= 20;
  const dir = direction === 'long' ? 1 : -1;

  // Entry tactic: don't chase stretched moves, and don't buy right under a ceiling.
  const stretch = last(e20) != null ? ((p - last(e20)) * dir) / atrNow : 0;
  const ceiling = direction === 'long' ? res : sup;
  const tightCeiling = ceiling && Math.abs(ceiling.price - p) / atrNow < 0.5 && !(direction === 'long' ? breakout : breakdown);
  let entryType = 'market';
  let entry = p;
  if (stretch > 1.5 || (direction === 'long' ? rNow > 72 : rNow < 28)) {
    entryType = 'limit';
    entry = last(e20) + dir * atrNow * 0.25; // wait for a pullback toward the 20 EMA
    if ((p - entry) * dir < atrNow * 0.3) entry = p - dir * atrNow * 0.5; // at least half an ATR better than now
  } else if (tightCeiling) {
    entryType = 'stop';
    entry = ceiling.price + dir * atrNow * 0.1; // only enter once the level breaks
  }

  const protectLevel = direction === 'long'
    ? levels.supports.find((s) => s.price < entry - atrNow * 0.3)
    : levels.resistances.find((s) => s.price > entry + atrNow * 0.3);
  // Stop goes just beyond the nearest structure, unless that is too far away;
  // then a 2x ATR volatility stop is used instead.
  let risk = protectLevel ? Math.abs(entry - protectLevel.price) + atrNow * 0.25 : atrNow * 2;
  if (risk > atrNow * 2.5) risk = atrNow * 2;
  risk = Math.max(risk, atrNow);
  const stop = entry - dir * risk;
  const opposing = levels.resistances.concat(levels.supports)
    .map((z) => z.price)
    .filter((x) => (x - entry) * dir > 0)
    .sort((a, b) => (a - b) * dir);
  // Targets must pay at least 1R; nearer levels are hurdles to clear, not targets.
  const targets = opposing.filter((x) => Math.abs(x - entry) >= risk);
  const hurdle = opposing.find((x) => Math.abs(x - entry) < risk && Math.abs(x - entry) > atrNow * 0.1);
  let t1 = targets[0] ?? entry + dir * risk * 2;
  let t2 = targets[1] ?? entry + dir * risk * 3.5;
  // Far-away historical levels are unrealistic targets: cap by R-multiple and ATR.
  const cap1 = Math.min(risk * 3, atrNow * 4);
  const cap2 = Math.min(risk * 5, atrNow * 6);
  if (Math.abs(t1 - entry) > cap1) t1 = entry + dir * cap1;
  if (Math.abs(t2 - entry) < Math.abs(t1 - entry) + atrNow) t2 = t1 + dir * atrNow * 1.5;
  if (Math.abs(t2 - entry) > cap2) t2 = entry + dir * Math.max(cap2, Math.abs(t1 - entry) + atrNow * 0.5);
  if (actionable && hurdle != null && entryType !== 'stop') {
    notes.push({ type: 'warn', text: `${direction === 'long' ? 'Resistance' : 'Support'} at ${round(hurdle)} sits before Target 1 (the first profit goal): the price must get past that level first.` });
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
  // Untradeable setups (shorts where shorting isn't possible, R:R < 1) rank at zero.
  const tradeable = actionable && rr1 >= 1 && (direction === 'long' || canShort);
  const edge = tradeable ? (gain1 / entry) * 100 * (absScore / 100) * Math.min(rr1, 3) / 3 : 0;

  if (actionable && rr1 < 1.2) note('warn', `Reward/risk (possible gain vs. possible loss) to the first target is only ${rr1.toFixed(2)}:1: a pro would pass or wait for a better entry price.`);
  if (!actionable) note('info', 'Mixed signals: no edge (no clear advantage) right now. Stay patient and wait for confirmation.');

  const plan = {
    direction,
    actionable,
    tradeable,
    canShort,
    grade,
    entryType,
    price: round(p, 4),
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
    patterns: patterns.map((x) => x.name),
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

// ---------------------------------------------------------------------------
// Higher-timeframe confirmation: pros trade with the bigger tide, not against it.
export function applyHigherTimeframe(a, htfA, htfTf) {
  if (a.error) return a;
  if (!htfA || htfA.error) { a.htf = null; return a; }
  const strong = Math.abs(htfA.score) >= 20;
  const same = Math.sign(a.score) === Math.sign(htfA.score);
  const alignment = !a.plan.actionable ? 'n/a' : !strong ? 'neutral' : same ? 'aligned' : 'against';
  const label = { '1wk': 'weekly', '1d': 'daily', '1h': 'hourly', '15m': '15-minute' }[htfTf] || htfTf;
  if (alignment === 'aligned') {
    a.notes.unshift({ type: a.score > 0 ? 'bull' : 'bear', text: `The ${label} trend agrees (${htfA.signal}): the bigger, longer-term direction supports this trade.` });
  } else if (alignment === 'against') {
    a.notes.unshift({ type: 'warn', text: `The ${label} trend points the other way (${htfA.signal}): this is a counter-trend trade (going against the bigger direction). Buy fewer shares or wait.` });
    a.plan.grade = { A: 'B', B: 'C' }[a.plan.grade] || a.plan.grade;
    a.plan.edge = Number((a.plan.edge * 0.6).toFixed(3));
  }
  a.htf = { tf: htfTf, label, score: htfA.score, signal: htfA.signal, tone: htfA.tone, alignment };
  return a;
}

// ---------------------------------------------------------------------------
// Track record: replay the exact same rules bar by bar over past data.
// Entry per the plan's tactic, exit at the stop (checked first) or Target 1,
// or after `maxHold` bars. One trade at a time; results in R (multiples of risk).
export function backtest(candles, meta, opts, { lookback = 250, maxHold = 20, fillWindow = 5 } = {}) {
  const n = candles.length;
  const start = Math.max(60, n - lookback);
  const trades = [];
  let i = start;
  while (i < n - 2) {
    const a = analyze(candles.slice(0, i + 1), meta, { ...opts, includeSeries: false, historical: true });
    const p = a.plan;
    if (a.error || !p.tradeable) { i++; continue; }
    const dir = p.direction === 'long' ? 1 : -1;

    let fillIdx = -1;
    let fill;
    if (p.entryType === 'market') { fillIdx = i + 1; fill = candles[i + 1].open; }
    for (let j = i + 1; fillIdx < 0 && j <= Math.min(n - 1, i + fillWindow); j++) {
      const c = candles[j];
      if (p.entryType === 'limit' && (dir > 0 ? c.low <= p.entry : c.high >= p.entry)) {
        fillIdx = j; fill = dir > 0 ? Math.min(c.open, p.entry) : Math.max(c.open, p.entry);
      } else if (p.entryType === 'stop' && (dir > 0 ? c.high >= p.entry : c.low <= p.entry)) {
        fillIdx = j; fill = dir > 0 ? Math.max(c.open, p.entry) : Math.min(c.open, p.entry);
      }
    }
    if (fillIdx < 0) { i++; continue; } // order expired unfilled

    const risk = Math.abs(fill - p.stop) || 1e-9;
    let exitIdx = -1;
    let exit;
    let outcome;
    for (let j = fillIdx; j <= Math.min(n - 1, fillIdx + maxHold); j++) {
      const c = candles[j];
      if (dir > 0 ? c.low <= p.stop : c.high >= p.stop) {
        exitIdx = j; outcome = 'stop';
        exit = j > fillIdx ? (dir > 0 ? Math.min(c.open, p.stop) : Math.max(c.open, p.stop)) : p.stop;
        break;
      }
      if (dir > 0 ? c.high >= p.target1 : c.low <= p.target1) { exitIdx = j; exit = p.target1; outcome = 'target'; break; }
    }
    if (exitIdx < 0) {
      if (fillIdx + maxHold > n - 1) break; // trade would still be open today
      exitIdx = fillIdx + maxHold; exit = candles[exitIdx].close; outcome = 'time';
    }
    trades.push({
      time: candles[i].time, direction: p.direction, entryType: p.entryType,
      entry: round(fill, 4), exit: round(exit, 4), outcome,
      r: round(((exit - fill) * dir) / risk), pct: round(((exit - fill) * dir / fill) * 100),
      bars: exitIdx - fillIdx + 1,
    });
    i = exitIdx + 1;
  }

  const wins = trades.filter((t) => t.r > 0);
  const gross = (arr) => arr.reduce((s, t) => s + t.r, 0);
  const lossSum = Math.abs(gross(trades.filter((t) => t.r <= 0)));
  return {
    from: candles[start]?.time,
    bars: n - start,
    trades: trades.length,
    winRate: trades.length ? round((wins.length / trades.length) * 100, 0) : null,
    avgR: trades.length ? round(gross(trades) / trades.length) : null,
    totalR: round(gross(trades)),
    totalPct: round(trades.reduce((s, t) => s + t.pct, 0)),
    profitFactor: lossSum ? round(gross(wins) / lossSum) : (wins.length ? 99 : null),
    avgBars: trades.length ? Math.round(trades.reduce((s, t) => s + t.bars, 0) / trades.length) : null,
    recent: trades.slice(-6).reverse(),
  };
}

// ---------------------------------------------------------------------------
// The bottom line a broker would give a client: one action + how sure we are.
export function finalize(a, { track = null, canShort = true } = {}) {
  if (a.error) return a;
  const p = a.plan;
  let action;
  if (!p.actionable) action = 'WAIT';
  else if (p.direction === 'long') action = p.rr1 < 1 ? 'WAIT' : 'BUY';
  else action = !canShort ? 'AVOID' : p.rr1 < 1 ? 'WAIT' : 'SELL';

  let pts = 0;
  const abs = Math.abs(a.score);
  if (abs >= 50) pts += 2; else if (abs >= 35) pts += 1;
  if (p.rr1 >= 2) pts += 1;
  if (a.htf?.alignment === 'aligned') pts += 1;
  if (a.htf?.alignment === 'against') pts -= 1;
  if (track && track.trades >= 5) {
    if (track.avgR > 0.2 && track.winRate >= 50) pts += 1;
    if (track.avgR < 0) pts -= 1;
  }
  const confidence = action === 'WAIT' ? null : pts >= 4 ? 'High' : pts >= 2 ? 'Medium' : 'Low';

  const want = action === 'BUY' ? ['bull', 'warn'] : action === 'SELL' || action === 'AVOID' ? ['bear', 'warn'] : ['info', 'warn'];
  const reasons = want.flatMap((t) => a.notes.filter((x) => x.type === t)).slice(0, 3).map((x) => x.text);

  let why = '';
  if (action === 'WAIT') {
    why = !p.actionable ? 'Signals are mixed. There is no clear edge (advantage) either way right now.'
      : 'The setup points one way, but the reward (possible gain) is smaller than the risk (possible loss). Not worth it at this price.';
  }
  a.verdict = { action, confidence, points: pts, reasons, why };
  if (track) a.track = track;
  return a;
}
