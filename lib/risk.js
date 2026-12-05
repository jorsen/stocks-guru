// Rug-pull / pump-and-dump detector, run on daily candles.
//
// A "rug pull" (when insiders or promoters push the price up, then sell everything and crash it)
// leaves footprints on the chart: a fast run-up on unusual volume, a blow-off top (a spike that
// gets sold off), heavy-volume selling while price still looks fine, then a crash candle or a gap
// down. None of these proves manipulation, so the output is a risk level, not a verdict.

const median = (arr) => {
  const s = arr.filter((v) => Number.isFinite(v)).sort((a, b) => a - b);
  if (!s.length) return 0;
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};
const r1 = (v) => Math.round(v * 10) / 10;

// Below these average daily traded values a few big orders can move the price.
const THIN_VALUE = { USD: 1_000_000, PHP: 5_000_000, EUR: 1_000_000, GBP: 1_000_000, CAD: 1_000_000, AUD: 1_000_000 };

// Drop one-day bad prints: a close far from both neighbours, which agree with each other.
function cleanBars(c) {
  return c.filter((x, i) => {
    if (i === 0 || i === c.length - 1) return true;
    const a = c[i - 1].close; const b = c[i + 1].close;
    return !(Math.abs(x.close / a - 1) > 0.2 && Math.abs(b / a - 1) < 0.05);
  });
}

export const RISK_LEVELS = ['none', 'low', 'elevated', 'high'];

export function rugRisk(candles, { symbol = '', currency = '' } = {}) {
  const none = (extra = {}) => ({ level: 'none', score: 0, phase: null, headline: '', flags: [], ...extra });
  // Currencies, indices and futures can't be rug-pulled by a promoter.
  if (/[=^]/.test(symbol)) return none();
  const c = cleanBars((candles || []).filter((x) => x && Number.isFinite(x.close) && x.close > 0 && Number.isFinite(x.high) && Number.isFinite(x.low)));
  const n = c.length;
  const allDay = /-USD$/i.test(symbol); // crypto trades 24/7, so it has no overnight gaps
  if (n < 30) return none({ tooShort: true });

  const last = c[n - 1];
  // "Normal" behaviour, measured before the last 5 days so a fresh spike doesn't skew it.
  const baseStart = Math.max(1, n - 66);
  const base = c.slice(baseStart, n - 5);
  const baseVol = median(base.map((x) => x.volume).filter((v) => v > 0));
  const typMove = Math.max(0.5, median(base.map((x, i) => Math.abs(x.close / c[baseStart + i - 1].close - 1) * 100)));
  const rv = (i) => (baseVol > 0 ? (c[i].volume || 0) / baseVol : 0);
  const days = (k) => `${k} trading day${k === 1 ? '' : 's'}`;

  const flags = [];
  let score = 0;
  const add = (pts, id, title, text) => { score += pts; flags.push({ id, pts, title, text }); };

  // 1. Pump: a fast run-up over the last 15 days, scaled to how much this stock normally moves.
  const winStart = Math.max(0, n - 15);
  let hi = winStart;
  for (let i = winStart; i < n; i++) if (c[i].high > c[hi].high) hi = i;
  let lo = Math.max(0, hi - 15);
  for (let i = lo; i <= hi; i++) if (c[i].low < c[lo].low) lo = i;
  const pumpPct = (c[hi].high / c[lo].low - 1) * 100;
  const pumpThr = Math.max(30, typMove * 12);
  // A real pump pushes into new territory; a rebound back to old highs after a drop isn't one.
  const before = c.slice(Math.max(0, lo - 60), lo);
  const priorHigh = before.length ? Math.max(...before.map((x) => x.high)) : Infinity;
  const newGround = c[hi].high >= priorHigh * (1 + Math.max(10, typMove * 4) / 100);
  let pumped = false;
  if (pumpPct >= pumpThr && hi > lo && newGround) {
    pumped = true;
    let maxRv = 0;
    for (let i = lo; i <= hi; i++) maxRv = Math.max(maxRv, rv(i));
    add(pumpPct >= pumpThr * 3 ? 45 : pumpPct >= pumpThr * 2 ? 30 : 20, 'pump', `Pumped +${r1(pumpPct)}% in ${days(hi - lo)}`,
      `The price shot up ${r1(pumpPct)}% in ${days(hi - lo)}, far faster than its usual ~${r1(typMove)}% a day. Rug pulls (insiders pumping the price, then dumping their shares) start like this.`);
    if (maxRv >= 3) {
      add(10, 'pumpVol', `Run-up on ${r1(maxRv)}× normal volume`,
        `Trading volume (number of shares traded) hit ${r1(maxRv)}× its normal level during the run-up: a crowd rushed in, which is when insiders can sell to them.`);
    }
  }

  // 2. Dump: after a pump, the price has fallen hard from the peak.
  const fromPeak = (last.close / c[hi].high - 1) * 100;
  const dumpThr = Math.max(15, typMove * 6);
  let dumping = false;
  if (pumped && fromPeak <= -dumpThr) {
    dumping = true;
    add(30, 'dump', `Down ${r1(-fromPeak)}% from the peak`,
      `It's already ${r1(-fromPeak)}% below the top it made ${days(n - 1 - hi)} ago. The dump (insiders selling out) may be underway: late buyers are left holding the bag.`);
  }

  // 3. Crash candle: one day with an unusually big drop.
  const crashThr = Math.max(10, typMove * 5);
  for (let i = n - 1; i >= Math.max(1, n - 3); i--) {
    const ret = (c[i].close / c[i - 1].close - 1) * 100;
    if (ret <= -crashThr) {
      const heavy = rv(i) >= 2;
      add(heavy ? 35 : 25, 'crash', `Crash day: ${r1(ret)}%${heavy ? ' on heavy selling' : ''}`,
        `It fell ${r1(-ret)}% in one day${i === n - 1 ? ' (today)' : ''}${heavy ? `, on ${r1(rv(i))}× normal volume (lots of shares dumped at once)` : ''}. Its normal daily move is about ${r1(typMove)}%.`);
      break;
    }
  }

  // 4. Gap down: opened far below the previous close (bad news or a big seller overnight).
  const gapThr = Math.max(6, typMove * 4);
  for (let i = n - 1; !allDay && i >= Math.max(1, n - 3); i--) {
    const gap = (c[i].open / c[i - 1].close - 1) * 100;
    if (Number.isFinite(gap) && gap <= -gapThr) {
      add(10, 'gap', `Gapped down ${r1(gap)}%`,
        `It opened ${r1(-gap)}% below the previous day's close (a gap down: buyers vanished overnight).`);
      break;
    }
  }

  // 5. Heavy-volume breakdown: closed below the lowest price of the last 20 days on big volume.
  const prior20 = c.slice(n - 21, n - 1);
  const floor20 = Math.min(...prior20.map((x) => x.low));
  if (last.close < floor20 && rv(n - 1) >= 2) {
    add(15, 'breakdown', 'Broke its 20-day floor on heavy selling',
      `It closed below its lowest price of the last 20 days on ${r1(rv(n - 1))}× normal volume: big holders are getting out.`);
  }

  // 6. Blow-off top: a spike to new highs that gets sold off (long upper wick) on huge volume.
  const top20 = Math.max(...c.slice(n - 20).map((x) => x.high));
  for (let i = n - 1; i >= n - 5; i--) {
    const x = c[i];
    const range = x.high - x.low;
    const body = Math.abs(x.close - x.open);
    const wick = x.high - Math.max(x.open, x.close);
    if (range > 0 && x.high >= top20 * 0.97 && wick >= range * 0.5 && wick >= body * 2 && rv(i) >= 2.5) {
      add(15, 'blowoff', 'Spike to the top got sold off',
        `On a ${r1(rv(i))}× volume day it spiked to a new high, then sellers pushed it back down (a long upper wick, a "blow-off top"). Someone big used the spike to sell.`);
      break;
    }
  }

  // 7. Distribution: price still near the top, but more volume on down days than up days.
  if (last.close >= top20 * 0.95) {
    let upV = 0; let downV = 0;
    for (let i = n - 10; i < n; i++) {
      if (c[i].close > c[i - 1].close) upV += c[i].volume || 0;
      else if (c[i].close < c[i - 1].close) downV += c[i].volume || 0;
    }
    if (upV > 0 && downV > upV * 1.5) {
      add(10, 'distribution', 'Quiet selling near the top',
        `Over the last 10 days, ${r1(downV / upV)}× more shares traded on down days than up days while the price still looks strong (distribution: big holders selling into strength).`);
    }
  }

  // Amplifiers: cheap or thinly traded stocks are much easier to manipulate.
  if (score >= 15) {
    if (last.close < 1 && !/-USD$/i.test(symbol)) {
      add(10, 'penny', 'Penny stock (priced under 1)',
        'Very cheap shares are easy to push around with little money, a favourite of pump-and-dump schemes.');
    }
    const thin = THIN_VALUE[currency];
    const traded = median(c.slice(n - 20).map((x) => x.close * (x.volume || 0)));
    if (thin && traded > 0 && traded < thin) {
      add(10, 'thin', 'Thinly traded',
        `Only about ${currency} ${Math.round(traded).toLocaleString()} changes hands on a typical day, so a few big orders can move the price a lot, and you may not be able to sell quickly.`);
    }
  }

  score = Math.min(100, score);
  const level = score >= 60 ? 'high' : score >= 35 ? 'elevated' : score > 0 ? 'low' : 'none';
  const crashing = dumping || flags.some((f) => f.id === 'crash' || f.id === 'breakdown');
  const phase = !flags.length ? null : crashing ? 'dump' : pumped ? 'pump' : 'distribution';
  const headline = !flags.length ? ''
    : phase === 'dump' && pumped ? 'Possible rug pull (pumped up, now being dumped)'
      : phase === 'dump' ? 'Crashing on heavy selling (possible dump)'
      : phase === 'pump' ? 'Pumped too fast (high risk of a sudden crash)'
        : 'Warning signs (big holders may be quietly selling)';
  flags.sort((a, b) => b.pts - a.pts);
  return { level, score, phase, headline, flags, peak: pumped ? c[hi].high : null, asOf: last.time };
}

// A broker doesn't recommend buying into a likely pump-and-dump: adjust the verdict.
export function applyRisk(a, risk) {
  a.risk = risk;
  const v = a.verdict;
  if (!v || !risk || (risk.level !== 'high' && risk.level !== 'elevated')) return a;
  const msg = `${risk.headline}: ${risk.flags[0]?.title || ''}`;
  if (risk.level === 'high' && (v.action === 'BUY' || (risk.phase === 'dump' && v.action === 'WAIT'))) {
    const dump = risk.phase === 'dump';
    v.action = dump ? 'AVOID' : 'WAIT';
    v.confidence = dump ? 'Low' : null;
    v.why = dump
      ? 'Possible rug pull: the price is being dumped. Don\'t buy, and protect anything you own.'
      : 'The price was pumped too fast and could crash any day. Don\'t chase it.';
    v.reasons = [msg, ...v.reasons].slice(0, 3);
    v.rugOverride = true;
  } else if (v.action === 'BUY') {
    v.confidence = v.confidence === 'High' ? 'Medium' : 'Low';
    v.reasons = [msg, ...v.reasons].slice(0, 3);
  }
  return a;
}
