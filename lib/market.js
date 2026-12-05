// Market data from Yahoo Finance's public chart/search endpoints.
// Covers US and most foreign exchanges via suffixes (e.g. 7203.T, VOD.L, RELIANCE.NS).

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36';
const HOSTS = ['https://query1.finance.yahoo.com', 'https://query2.finance.yahoo.com'];

export const TIMEFRAMES = {
  '1m': { interval: '1m', range: '1d', sec: 60, intraday: true },
  '5m': { interval: '5m', range: '5d', sec: 300, intraday: true },
  '15m': { interval: '15m', range: '1mo', sec: 900, intraday: true },
  '1h': { interval: '60m', range: '6mo', sec: 3600, intraday: true },
  '1d': { interval: '1d', range: '2y', sec: 86400, intraday: false },
  '1wk': { interval: '1wk', range: '10y', sec: 604800, intraday: false },
};

const cache = new Map();
async function cached(key, ttlMs, fn) {
  const hit = cache.get(key);
  if (hit && Date.now() - hit.t < ttlMs) return hit.v;
  if (hit?.p) return hit.p; // de-duplicate concurrent requests
  const p = fn().then(
    (v) => { cache.set(key, { t: Date.now(), v }); return v; },
    (e) => { cache.delete(key); throw e; },
  );
  cache.set(key, { ...(hit || { t: 0 }), p });
  return p;
}

async function yget(path) {
  let lastErr;
  for (const host of HOSTS) {
    try {
      const res = await fetch(host + path, { headers: { 'User-Agent': UA, Accept: 'application/json' } });
      if (res.status === 404) {
        const body = await res.json().catch(() => null);
        throw Object.assign(new Error(body?.chart?.error?.description || 'Symbol not found'), { status: 404 });
      }
      if (!res.ok) throw new Error(`Yahoo ${res.status}`);
      return await res.json();
    } catch (e) {
      lastErr = e;
      if (e.status === 404) throw e;
    }
  }
  throw lastErr;
}

export async function getChart(symbol, tf = '1d') {
  const t = TIMEFRAMES[tf];
  if (!t) throw Object.assign(new Error(`Unknown timeframe ${tf}`), { status: 400 });
  const ttl = t.intraday ? 8_000 : 20_000;
  return cached(`chart:${symbol}:${tf}`, ttl, async () => {
    const json = await yget(`/v8/finance/chart/${encodeURIComponent(symbol)}?interval=${t.interval}&range=${t.range}&includePrePost=false`);
    const r = json?.chart?.result?.[0];
    if (!r) throw Object.assign(new Error(json?.chart?.error?.description || 'No data'), { status: 404 });
    const q = r.indicators?.quote?.[0] || {};
    const ts = r.timestamp || [];
    const candles = [];
    for (let i = 0; i < ts.length; i++) {
      const o = q.open?.[i]; const h = q.high?.[i]; const l = q.low?.[i]; const c = q.close?.[i];
      if ([o, h, l, c].some((v) => v == null || !Number.isFinite(v))) continue;
      candles.push({ time: ts[i], open: o, high: h, low: l, close: c, volume: q.volume?.[i] || 0 });
    }
    // Yahoo sometimes repeats the live bar with the same timestamp; keep the latest.
    const dedup = [];
    for (const c of candles) {
      if (dedup.length && dedup[dedup.length - 1].time === c.time) dedup[dedup.length - 1] = c;
      else dedup.push(c);
    }
    // Make the live bar reflect the latest traded price.
    const m = r.meta || {};
    const lastBar = dedup[dedup.length - 1];
    if (lastBar && m.regularMarketPrice && m.regularMarketTime >= lastBar.time) {
      lastBar.close = m.regularMarketPrice;
      lastBar.high = Math.max(lastBar.high, m.regularMarketPrice);
      lastBar.low = Math.min(lastBar.low, m.regularMarketPrice);
    }
    return { meta: m, candles: dedup, tf, ...t };
  });
}

export function marketState(meta) {
  const now = Date.now() / 1000;
  const p = meta?.currentTradingPeriod;
  if (!p) return 'UNKNOWN';
  if (p.regular && now >= p.regular.start && now < p.regular.end) return 'OPEN';
  if (p.pre && now >= p.pre.start && now < p.pre.end) return 'PRE';
  if (p.post && now >= p.post.start && now < p.post.end) return 'POST';
  return 'CLOSED';
}

// Daily quote: price, day change vs prior session close.
export async function getQuote(symbol) {
  return cached(`quote:${symbol}`, 10_000, async () => {
    const json = await yget(`/v8/finance/chart/${encodeURIComponent(symbol)}?interval=1d&range=5d`);
    const r = json?.chart?.result?.[0];
    if (!r) throw Object.assign(new Error('No data'), { status: 404 });
    const m = r.meta || {};
    const closes = (r.indicators?.quote?.[0]?.close || []).filter((v) => v != null);
    const price = m.regularMarketPrice ?? closes[closes.length - 1];
    const prev = closes.length >= 2 ? closes[closes.length - 2] : m.chartPreviousClose;
    return {
      symbol: m.symbol || symbol,
      name: m.longName || m.shortName || symbol,
      exchange: m.fullExchangeName || m.exchangeName,
      currency: m.currency,
      type: m.instrumentType,
      price,
      prevClose: prev,
      change: price - prev,
      changePct: prev ? ((price - prev) / prev) * 100 : 0,
      dayHigh: m.regularMarketDayHigh,
      dayLow: m.regularMarketDayLow,
      volume: m.regularMarketVolume,
      high52: m.fiftyTwoWeekHigh,
      low52: m.fiftyTwoWeekLow,
      time: m.regularMarketTime,
      timezone: m.exchangeTimezoneName,
      state: marketState(m),
    };
  });
}

export async function search(q) {
  return cached(`search:${q.toLowerCase()}`, 300_000, async () => {
    const json = await yget(`/v1/finance/search?q=${encodeURIComponent(q)}&quotesCount=10&newsCount=0&listsCount=0`);
    return (json.quotes || [])
      .filter((x) => x.symbol && ['EQUITY', 'ETF', 'INDEX', 'CRYPTOCURRENCY', 'CURRENCY', 'FUTURE', 'MUTUALFUND'].includes(x.quoteType))
      .map((x) => ({
        symbol: x.symbol,
        name: x.longname || x.shortname || x.symbol,
        exchange: x.exchDisp || x.exchange,
        type: x.typeDisp || x.quoteType,
      }));
  });
}
