// Company news: Google News (works for PH and global companies), Yahoo Finance headlines and
// PSE Edge disclosures. Each headline is scored good / bad / neutral with a finance word list
// and tagged by type (earnings, dividend, lawsuit, ...), so the agent can see what's coming.
import { isPse } from './pse.js';

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36';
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
const decode = (s) => s.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
  .replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'").replace(/&#(\d+);/g, (_, n) => String.fromCharCode(n)).trim();

// Company name as people search for it: "Jollibee Foods Corporation" -> "Jollibee Foods".
export function searchName(name, symbol) {
  const n = String(name || '').replace(/[,.]/g, ' ')
    .replace(/\b(Inc|Incorporated|Corp|Corporation|Company|Co|Holdings?|Ltd|Limited|PLC|S\.?A|N\.?V|AG|SE|Group|Class [A-Z])\b/gi, '')
    .replace(/\s+/g, ' ').trim();
  return n.length >= 3 ? n : symbol.replace(/\.[A-Z]+$/, '');
}

// ---------------------------------------------------------------------------
// Headline scoring
// ---------------------------------------------------------------------------
const GOOD = [
  [/\b(beats?|tops?|exceeds?|surpass(es)?) (estimates|forecasts|expectations)\b/i, 3, 'earnings'],
  [/\brecord (profit|income|earnings|revenue|sales|high)\b/i, 3, 'earnings'],
  [/\b(profit|income|earnings|net income|revenue|sales)s? (up|rise|rises|rose|jump(s|ed)?|surge(s|d)?|grow(s|th)?|climb(s|ed)?|soar(s|ed)?)\b/i, 2, 'earnings'],
  [/\b(nets|posts|books|reports) (₱|p|php|\$)?[\d.,]+ ?(b|m|bn|billion|million)?\b.*\b(profit|income)\b/i, 1, 'earnings'],
  [/\braises? (guidance|outlook|forecast|target)\b/i, 3, 'guidance'],
  [/\bupgrade[sd]?\b|\bto buy\b|\boutperform\b|\boverweight\b/i, 2, 'analyst'],
  [/\b(buyback|share repurchase|buy back)\b/i, 2, 'buyback'],
  [/\b(special |cash |higher |raises? )?dividends?\b/i, 1, 'dividend'],
  [/\b(wins?|won|secures?|lands?|awarded) .*\b(contract|deal|order|project|bid)\b/i, 2, 'contract'],
  [/\b(approv(al|ed|es)|clearance|green ?light)\b/i, 1, 'approval'],
  [/\b(expan(d|ds|sion)|opens? \d+|new (stores?|plant|branches))\b/i, 1, 'expansion'],
  [/\b(partner(ship)?|joint venture|alliance|teams? up)\b/i, 1, 'deal'],
  [/\b(rall(y|ies)|surges?|soars?|jumps?|gains?|climbs?|rebounds?|hits? (record|all-time) high)\b/i, 1, 'price'],
  [/\bstrong (demand|growth|results|quarter)\b/i, 2, 'earnings'],
  [/\baccelerat\w*\b.*\bgrowth\b|\bgrowth accelerat/i, 2, 'earnings'],
];
const BAD = [
  [/\b(miss(es|ed)?|falls? short of|below) (estimates|forecasts|expectations)\b/i, 3, 'earnings'],
  [/\b(profit|income|earnings|net income|revenue|sales)s? (down|fall(s|en)?|fell|drop(s|ped)?|decline(s|d)?|slump(s|ed)?|plunge(s|d)?|slide(s|d)?|shrink(s)?|dip(s|ped)?)\b/i, 3, 'earnings'],
  [/\b(net )?loss(es)?\b(?! of (appetite|confidence))/i, 2, 'earnings'],
  [/\b(cuts?|lowers?|slashes?|withdraws?) (guidance|outlook|forecast|dividend|target)\b/i, 3, 'guidance'],
  [/\bdowngrade[sd]?\b|\bto sell\b|\bunderperform\b|\bunderweight\b/i, 3, 'analyst'],
  [/\b(lawsuits?|sued|sues|class action|litigation)\b/i, 3, 'legal'],
  [/\b(prob(e|es|ed|ing)|investigation|investigat(es|ed|ing)|subpoena|raid(ed)?|charged|indicted)\b/i, 3, 'legal'],
  [/\b(delays?|delayed|postpones?|late) (its )?((quarterly|annual|10-?q|10-?k|sec|financial) )?(report|filing|results|statements?)\b/i, 4, 'distress'],
  [/\bmaterial weakness(es)?\b|\binternal controls?\b.*\b(weak|fail)/i, 4, 'distress'],
  [/\b(fraud|scandal|accounting irregularit|restat(e|es|ement))\b/i, 4, 'legal'],
  [/\b(fines?d?|penalt(y|ies)|sanction(s|ed)?)\b/i, 2, 'legal'],
  [/\b(bankrupt(cy)?|insolven(t|cy)|default(s|ed)?|receivership|rehabilitation)\b/i, 5, 'distress'],
  [/\b(delist(ed|ing)?|trading (halt|suspension)|suspend(s|ed)? trading)\b/i, 5, 'distress'],
  [/\b(recalls?|outage|breach|hack(ed)?|cyberattack)\b/i, 2, 'operations'],
  [/\b(layoffs?|lay off|job cuts|retrench(ment)?|closes? (stores|plants?))\b/i, 2, 'operations'],
  [/\b(resign(s|ed|ation)?|steps? down|ousted|exits?)\b.*\b(ceo|cfo|chair(man)?|president|chief)\b|\b(ceo|cfo|chair(man)?|president)\b.*\b(resign(s|ed)?|steps? down|ousted)\b/i, 2, 'management'],
  [/\b(share sale|stock offering|follow-on offering|stock rights offering|placement|dilut(e|ion|ive))\b/i, 2, 'dilution'],
  [/\b(plunges?|slumps?|tumbles?|sinks?|crash(es)?|sell-?off|hits? (\d+-(year|month)|record) low)\b/i, 2, 'price'],
  [/\b(warns?|warning|headwinds?|weak(er|ness)? (demand|sales|results))\b/i, 2, 'guidance'],
];
const FUTURE = /\b(to report|will report|set to|ahead of|expected to|plans? to|eyes|seeks?|targets?|to hold|to declare|to list|scheduled|upcoming|next week|next month|IPO|tender offer|stockholders'? meeting|annual meeting|ex-date|record date)\b/i;

export function scoreHeadline(title) {
  let good = 0; let bad = 0; const tags = new Set();
  for (const [re, w, tag] of GOOD) if (re.test(title)) { good += w; tags.add(tag); }
  for (const [re, w, tag] of BAD) if (re.test(title)) { bad += w; tags.add(tag); }
  // "profit down despite record sales": the bad part usually decides the market reaction.
  const net = good - bad * 1.2;
  const tone = net >= 1 ? 'good' : net <= -1 ? 'bad' : 'neutral';
  const strength = Math.max(good, bad);
  const impact = strength >= 4 || tags.has('distress') ? 'high' : strength >= 2 ? 'medium' : 'low';
  return { tone, score: Math.round(net * 10) / 10, impact, tags: [...tags], future: FUTURE.test(title) };
}

// Official PSE disclosures have fixed titles; map the important ones.
function scoreDisclosure(title) {
  const t = title.toLowerCase();
  if (/cash dividend|stock dividend|declaration of dividend/.test(t)) return { tone: 'good', impact: 'medium', tags: ['dividend'] };
  if (/share buy-?back|buyback/.test(t)) return { tone: 'good', impact: 'medium', tags: ['buyback'] };
  if (/beneficial ownership|change in shareholdings/.test(t)) return { tone: 'neutral', impact: 'low', tags: ['insider'] };
  if (/quarterly report|annual report|financial statement/.test(t)) return { tone: 'neutral', impact: 'medium', tags: ['earnings'] };
  if (/stock rights offering|follow-on|placement|issuance of shares/.test(t)) return { tone: 'bad', impact: 'medium', tags: ['dilution'] };
  if (/resignation|retirement of/.test(t)) return { tone: 'bad', impact: 'low', tags: ['management'] };
  if (/suspension|delisting|trading halt/.test(t)) return { tone: 'bad', impact: 'high', tags: ['distress'] };
  if (/material information|press release|clarification/.test(t)) return { tone: 'neutral', impact: 'medium', tags: ['announcement'] };
  if (/stockholders'? meeting|notice of/.test(t)) return { tone: 'neutral', impact: 'low', tags: ['meeting'] };
  return { tone: 'neutral', impact: 'low', tags: [] };
}

// ---------------------------------------------------------------------------
// Sources
// ---------------------------------------------------------------------------
async function googleNews(query, ph) {
  const loc = ph ? 'hl=en-PH&gl=PH&ceid=PH:en' : 'hl=en-US&gl=US&ceid=US:en';
  const res = await fetch(`https://news.google.com/rss/search?q=${encodeURIComponent(`${query} when:30d`)}&${loc}`, { headers: { 'User-Agent': UA } });
  if (!res.ok) throw new Error(`Google News ${res.status}`);
  const xml = await res.text();
  return [...xml.matchAll(/<item>([\s\S]*?)<\/item>/g)].map((m) => {
    const it = m[1];
    const get = (tag) => decode(it.match(new RegExp(`<${tag}[^>]*>([\\s\\S]*?)</${tag}>`))?.[1] || '');
    const source = get('source');
    let title = get('title');
    if (source && title.endsWith(` - ${source}`)) title = title.slice(0, -(source.length + 3));
    return { title, source, url: get('link'), date: Date.parse(get('pubDate')) || null, kind: 'news' };
  }).slice(0, 25);
}

async function yahooNews(symbol) {
  const res = await fetch(`https://query2.finance.yahoo.com/v1/finance/search?q=${encodeURIComponent(symbol)}&newsCount=12&quotesCount=0`, { headers: { 'User-Agent': UA } });
  if (!res.ok) return [];
  const j = await res.json();
  return (j.news || [])
    .filter((n) => !n.relatedTickers || n.relatedTickers.includes(symbol))
    .map((n) => ({ title: n.title, source: n.publisher, url: n.link, date: n.providerPublishTime ? n.providerPublishTime * 1000 : null, kind: 'news' }));
}

export async function getNews(symbol, { name, disclosures = [] } = {}) {
  return cached(`news:${symbol}`, 20 * 60_000, async () => {
    const ph = isPse(symbol);
    const q = searchName(name, symbol);
    const query = ph ? `"${q}"` : `"${q}" OR ${symbol.replace(/\..*$/, '')} stock`;
    const [g, y] = await Promise.all([
      googleNews(query, ph).catch(() => []),
      ph ? [] : yahooNews(symbol).catch(() => []),
    ]);
    const seen = new Set();
    // Keep only headlines that actually name the company or its ticker.
    const escape = (w) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const named = new RegExp(`\\b(${[q.split(' ')[0], symbol.replace(/\..*$/, '')].map(escape).join('|')})\\b`, 'i');
    const items = [...g, ...y]
      .filter((n) => n.title && n.title.length <= 220 && !/^(facebook|instagram|tiktok|x|twitter|youtube)$/i.test(n.source || '') && named.test(n.title) && !seen.has(n.title.toLowerCase().slice(0, 60)) && seen.add(n.title.toLowerCase().slice(0, 60)))
      .map((n) => ({ ...n, ...scoreHeadline(n.title) }));
    const disc = disclosures.map((d) => ({ ...d, source: 'PSE disclosure', kind: 'disclosure', future: false, score: 0, ...scoreDisclosure(d.title) }));
    const all = [...items, ...disc].sort((a, b) => (b.date || 0) - (a.date || 0));
    return { query: q, items: all.slice(0, 40), fetchedAt: Date.now() };
  });
}

// News mood over the last 30 days, recent and high-impact items weigh more: -100..100.
export function newsMood(items, now = Date.now()) {
  let sum = 0; let wsum = 0;
  const good = []; const bad = [];
  for (const n of items) {
    if (n.kind === 'disclosure' && n.tone === 'neutral') continue;
    const ageDays = n.date ? (now - n.date) / 86400_000 : 15;
    if (ageDays > 30) continue;
    const w = (n.impact === 'high' ? 3 : n.impact === 'medium' ? 2 : 1) * (ageDays <= 3 ? 2 : ageDays <= 10 ? 1.3 : 1);
    const v = n.tone === 'good' ? 1 : n.tone === 'bad' ? -1 : 0;
    sum += v * w; wsum += w;
    if (n.tone === 'good') good.push(n); else if (n.tone === 'bad') bad.push(n);
  }
  const score = wsum ? Math.round((sum / wsum) * 100) : 0;
  const label = !wsum ? 'Quiet' : score >= 35 ? 'Positive' : score >= 10 ? 'Mostly positive' : score > -10 ? 'Mixed' : score > -35 ? 'Mostly negative' : 'Negative';
  return { score, label, good: good.slice(0, 6), bad: bad.slice(0, 6), count: items.length };
}
