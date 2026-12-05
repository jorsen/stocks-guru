// Technical indicators. Every function returns an array aligned to the input
// (same length), with null where there is not yet enough data.

const first = (arr) => arr.findIndex((v) => v != null);

export function sma(values, period) {
  const out = new Array(values.length).fill(null);
  let sum = 0;
  let count = 0;
  for (let i = 0; i < values.length; i++) {
    const v = values[i];
    if (v == null) continue;
    sum += v;
    count++;
    if (count > period) sum -= values[i - period];
    if (count >= period) out[i] = sum / period;
  }
  return out;
}

export function ema(values, period) {
  const out = new Array(values.length).fill(null);
  const start = first(values);
  if (start < 0 || values.length - start < period) return out;
  let seed = 0;
  for (let i = start; i < start + period; i++) seed += values[i];
  let prev = seed / period;
  out[start + period - 1] = prev;
  const k = 2 / (period + 1);
  for (let i = start + period; i < values.length; i++) {
    prev = values[i] * k + prev * (1 - k);
    out[i] = prev;
  }
  return out;
}

// Wilder's smoothing (used by RSI and ATR).
function wilder(values, period) {
  const out = new Array(values.length).fill(null);
  const start = first(values);
  if (start < 0 || values.length - start < period) return out;
  let seed = 0;
  for (let i = start; i < start + period; i++) seed += values[i];
  let prev = seed / period;
  out[start + period - 1] = prev;
  for (let i = start + period; i < values.length; i++) {
    prev = (prev * (period - 1) + values[i]) / period;
    out[i] = prev;
  }
  return out;
}

export function rsi(closes, period = 14) {
  const gains = closes.map((c, i) => (i === 0 ? null : Math.max(c - closes[i - 1], 0)));
  const losses = closes.map((c, i) => (i === 0 ? null : Math.max(closes[i - 1] - c, 0)));
  const ag = wilder(gains, period);
  const al = wilder(losses, period);
  return closes.map((_, i) => {
    if (ag[i] == null || al[i] == null) return null;
    if (al[i] === 0) return 100;
    return 100 - 100 / (1 + ag[i] / al[i]);
  });
}

export function macd(closes, fast = 12, slow = 26, signalPeriod = 9) {
  const ef = ema(closes, fast);
  const es = ema(closes, slow);
  const line = closes.map((_, i) => (ef[i] != null && es[i] != null ? ef[i] - es[i] : null));
  const signal = ema(line, signalPeriod);
  const hist = line.map((v, i) => (v != null && signal[i] != null ? v - signal[i] : null));
  return { line, signal, hist };
}

export function bollinger(closes, period = 20, mult = 2) {
  const mid = sma(closes, period);
  const upper = [];
  const lower = [];
  const width = [];
  for (let i = 0; i < closes.length; i++) {
    if (mid[i] == null) {
      upper.push(null); lower.push(null); width.push(null);
      continue;
    }
    let sq = 0;
    for (let j = i - period + 1; j <= i; j++) sq += (closes[j] - mid[i]) ** 2;
    const sd = Math.sqrt(sq / period);
    upper.push(mid[i] + mult * sd);
    lower.push(mid[i] - mult * sd);
    width.push(mid[i] ? (2 * mult * sd) / mid[i] : null);
  }
  return { mid, upper, lower, width };
}

export function atr(highs, lows, closes, period = 14) {
  const tr = highs.map((h, i) => {
    if (i === 0) return h - lows[i];
    const pc = closes[i - 1];
    return Math.max(h - lows[i], Math.abs(h - pc), Math.abs(lows[i] - pc));
  });
  return wilder(tr, period);
}

export function stochastic(highs, lows, closes, kPeriod = 14, dPeriod = 3) {
  const k = closes.map((c, i) => {
    if (i < kPeriod - 1) return null;
    let hh = -Infinity;
    let ll = Infinity;
    for (let j = i - kPeriod + 1; j <= i; j++) {
      hh = Math.max(hh, highs[j]);
      ll = Math.min(ll, lows[j]);
    }
    return hh === ll ? 50 : ((c - ll) / (hh - ll)) * 100;
  });
  return { k, d: sma(k, dPeriod) };
}

export function obv(closes, volumes) {
  let acc = 0;
  return closes.map((c, i) => {
    if (i > 0) {
      if (c > closes[i - 1]) acc += volumes[i] || 0;
      else if (c < closes[i - 1]) acc -= volumes[i] || 0;
    }
    return acc;
  });
}

// Session VWAP: resets whenever the trading day (in exchange time) changes.
export function vwap(candles, gmtOffsetSec = 0) {
  let pv = 0;
  let vol = 0;
  let day = null;
  return candles.map((c) => {
    const d = Math.floor((c.time + gmtOffsetSec) / 86400);
    if (d !== day) { day = d; pv = 0; vol = 0; }
    const typical = (c.high + c.low + c.close) / 3;
    pv += typical * (c.volume || 0);
    vol += c.volume || 0;
    return vol > 0 ? pv / vol : typical;
  });
}

// Linear-regression slope of the last n points, as % of the last value per bar.
export function slopePct(values, n) {
  const pts = [];
  for (let i = values.length - n; i < values.length; i++) {
    if (i >= 0 && values[i] != null) pts.push([pts.length, values[i]]);
  }
  if (pts.length < 3) return 0;
  const mx = pts.reduce((s, p) => s + p[0], 0) / pts.length;
  const my = pts.reduce((s, p) => s + p[1], 0) / pts.length;
  let num = 0;
  let den = 0;
  for (const [x, y] of pts) { num += (x - mx) * (y - my); den += (x - mx) ** 2; }
  const last = pts[pts.length - 1][1];
  return den && last ? ((num / den) / Math.abs(last)) * 100 : 0;
}

// Swing highs/lows: a bar whose high (low) is the extreme within +/- `w` bars.
export function swingPoints(highs, lows, w = 5) {
  const hi = [];
  const lo = [];
  for (let i = w; i < highs.length - w; i++) {
    let isHi = true;
    let isLo = true;
    for (let j = i - w; j <= i + w; j++) {
      if (j === i) continue;
      if (highs[j] > highs[i]) isHi = false;
      if (lows[j] < lows[i]) isLo = false;
    }
    if (isHi) hi.push({ index: i, price: highs[i] });
    if (isLo) lo.push({ index: i, price: lows[i] });
  }
  return { highs: hi, lows: lo };
}
