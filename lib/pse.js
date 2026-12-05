// Philippine Stock Exchange (PSE) data.
// Yahoo Finance does not carry PSE stocks, so we use:
//   - PSE Edge (edge.pse.com.ph): official daily OHLC history
//   - Phisix API (phisix-api*.appspot.com): delayed live prices for all PSE stocks
// Symbols use the ".PS" suffix in this app, e.g. JFC.PS, SM.PS, BDO.PS.

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36';
const EDGE = 'https://edge.pse.com.ph';
const PHISIX = ['https://phisix-api3.appspot.com', 'https://phisix-api4.appspot.com', 'https://phisix-api.appspot.com'];
const MANILA_OFFSET = 8 * 3600; // UTC+8, no DST

// PSEI.PS (the PSEi index) is the one ".PS" symbol Yahoo carries, so it stays on Yahoo.
export const isPse = (symbol) => /\.PS$/i.test(symbol) && !/^PSEI\.PS$/i.test(symbol);
const bare = (symbol) => symbol.replace(/\.PS$/i, '').toUpperCase();
const err = (msg, status) => Object.assign(new Error(msg), { status });

const cache = new Map();
async function cached(key, ttlMs, fn) {
  const hit = cache.get(key);
  if (hit && 'v' in hit && Date.now() - hit.t < ttlMs) return hit.v;
  if (hit?.p) return hit.p;
  const p = fn().then(
    (v) => { cache.set(key, { t: Date.now(), v }); return v; },
    (e) => { cache.delete(key); throw e; },
  );
  cache.set(key, { ...(hit || { t: 0 }), p });
  return p;
}

async function get(url, opts = {}) {
  const res = await fetch(url, { ...opts, headers: { 'User-Agent': UA, ...(opts.headers || {}) } });
  if (!res.ok) throw err(`PSE data source returned ${res.status}`, 502);
  return res;
}

const mdy = (d) => `${String(d.getUTCMonth() + 1).padStart(2, '0')}-${String(d.getUTCDate()).padStart(2, '0')}-${d.getUTCFullYear()}`;

// Manila calendar date of a unix time, as "YYYY-MM-DD".
const manilaDay = (sec) => new Date((sec + MANILA_OFFSET) * 1000).toISOString().slice(0, 10);
// Unix time of midnight Manila for a "YYYY-MM-DD" date.
const manilaMidnight = (ymd) => Date.parse(`${ymd}T00:00:00Z`) / 1000 - MANILA_OFFSET;

export async function searchPse(q) {
  return cached(`pse:search:${q.toLowerCase()}`, 3_600_000, async () => {
    const res = await get(`${EDGE}/autoComplete/searchCompanyNameSymbol.ax?term=${encodeURIComponent(q)}`);
    const list = await res.json();
    return (Array.isArray(list) ? list : []).map((x) => ({
      symbol: `${x.symbol}.PS`,
      name: x.cmpyNm,
      exchange: 'PSE',
      type: x.etfYn === '1' ? 'ETF' : 'Equity',
      cmpyId: x.cmpyId,
    }));
  });
}

// Resolve a ticker to PSE Edge's company id + security id (stable, cached for the process lifetime).
export async function resolve(symbol) {
  const sym = bare(symbol);
  return cached(`pse:id:${sym}`, Infinity, async () => {
    const matches = await searchPse(sym);
    const m = matches.find((x) => bare(x.symbol) === sym);
    if (!m) throw err(`${sym} is not listed on the PSE`, 404);
    const html = await (await get(`${EDGE}/companyPage/stockData.do?cmpy_id=${m.cmpyId}`)).text();
    const select = html.match(/<select[^>]*name="security_id"[\s\S]*?<\/select>/i)?.[0] || '';
    const opts = [...select.matchAll(/<option\s+value="(\d+)"[^>]*>\s*([^<]+?)\s*</gi)];
    const sec = opts.find((o) => o[2].toUpperCase() === sym) || opts[0];
    if (!sec) throw err(`No trading data for ${sym} on PSE Edge`, 404);
    return { cmpyId: m.cmpyId, securityId: sec[1], name: m.name };
  });
}

async function history(symbol, years) {
  const sym = bare(symbol);
  return cached(`pse:hist:${sym}:${years}`, 10 * 60_000, async () => {
    const id = await resolve(sym);
    const end = new Date();
    const start = new Date(Date.UTC(end.getUTCFullYear() - years, end.getUTCMonth(), end.getUTCDate()));
    const res = await get(`${EDGE}/common/DisclosureCht.ax`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Referer: `${EDGE}/companyPage/stockData.do?cmpy_id=${id.cmpyId}` },
      body: JSON.stringify({ cmpy_id: id.cmpyId, security_id: id.securityId, startDate: mdy(start), endDate: mdy(end) }),
    });
    const json = await res.json();
    const candles = (json.chartData || [])
      .map((r) => {
        const d = new Date(`${r.CHART_DATE.replace(/ \d\d:\d\d:\d\d$/, '')} UTC`);
        if (Number.isNaN(d.getTime())) return null;
        const close = Number(r.CLOSE);
        return {
          time: manilaMidnight(d.toISOString().slice(0, 10)),
          open: Number(r.OPEN) || close,
          high: Number(r.HIGH) || close,
          low: Number(r.LOW) || close,
          close,
          // PSE Edge reports traded value (PHP); convert to approximate share volume.
          volume: close ? Math.round(Number(r.VALUE || 0) / close) : 0,
        };
      })
      .filter((c) => c && Number.isFinite(c.close) && c.close > 0)
      .sort((a, b) => a.time - b.time);
    // PSE Edge sometimes repeats a trading day; keep one bar per date.
    const unique = candles.filter((c, i) => i === candles.length - 1 || candles[i + 1].time !== c.time);
    return { ...id, candles: unique };
  });
}

// One request returns every PSE stock, so a whole scan shares it.
async function liveBoard() {
  return cached('pse:live', 30_000, async () => {
    let lastErr;
    for (const host of PHISIX) {
      try {
        const json = await (await get(`${host}/stocks.json`)).json();
        const map = new Map();
        for (const s of json.stocks || []) map.set(s.symbol.toUpperCase(), s);
        return { asOf: json.as_of ? Date.parse(json.as_of) / 1000 : null, map };
      } catch (e) { lastErr = e; }
    }
    throw lastErr;
  });
}

// PSE regular session: 9:30 AM - 3:00 PM Manila time, Monday-Friday.
function tradingPeriod() {
  const now = Date.now() / 1000;
  const today = manilaDay(now);
  const dow = new Date(`${today}T00:00:00Z`).getUTCDay();
  const mid = manilaMidnight(today);
  const regular = dow >= 1 && dow <= 5
    ? { start: mid + 9.5 * 3600, end: mid + 15 * 3600 }
    : { start: mid - 1, end: mid - 1 }; // weekend: never open
  return { regular, pre: { start: mid + 9 * 3600, end: regular.start } };
}

function toWeekly(daily) {
  const out = [];
  for (const c of daily) {
    const d = new Date((c.time + MANILA_OFFSET) * 1000);
    const monday = c.time - ((d.getUTCDay() + 6) % 7) * 86400;
    const w = out[out.length - 1];
    if (w && w.time === monday) {
      w.high = Math.max(w.high, c.high); w.low = Math.min(w.low, c.low); w.close = c.close; w.volume += c.volume;
    } else {
      out.push({ ...c, time: monday });
    }
  }
  return out;
}

export async function getPseChart(symbol, tf) {
  if (tf !== '1d' && tf !== '1wk') {
    throw err('Philippine stocks have Daily and Weekly charts only (PSE does not publish free intraday data).', 400);
  }
  const sym = bare(symbol);
  const [hist, board] = await Promise.all([history(sym, tf === '1wk' ? 5 : 2), liveBoard().catch(() => null)]);
  const candles = hist.candles.map((c) => ({ ...c }));
  if (!candles.length) throw err(`No price history for ${sym}`, 404);
  const live = board?.map.get(sym);
  const period = tradingPeriod();
  const now = Date.now() / 1000;

  // Merge the live price into today's bar (PSE Edge only has completed sessions).
  let price = candles[candles.length - 1].close;
  if (live?.price?.amount) {
    price = live.price.amount;
    const today = manilaDay(now);
    const lastBar = candles[candles.length - 1];
    const sessionStarted = now >= period.regular.start && period.regular.end > period.regular.start;
    if (manilaDay(lastBar.time) !== today && sessionStarted && board.asOf && manilaDay(board.asOf) === today) {
      candles.push({
        time: manilaMidnight(today), open: lastBar.close, high: Math.max(lastBar.close, price),
        low: Math.min(lastBar.close, price), close: price, volume: live.volume || 0,
      });
    } else if (manilaDay(lastBar.time) === today) {
      lastBar.close = price; lastBar.high = Math.max(lastBar.high, price); lastBar.low = Math.min(lastBar.low, price);
    }
  }

  const year = candles.slice(-252);
  const meta = {
    symbol: `${sym}.PS`,
    longName: hist.name,
    currency: 'PHP',
    exchangeName: 'PSE',
    fullExchangeName: 'Philippine Stock Exchange',
    instrumentType: 'EQUITY',
    exchangeTimezoneName: 'Asia/Manila',
    gmtoffset: MANILA_OFFSET,
    regularMarketPrice: price,
    regularMarketTime: board?.asOf || candles[candles.length - 1].time,
    fiftyTwoWeekHigh: Math.max(...year.map((c) => c.high)),
    fiftyTwoWeekLow: Math.min(...year.map((c) => c.low)),
    currentTradingPeriod: period,
    livePctChange: live?.percentChange,
    liveVolume: live?.volume,
  };
  return { meta, candles: tf === '1wk' ? toWeekly(candles) : candles };
}
