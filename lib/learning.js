// The agent's memory: it grades its own calls, works out WHY the wrong ones went wrong,
// and turns repeated mistakes into lessons it applies to the next calls.
//
// Three kinds of evidence, each tagged with where it came from:
//   live    - real calls logged by the app (data/predictions.json, data/agent-calls.json)
//   replay  - the chart engine re-run over the past year, day by day, graded with the same rules
// Lessons only form when a pattern repeats often enough to be more than bad luck.
import { readFile, writeFile, rename, mkdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { analyze, finalize } from './analysis.js';
import { evaluate } from './predictions.js';
import { rugRisk, applyRisk } from './risk.js';
import { ema } from './indicators.js';

const DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'data');
const CALLS_FILE = path.join(DIR, 'agent-calls.json');
const MEMORY_FILE = path.join(DIR, 'agent-memory.json');
const AGENT_HORIZON = 20; // trading days an agent outlook is judged over (~1 month)

// ---------------------------------------------------------------------------
// Storage
// ---------------------------------------------------------------------------
async function readJson(file, fallback) {
  try { return JSON.parse(await readFile(file, 'utf8')); } catch { return fallback; }
}
async function writeJson(file, data) {
  await mkdir(DIR, { recursive: true });
  const tmp = `${file}.tmp`;
  await writeFile(tmp, JSON.stringify(data, null, 1));
  await rename(tmp, file);
}
let calls = null;
let memory = null;
const loadCalls = async () => (calls ??= await readJson(CALLS_FILE, []));
const loadMemory = async () => (memory ??= await readJson(MEMORY_FILE, { lessons: [], reviews: [], replay: null, updatedAt: 0 }));
const saveCalls = () => writeJson(CALLS_FILE, calls).catch((e) => console.error('agent calls:', e.message));
const saveMemory = () => writeJson(MEMORY_FILE, memory).catch((e) => console.error('agent memory:', e.message));

// ---------------------------------------------------------------------------
// Market context
// ---------------------------------------------------------------------------
export function benchmarkFor(symbol) {
  if (/\.PS$/i.test(symbol)) return { symbol: 'PSEI.PS', name: 'PSEi' };
  if (/-USD$/i.test(symbol)) return { symbol: 'BTC-USD', name: 'Bitcoin' };
  if (/[=^]/.test(symbol)) return null;
  const map = { T: ['^N225', 'Nikkei 225'], L: ['^FTSE', 'FTSE 100'], DE: ['^GDAXI', 'DAX'], HK: ['^HSI', 'Hang Seng'], NS: ['^NSEI', 'Nifty 50'], BO: ['^NSEI', 'Nifty 50'], TO: ['^GSPTSE', 'TSX'], AX: ['^AXJO', 'ASX 200'] };
  const suf = symbol.match(/\.([A-Z]+)$/)?.[1];
  const [s, name] = map[suf] || ['^GSPC', 'S&P 500'];
  return { symbol: s, name };
}

// Trend of the market index at a moment: up / down / sideways (price vs. its 50-day average and that average's slope).
export function trendAt(candles, time) {
  if (!candles?.length) return null;
  let i = candles.length - 1;
  if (time != null) { while (i > 0 && candles[i].time > time) i--; }
  if (i < 60) return null;
  const closes = candles.slice(0, i + 1).map((c) => c.close);
  const e = ema(closes, 50);
  const now = e.at(-1); const before = e.at(-11);
  if (now == null || before == null) return null;
  const c = closes.at(-1);
  if (c > now && now > before) return 'up';
  if (c < now && now < before) return 'down';
  return 'sideways';
}
// % change of an index between two times.
export function moveBetween(candles, from, to) {
  if (!candles?.length) return null;
  const at = (t) => { let i = candles.length - 1; while (i > 0 && candles[i].time > t) i--; return candles[i].close; };
  const a = at(from); const b = at(to ?? candles.at(-1).time);
  return a ? ((b - a) / a) * 100 : null;
}

// ---------------------------------------------------------------------------
// Patterns the agent checks its record against
// ---------------------------------------------------------------------------
const buyish = (f) => f.action === 'BUY';
const bullish = (f) => /bullish/i.test(f.stance || '') && !/bearish/i.test(f.stance || '');
const bearish = (f) => /bearish/i.test(f.stance || '');
const PATTERNS = [
  // Chart (technical) calls
  { id: 'buy_mkt_down', kind: 'tech', when: 'buying while the overall market was falling', test: (f) => buyish(f) && f.marketTrend === 'down', fix: 'I now lower the confidence of BUY calls when the market index is in a downtrend.' },
  { id: 'buy_mkt_up', kind: 'tech', when: 'buying while the overall market was rising', test: (f) => buyish(f) && f.marketTrend === 'up' },
  { id: 'low_conf', kind: 'tech', when: 'making low-confidence calls', test: (f) => f.confidence === 'Low', fix: 'Treat Low-confidence calls as "watch only", or use half the usual size.' },
  { id: 'high_conf', kind: 'tech', when: 'making high-confidence calls', test: (f) => f.confidence === 'High' },
  { id: 'breakout_buy', kind: 'tech', when: 'buying breakouts (buy-stop orders above a ceiling)', test: (f) => buyish(f) && f.entryType === 'stop', fix: 'Breakouts here often fail: I now wait for a close above the ceiling before trusting them.' },
  { id: 'dip_buy', kind: 'tech', when: 'buying dips with limit orders', test: (f) => buyish(f) && f.entryType === 'limit' },
  { id: 'market_buy', kind: 'tech', when: 'buying right away at market price', test: (f) => buyish(f) && f.entryType === 'market' },
  { id: 'tight_stop', kind: 'tech', when: 'using a stop-loss closer than 2% to the price', test: (f) => f.riskPct != null && f.riskPct < 2 && f.action !== 'AVOID', fix: 'Very tight stops get hit by normal daily noise; I give these trades more room or skip them.' },
  { id: 'wide_stop', kind: 'tech', when: 'using a stop-loss more than 7% away', test: (f) => f.riskPct != null && f.riskPct > 7 && f.action !== 'AVOID' },
  { id: 'hot_rsi_buy', kind: 'tech', when: 'buying when RSI (the overheated meter) was above 68', test: (f) => buyish(f) && f.rsi > 68, fix: 'I now prefer to wait for a pullback when RSI is above 68.' },
  { id: 'weak_signal', kind: 'tech', when: 'acting on weak signals (score under 35)', test: (f) => f.score != null && Math.abs(f.score) < 35 && f.action !== 'AVOID', fix: 'Weak signals need extra confirmation; I lower their confidence.' },
  { id: 'strong_signal', kind: 'tech', when: 'acting on strong signals (score 50+)', test: (f) => f.score != null && Math.abs(f.score) >= 50 },
  { id: 'avoid', kind: 'tech', when: 'giving AVOID (stay-away) warnings', test: (f) => f.action === 'AVOID' },
  { id: 'avoid_mkt_up', kind: 'tech', when: 'giving AVOID warnings while the market was rising', test: (f) => f.action === 'AVOID' && f.marketTrend === 'up', fix: 'In a rising market, weak stocks often get pulled up too; my AVOID calls are less reliable then.' },
  { id: 'sell_short', kind: 'tech', when: 'calling SELL (short) trades', test: (f) => f.action === 'SELL' },
  { id: 'rug_flag', kind: 'tech', when: 'trading stocks with rug-pull warning signs', test: (f) => f.rugLevel === 'elevated' || f.rugLevel === 'high' },
  { id: 'buy_bad_news', kind: 'tech', when: 'buying while the news was negative', test: (f) => buyish(f) && f.newsTone === 'bad', fix: 'Bad news tends to win over a good-looking chart; I now flag these buys.' },
  { id: 'buy_weak_fund', kind: 'tech', when: 'buying stocks with weak fundamentals (business numbers)', test: (f) => buyish(f) && f.fundLabel && /weak|poor/i.test(f.fundLabel) },
  // Fundamental outlook calls (this agent's own)
  { id: 'bull_expensive', kind: 'agent', when: 'being bullish on expensive stocks (P/E above 30)', test: (f) => bullish(f) && f.pe > 30, fix: 'Expensive stocks fall hard on small disappointments; I now cap my confidence on them.' },
  { id: 'bull_against_trend', kind: 'agent', when: 'being bullish while the price trend was down', test: (f) => bullish(f) && f.techScore <= -20, fix: 'Good businesses can keep falling for months; I now wait for the chart to stop falling.' },
  { id: 'bull_mkt_down', kind: 'agent', when: 'being bullish while the overall market was falling', test: (f) => bullish(f) && f.marketTrend === 'down' },
  { id: 'bull_bad_news', kind: 'agent', when: 'being bullish despite negative news', test: (f) => bullish(f) && f.newsScore <= -20 },
  { id: 'bull_earnings_soon', kind: 'agent', when: 'being bullish right before an earnings report', test: (f) => bullish(f) && f.earningsSoon },
  { id: 'bear_cheap', kind: 'agent', when: 'being bearish on cheap stocks (P/E under 12)', test: (f) => bearish(f) && f.pe > 0 && f.pe < 12 },
  { id: 'bull_upside', kind: 'agent', when: 'agreeing with analysts who saw 20%+ upside', test: (f) => bullish(f) && f.analystUpside >= 20 },
  { id: 'agent_low_conf', kind: 'agent', when: 'giving low-confidence outlooks', test: (f) => f.confidence === 'Low' },
];
const SCOPES = [
  { id: 'all', label: '', test: () => true },
  { id: 'pse', label: ' on Philippine stocks', test: (f) => f.pse },
  { id: 'foreign', label: ' on foreign stocks', test: (f) => !f.pse },
];

// ---------------------------------------------------------------------------
// Outcomes of every call, in one shape: { kind, source, features, hit, resultPct, ... }
// ---------------------------------------------------------------------------
const TECH_HIT = (p) => p.status === 'won' || p.status === 'correct' || (p.status === 'closed' && p.resultPct > 0);
const TECH_DONE = (p) => ['won', 'lost', 'closed', 'correct', 'wrong'].includes(p.status);

function techFeatures(p) {
  const c = p.ctx || {};
  return {
    action: p.action, confidence: p.confidence, score: p.score, entryType: p.entryType, riskPct: p.riskPct,
    rsi: c.rsi, marketTrend: c.marketTrend, rugLevel: c.rugLevel, newsTone: c.newsTone, fundLabel: c.fundLabel,
    pse: /\.PS$/i.test(p.symbol),
  };
}

function outcomes({ predictions, agentCalls, replay }) {
  const out = [];
  for (const p of predictions) if (TECH_DONE(p)) out.push({ kind: 'tech', source: 'live', f: techFeatures(p), hit: TECH_HIT(p) });
  for (const r of replay || []) out.push({ kind: 'tech', source: 'replay', f: r.f, hit: r.hit });
  for (const a of agentCalls) if (a.status === 'right' || a.status === 'wrong') out.push({ kind: 'agent', source: 'live', f: a.features, hit: a.status === 'right' });
  return out;
}

// Turn the record into lessons: patterns clearly worse (mistakes) or better (strengths) than normal.
function mineLessons(rows) {
  const lessons = [];
  for (const kind of ['tech', 'agent']) {
    const all = rows.filter((r) => r.kind === kind);
    for (const scope of SCOPES) {
      const inScope = all.filter((r) => scope.test(r.f));
      const live = inScope.filter((r) => r.source === 'live');
      const weight = (arr) => arr.reduce((s, r) => s + (r.source === 'live' ? 2 : 1), 0);
      if (weight(inScope) < 12) continue;
      const base = inScope.filter((r) => r.hit).length / inScope.length;
      for (const p of PATTERNS.filter((x) => x.kind === kind)) {
        const sub = inScope.filter((r) => p.test(r.f));
        if (weight(sub) < 10 || sub.length < 5) continue;
        const hits = sub.filter((r) => r.hit).length;
        const rate = hits / sub.length;
        const liveSub = sub.filter((r) => r.source === 'live');
        const gap = rate - base;
        const type = gap <= -0.12 && rate < 0.45 ? 'mistake' : gap >= 0.12 && rate >= 0.55 ? 'strength' : null;
        if (!type) continue;
        const who = kind === 'agent' ? 'my outlook' : 'the chart signals';
        lessons.push({
          id: `${p.id}:${scope.id}`, pattern: p.id, scope: scope.id, kind, type,
          when: p.when + scope.label,
          text: type === 'mistake'
            ? `When ${p.when}${scope.label}, ${who} were right only ${hits} of ${sub.length} times (${Math.round(rate * 100)}%, vs ${Math.round(base * 100)}% normally).`
            : `When ${p.when}${scope.label}, ${who} were right ${hits} of ${sub.length} times (${Math.round(rate * 100)}%, vs ${Math.round(base * 100)}% normally).`,
          fix: type === 'mistake' ? (p.fix || 'I now treat these calls with extra caution.') : 'This works well: I keep doing it.',
          n: sub.length, hits, rate: Math.round(rate * 100), base: Math.round(base * 100),
          live: liveSub.length, liveHits: liveSub.filter((r) => r.hit).length, replay: sub.length - liveSub.length,
          strength: Math.abs(gap) * Math.sqrt(weight(sub)),
          liveTotal: live.length,
        });
      }
    }
  }
  // Keep the clearest lessons; drop a market-specific copy when the general one says the same thing.
  lessons.sort((a, b) => b.strength - a.strength);
  const kept = [];
  for (const l of lessons) {
    const general = kept.find((k) => k.pattern === l.pattern && k.type === l.type && (k.scope === 'all' || l.scope === 'all'));
    if (general && Math.abs(general.rate - l.rate) < 10) continue;
    kept.push(l);
  }
  const pick = (kind, type, max) => kept.filter((l) => l.kind === kind && l.type === type).slice(0, max);
  return [...pick('tech', 'mistake', 8), ...pick('tech', 'strength', 4), ...pick('agent', 'mistake', 6), ...pick('agent', 'strength', 3)];
}

// Lessons that match a call about to be made.
export async function matchLessons(kind, f) {
  const mem = await loadMemory();
  return mem.lessons.filter((l) => {
    if (l.kind !== kind) return false;
    const p = PATTERNS.find((x) => x.id === l.pattern);
    const s = SCOPES.find((x) => x.id === l.scope);
    return p && s && s.test(f) && p.test(f);
  });
}

// ---------------------------------------------------------------------------
// Replay: re-run the chart engine over the past year so there is something to learn from
// before enough live calls have finished. Graded with exactly the live rules.
// ---------------------------------------------------------------------------
export async function runReplay(symbols, getChart) {
  const rows = [];
  const benchCache = new Map();
  for (const symbol of symbols) {
    try {
      const chart = await getChart(symbol, '1d');
      const b = benchmarkFor(symbol);
      if (b && !benchCache.has(b.symbol)) benchCache.set(b.symbol, await getChart(b.symbol, '1d').then((x) => x.candles).catch(() => null));
      const bench = b ? benchCache.get(b.symbol) : null;
      const c = chart.candles;
      const canShort = !/\.PS$/i.test(symbol);
      for (let i = Math.max(80, c.length - 260); i < c.length - 22; i += 3) {
        const slice = c.slice(0, i + 1);
        const a = analyze(slice, chart.meta, { intervalSec: 86400, intraday: false, includeSeries: false, historical: true, canShort });
        if (a.error) continue;
        finalize(a, { canShort });
        applyRisk(a, rugRisk(slice, { symbol, currency: chart.meta.currency }));
        const v = a.verdict;
        if (!['BUY', 'SELL', 'AVOID'].includes(v.action)) continue;
        const pl = a.plan;
        const p = {
          action: v.action, confidence: v.confidence, score: a.score, entryType: pl.entryType, price: pl.price,
          entry: pl.entry, stop: pl.stop, target1: pl.target1, riskPct: pl.riskPct, barTime: c[i].time, symbol,
        };
        const res = evaluate(p, c);
        if (!TECH_DONE(res)) continue;
        rows.push({
          symbol, time: c[i].time, hit: TECH_HIT(res),
          f: { ...techFeatures({ ...p, ctx: { rsi: a.snapshot.rsi, marketTrend: trendAt(bench, c[i].time), rugLevel: a.risk?.level } }) },
        });
        i += 4; // don't count the same setup several days in a row
      }
    } catch { /* skip symbols without data */ }
  }
  const mem = await loadMemory();
  const hits = rows.filter((r) => r.hit).length;
  mem.replay = { at: Date.now(), symbols: symbols.length, calls: rows.length, hitRate: rows.length ? Math.round((hits / rows.length) * 100) : null, rows };
  saveMemory();
  return mem.replay;
}

// ---------------------------------------------------------------------------
// The agent's own outlook calls
// ---------------------------------------------------------------------------
export async function recordAgentCall(r) {
  await loadCalls();
  // One open outlook per stock and engine: the first call stands until it is graded.
  if (calls.some((c) => c.symbol === r.symbol && c.engine === r.engine && c.status === 'open')) return null;
  const call = {
    id: `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
    symbol: r.symbol, name: r.name, stance: r.stance, confidence: r.confidence, score: r.score,
    engine: r.engine, price: r.price, createdAt: Date.now(), barTime: r.barTime,
    reasons: r.reasons.slice(0, 4), features: r.features, status: 'open',
  };
  calls.push(call);
  saveCalls();
  return call;
}

// Judge each outlook after ~1 month: bullish is right if the price rose, bearish if it fell,
// neutral if it stayed within ±5%.
export async function gradeAgentCalls(getChart) {
  await loadCalls();
  let changed = false;
  for (const call of calls.filter((x) => x.status === 'open')) {
    try {
      const { candles } = await getChart(call.symbol, '1d');
      const after = candles.filter((c) => c.time > call.barTime);
      const last = candles.at(-1).close;
      call.lastPrice = last;
      call.livePct = ((last - call.price) / call.price) * 100;
      if (after.length >= AGENT_HORIZON) {
        const end = after[AGENT_HORIZON - 1];
        const ret = ((end.close - call.price) / call.price) * 100;
        const right = /bearish/i.test(call.stance) ? ret < -0.5 : /bullish/i.test(call.stance) ? ret > 0.5 : Math.abs(ret) <= 5;
        Object.assign(call, { status: right ? 'right' : 'wrong', resultPct: ret, exitTime: end.time, exitPrice: end.close });
      }
      changed = true;
    } catch { /* retry later */ }
  }
  if (changed) saveCalls();
}

// ---------------------------------------------------------------------------
// Post-mortems: why did a call go wrong?
// ---------------------------------------------------------------------------
const fmtPct = (v) => `${v > 0 ? '+' : ''}${v.toFixed(1)}%`;

function diagnose(call, { candles, bench, benchName, news }) {
  const causes = [];
  const tech = call.kind === 'tech';
  const from = call.barTime; const to = call.exitTime ?? candles.at(-1)?.time;
  const longish = tech ? call.action === 'BUY' : /bullish/i.test(call.stance);
  const shortish = tech ? call.action === 'SELL' || call.action === 'AVOID' : /bearish/i.test(call.stance);
  const stockMove = call.resultPct != null ? (call.action === 'AVOID' || call.action === 'SELL' ? -call.resultPct : call.resultPct) : null;
  const benchMove = moveBetween(bench, from, to);
  const f = call.features || techFeatures(call);

  if (benchMove != null && Math.abs(benchMove) >= 2.5 && ((longish && benchMove < 0) || (shortish && benchMove > 0))) {
    causes.push({ id: 'market', weight: 3, text: `The whole market (${benchName}) moved ${fmtPct(benchMove)} in the same period: most stocks went the same way, so this was largely a market-wide move.`, lesson: 'Check the market index trend before a call, not just the stock.' });
  }
  const shock = (news || []).filter((n) => n.date && n.date > call.createdAt && n.date <= (to * 1000 || Date.now()) + 86400_000
    && n.impact !== 'low' && ((longish && n.tone === 'bad') || (shortish && n.tone === 'good')));
  if (shock.length) {
    causes.push({ id: 'news', weight: 3, text: `${longish ? 'Bad' : 'Good'} news came out after the call: "${shock[0].title}" (${shock[0].source}).`, lesson: 'News can override any chart; events like this are why the stop-loss matters.', url: shock[0].url });
  }
  if (tech && call.status === 'lost' && call.exitTime) {
    const after = candles.filter((c) => c.time > call.exitTime).slice(0, 20);
    const reached = call.action === 'BUY' ? after.some((c) => c.high >= call.target1) : after.some((c) => c.low <= call.target1);
    if (reached) causes.push({ id: 'tight_stop', weight: 2, text: `The idea was right but the stop-loss was too tight: price dipped to ${call.stop}, then went on to reach the target (${call.target1}) anyway.`, lesson: 'Give trades more room (a wider stop with a smaller position) on volatile stocks.' });
  }
  if (longish && f.marketTrend === 'down') causes.push({ id: 'trend', weight: 2, text: 'I was bullish while the overall market was in a downtrend.', lesson: 'Swimming against the market current lowers the odds.' });
  if (tech && call.action === 'BUY' && f.rsi > 68) causes.push({ id: 'hot', weight: 1, text: `It was already overheated when I said BUY (RSI ${Math.round(f.rsi)}).`, lesson: 'Wait for a pullback when RSI is above 68.' });
  if (!tech && /bullish/i.test(call.stance) && f.pe > 30) causes.push({ id: 'expensive', weight: 1, text: `I was bullish on an expensive stock (P/E ${f.pe}).`, lesson: 'Expensive stocks punish small disappointments.' });
  if (!tech && /bullish/i.test(call.stance) && f.techScore <= -20) causes.push({ id: 'against_chart', weight: 2, text: 'I was bullish on the business while the price trend was still down.', lesson: 'Wait for the chart to confirm before acting on good fundamentals.' });
  if (call.confidence === 'Low') causes.push({ id: 'low_conf', weight: 1, text: 'It was a low-confidence call to begin with.', lesson: 'Low-confidence calls deserve a smaller position or none.' });
  if (!causes.length) causes.push({ id: 'noise', weight: 0, text: `The price simply went the other way (${stockMove != null ? fmtPct(stockMove) : 'against the call'}) without a clear outside reason. Not every loss is a mistake: that is what the stop-loss is for.`, lesson: 'Keep position sizes small enough that a normal loss doesn\'t hurt.' });
  causes.sort((a, b) => b.weight - a.weight);
  return causes;
}

// Review every finished wrong call that hasn't been reviewed yet.
export async function reviewMistakes({ predictions, getChart, getNews }) {
  const mem = await loadMemory();
  await loadCalls();
  const done = new Set(mem.reviews.map((r) => r.id));
  const wrongTech = predictions.filter((p) => (p.status === 'lost' || p.status === 'wrong' || (p.status === 'closed' && p.resultPct <= 0)) && !done.has(p.id));
  const wrongAgent = calls.filter((c) => c.status === 'wrong' && !done.has(c.id));
  const todo = [...wrongTech.map((p) => ({ ...p, kind: 'tech' })), ...wrongAgent.map((c) => ({ ...c, kind: 'agent' }))].slice(0, 25);
  for (const call of todo) {
    try {
      const b = benchmarkFor(call.symbol);
      const [chart, bench, news] = await Promise.all([
        getChart(call.symbol, '1d'),
        b ? getChart(b.symbol, '1d').then((x) => x.candles).catch(() => null) : null,
        getNews(call.symbol, call.name).then((x) => x.items).catch(() => []),
      ]);
      const causes = diagnose(call, { candles: chart.candles, bench, benchName: b?.name || 'market', news });
      mem.reviews.unshift({
        id: call.id, kind: call.kind, symbol: call.symbol, name: call.name,
        call: call.kind === 'tech' ? `${call.action}${call.confidence ? ` (${call.confidence.toLowerCase()} confidence)` : ''} on the ${call.tf === '1h' ? 'hourly' : call.tf === '1wk' ? 'weekly' : 'daily'} chart` : `${call.stance} outlook (${call.confidence?.toLowerCase()} confidence)`,
        status: call.status, resultPct: call.resultPct ?? null, createdAt: call.createdAt, reviewedAt: Date.now(),
        causes, lesson: causes[0].lesson,
      });
    } catch { /* try again next round */ }
  }
  mem.reviews = mem.reviews.slice(0, 200);
  if (todo.length) saveMemory();
  return todo.length;
}

// Rebuild lessons from everything known so far.
export async function rebuildLessons(predictions) {
  const mem = await loadMemory();
  await loadCalls();
  const rows = outcomes({ predictions, agentCalls: calls, replay: mem.replay?.rows });
  const prev = new Map(mem.lessons.map((l) => [l.id, l]));
  mem.lessons = mineLessons(rows).map((l) => ({ ...l, since: prev.get(l.id)?.since || Date.now() }));
  mem.updatedAt = Date.now();
  saveMemory();
  return mem.lessons;
}

// Scorecards for the agent page.
export async function snapshot(predictions) {
  const mem = await loadMemory();
  await loadCalls();
  const score = (arr, hit, done) => {
    const fin = arr.filter(done); const h = fin.filter(hit).length;
    return { total: arr.length, finished: fin.length, hits: h, rate: fin.length ? Math.round((h / fin.length) * 100) : null };
  };
  return {
    lessons: mem.lessons,
    reviews: mem.reviews.slice(0, 40),
    replay: mem.replay ? { at: mem.replay.at, symbols: mem.replay.symbols, calls: mem.replay.calls, hitRate: mem.replay.hitRate } : null,
    updatedAt: mem.updatedAt,
    agent: { ...score(calls, (c) => c.status === 'right', (c) => c.status !== 'open'), open: calls.filter((c) => c.status === 'open').length },
    tech: score(predictions, TECH_HIT, TECH_DONE),
    calls: [...calls].sort((a, b) => b.createdAt - a.createdAt).slice(0, 60),
  };
}

export async function callsFor(symbol) {
  await loadCalls();
  return calls.filter((c) => c.symbol === symbol).sort((a, b) => b.createdAt - a.createdAt);
}
export async function reviewsFor(symbol) {
  const mem = await loadMemory();
  return mem.reviews.filter((r) => r.symbol === symbol).slice(0, 5);
}
