// The Fundamentals Agent: reads the business (fundamentals), the news and the chart, checks its
// own past mistakes, and prepares the user for what's coming, good and bad.
//
// Two engines:
//   rules  - always available, free, instant. Built from the numbers, headlines and lessons.
//   claude - optional "deep research": Claude (claude-opus-5-5) searches the web for the latest
//            news itself, reasons over all the data plus the agent's past mistakes, and writes the
//            report. Needs Anthropic credentials (`ant auth login` or ANTHROPIC_API_KEY).
import { existsSync } from 'node:fs';
import { readFile, writeFile, rename, mkdir } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import Anthropic from '@anthropic-ai/sdk';
import { getFundamentals, scoreFundamentals } from './fundamentals.js';
import { getNews, newsMood } from './news.js';
import { isPse } from './pse.js';
import * as learning from './learning.js';

const MODEL = 'claude-opus-5-5';
const DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'data');
const DEEP_FILE = path.join(DIR, 'agent-deep.json');
const RULES_TTL = 30 * 60_000;
const DEEP_TTL = 6 * 3600_000;
const round = (v, d = 1) => (v == null || !Number.isFinite(v) ? null : Math.round(v * 10 ** d) / 10 ** d);
const today = () => new Date().toISOString().slice(0, 10);
const daysUntil = (ymd) => Math.round((Date.parse(`${ymd}T00:00:00Z`) - Date.parse(`${today()}T00:00:00Z`)) / 86400_000);

// ---------------------------------------------------------------------------
// Data gathering
// ---------------------------------------------------------------------------
export async function newsFor(symbol, name) {
  const f = await getFundamentals(symbol).catch(() => null);
  return getNews(symbol, { name: f?.name || name || symbol, disclosures: f?.disclosures || [] });
}

const STANCES = ['Bearish', 'Slightly bearish', 'Neutral', 'Slightly bullish', 'Bullish'];
const stanceOf = (s) => (s >= 30 ? 'Bullish' : s >= 12 ? 'Slightly bullish' : s > -12 ? 'Neutral' : s > -30 ? 'Slightly bearish' : 'Bearish');
const lowerConf = (c) => (c === 'High' ? 'Medium' : 'Low');

// ---------------------------------------------------------------------------
// Rules engine
// ---------------------------------------------------------------------------
const rulesCache = new Map();

/**
 * @param {string} symbol
 * @param {{ getChart: Function, getQuote: Function, technical: Function }} deps
 *   technical(symbol) -> the trading desk's daily analysis (score, verdict, levels, risk)
 */
export async function analyzeStock(symbol, deps, { fresh = false } = {}) {
  const hit = rulesCache.get(symbol);
  if (!fresh && hit && Date.now() - hit.t < RULES_TTL) return { ...hit.v, deep: await deepFor(symbol) };

  const b = learning.benchmarkFor(symbol);
  const [chart, quote, tech, fund, bench] = await Promise.all([
    deps.getChart(symbol, '1d'),
    deps.getQuote(symbol).catch(() => null),
    deps.technical(symbol).catch(() => null),
    getFundamentals(symbol).catch((e) => ({ error: e.message })),
    b ? deps.getChart(b.symbol, '1d').then((x) => x.candles).catch(() => null) : null,
  ]);
  const f = fund?.error ? null : fund;
  const name = f?.name || quote?.name || symbol;
  const news = await getNews(symbol, { name, disclosures: f?.disclosures || [] }).catch(() => ({ items: [] }));
  const mood = newsMood(news.items);
  const fs = f ? scoreFundamentals(f) : null;
  const c = chart.candles;
  const price = quote?.price ?? c.at(-1).close;
  const ret = (bars) => (c.length > bars ? ((c.at(-1).close - c.at(-1 - bars).close) / c.at(-1 - bars).close) * 100 : null);
  const marketTrend = learning.trendAt(bench);
  const benchRet = bench && bench.length > 63 ? ((bench.at(-1).close - bench.at(-64).close) / bench.at(-64).close) * 100 : null;
  const techScore = tech?.score ?? 0;

  // Upcoming events (what's coming)
  const coming = [];
  for (const e of f?.events || []) {
    const d = daysUntil(e.date);
    if (d < 0 || d > 150) continue;
    coming.push({ ...e, inDays: d, ...eventPlaybook(e, f, tech) });
  }
  for (const n of news.items.filter((x) => x.future && x.kind === 'news' && x.date > Date.now() - 14 * 86400_000).slice(0, 4)) {
    coming.push({ date: null, type: 'news', title: n.title, detail: `${n.source} · ${new Date(n.date).toISOString().slice(0, 10)}`, url: n.url, expected: n.tone === 'neutral' ? 'uncertain' : n.tone, ifGood: '', ifBad: '' });
  }
  coming.sort((x, y) => (x.inDays ?? 999) - (y.inDays ?? 999));
  const earningsSoon = coming.some((e) => e.type === 'earnings' && e.inDays != null && e.inDays <= 14);

  // Composite outlook
  const parts = fs
    ? [['Fundamentals (the business)', fs.score, 0.5], ['News', mood.score, 0.3], ['Chart (price trend)', techScore, 0.2]]
    : [['News', mood.score, 0.6], ['Chart (price trend)', techScore, 0.4]];
  let score = parts.reduce((s, [, v, w]) => s + v * w, 0);
  const adjustments = [];
  if (tech?.risk?.level === 'high') { score -= 25; adjustments.push('Rug-pull / crash warning on the chart: −25'); } else if (tech?.risk?.level === 'elevated') { score -= 10; adjustments.push('Crash warning signs on the chart: −10'); }
  // Serious recent news (filing delays, fraud, probes, guidance cuts) outweighs good numbers:
  // the numbers may be about to change.
  const redFlags = news.items.filter((n) => n.tone === 'bad' && n.date > Date.now() - 14 * 86400_000
    && (n.impact === 'high' || n.tags?.some((t) => ['distress', 'guidance'].includes(t))));
  const flagTopics = new Set(redFlags.map((n) => n.tags?.[0] || n.title.slice(0, 20)));
  if (redFlags.length) {
    const hitPts = Math.min(30, 12 * flagTopics.size + (redFlags.some((n) => n.impact === 'high') ? 8 : 0));
    score -= hitPts;
    adjustments.push(`Serious recent news (${redFlags[0].title.slice(0, 70)}${redFlags[0].title.length > 70 ? '…' : ''}): −${hitPts}`);
  }
  if (marketTrend === 'down') { score -= 5; adjustments.push(`${b?.name || 'Market'} is in a downtrend: −5`); }
  if (marketTrend === 'up') { score += 3; adjustments.push(`${b?.name || 'Market'} is in an uptrend: +3`); }

  const signs = parts.map(([, v]) => Math.sign(Math.round(v / 10)));
  const agree = signs.every((s) => s >= 0) || signs.every((s) => s <= 0);
  let confidence = Math.abs(score) >= 35 && agree ? 'High' : Math.abs(score) >= 15 || agree ? 'Medium' : 'Low';
  if (!fs) confidence = lowerConf(confidence);
  if (redFlags.length && confidence === 'High') confidence = 'Medium';
  if (marketTrend === 'down' && score > 0 && confidence === 'High') { confidence = 'Medium'; adjustments.push('Bullish against a falling market: confidence capped at Medium.'); }
  if (earningsSoon && confidence === 'High') { confidence = 'Medium'; adjustments.push('Earnings report within 2 weeks: results can swing the price either way, so confidence is capped at Medium.'); }

  // Learn from past mistakes: apply matching lessons before making the call.
  const features = {
    stance: stanceOf(score), confidence, pe: f?.pe ?? null, techScore, marketTrend, newsScore: mood.score,
    earningsSoon, analystUpside: f?.analyst?.upsidePct ?? null, fundScore: fs?.score ?? null, pse: isPse(symbol),
  };
  const lessons = await learning.matchLessons('agent', features);
  const applied = [];
  for (const l of lessons.filter((x) => x.type === 'mistake')) {
    score *= 0.7;
    confidence = lowerConf(confidence);
    applied.push({ text: l.text, fix: l.fix, n: l.n, live: l.live });
  }
  for (const l of lessons.filter((x) => x.type === 'strength')) applied.push({ text: l.text, fix: l.fix, n: l.n, live: l.live, good: true });
  score = Math.round(Math.max(-100, Math.min(100, score)));
  const stance = stanceOf(score);
  features.stance = stance; features.confidence = confidence;

  // Good and bad signs, in plain words
  const good = []; const bad = [];
  for (const ch of fs?.checks || []) {
    if (ch.tone === 'good') good.push({ title: ch.title, text: ch.text, from: 'fundamentals' });
    else if (ch.tone === 'bad' || ch.tone === 'warn') bad.push({ title: ch.title, text: ch.text, from: 'fundamentals' });
  }
  for (const n of mood.good.slice(0, 3)) good.push({ title: n.title, text: `${n.source}, ${new Date(n.date).toISOString().slice(0, 10)}`, url: n.url, from: 'news' });
  for (const n of mood.bad.slice(0, 4)) bad.push({ title: n.title, text: `${n.source}, ${new Date(n.date).toISOString().slice(0, 10)}`, url: n.url, from: 'news' });
  if (tech) {
    if (techScore >= 20) good.push({ title: `Chart trend is up (${tech.signal})`, text: 'Buyers are in control on the daily chart.', from: 'chart' });
    else if (techScore <= -20) bad.push({ title: `Chart trend is down (${tech.signal})`, text: 'Sellers are in control on the daily chart: good businesses can keep falling for a while.', from: 'chart' });
    if (tech.risk?.level === 'high' || tech.risk?.level === 'elevated') bad.unshift({ title: tech.risk.headline, text: tech.risk.flags.map((x) => x.title).join(' · '), from: 'chart' });
  }
  if (marketTrend === 'down') bad.push({ title: `${b.name} (the overall market) is falling`, text: `Most stocks struggle when the whole market is in a downtrend${benchRet != null ? ` (${round(benchRet)}% over 3 months)` : ''}.`, from: 'market' });
  else if (marketTrend === 'up') good.push({ title: `${b.name} (the overall market) is rising`, text: 'A rising market lifts most stocks.', from: 'market' });

  // Scenarios: be ready for both
  const sup = tech?.levels?.supports?.[0]?.price; const res = tech?.levels?.resistances?.[0]?.price;
  const scenarios = {
    good: `${good.length ? `If the good signs play out (${good.slice(0, 2).map((x) => x.title.toLowerCase()).join('; ')})` : 'If buyers step in'}${res ? `, a break above ${round(res, 2)} (the nearest ceiling) would confirm it` : ''}. Plan: hold or add in small steps, and raise your stop-loss as it climbs.`,
    bad: `${bad.length ? `If the risks hit (${bad.slice(0, 2).map((x) => x.title.toLowerCase()).join('; ')})` : 'If sellers take over'}${sup ? `, a close below ${round(sup, 2)} (the nearest floor) is the signal to get out` : ''}. Plan: sell or cut the position. Don't "average down" (buy more of a falling stock) hoping it comes back.`,
  };

  const reasons = [
    fs ? `Fundamentals ${fs.label.toLowerCase()} (${fs.score > 0 ? '+' : ''}${fs.score})` : 'No fundamentals available',
    `News ${mood.label.toLowerCase()} (${mood.score > 0 ? '+' : ''}${mood.score})`,
    tech ? `Chart ${tech.signal} (${techScore > 0 ? '+' : ''}${techScore})` : 'No chart read',
    ...adjustments,
  ];
  const summary = buildSummary({ name, stance, confidence, fs, mood, tech, marketTrend, bench: b, coming, applied });

  const report = {
    symbol, name, engine: 'rules', generatedAt: Date.now(), barTime: c.at(-1).time,
    price, currency: f?.currency || quote?.currency || '', change1m: round(ret(21)), change3m: round(ret(63)), benchRet3m: round(benchRet), bench: b?.name || null,
    stance, confidence, score, parts: parts.map(([label, v, w]) => ({ label, score: Math.round(v), weight: w })), adjustments,
    summary, coming, good: good.slice(0, 8), bad: bad.slice(0, 8), scenarios,
    fundamentals: f, fundCheck: fs, fundError: fund?.error || null,
    news: news.items.slice(0, 25), mood: { score: mood.score, label: mood.label },
    marketTrend, lessonsApplied: applied,
    pastCalls: (await learning.callsFor(symbol)).slice(0, 6),
    pastMistakes: await learning.reviewsFor(symbol),
    features,
  };
  const call = await learning.recordAgentCall({ ...report, reasons });
  report.recorded = !!call;
  rulesCache.set(symbol, { t: Date.now(), v: report });
  return { ...report, deep: await deepFor(symbol) };
}

function eventPlaybook(e, f, tech) {
  const sup = tech?.levels?.supports?.[0]?.price;
  if (e.type === 'earnings') {
    const s = f?.surprises || [];
    const beats = s.filter((x) => x.surprisePct > 0).length;
    const history = s.length ? `It beat profit forecasts ${beats} of the last ${s.length} times. ` : '';
    return {
      expected: s.length >= 3 ? (beats >= s.length - 1 ? 'good' : beats <= 1 ? 'bad' : 'uncertain') : 'uncertain',
      why: `${history}Results days often move the price 5–10% in one go.`,
      ifGood: 'Better-than-expected results: the price often gaps up. Don\'t chase a big jump on the first day; wait for the first pullback.',
      ifBad: `Disappointing results: the price can gap down past your stop.${sup ? ` Watch ${round(sup, 2)}: closing below it means the market agrees the news is bad.` : ''} Consider a smaller position before the report.`,
    };
  }
  if (e.type === 'dividend') {
    return {
      expected: 'good',
      why: 'Dividends are cash paid to shareholders.',
      ifGood: 'Own the shares before the ex-dividend date to receive the payment.',
      ifBad: 'On the ex-dividend date the price usually drops by about the dividend amount. That\'s normal, not a crash.',
    };
  }
  return { expected: 'uncertain', why: '', ifGood: '', ifBad: '' };
}

function buildSummary({ name, stance, confidence, fs, mood, tech, marketTrend, bench, coming, applied }) {
  const s = [];
  s.push(`${stance} on ${name} for the next 1–3 months (${confidence.toLowerCase()} confidence).`);
  if (fs) s.push(`The business looks ${fs.label.toLowerCase()}${fs.checks[0] ? `: ${fs.checks.slice(0, 2).map((c) => c.title.toLowerCase()).join(', ')}` : ''}.`);
  s.push(`News is ${mood.label.toLowerCase()}${mood.bad[0] ? `; the main worry is "${mood.bad[0].title}"` : mood.good[0] ? `; the latest good news: "${mood.good[0].title}"` : ''}.`);
  if (tech) s.push(`The chart reads ${tech.signal}${marketTrend ? ` and the ${bench?.name || 'market'} is ${marketTrend === 'up' ? 'rising' : marketTrend === 'down' ? 'falling' : 'moving sideways'}` : ''}.`);
  const next = coming.find((e) => e.inDays != null);
  if (next) s.push(`Next up: ${next.title.toLowerCase()} in ${next.inDays} day${next.inDays === 1 ? '' : 's'}.`);
  if (applied.some((a) => !a.good)) s.push('I lowered my confidence because similar calls went wrong before.');
  return s.join(' ');
}

// ---------------------------------------------------------------------------
// Claude deep research
// ---------------------------------------------------------------------------
let client = null;
let lastAuthError = null;

export function llmStatus() {
  if (process.env.AGENT_LLM === 'off') return { state: 'off', text: 'Deep research is turned off (AGENT_LLM=off).' };
  if (lastAuthError) return { state: 'auth-failed', text: lastAuthError };
  const env = process.env.ANTHROPIC_API_KEY || process.env.ANTHROPIC_AUTH_TOKEN;
  const profile = existsSync(path.join(os.homedir(), '.config', 'anthropic'));
  if (env || profile) return { state: 'ready', text: `Ready (${MODEL} with live web search).` };
  return { state: 'no-credentials', text: 'Not set up: run `ant auth login` (or set ANTHROPIC_API_KEY), then restart the app.' };
}

let deepStore = null;
async function loadDeep() {
  if (deepStore) return deepStore;
  try { deepStore = JSON.parse(await readFile(DEEP_FILE, 'utf8')); } catch { deepStore = {}; }
  return deepStore;
}
async function saveDeep() {
  await mkdir(DIR, { recursive: true });
  await writeFile(`${DEEP_FILE}.tmp`, JSON.stringify(deepStore, null, 1));
  await rename(`${DEEP_FILE}.tmp`, DEEP_FILE);
}
async function deepFor(symbol) {
  const store = await loadDeep();
  return store[symbol] || null;
}

const SYSTEM = `You are the Fundamentals Agent inside Stocks Guru, a stock tracker used mostly by beginner investors in the Philippines, for Philippine (PSE) and global stocks.

Your job: tell the user what is likely coming for one stock, good and bad, so they are ready for either outcome. You look at the business (fundamentals), the latest news and upcoming events, and the price chart, and you learn from your own past mistakes.

How to work:
1. Read the data you are given: fundamentals, the app's scored headlines, chart read, upcoming events, the rule-based outlook, your lessons and your past mistakes on this stock.
2. Use web_search to find what the data might be missing: news from the last 30 days, upcoming events (earnings dates, dividends, stockholder meetings, offerings, regulatory decisions), management changes, and analyst views. For Philippine stocks, prefer PSE Edge disclosures, BusinessWorld, Philippine Daily Inquirer, Philstar, Manila Bulletin, BusinessMirror and Reuters. Search a few targeted queries, not dozens.
3. Weigh everything and decide a stance for the next 1-3 months: Bullish, Slightly bullish, Neutral, Slightly bearish or Bearish, with High, Medium or Low confidence.
4. Learn from mistakes: if your lessons or past mistakes on this stock apply, say how they change this call. Be specific: "Last time I was bullish on X before results and it fell 8%; this time ...".
5. Call submit_report exactly once with the finished report.

Writing rules:
- Plain language for beginners. When you use a finance term, explain it in parentheses right after it, e.g. "P/E (price ÷ yearly profit per share)".
- Be balanced and honest. Always give a real bad case, even when bullish, and a real good case, even when bearish.
- Use the numbers you were given; don't invent figures. Put dates on news.
- Every coming_up item needs concrete "if good" and "if bad" actions with price levels where you have them.
- Keep the summary to 3-4 sentences.
- This is general information, not personal financial advice, but be direct about what you think.`;

const REPORT_TOOL = {
  name: 'submit_report',
  description: 'Submit the finished fundamentals report for the stock. Call this exactly once, at the end.',
  strict: true,
  eager_input_streaming: true,
  input_schema: {
    type: 'object',
    additionalProperties: false,
    required: ['stance', 'confidence', 'summary', 'coming_up', 'good_signs', 'bad_signs', 'good_case', 'bad_case', 'mistakes_reflection', 'news_findings'],
    properties: {
      stance: { type: 'string', enum: STANCES },
      confidence: { type: 'string', enum: ['High', 'Medium', 'Low'] },
      summary: { type: 'string', description: '3-4 plain-language sentences.' },
      coming_up: {
        type: 'array',
        items: {
          type: 'object', additionalProperties: false,
          required: ['date', 'event', 'expected', 'why', 'if_good', 'if_bad'],
          properties: {
            date: { type: 'string', description: 'YYYY-MM-DD, or "unknown".' },
            event: { type: 'string' },
            expected: { type: 'string', enum: ['good', 'bad', 'uncertain'] },
            why: { type: 'string' },
            if_good: { type: 'string', description: 'What to do if it turns out well.' },
            if_bad: { type: 'string', description: 'What to do if it turns out badly.' },
          },
        },
      },
      good_signs: { type: 'array', items: { type: 'string' } },
      bad_signs: { type: 'array', items: { type: 'string' } },
      good_case: { type: 'string', description: 'The bull scenario and the plan for it.' },
      bad_case: { type: 'string', description: 'The bear scenario and the plan for it.' },
      mistakes_reflection: { type: 'string', description: 'What past mistakes taught you and how this call reflects it. Say so plainly if there are none yet.' },
      news_findings: {
        type: 'array',
        items: {
          type: 'object', additionalProperties: false,
          required: ['headline', 'source', 'url', 'date', 'tone', 'why_it_matters'],
          properties: {
            headline: { type: 'string' }, source: { type: 'string' }, url: { type: 'string' }, date: { type: 'string' },
            tone: { type: 'string', enum: ['good', 'bad', 'neutral'] }, why_it_matters: { type: 'string' },
          },
        },
      },
    },
  },
};

// eager_input_streaming means the input isn't validated server-side: check it here.
function validReport(x) {
  if (!x || typeof x !== 'object') return false;
  const str = (k) => typeof x[k] === 'string' && x[k].length > 0;
  const arr = (k) => Array.isArray(x[k]);
  return STANCES.includes(x.stance) && ['High', 'Medium', 'Low'].includes(x.confidence)
    && str('summary') && str('good_case') && str('bad_case') && typeof x.mistakes_reflection === 'string'
    && arr('coming_up') && arr('good_signs') && arr('bad_signs') && arr('news_findings')
    && x.coming_up.every((e) => e && typeof e.event === 'string');
}

const deepRunning = new Map();
export async function deepResearch(symbol, deps, { force = false } = {}) {
  const status = llmStatus();
  if (status.state !== 'ready') throw Object.assign(new Error(status.text), { status: 503 });
  const store = await loadDeep();
  if (!force && store[symbol] && Date.now() - store[symbol].generatedAt < DEEP_TTL) return store[symbol];
  if (deepRunning.has(symbol)) return deepRunning.get(symbol);
  const job = runDeep(symbol, deps).finally(() => deepRunning.delete(symbol));
  deepRunning.set(symbol, job);
  return job;
}

async function runDeep(symbol, deps) {
  const base = await analyzeStock(symbol, deps);
  const mem = await learning.snapshot([]);
  const f = base.fundamentals;
  const context = {
    today: today(),
    stock: { symbol, name: base.name, currency: base.currency, price: base.price, change_1m_pct: base.change1m, change_3m_pct: base.change3m, market_index: base.bench, market_change_3m_pct: base.benchRet3m, market_trend: base.marketTrend },
    fundamentals: f ? { ...f, disclosures: (f.disclosures || []).slice(0, 10).map((d) => ({ title: d.title, date: d.date && new Date(d.date).toISOString().slice(0, 10) })), about: f.about } : { unavailable: base.fundError },
    fundamental_checks: base.fundCheck?.checks?.map((c) => `${c.tone.toUpperCase()}: ${c.title}. ${c.text}`) || [],
    headlines: base.news.slice(0, 20).map((n) => ({ date: n.date && new Date(n.date).toISOString().slice(0, 10), source: n.source, title: n.title, app_tone: n.tone, impact: n.impact, url: n.url })),
    upcoming_events: base.coming.map((e) => ({ date: e.date, title: e.title, detail: e.detail })),
    rule_based_outlook: { stance: base.stance, confidence: base.confidence, score: base.score, parts: base.parts, adjustments: base.adjustments },
    my_lessons: mem.lessons.map((l) => `${l.type === 'mistake' ? 'MISTAKE PATTERN' : 'WORKS WELL'}: ${l.text} ${l.fix} (${l.live} live calls, ${l.replay} replayed)`),
    my_past_calls_on_this_stock: base.pastCalls.map((c) => ({ date: new Date(c.createdAt).toISOString().slice(0, 10), stance: c.stance, confidence: c.confidence, price: c.price, status: c.status, result_pct: c.resultPct != null ? round(c.resultPct) : null })),
    my_mistakes_on_this_stock: base.pastMistakes.map((r) => ({ date: new Date(r.createdAt).toISOString().slice(0, 10), call: r.call, result_pct: r.resultPct != null ? round(r.resultPct) : null, why: r.causes.map((x) => x.text) })),
    my_track_record: { outlook_calls: mem.agent, chart_calls: mem.tech },
  };

  client ??= new Anthropic();
  const messages = [{ role: 'user', content: `Analyze ${symbol} (${base.name}). Data from the app, as of ${today()}:\n\n${JSON.stringify(context)}` }];
  const params = {
    model: MODEL,
    max_tokens: 32000,
    betas: ['server-side-fallback-2026-07-01'],
    fallbacks: 'default',
    thinking: { type: 'adaptive' },
    output_config: { effort: 'high' },
    system: [{ type: 'text', text: SYSTEM, cache_control: { type: 'ephemeral' } }],
    tools: [
      { type: 'web_search_20260209', name: 'web_search', max_uses: 6, ...(isPse(symbol) ? { user_location: { type: 'approximate', country: 'PH' } } : {}) },
      REPORT_TOOL,
    ],
    tool_choice: { type: 'auto' },
  };

  const usage = { input: 0, output: 0, searches: 0 };
  const sources = [];
  for (let turn = 0; turn < 5; turn++) {
    let msg;
    try {
      msg = await client.beta.messages.stream({ ...params, messages }).finalMessage();
    } catch (e) {
      if (e instanceof Anthropic.AuthenticationError || e instanceof Anthropic.PermissionDeniedError) {
        lastAuthError = 'Anthropic credentials were rejected: run `ant auth login` (or check ANTHROPIC_API_KEY), then restart the app.';
        throw Object.assign(new Error(lastAuthError), { status: 503 });
      }
      if (e instanceof Anthropic.RateLimitError) throw Object.assign(new Error('Claude is rate-limited right now. Try again in a minute.'), { status: 429 });
      if (e instanceof Anthropic.APIError) throw Object.assign(new Error(`Claude API error ${e.status}: ${e.message}`), { status: 502 });
      throw e;
    }
    usage.input += msg.usage?.input_tokens || 0;
    usage.output += msg.usage?.output_tokens || 0;
    usage.searches += msg.usage?.server_tool_use?.web_search_requests || 0;
    // Keep the web pages Claude searched, for the "sources" list.
    for (const blk of msg.content) {
      if (blk.type === 'web_search_tool_result' && Array.isArray(blk.content)) {
        for (const x of blk.content) if (x.type === 'web_search_result' && !sources.some((y) => y.url === x.url)) sources.push({ title: x.title, url: x.url });
      }
    }
    if (msg.stop_reason === 'refusal') throw Object.assign(new Error('Claude declined this request.'), { status: 502 });
    if (msg.stop_reason === 'max_tokens') throw Object.assign(new Error('The report was cut off (too long). Try again.'), { status: 502 });

    const call = msg.content.find((blk) => blk.type === 'tool_use' && blk.name === 'submit_report');
    if (call) {
      if (!validReport(call.input)) throw Object.assign(new Error('Claude returned an incomplete report. Try again.'), { status: 502 });
      const out = toReport(symbol, base, call.input, msg, usage, sources);
      const store = await loadDeep();
      store[symbol] = out;
      await saveDeep();
      // The deep call becomes this agent's recorded call when no other call is open.
      await learning.recordAgentCall({ ...base, stance: out.stance, confidence: out.confidence, engine: 'claude', features: { ...base.features, stance: out.stance, confidence: out.confidence }, reasons: out.good_signs.concat(out.bad_signs) });
      return out;
    }
    messages.push({ role: 'assistant', content: msg.content });
    // pause_turn: the server paused a long web-search turn; send the content back to continue.
    if (msg.stop_reason !== 'pause_turn') messages.push({ role: 'user', content: 'Please submit your finished report now with the submit_report tool.' });
  }
  throw Object.assign(new Error('Claude did not finish the report. Try again.'), { status: 502 });
}

function toReport(symbol, base, r, msg, usage, sources) {
  return {
    symbol, name: base.name, engine: 'claude', model: msg.model || MODEL, generatedAt: Date.now(), price: base.price,
    stance: r.stance, confidence: r.confidence, summary: r.summary,
    coming_up: r.coming_up, good_signs: r.good_signs, bad_signs: r.bad_signs,
    good_case: r.good_case, bad_case: r.bad_case, mistakes_reflection: r.mistakes_reflection,
    news_findings: r.news_findings, sources: sources.slice(0, 15), usage,
  };
}

// Context from the latest rules report (if any), attached to chart predictions so lessons can
// learn things like "buying on bad news fails". Never fetches anything.
export function cachedContext(symbol) {
  const hit = rulesCache.get(symbol);
  if (!hit || Date.now() - hit.t > 6 * 3600_000) return {};
  const m = hit.v.mood?.score ?? 0;
  return { newsTone: m <= -20 ? 'bad' : m >= 20 ? 'good' : 'mixed', fundLabel: hit.v.fundCheck?.label || null };
}
