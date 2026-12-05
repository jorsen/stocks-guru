// Company fundamentals (the business behind the stock): valuation, growth, profits, debt,
// analyst views and upcoming events.
//   - Global stocks: Yahoo Finance quoteSummary (needs a session cookie + "crumb").
//   - Philippine stocks: PSE Edge company pages (market data + latest financial reports).
import { isPse, resolve } from './pse.js';

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36';
const EDGE = 'https://edge.pse.com.ph';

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
const num = (s) => {
  if (s == null) return null;
  const v = Number(String(s).replace(/[,\s%]/g, '').replace(/^\((.*)\)$/, '-$1'));
  return Number.isFinite(v) ? v : null;
};
const raw = (o) => (o && typeof o === 'object' ? (o.raw ?? null) : (o ?? null));
const round = (v, d = 2) => (v == null || !Number.isFinite(v) ? null : Math.round(v * 10 ** d) / 10 ** d);
const strip = (s) => s.replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim();
const isoDay = (sec) => new Date(sec * 1000).toISOString().slice(0, 10);

// ---------------------------------------------------------------------------
// Yahoo Finance
// ---------------------------------------------------------------------------
let session = null; // { cookie, crumb, t }
async function yahooSession(force = false) {
  if (session && !force && Date.now() - session.t < 6 * 3600_000) return session;
  const r1 = await fetch('https://fc.yahoo.com', { headers: { 'User-Agent': UA }, redirect: 'manual' });
  const cookie = (r1.headers.getSetCookie?.() || []).map((c) => c.split(';')[0]).join('; ');
  const r2 = await fetch('https://query2.finance.yahoo.com/v1/test/getcrumb', { headers: { 'User-Agent': UA, cookie } });
  const crumb = await r2.text();
  if (!r2.ok || !crumb || crumb.includes('<')) throw new Error('Could not open a Yahoo Finance session');
  session = { cookie, crumb, t: Date.now() };
  return session;
}

const MODULES = 'price,summaryDetail,defaultKeyStatistics,financialData,calendarEvents,recommendationTrend,earningsHistory,assetProfile,upgradeDowngradeHistory';

async function yahooFundamentals(symbol) {
  let s = await yahooSession();
  const url = () => `https://query2.finance.yahoo.com/v10/finance/quoteSummary/${encodeURIComponent(symbol)}?modules=${MODULES}&crumb=${encodeURIComponent(s.crumb)}`;
  let res = await fetch(url(), { headers: { 'User-Agent': UA, cookie: s.cookie } });
  if (res.status === 401 || res.status === 403) { s = await yahooSession(true); res = await fetch(url(), { headers: { 'User-Agent': UA, cookie: s.cookie } }); }
  const json = await res.json().catch(() => null);
  const r = json?.quoteSummary?.result?.[0];
  if (!r) throw Object.assign(new Error(json?.quoteSummary?.error?.description || 'No fundamentals for this symbol'), { status: 404 });

  const sd = r.summaryDetail || {}; const ks = r.defaultKeyStatistics || {}; const fd = r.financialData || {};
  const pr = r.price || {}; const ce = r.calendarEvents || {}; const ap = r.assetProfile || {};
  const price = raw(fd.currentPrice) ?? raw(pr.regularMarketPrice);
  const target = raw(fd.targetMeanPrice);
  const trend = r.recommendationTrend?.trend?.[0];
  const events = [];
  const earnDates = (ce.earnings?.earningsDate || []).map(raw).filter(Boolean);
  if (earnDates.length) {
    events.push({
      date: isoDay(earnDates[0]), type: 'earnings', estimate: ce.earnings?.isEarningsDateEstimate,
      title: 'Earnings report (quarterly results)',
      detail: raw(ce.earnings?.earningsAverage) != null ? `Analysts expect EPS (profit per share) of about ${round(raw(ce.earnings.earningsAverage))}.` : '',
    });
  }
  if (raw(ce.exDividendDate)) events.push({ date: isoDay(raw(ce.exDividendDate)), type: 'dividend', title: 'Ex-dividend date (buy before this to get the next dividend)' });
  if (raw(ce.dividendDate)) events.push({ date: isoDay(raw(ce.dividendDate)), type: 'dividend', title: 'Dividend payment date' });

  const surprises = (r.earningsHistory?.history || []).map((h) => ({
    quarter: h.quarter?.fmt || '', actual: raw(h.epsActual), estimate: raw(h.epsEstimate), surprisePct: round(raw(h.surprisePercent) * 100, 1),
  })).filter((h) => h.actual != null);

  const ratings = (r.upgradeDowngradeHistory?.history || []).slice(0, 8).map((h) => ({
    date: isoDay(h.epochGradeDate), firm: h.firm, action: h.action, from: h.fromGrade, to: h.toGrade,
  }));

  return {
    source: 'Yahoo Finance',
    symbol,
    name: pr.longName || pr.shortName || symbol,
    currency: pr.currency || fd.financialCurrency || '',
    sector: ap.sector || '', industry: ap.industry || '',
    about: (ap.longBusinessSummary || '').slice(0, 700),
    employees: ap.fullTimeEmployees || null,
    price,
    marketCap: raw(sd.marketCap) ?? raw(pr.marketCap),
    pe: round(raw(sd.trailingPE)), forwardPe: round(raw(sd.forwardPE)), peg: round(raw(ks.pegRatio) ?? raw(ks.trailingPegRatio)),
    pb: round(raw(ks.priceToBook)), ps: round(raw(sd.priceToSalesTrailing12Months)),
    eps: round(raw(ks.trailingEps)),
    divYield: round((raw(sd.dividendYield) ?? 0) * 100),
    revenueGrowth: round(raw(fd.revenueGrowth) * 100, 1), earningsGrowth: round(raw(fd.earningsGrowth) * 100, 1),
    profitMargin: round(raw(fd.profitMargins) * 100, 1), roe: round(raw(fd.returnOnEquity) * 100, 1),
    debtToEquity: raw(fd.debtToEquity) != null ? round(raw(fd.debtToEquity) / 100) : null,
    currentRatio: round(raw(fd.currentRatio)),
    freeCashflow: raw(fd.freeCashflow),
    week52: { high: raw(sd.fiftyTwoWeekHigh), low: raw(sd.fiftyTwoWeekLow) },
    shortPctFloat: round(raw(ks.shortPercentOfFloat) * 100, 1),
    analyst: {
      target, upsidePct: target && price ? round((target / price - 1) * 100, 1) : null,
      count: raw(fd.numberOfAnalystOpinions), recommendation: fd.recommendationKey || null,
      buy: trend ? (trend.strongBuy || 0) + (trend.buy || 0) : null, hold: trend?.hold ?? null, sell: trend ? (trend.sell || 0) + (trend.strongSell || 0) : null,
    },
    surprises, ratings, events,
  };
}

// ---------------------------------------------------------------------------
// PSE Edge
// ---------------------------------------------------------------------------
async function edge(path, opts = {}) {
  const res = await fetch(EDGE + path, { ...opts, headers: { 'User-Agent': UA, ...(opts.headers || {}) } });
  if (!res.ok) throw new Error(`PSE Edge returned ${res.status}`);
  return res.text();
}
const tables = (html) => [...html.matchAll(/<table[\s\S]*?<\/table>/g)].map((m) => [...m[0].matchAll(/<tr[\s\S]*?<\/tr>/g)]
  .map((r) => [...r[0].matchAll(/<t[hd][^>]*>([\s\S]*?)<\/t[hd]>/g)].map((c) => strip(c[1]))));
const rowMap = (t) => Object.fromEntries(t.filter((r) => r.length >= 2).map((r) => [r[0], r.slice(1).map(num)]));

async function pseFundamentals(symbol) {
  const id = await resolve(symbol);
  const [stock, fin, disc] = await Promise.all([
    edge(`/companyPage/stockData.do?cmpy_id=${id.cmpyId}`),
    edge(`/companyPage/financial_reports_view.do?cmpy_id=${id.cmpyId}`),
    edge('/companyDisclosures/search.ax', {
      method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: `keyword=${id.cmpyId}&tmplNm=&sortType=date&dateSortType=DESC&cmpySortType=ASC&dateFrom=&dateTo=`,
    }).catch(() => ''),
  ]);

  const kv = Object.fromEntries([...stock.matchAll(/<th[^>]*>([^<]+)<\/th>\s*<td[^>]*>([\s\S]*?)<\/td>/g)].map((m) => [m[1].trim(), strip(m[2])]));
  const price = num(kv['Last Traded Price']);
  // Financial reports page: [annual balance sheet, annual income, latest-quarter balance sheet, latest-quarter income].
  const t = tables(fin);
  const annualBS = rowMap(t[0] || []); const annualIS = rowMap(t[1] || []);
  const qBS = rowMap(t[2] || []); const qIS = rowMap(t[3] || []);
  const bs = Object.keys(qBS).length ? Object.fromEntries(Object.entries(qBS).map(([k, v]) => [k, v[0]])) : Object.fromEntries(Object.entries(annualBS).map(([k, v]) => [k, v[0]]));
  const g = (m, k, i) => m[k]?.[i] ?? null;

  // Trailing-12-month EPS = last full year + this year-to-date − last year-to-date.
  const epsFY = g(annualIS, 'Earnings/(Loss) Per Share (Basic)', 0);
  const epsYtd = g(qIS, 'Earnings/(Loss) Per Share (Basic)', 2); const epsYtdPrev = g(qIS, 'Earnings/(Loss) Per Share (Basic)', 3);
  const eps = epsFY != null && epsYtd != null && epsYtdPrev != null ? epsFY + epsYtd - epsYtdPrev : epsFY;
  const niKey = qIS['Net Income/(Loss) Attributable to Parent'] ? 'Net Income/(Loss) Attributable to Parent' : 'Net Income/(Loss) After Tax';
  const pctChg = (a, b) => (a != null && b != null && b !== 0 ? round(((a - b) / Math.abs(b)) * 100, 1) : null);
  const revYtd = g(qIS, 'Gross Revenue', 2); const revYtdPrev = g(qIS, 'Gross Revenue', 3);
  const niYtd = g(qIS, niKey, 2); const niYtdPrev = g(qIS, niKey, 3);
  const niTTM = g(annualIS, niKey, 0) != null && niYtd != null && niYtdPrev != null ? g(annualIS, niKey, 0) + niYtd - niYtdPrev : g(annualIS, niKey, 0);
  const revTTM = g(annualIS, 'Gross Revenue', 0) != null && revYtd != null && revYtdPrev != null ? g(annualIS, 'Gross Revenue', 0) + revYtd - revYtdPrev : g(annualIS, 'Gross Revenue', 0);
  const equityParent = bs["Stockholders' Equity - Parent"] ?? bs["Stockholders' Equity"];
  const bvps = bs['Book Value Per Share'];

  // Disclosures (official company announcements), newest first.
  const disclosures = [...disc.matchAll(/<tr[\s\S]*?<\/tr>/g)].map((r) => {
    const cells = [...r[0].matchAll(/<td[^>]*>([\s\S]*?)<\/td>/g)].map((c) => c[1]);
    if (cells.length < 2) return null;
    const edgeNo = r[0].match(/openPopup\('([^']+)'\)/)?.[1];
    const date = Date.parse(strip(cells[1]).replace(/(\d{2}:\d{2}) (AM|PM)/, '$1 $2 GMT+0800'));
    return {
      title: strip(cells[0]), date: Number.isFinite(date) ? date : null,
      url: edgeNo ? `${EDGE}/openDiscViewer.do?edge_no=${edgeNo}` : `${EDGE}/companyDisclosures/form.do?cmpy_id=${id.cmpyId}`,
    };
  }).filter((x) => x && x.title);

  const insiderFilings = disclosures.filter((d) => /Beneficial Ownership/i.test(d.title) && d.date > Date.now() - 90 * 86400_000).length;
  const events = [];
  // PSE companies report quarterly results within ~45 days of quarter end (annual: ~105 days).
  const nextReport = estimatePseReport();
  if (nextReport) events.push({ date: nextReport.date, type: 'earnings', estimate: true, title: nextReport.title, detail: 'Estimated from the PSE filing deadlines: watch for a "Quarterly Report" or "Annual Report" disclosure.' });

  return {
    source: 'PSE Edge',
    symbol,
    name: id.name,
    currency: 'PHP',
    sector: '', industry: '',
    about: '',
    price,
    marketCap: num(kv['Market Capitalization']),
    pe: eps > 0 && price ? round(price / eps) : null,
    eps: round(eps),
    pb: bvps > 0 && price ? round(price / bvps) : null,
    bookValuePerShare: round(bvps),
    revenueGrowth: pctChg(revYtd, revYtdPrev), earningsGrowth: pctChg(niYtd, niYtdPrev),
    profitMargin: niTTM != null && revTTM ? round((niTTM / revTTM) * 100, 1) : null,
    roe: niTTM != null && equityParent ? round((niTTM / equityParent) * 100, 1) : null,
    debtToEquity: bs['Total Liabilities'] != null && bs["Stockholders' Equity"] ? round(bs['Total Liabilities'] / bs["Stockholders' Equity"]) : null,
    debtNote: 'total liabilities ÷ equity',
    currentRatio: bs['Current Assets'] != null && bs['Current Liabilities'] ? round(bs['Current Assets'] / bs['Current Liabilities']) : null,
    floatPct: num(kv['Free Float Level(%)']),
    boardLot: num(kv['Board Lot']),
    week52: { high: num(kv['52-Week High']), low: num(kv['52-Week Low']) },
    analyst: null,
    surprises: [], ratings: [],
    insiderFilings,
    disclosures: disclosures.slice(0, 15),
    events,
  };
}

// Next PSE reporting deadline: Q1 by May 15, Q2 by Aug 14, Q3 by Nov 14, annual by Apr 15.
function estimatePseReport(now = new Date()) {
  const y = now.getUTCFullYear();
  const list = [
    [`${y}-04-15`, 'Annual report (full-year results), due by mid-April'],
    [`${y}-05-15`, 'Q1 results (first-quarter report), due by mid-May'],
    [`${y}-08-14`, 'Q2 results (half-year report), due by mid-August'],
    [`${y}-11-14`, 'Q3 results (nine-month report), due by mid-November'],
    [`${y + 1}-04-15`, 'Annual report (full-year results), due by mid-April'],
  ];
  const today = now.toISOString().slice(0, 10);
  const next = list.find(([d]) => d >= today);
  return next ? { date: next[0], title: next[1] } : null;
}

export async function getFundamentals(symbol) {
  return cached(`fund:${symbol}`, 6 * 3600_000, () => (isPse(symbol) ? pseFundamentals(symbol) : yahooFundamentals(symbol)));
}

// ---------------------------------------------------------------------------
// Scoring: plain-language checks, each good / bad / info, summed into -100..100.
// ---------------------------------------------------------------------------
export function scoreFundamentals(f) {
  const checks = [];
  let score = 0;
  const add = (pts, tone, title, text, key) => { score += pts; checks.push({ tone, title, text, key, pts }); };
  const bankLike = /bank|financial|insurance|capital markets/i.test(`${f.sector} ${f.industry} ${f.name}`);

  // Valuation (how expensive the stock is)
  if (f.pe == null && f.eps != null && f.eps <= 0) add(-15, 'bad', 'Losing money', 'The company lost money over the last 12 months (negative EPS, profit per share), so there is no P/E (price-to-earnings ratio).', 'loss');
  else if (f.pe != null) {
    if (f.pe < 10) add(12, 'good', `Cheap: P/E ${f.pe}`, `You pay ${f.pe}× its yearly profit (P/E, price-to-earnings ratio). Under 10 is cheap, unless profits are about to drop.`, 'pe');
    else if (f.pe <= 22) add(5, 'good', `Fair price: P/E ${f.pe}`, `P/E (price ÷ yearly profit per share) of ${f.pe} is a normal price for an established company.`, 'pe');
    else if (f.pe <= 40) add(-5, 'warn', `Pricey: P/E ${f.pe}`, `P/E of ${f.pe}: investors are paying up for future growth. Any disappointment can hit the price hard.`, 'pe');
    else add(-15, 'bad', `Very expensive: P/E ${f.pe}`, `P/E of ${f.pe}: the price assumes years of fast growth. Bad news hurts expensive stocks the most.`, 'pe');
  }
  if (f.forwardPe != null && f.pe != null && f.forwardPe < f.pe * 0.85) add(5, 'good', 'Profits expected to grow', `Forward P/E ${f.forwardPe} is below today's ${f.pe}: analysts expect higher profits next year.`, 'fpe');
  if (f.pb != null) {
    if (f.pb < 1) add(8, 'good', `Below book value: P/B ${f.pb}`, `The stock trades below the company's net assets per share (P/B, price-to-book, under 1): a value-investor signal.`, 'pb');
    else if (f.pb > 8 && !bankLike) add(-4, 'warn', `High P/B ${f.pb}`, `You pay ${f.pb}× the company's net assets (P/B, price-to-book).`, 'pb');
  }
  // Growth
  if (f.revenueGrowth != null) {
    if (f.revenueGrowth >= 15) add(10, 'good', `Sales growing fast: +${f.revenueGrowth}%`, `Revenue (total sales) is up ${f.revenueGrowth}% from a year ago.`, 'rev');
    else if (f.revenueGrowth >= 3) add(4, 'good', `Sales growing: +${f.revenueGrowth}%`, `Revenue (total sales) is up ${f.revenueGrowth}% from a year ago.`, 'rev');
    else if (f.revenueGrowth < -5) add(-10, 'bad', `Sales shrinking: ${f.revenueGrowth}%`, `Revenue (total sales) is down ${Math.abs(f.revenueGrowth)}% from a year ago.`, 'rev');
  }
  if (f.earningsGrowth != null) {
    if (f.earningsGrowth >= 15) add(10, 'good', `Profit growing fast: +${f.earningsGrowth}%`, `Net income (profit after all costs) is up ${f.earningsGrowth}% from a year ago.`, 'eg');
    else if (f.earningsGrowth >= 3) add(4, 'good', `Profit growing: +${f.earningsGrowth}%`, `Net income (profit) is up ${f.earningsGrowth}% from a year ago.`, 'eg');
    else if (f.earningsGrowth < -10) add(-12, 'bad', `Profit falling: ${f.earningsGrowth}%`, `Net income (profit) is down ${Math.abs(f.earningsGrowth)}% from a year ago.`, 'eg');
  }
  // Profitability
  if (f.roe != null) {
    if (f.roe >= 15) add(8, 'good', `High return on equity: ${f.roe}%`, `The company earns ${f.roe}% a year on shareholders' money (ROE, return on equity). Above 15% is strong.`, 'roe');
    else if (f.roe < 5 && f.roe >= 0) add(-4, 'warn', `Low return on equity: ${f.roe}%`, `ROE (yearly profit on shareholders' money) of ${f.roe}% is weak.`, 'roe');
    else if (f.roe < 0) add(-8, 'bad', 'Negative return on equity', 'The company is losing shareholders\' money (negative ROE).', 'roe');
  }
  if (f.profitMargin != null && f.profitMargin >= 20) add(4, 'good', `Fat profit margin: ${f.profitMargin}%`, `It keeps ${f.profitMargin} centavos of profit from every peso/dollar of sales (profit margin).`, 'pm');
  // Financial health (debt)
  if (f.debtToEquity != null && !bankLike) {
    if (f.debtToEquity > 2.5) add(-10, 'bad', `Heavy debt: ${f.debtToEquity}× equity`, `It owes ${f.debtToEquity}× what shareholders own (debt-to-equity${f.debtNote ? `, ${f.debtNote}` : ''}). Risky when interest rates rise or sales slow.`, 'de');
    else if (f.debtToEquity < 0.5) add(5, 'good', 'Low debt', `Debt is only ${f.debtToEquity}× equity (debt-to-equity): a strong balance sheet.`, 'de');
  }
  if (f.currentRatio != null && f.currentRatio < 0.8 && !bankLike) add(-6, 'warn', `Tight cash: current ratio ${f.currentRatio}`, `Short-term debts exceed short-term assets (current ratio below 1): watch for fund-raising that dilutes shareholders.`, 'cr');
  // Analysts
  const an = f.analyst;
  if (an?.upsidePct != null && an.count >= 3) {
    if (an.upsidePct >= 20) add(8, 'good', `Analysts see +${an.upsidePct}% upside`, `${an.count} analysts' average price target is ${an.target}, ${an.upsidePct}% above today's price.`, 'an');
    else if (an.upsidePct <= -5) add(-8, 'bad', `Analysts see ${an.upsidePct}% downside`, `The average analyst target (${an.target}) is below today's price.`, 'an');
  }
  // Earnings track record
  const beats = (f.surprises || []).filter((s) => s.surprisePct > 0).length;
  if ((f.surprises || []).length >= 3) {
    if (beats === f.surprises.length) add(6, 'good', `Beat profit forecasts ${beats} of ${f.surprises.length} times`, 'It has reported better profits than analysts expected every recent quarter.', 'beats');
    else if (beats <= 1) add(-6, 'bad', `Missed profit forecasts ${f.surprises.length - beats} of ${f.surprises.length} times`, 'It often reports lower profits than analysts expected.', 'beats');
  }
  if (f.shortPctFloat != null && f.shortPctFloat >= 15) add(-5, 'warn', `Heavily shorted: ${f.shortPctFloat}%`, `${f.shortPctFloat}% of tradable shares are bet against (short interest): many pros expect a fall, but it can also cause sharp squeezes up.`, 'short');
  if (f.insiderFilings >= 3) checks.push({ tone: 'info', title: `${f.insiderFilings} insider trading filings in 90 days`, text: 'Directors or officers changed their holdings (Statement of Changes in Beneficial Ownership). Open them to see if they bought (good sign) or sold.', key: 'insider', pts: 0 });
  if (f.floatPct != null && f.floatPct < 20) add(-3, 'warn', `Small free float: ${f.floatPct}%`, `Only ${f.floatPct}% of shares trade publicly (free float), so a few orders can swing the price.`, 'float');

  score = Math.max(-100, Math.min(100, Math.round(score * 1.6)));
  const label = score >= 35 ? 'Strong' : score >= 12 ? 'Healthy' : score > -12 ? 'Mixed' : score > -35 ? 'Weak' : 'Poor';
  return { score, label, checks };
}
