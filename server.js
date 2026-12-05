import http from 'node:http';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { getChart, getQuote, search, marketState, TIMEFRAMES } from './lib/market.js';
import { analyze, applyHigherTimeframe, backtest, finalize } from './lib/analysis.js';
import { PRESETS } from './lib/presets.js';
import * as predictions from './lib/predictions.js';
import { ipoCenter } from './lib/ipo.js';
import { rugRisk, applyRisk } from './lib/risk.js';
import * as agent from './lib/agent.js';
import * as learning from './lib/learning.js';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT) || 3000;
const SYMBOL_RE = /^[A-Za-z0-9.^=\-]{1,20}$/;

const STATIC = {
  '/': ['public/index.html', 'text/html; charset=utf-8'],
  '/app.js': ['public/app.js', 'text/javascript; charset=utf-8'],
  '/predictions': ['public/predictions.html', 'text/html; charset=utf-8'],
  '/predictions.js': ['public/predictions.js', 'text/javascript; charset=utf-8'],
  '/ipos': ['public/ipos.html', 'text/html; charset=utf-8'],
  '/ipos.js': ['public/ipos.js', 'text/javascript; charset=utf-8'],
  '/agent': ['public/agent.html', 'text/html; charset=utf-8'],
  '/agent.js': ['public/agent.js', 'text/javascript; charset=utf-8'],
  '/vul': ['public/vul.html', 'text/html; charset=utf-8'],
  '/vul.js': ['public/vul.js', 'text/javascript; charset=utf-8'],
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

// The timeframe one step up, used to confirm the trend.
const HIGHER_TF = { '1m': '15m', '5m': '1h', '15m': '1h', '1h': '1d', '1d': '1wk', '1wk': null };
// Short selling is not generally available to retail traders on the PSE.
const canShort = (symbol) => !/\.PS$/i.test(symbol);

// Full analysis for one symbol: signal + higher-timeframe check (+ optional track record).
async function fullAnalysis(symbol, tf, { withSeries, withTrack }) {
  const htfTf = HIGHER_TF[tf];
  const bench = learning.benchmarkFor(symbol);
  const [chart, htf, daily, benchCandles] = await Promise.all([
    getChart(symbol, tf),
    htfTf ? getChart(symbol, htfTf).catch(() => null) : null,
    tf === '1d' ? null : getChart(symbol, '1d').catch(() => null),
    bench ? getChart(bench.symbol, '1d').then((x) => x.candles).catch(() => null) : null,
  ]);
  const opts = { intervalSec: chart.sec, intraday: chart.intraday, canShort: canShort(symbol) };
  const a = analyze(chart.candles, chart.meta, { ...opts, includeSeries: withSeries });
  if (a.error) return { chart, analysis: a };
  if (htf) {
    const h = analyze(htf.candles, htf.meta, { intervalSec: htf.sec, intraday: htf.intraday, includeSeries: false, canShort: opts.canShort });
    applyHigherTimeframe(a, h, htfTf);
  }
  const track = withTrack ? trackRecord(symbol, tf, chart, opts) : null;
  finalize(a, { track, canShort: opts.canShort });
  // Rug-pull footprints show best on the daily chart, whatever timeframe is on screen.
  const d = tf === '1d' ? chart : daily;
  applyRisk(a, d ? rugRisk(d.candles, { symbol, currency: d.meta.currency }) : null);
  // The agent's lessons: if calls like this one kept failing before, say so and lower confidence.
  const ctx = { rsi: a.snapshot.rsi, marketTrend: learning.trendAt(benchCandles), rugLevel: a.risk?.level || null, ...agent.cachedContext(symbol) };
  await applyLessons(a, ctx, symbol);
  return { chart, analysis: a, ctx };
}

async function applyLessons(a, ctx, symbol) {
  const v = a.verdict;
  if (!v || !['BUY', 'SELL', 'AVOID'].includes(v.action)) return;
  const f = { action: v.action, confidence: v.confidence, score: a.score, entryType: a.plan.entryType, riskPct: a.plan.riskPct, ...ctx, pse: /\.PS$/i.test(symbol) };
  const matched = await learning.matchLessons('tech', f);
  if (!matched.length) return;
  const worst = matched.filter((l) => l.type === 'mistake').sort((x, y) => x.rate - y.rate)[0];
  if (worst && worst.rate <= 35 && worst.n >= 10 && v.confidence && v.confidence !== 'Low') {
    v.confidence = v.confidence === 'High' ? 'Medium' : 'Low';
    v.lessonAdjusted = true;
  }
  a.lessons = matched.slice(0, 2).map((l) => ({ type: l.type, text: l.text, fix: l.fix, n: l.n, live: l.live, replay: l.replay }));
}

// Backtests are costly, so cache them; they only change when new bars complete.
const trackCache = new Map();
function trackRecord(symbol, tf, chart, opts) {
  const key = `${symbol}:${tf}`;
  const ttl = chart.intraday ? 2 * 60_000 : 15 * 60_000;
  const hit = trackCache.get(key);
  if (hit && Date.now() - hit.t < ttl) return hit.v;
  const v = backtest(chart.candles, chart.meta, opts);
  trackCache.set(key, { t: Date.now(), v });
  return v;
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
    const [{ chart, analysis, ctx }, quote] = await Promise.all([
      fullAnalysis(symbol, tf, { withSeries: true, withTrack: true }),
      getQuote(symbol).catch(() => null),
    ]);
    predictions.record({ symbol, tf, quote, analysis, lastBarTime: chart.candles.at(-1)?.time, ctx }).catch(() => {});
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
      const [{ chart, analysis: a, ctx }, quote] = await Promise.all([
        fullAnalysis(symbol, tf, { withSeries: false, withTrack: false }),
        getQuote(symbol),
      ]);
      if (a.error) return { symbol, name: quote.name, quote, error: a.error };
      predictions.record({ symbol, tf, quote, analysis: a, lastBarTime: chart.candles.at(-1)?.time, ctx }).catch(() => {});
      return {
        symbol,
        name: quote.name,
        quote,
        score: a.score,
        signal: a.signal,
        tone: a.tone,
        plan: a.plan,
        verdict: a.verdict,
        htf: a.htf,
        risk: a.risk,
        rsi: a.snapshot.rsi,
        rvol: a.snapshot.rvol,
        spark: chart.candles.slice(-40).map((c) => c.close),
      };
    });
  },

  // Rug-pull watch: a light daily-chart check for a list of symbols (watchlist, alerts, scanner).
  '/api/risk': async (url) => {
    const symbols = (url.searchParams.get('symbols') || '')
      .split(',').map((s) => s.trim().toUpperCase()).filter((s) => SYMBOL_RE.test(s)).slice(0, 60);
    return mapLimit(symbols, 5, async (symbol) => {
      const chart = await getChart(symbol, '1d');
      const last = chart.candles.at(-1);
      const prev = chart.candles.at(-2);
      return {
        symbol,
        name: chart.meta.longName || chart.meta.shortName || symbol,
        price: last?.close ?? null,
        changePct: last && prev ? (last.close / prev.close - 1) * 100 : null,
        risk: rugRisk(chart.candles, { symbol, currency: chart.meta.currency }),
      };
    });
  },
};

// Prediction log: list (re-checked against fresh prices first) and clear.
let lastResolve = 0;
async function resolvePredictions() {
  lastResolve = Date.now();
  await predictions.resolveAll(getChart);
}
routes['/api/predictions'] = async () => {
  if (Date.now() - lastResolve > 30_000) await resolvePredictions();
  return { predictions: await predictions.all(), checkedAt: lastResolve };
};
setInterval(() => resolvePredictions().catch(() => {}), 3 * 60_000);

// IPO center. New listings may have too few daily candles, so fall back to the hourly chart.
async function analyzeNewListing(symbol) {
  for (const tf of ['1d', '1h']) {
    try {
      const { analysis } = await fullAnalysis(symbol, tf, { withSeries: false, withTrack: false });
      if (!analysis.error) return { tf, score: analysis.score, signal: analysis.signal, verdict: analysis.verdict, plan: analysis.plan };
    } catch { /* try the next timeframe */ }
  }
  return { error: 'too new' };
}
routes['/api/ipos'] = async () => ipoCenter({ analyzeSymbol: analyzeNewListing });

// ---------------------------------------------------------------------------
// Fundamentals agent
// ---------------------------------------------------------------------------
const agentDeps = {
  getChart,
  getQuote,
  technical: (symbol) => fullAnalysis(symbol, '1d', { withSeries: false, withTrack: false }).then((r) => r.analysis),
};
routes['/api/agent'] = async (url) => agent.analyzeStock(symbolParam(url), agentDeps, { fresh: url.searchParams.get('fresh') === '1' });
routes['/api/agent/status'] = async () => agent.llmStatus();
routes['/api/agent/memory'] = async () => ({ ...(await learning.snapshot(await predictions.all())), llm: agent.llmStatus() });
// Radar: what's coming and fresh big news across a list of stocks (watchlist).
routes['/api/agent/radar'] = async (url) => {
  const symbols = (url.searchParams.get('symbols') || '')
    .split(',').map((s) => s.trim().toUpperCase()).filter((s) => SYMBOL_RE.test(s) && !/[=^]/.test(s)).slice(0, 25);
  return mapLimit(symbols, 3, async (symbol) => {
    const r = await agent.analyzeStock(symbol, agentDeps);
    const fresh = (n) => n.date && Date.now() - n.date < 48 * 3600_000 && n.impact !== 'low';
    return {
      symbol, name: r.name, stance: r.stance, confidence: r.confidence, score: r.score, price: r.price,
      coming: r.coming.filter((e) => e.inDays != null && e.inDays <= 21),
      news: r.news.filter((n) => fresh(n) && n.tone !== 'neutral').slice(0, 4),
    };
  });
};

// VUL planner: market mood for the markets PRULink-type funds invest in. No personal data is sent here.
function marketRead(candles, label) {
  const c = candles.map((x) => x.close);
  const at = (back) => (c.length > back ? c[c.length - 1 - back] : null);
  const last = c.at(-1);
  const year = c.slice(-252);
  const high = Math.max(...year);
  const chg = (back) => (at(back) ? ((last - at(back)) / at(back)) * 100 : null);
  return { label, last, chg1m: chg(21), chg3m: chg(63), chg1y: chg(252), fromHigh: ((last - high) / high) * 100, trend: learning.trendAt(candles) };
}
routes['/api/vul/market'] = async () => {
  const [ph, us, fx] = await Promise.all([
    getChart('PSEI.PS', '1d'),
    getChart('^GSPC', '1d'),
    getChart('USDPHP=X', '1d').catch(() => null),
  ]);
  // Global stocks as a peso investor sees them: S&P 500 converted with USD/PHP, day by day.
  let global = us.candles;
  if (fx) {
    const rate = new Map(fx.candles.map((x) => [new Date(x.time * 1000).toISOString().slice(0, 10), x.close]));
    let lastRate = fx.candles[0]?.close;
    global = us.candles.map((x) => {
      lastRate = rate.get(new Date(x.time * 1000).toISOString().slice(0, 10)) ?? lastRate;
      return { ...x, close: x.close * lastRate };
    });
  }
  return { ph: marketRead(ph.candles, 'PSEi'), global: marketRead(global, fx ? 'Global stocks (S&P 500 in pesos)' : 'Global stocks (S&P 500)'), asOf: Date.now() };
};

// Learning loop: grade outlooks, review mistakes, rebuild lessons.
async function learn() {
  const preds = await predictions.all();
  await learning.gradeAgentCalls(getChart);
  await learning.reviewMistakes({ predictions: preds, getChart, getNews: (sym, name) => agent.newsFor(sym, name) });
  await learning.rebuildLessons(preds);
}
async function replay() {
  const symbols = [...new Set([...PRESETS.find((p) => p.id === 'ph').symbols, ...PRESETS.find((p) => p.id === 'us').symbols])];
  const t = Date.now();
  const r = await learning.runReplay(symbols, getChart);
  console.log(`  Agent replayed ${r.calls} past calls on ${r.symbols} stocks in ${Math.round((Date.now() - t) / 1000)}s`);
  await learn();
}
setTimeout(() => replay().catch((e) => console.error('replay:', e.message)), 15_000);
setInterval(() => replay().catch(() => {}), 12 * 3600_000);
setInterval(() => learn().catch(() => {}), 30 * 60_000);

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
  try {
    if (url.pathname === '/api/predictions/clear') {
      if (req.method !== 'POST') return send(res, 405, { error: 'Use POST' });
      await predictions.clear();
      return send(res, 200, { ok: true });
    }
    if (url.pathname === '/api/agent/deep') {
      if (req.method !== 'POST') return send(res, 405, { error: 'Use POST' });
      return send(res, 200, await agent.deepResearch(symbolParam(url), agentDeps, { force: url.searchParams.get('force') === '1' }));
    }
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
