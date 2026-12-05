// Prediction log: every BUY / SELL / AVOID call is saved, then checked against
// real prices as they come in (did it hit the target, the stop-loss, or neither?).
import { readFile, writeFile, rename, mkdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'data');
const FILE = path.join(DIR, 'predictions.json');

// Same rules as the backtest, so live results are comparable to the track record.
const FILL_WINDOW = 5; // bars a limit/stop order may wait before it expires
const MAX_HOLD = 20; // bars before an open trade is closed at market
const AVOID_HORIZON = 10; // bars after which an AVOID call is judged
// 1m/5m charts only keep a day or so of history, too short to follow a call to its end.
export const TRACKED_TF = new Set(['15m', '1h', '1d', '1wk']);
const ACTIVE = new Set(['waiting', 'open']);

let list = null;
let saveTimer = null;

async function load() {
  if (list) return list;
  try { list = JSON.parse(await readFile(FILE, 'utf8')); } catch { list = []; }
  return list;
}

function save() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(async () => {
    try {
      await mkdir(DIR, { recursive: true });
      const tmp = `${FILE}.tmp`;
      await writeFile(tmp, JSON.stringify(list, null, 1));
      await rename(tmp, FILE);
    } catch (e) { console.error('Could not save predictions:', e.message); }
  }, 400);
}

// Record a call, at most one active prediction per stock + timeframe, so the
// first call stands and later refreshes can't quietly rewrite it.
export async function record({ symbol, tf, quote, analysis, lastBarTime, ctx = null }) {
  const v = analysis?.verdict;
  if (!v || !['BUY', 'SELL', 'AVOID'].includes(v.action) || !TRACKED_TF.has(tf)) return;
  await load();
  if (list.some((p) => p.symbol === symbol && p.tf === tf && (ACTIVE.has(p.status) || p.barTime === lastBarTime))) return;
  const pl = analysis.plan;
  list.push({
    id: `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`,
    symbol,
    name: quote?.name || symbol,
    exchange: quote?.exchange || '',
    currency: quote?.currency || '',
    tf,
    action: v.action,
    confidence: v.confidence,
    score: analysis.score,
    signal: analysis.signal,
    reasons: (v.reasons || []).slice(0, 2),
    entryType: pl.entryType,
    price: pl.price,
    entry: pl.entry,
    stop: pl.stop,
    target1: pl.target1,
    target2: pl.target2,
    gainPct1: pl.gainPct1,
    riskPct: pl.riskPct,
    rr1: pl.rr1,
    createdAt: Date.now(),
    barTime: lastBarTime,
    status: v.action === 'AVOID' || pl.entryType === 'market' ? 'open' : 'waiting',
    // Market and news context at the time, so the agent can learn which conditions fail.
    ctx,
  });
  save();
}

// Re-evaluate one prediction from scratch against the candles after it was made.
export function evaluate(p, candles) {
  const after = candles.filter((c) => c.time > p.barTime);
  const lastClose = candles.at(-1)?.close;
  const out = { lastPrice: lastClose, checkedAt: Date.now() };

  if (p.action === 'AVOID') {
    out.livePct = lastClose != null ? ((lastClose - p.price) / p.price) * 100 : null;
    if (after.length >= AVOID_HORIZON) {
      const close = after[AVOID_HORIZON - 1].close;
      const chg = ((close - p.price) / p.price) * 100;
      return { ...out, status: chg <= 0 ? 'correct' : 'wrong', exit: close, exitTime: after[AVOID_HORIZON - 1].time, resultPct: -chg };
    }
    return { ...out, status: 'open', barsSoFar: after.length };
  }

  const dir = p.action === 'BUY' ? 1 : -1;
  let fillIdx = -1;
  let fill;
  if (p.entryType === 'market') {
    if (after.length) { fillIdx = 0; fill = after[0].open; }
  } else {
    for (let j = 0; j < Math.min(after.length, FILL_WINDOW); j++) {
      const c = after[j];
      if (p.entryType === 'limit' && (dir > 0 ? c.low <= p.entry : c.high >= p.entry)) {
        fillIdx = j; fill = dir > 0 ? Math.min(c.open, p.entry) : Math.max(c.open, p.entry); break;
      }
      if (p.entryType === 'stop' && (dir > 0 ? c.high >= p.entry : c.low <= p.entry)) {
        fillIdx = j; fill = dir > 0 ? Math.max(c.open, p.entry) : Math.min(c.open, p.entry); break;
      }
    }
  }
  if (fillIdx < 0) {
    return after.length >= FILL_WINDOW ? { ...out, status: 'expired' } : { ...out, status: 'waiting' };
  }
  out.fill = fill;
  out.fillTime = after[fillIdx].time;
  const risk = Math.abs(fill - p.stop) || 1e-9;
  const result = (exit) => ({ resultPct: ((exit - fill) * dir / fill) * 100, resultR: ((exit - fill) * dir) / risk });

  for (let j = fillIdx; j < after.length && j <= fillIdx + MAX_HOLD; j++) {
    const c = after[j];
    if (dir > 0 ? c.low <= p.stop : c.high >= p.stop) {
      const exit = j > fillIdx ? (dir > 0 ? Math.min(c.open, p.stop) : Math.max(c.open, p.stop)) : p.stop;
      return { ...out, status: 'lost', exit, exitTime: c.time, ...result(exit) };
    }
    if (dir > 0 ? c.high >= p.target1 : c.low <= p.target1) {
      return { ...out, status: 'won', exit: p.target1, exitTime: c.time, ...result(p.target1) };
    }
  }
  if (after.length > fillIdx + MAX_HOLD) {
    const c = after[fillIdx + MAX_HOLD];
    return { ...out, status: 'closed', exit: c.close, exitTime: c.time, ...result(c.close) };
  }
  return { ...out, status: 'open', livePct: result(lastClose).resultPct, liveR: result(lastClose).resultR };
}

// Check every active prediction against fresh prices.
export async function resolveAll(getChart) {
  await load();
  const active = list.filter((p) => ACTIVE.has(p.status));
  const groups = new Map();
  for (const p of active) {
    const k = `${p.symbol}|${p.tf}`;
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k).push(p);
  }
  let changed = false;
  const keys = [...groups.keys()];
  for (let i = 0; i < keys.length; i += 4) {
    await Promise.all(keys.slice(i, i + 4).map(async (k) => {
      const [symbol, tf] = k.split('|');
      try {
        const chart = await getChart(symbol, tf);
        for (const p of groups.get(k)) { Object.assign(p, evaluate(p, chart.candles)); changed = true; }
      } catch { /* try again next round */ }
    }));
  }
  if (changed) save();
}

export async function all() {
  await load();
  return [...list].sort((a, b) => b.createdAt - a.createdAt);
}

export async function clear() {
  await load();
  list = [];
  save();
}
