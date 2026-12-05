import http from 'node:http';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { getChart, getQuote, search, marketState, TIMEFRAMES } from './lib/market.js';
import { analyze } from './lib/analysis.js';
import { PRESETS } from './lib/presets.js';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT) || 3000;
const SYMBOL_RE = /^[A-Za-z0-9.^=\-]{1,20}$/;

const STATIC = {
  '/': ['public/index.html', 'text/html; charset=utf-8'],
  '/app.js': ['public/app.js', 'text/javascript; charset=utf-8'],
  '/styles.css': ['public/styles.css', 'text/css; charset=utf-8'],
  '/vendor/lightweight-charts.js': ['node_modules/lightweight-charts/dist/lightweight-charts.standalone.production.js', 'text/javascript; charset=utf-8'],
};

function send(res, status, body, type = 'application/json; charset=utf-8') {
  res.writeHead(status, { 'Content-Type': type, 'Cache-Control': 'no-store' });
  res.end(typeof body === 'string' || Buffer.isBuffer(body) ? body : JSON.stringify(body));
}

function symbolParam(url) {
  const s = (url.searchParams.get('symbol') || '').trim().toUpperCase();
  if (!SYMBOL_RE.test(s)) throw Object.assign(new Error('Invalid symbol'), { status: 400 });
  return s;
}

// Run async tasks with limited concurrency so we don't hammer the data source.
async function mapLimit(items, limit, fn) {
  const out = new Array(items.length);
  let i = 0;
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (i < items.length) {
      const idx = i++;
      try { out[idx] = await fn(items[idx]); } catch (e) { out[idx] = { symbol: items[idx], error: e.message }; }
    }
  });
  await Promise.all(workers);
  return out;
}

const routes = {
  '/api/presets': async () => PRESETS,

  '/api/quote': async (url) => getQuote(symbolParam(url)),

  '/api/search': async (url) => {
    const q = (url.searchParams.get('q') || '').trim().slice(0, 50);
    return q ? search(q) : [];
  },

  '/api/chart': async (url) => {
    const symbol = symbolParam(url);
    const tf = url.searchParams.get('tf') || '1d';
    const [chart, quote] = await Promise.all([getChart(symbol, tf), getQuote(symbol).catch(() => null)]);
    const analysis = analyze(chart.candles, chart.meta, { intervalSec: chart.sec, intraday: chart.intraday });
    return {
      symbol,
      tf,
      quote,
      state: marketState(chart.meta),
      gmtoffset: chart.meta.gmtoffset || 0,
      candles: chart.candles,
      analysis,
    };
  },

  // Rank a list of symbols by trade setup quality on the chosen timeframe.
  '/api/scan': async (url) => {
    const tf = url.searchParams.get('tf') || '1d';
    if (!TIMEFRAMES[tf]) throw Object.assign(new Error('Unknown timeframe'), { status: 400 });
    const symbols = (url.searchParams.get('symbols') || '')
      .split(',').map((s) => s.trim().toUpperCase()).filter((s) => SYMBOL_RE.test(s)).slice(0, 40);
    return mapLimit(symbols, 5, async (symbol) => {
      const [chart, quote] = await Promise.all([getChart(symbol, tf), getQuote(symbol)]);
      const a = analyze(chart.candles, chart.meta, { intervalSec: chart.sec, intraday: chart.intraday, includeSeries: false });
      if (a.error) return { symbol, name: quote.name, quote, error: a.error };
      return {
        symbol,
        name: quote.name,
        quote,
        score: a.score,
        signal: a.signal,
        tone: a.tone,
        plan: a.plan,
        rsi: a.snapshot.rsi,
        rvol: a.snapshot.rvol,
        spark: chart.candles.slice(-40).map((c) => c.close),
      };
    });
  },
};

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
  try {
    if (routes[url.pathname]) return send(res, 200, await routes[url.pathname](url));
    const file = STATIC[url.pathname];
    if (file) return send(res, 200, await readFile(path.join(ROOT, file[0])), file[1]);
    send(res, 404, { error: 'Not found' });
  } catch (e) {
    const status = e.status || 502;
    if (status >= 500) console.error(url.pathname + url.search, e.message);
    send(res, status, { error: e.message });
  }
});

server.listen(PORT, () => {
  console.log(`\n  Stocks Guru running at http://localhost:${PORT}\n`);
});
