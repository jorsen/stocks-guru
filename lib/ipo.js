// IPO center: upcoming, recently listed and newly filed US IPOs (Nasdaq IPO calendar),
// each rated with a broker-style IPO checklist. Recently listed IPOs also get chart analysis.
import { getQuote } from './market.js';

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36';
const BASE = 'https://api.nasdaq.com/api/ipo';

const cache = new Map();
async function cached(key, ttlMs, fn) {
  const hit = cache.get(key);
  if (hit && Date.now() - hit.t < ttlMs) return hit.v;
  if (hit?.p) return hit.p;
  const p = fn().then(
    (v) => { cache.set(key, { t: Date.now(), v }); return v; },
    (e) => { cache.delete(key); throw e; },
  );
  cache.set(key, { ...(hit || { t: 0 }), p });
  return p;
}

async function nasdaq(path) {
  const res = await fetch(BASE + path, {
    headers: { 'User-Agent': UA, Accept: 'application/json', Origin: 'https://www.nasdaq.com', Referer: 'https://www.nasdaq.com/' },
  });
  if (!res.ok) throw new Error(`Nasdaq IPO data returned ${res.status}`);
  return res.json();
}

const num = (s) => {
  if (s == null || s === '--' || s === '') return null;
  const n = Number(String(s).replace(/[$,\s]/g, ''));
  return Number.isFinite(n) ? n : null;
};
function priceRange(s) {
  const parts = String(s ?? '').split('-').map(num).filter((x) => x != null);
  if (!parts.length) return { low: null, high: null, mid: null };
  const low = Math.min(...parts); const high = Math.max(...parts);
  return { low, high, mid: (low + high) / 2 };
}
const ym = (d) => `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
const parseDate = (s) => { const t = Date.parse(s); return Number.isNaN(t) ? null : t; };

function calendarMonth(month) {
  return cached(`ipo:cal:${month}`, 30 * 60_000, async () => (await nasdaq(`/calendar?date=${month}`)).data || {});
}

function overview(dealId) {
  return cached(`ipo:ov:${dealId}`, 12 * 3600_000, async () => {
    const d = (await nasdaq(`/overview/?dealId=${encodeURIComponent(dealId)}`)).data || {};
    const o = d.poOverview || {};
    const v = (k) => o[k]?.value;
    return {
      exchange: v('Exchange'),
      employees: num(String(v('NumberOfEmployees') ?? '').split(' ')[0]),
      sharesOffered: num(v('SharesOffered')),
      shareholderShares: num(v('ShareholderSharesOffered')),
      sharesOutstanding: num(v('SharesOutstanding')),
      lockupDays: num(v('LockupPeriodNumberofDays')),
      lockupDate: v('LockupPeriodExpirationDate'),
      ceo: v('CEO'),
      website: String(v('CompanyWebsite') ?? '').replace(/<[^>]+>/g, '').trim() || null,
      address: v('Address'),
      description: (d.companyInformation?.companyDescription || '').replace(/\s+/g, ' ').trim(),
    };
  });
}

// SPAC = "blank-check" shell company. Classic tells: $10.00 units, "Acquisition" in the name,
// or a roman-numeral series name ("... Corp V"), or "blank check" in the description.
function isSpac(name, price, desc) {
  const text = `${name} ${desc || ''}`;
  if (/blank[- ]check|special purpose acquisition|business combination with one or more/i.test(text)) return true;
  if (/\bacquisition\b/i.test(name)) return true;
  return price === 10 && /\b(Corp|Co|Inc|Ltd|Company)\.?\s+[IVX]+$/i.test(name.trim());
}

const money = (v) => (v == null ? '—' : v >= 1e9 ? `$${(v / 1e9).toFixed(1)}B` : v >= 1e6 ? `$${(v / 1e6).toFixed(0)}M` : `$${Math.round(v).toLocaleString()}`);

// ---------------------------------------------------------------------------
// How recent IPOs have done since listing: the "mood" of the IPO market.
async function marketMood(recent) {
  const real = recent.filter((r) => !r.spac && r.ipoPrice && r.quote?.price);
  if (!real.length) return { label: 'Unknown', tone: 'flat', count: 0, text: 'Not enough recent IPOs to judge the mood.' };
  const rets = real.map((r) => ((r.quote.price - r.ipoPrice) / r.ipoPrice) * 100);
  const avg = rets.reduce((s, x) => s + x, 0) / rets.length;
  const above = (rets.filter((x) => x > 0).length / rets.length) * 100;
  const best = real[rets.indexOf(Math.max(...rets))];
  const worst = real[rets.indexOf(Math.min(...rets))];
  let label = 'Neutral'; let tone = 'flat';
  if (avg > 10 && above >= 60) { label = 'Hot'; tone = 'good'; }
  else if (avg < -10 || above < 40) { label = 'Cold'; tone = 'bad'; }
  return {
    label, tone, count: real.length, avgReturn: avg, pctAbove: above,
    best: { symbol: best.symbol, ret: Math.max(...rets) },
    worst: { symbol: worst.symbol, ret: Math.min(...rets) },
    text: `Recent IPOs are ${avg >= 0 ? 'up' : 'down'} ${Math.abs(avg).toFixed(1)}% on average since listing, and ${above.toFixed(0)}% trade above their IPO price.`,
  };
}

// ---------------------------------------------------------------------------
// The IPO checklist. Each check is good / warn / bad / info with a plain-English reason.
function checklist(ipo, mood) {
  const checks = [];
  const add = (level, title, text) => checks.push({ level, title, text });
  const price = ipo.ipoPrice ?? ipo.priceMid;
  const size = ipo.offerAmount;

  if (ipo.spac) {
    add('bad', 'Blank-check company (SPAC)', 'A SPAC is a shell company with no business yet. It raises money first and looks for a company to buy later. The price usually sits near $10 and there is nothing real to analyze.');
  }
  if (size != null) {
    if (size < 25e6) add('bad', `Tiny offering (${money(size)})`, 'Very small IPOs often trade thinly (few buyers and sellers) and can swing wildly or be manipulated.');
    else if (size < 100e6) add('warn', `Small offering (${money(size)})`, 'Smaller IPOs get less attention from big investors and can be volatile (jumpy).');
    else if (size < 1e9) add('good', `Mid-sized offering (${money(size)})`, 'Big enough to attract institutional investors (funds and banks) and to trade easily.');
    else add('good', `Large offering (${money(size)})`, 'A major deal: lots of institutional demand and very easy to buy and sell.');
  }
  if (price != null && price < 5) add('bad', `Penny-stock price ($${price.toFixed(2)})`, 'Stocks under $5 are riskier: wider price gaps, less oversight and frequent big drops.');

  const ex = ipo.exchange || '';
  if (/global select/i.test(ex) || /^nyse$/i.test(ex.trim()) || /new york stock exchange/i.test(ex)) add('good', `Top-tier listing (${ex})`, 'This exchange tier has the strictest listing standards (size, profits, governance).');
  else if (/capital/i.test(ex)) add('warn', `Small-company tier (${ex})`, 'The Nasdaq Capital Market is the tier for smaller companies, with looser listing standards.');
  else if (/american/i.test(ex)) add('warn', `Small-company exchange (${ex})`, 'NYSE American lists mostly small companies.');

  if (ipo.sharesOffered && ipo.sharesOutstanding) {
    const floatPct = (ipo.sharesOffered / ipo.sharesOutstanding) * 100;
    if (floatPct < 10) add('warn', `Low float (only ${floatPct.toFixed(1)}% of shares sold to the public)`, 'With few shares available to trade, the price can swing hard in both directions.');
    else add('info', `${floatPct.toFixed(0)}% of the company sold to the public (the float)`, 'A healthy share of the company will be available to trade.');
  }
  if (ipo.shareholderShares && ipo.sharesOffered) {
    const insider = (ipo.shareholderShares / ipo.sharesOffered) * 100;
    if (insider >= 50) add('bad', `Mostly insiders cashing out (${insider.toFixed(0)}% of shares sold by existing owners)`, 'Most of the money goes to current owners, not into growing the company. That can mean insiders think the price is high.');
    else if (insider >= 20) add('warn', `Some insider selling (${insider.toFixed(0)}% of shares sold by existing owners)`, 'Part of the offering lets existing owners cash out rather than funding the business.');
    else if (insider > 0) add('good', `Mostly new money (${(100 - insider).toFixed(0)}% of shares are newly issued)`, 'Most of the money raised goes into the company itself.');
  }
  if (ipo.marketCap) {
    add('info', `Valued at about ${money(ipo.marketCap)} (market cap: total shares × IPO price)`, 'Compare this with similar listed companies. A huge valuation for a small or unprofitable business is a warning sign.');
    if (ipo.employees != null && ipo.employees < 50 && ipo.marketCap > 500e6) add('warn', `Big valuation for a tiny team (${ipo.employees} employees)`, 'A large price tag on a very small company leaves little room for mistakes.');
  }
  if (mood && mood.label !== 'Unknown') {
    const lvl = mood.tone === 'good' ? 'good' : mood.tone === 'bad' ? 'bad' : 'info';
    add(lvl, `IPO market mood: ${mood.label}`, mood.text);
  }
  if (ipo.lockupDate) add('info', `Lock-up ends ${ipo.lockupDate} (insiders are then allowed to sell)`, 'Prices often dip around this date as early investors sell.');
  return checks;
}

function scoreChecks(checks) {
  return checks.reduce((s, c) => s + ({ good: 1, warn: -1, bad: -2 }[c.level] || 0), 0);
}

// Verdict for an IPO that is not trading yet.
function verdictUpcoming(ipo, checks) {
  const score = scoreChecks(checks);
  const bad = checks.filter((c) => c.level === 'bad').length;
  if (ipo.spac) return { action: 'AVOID', score, headline: 'Skip it: a SPAC has no business to invest in yet.' };
  const serious = checks.some((c) => c.level === 'bad' && /^(Tiny offering|Penny-stock|Mostly insiders)/.test(c.title));
  if (bad >= 2 || score <= -3 || (serious && score <= -1)) return { action: 'AVOID', score, headline: 'Too many red flags. Most IPOs like this fall below their offer price.' };
  if (ipo.kind === 'filed') {
    return score >= 2
      ? { action: 'WATCH', score, headline: 'Only filed so far, with no price or date yet. It looks promising on paper, so add it to your watch list and check back when it sets a price.' }
      : { action: 'WAIT', score, headline: 'Only filed so far, with no price or date yet. Nothing stands out on paper, so wait for the final terms.' };
  }
  if (score >= 2 && (ipo.offerAmount ?? 0) >= 100e6 && !checks.some((c) => c.title.startsWith('IPO market mood: Cold'))) {
    return { action: 'CONSIDER', score, headline: 'Quality deal. If you want in, buy a small starter position after the first few days of trading settle, not at the opening frenzy.' };
  }
  return { action: 'WAIT', score, headline: 'Wait and watch. Let it trade for a few weeks, then buy only if it holds above its IPO price and breaks out of its first trading range (an "IPO base").' };
}

// Verdict for an IPO that already trades: checklist + chart analysis.
function verdictListed(ipo, checks, tech) {
  const score = scoreChecks(checks);
  if (ipo.spac) return { action: 'AVOID', score, headline: 'A SPAC: it usually trades near $10 until it announces a company to buy. Nothing to analyze yet.' };
  const ret = ipo.returnPct;
  if (!tech || tech.error) {
    return { action: 'WAIT', score, headline: `Too new for chart analysis. Wait until it has traded for about 6 weeks${ret != null ? ` (it is ${ret >= 0 ? 'up' : 'down'} ${Math.abs(ret).toFixed(1)}% from its IPO price so far)` : ''}.` };
  }
  const a = tech.verdict?.action;
  if (ret != null && ret < -25 && a !== 'BUY') {
    return { action: 'AVOID', score, headline: `Broken IPO: it's down ${Math.abs(ret).toFixed(0)}% from its IPO price with no sign of a turnaround. IPO buyers tend to sell into any bounce.` };
  }
  if (a === 'BUY' && (ret == null || ret > 0)) return { action: 'BUY', score, headline: `The chart says BUY (${tech.verdict.confidence?.toLowerCase()} confidence) and it holds above its IPO price. Follow the trade plan on the desk.` };
  if (a === 'BUY') return { action: 'WAIT', score, headline: 'The chart is turning up, but it still trades below its IPO price (IPO buyers are losing money). Wait for it to reclaim the IPO price.' };
  if (a === 'SELL' || a === 'AVOID') return { action: 'AVOID', score, headline: `The chart is bearish (${tech.signal}): the price is trending down. Don't catch a falling knife (buy while it's still dropping).` };
  return { action: 'WAIT', score, headline: 'No clear chart signal yet. Watch for a breakout above its recent high.' };
}

// ---------------------------------------------------------------------------
export async function ipoCenter({ analyzeSymbol }) {
  return cached('ipo:center', 10 * 60_000, async () => {
    const now = new Date();
    const months = [-3, -2, -1, 0, 1].map((k) => ym(new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + k, 1))));
    const cals = await Promise.all(months.map((m) => calendarMonth(m).catch(() => ({}))));

    const upcomingRows = []; const pricedRows = []; const filedRows = [];
    const seen = new Set();
    cals.forEach((c) => {
      for (const r of c.upcoming?.upcomingTable?.rows || []) upcomingRows.push(r);
      for (const r of c.priced?.rows || []) pricedRows.push(r);
      for (const r of c.filed?.rows || []) filedRows.push(r);
    });
    const uniq = (rows) => rows.filter((r) => { const k = r.dealID; if (seen.has(k)) return false; seen.add(k); return true; });

    const base = (r, kind) => {
      const pr = priceRange(r.proposedSharePrice);
      return {
        dealId: r.dealID,
        kind,
        symbol: r.proposedTickerSymbol || null,
        name: r.companyName,
        exchange: r.proposedExchange || null,
        priceLow: pr.low, priceHigh: pr.high, priceMid: pr.mid,
        ipoPrice: kind === 'recent' ? pr.mid : null,
        sharesOffered: num(r.sharesOffered),
        offerAmount: num(r.dollarValueOfSharesOffered),
        date: r.expectedPriceDate || r.pricedDate || r.filedDate || null,
      };
    };
    const ninetyDaysAgo = Date.now() - 95 * 86400_000;
    const upcoming = uniq(upcomingRows).map((r) => base(r, 'upcoming'));
    const recent = uniq(pricedRows).map((r) => base(r, 'recent')).filter((x) => (parseDate(x.date) ?? 0) >= ninetyDaysAgo);
    const filed = uniq(filedRows).map((r) => base(r, 'filed')).sort((a, b) => (parseDate(b.date) ?? 0) - (parseDate(a.date) ?? 0)).slice(0, 30);

    // Deal details (cached for hours), 4 at a time to be polite.
    const all = [...upcoming, ...recent, ...filed];
    for (let i = 0; i < all.length; i += 4) {
      await Promise.all(all.slice(i, i + 4).map(async (x) => {
        try {
          const o = await overview(x.dealId);
          Object.assign(x, {
            exchange: o.exchange || x.exchange,
            employees: o.employees, shareholderShares: o.shareholderShares, sharesOutstanding: o.sharesOutstanding,
            lockupDays: o.lockupDays, lockupDate: o.lockupDate, ceo: o.ceo, website: o.website, address: o.address,
            description: o.description ? o.description.slice(0, 600) : '',
            sharesOffered: x.sharesOffered ?? o.sharesOffered,
          });
        } catch { /* details are optional */ }
        const px = x.ipoPrice ?? x.priceMid;
        x.marketCap = px && x.sharesOutstanding ? px * x.sharesOutstanding : null;
        x.spac = isSpac(x.name, px, x.description);
      }));
    }

    // Live prices for recent IPOs (used for the mood and for their own verdicts).
    await Promise.all(recent.map(async (x) => {
      if (!x.symbol) return;
      try {
        x.quote = await getQuote(x.symbol);
        x.returnPct = x.ipoPrice ? ((x.quote.price - x.ipoPrice) / x.ipoPrice) * 100 : null;
      } catch { x.quote = null; }
    }));
    const mood = await marketMood(recent);

    for (const x of [...upcoming, ...filed]) {
      x.checks = checklist(x, mood);
      x.verdict = verdictUpcoming(x, x.checks);
    }
    for (const x of recent) {
      x.checks = checklist(x, mood);
      if (x.ipoPrice && x.quote?.price) {
        const r = x.returnPct;
        x.checks.unshift(r >= 0
          ? { level: 'good', title: `Up ${r.toFixed(1)}% from its IPO price ($${x.ipoPrice.toFixed(2)})`, text: 'People who bought at the IPO are in profit, so there is less selling pressure from them.' }
          : { level: 'bad', title: `Down ${Math.abs(r).toFixed(1)}% from its IPO price ($${x.ipoPrice.toFixed(2)})`, text: 'Trading below the IPO price (a "broken IPO") is a bad sign: IPO buyers often sell on any bounce to get their money back.' });
      }
      x.tech = x.symbol && x.quote ? await analyzeSymbol(x.symbol).catch(() => null) : null;
      x.verdict = verdictListed(x, x.checks, x.tech);
    }

    const order = { BUY: 0, CONSIDER: 1, WATCH: 2, WAIT: 3, AVOID: 4 };
    const sort = (arr) => arr.sort((a, b) => (order[a.verdict.action] - order[b.verdict.action]) || (b.verdict.score - a.verdict.score));
    return { updatedAt: Date.now(), mood, upcoming: sort(upcoming), recent: sort(recent), filed: sort(filed) };
  });
}
