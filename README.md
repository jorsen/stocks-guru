# Stocks Guru

A real-time stock tracker that reads charts like a trader. It scores every symbol from its
technicals, then turns that score into a trade plan: entry, stop-loss, targets, potential gain
and reward:risk.

## Run

```bash
npm install
npm start          # http://localhost:3000   (PORT=xxxx to change)
```

Requires Node 18+. There are no API keys: data comes from Yahoo Finance's public endpoints.

## Markets

Search any Yahoo Finance symbol from the top bar. Built-in scanner lists cover:

| Market | Example | Suffix |
|---|---|---|
| US | `AAPL`, `NVDA` | none |
| London | `SHEL.L` | `.L` |
| Germany | `SAP.DE` | `.DE` |
| Tokyo | `7203.T` | `.T` |
| Hong Kong | `0700.HK` | `.HK` |
| India NSE | `RELIANCE.NS` | `.NS` (BSE: `.BO`) |
| Canada | `RY.TO` | `.TO` |
| Australia | `BHP.AX` | `.AX` |
| Crypto / FX / Futures | `BTC-USD`, `EURUSD=X`, `GC=F` | |

To add your own market list, edit [lib/presets.js](lib/presets.js).

## How a signal is built

The score runs from -100 to +100 and is the sum of four parts:

| Factor | Weight | What it looks at |
|---|---|---|
| Trend | ±30 | Price vs EMA 20/50/200, EMA alignment and slope, session VWAP (intraday) |
| Momentum | ±25 | RSI zone and direction, MACD histogram and crossovers, Stochastic crosses |
| Volume | ±15 | Relative volume (projected for the live bar), OBV direction |
| Structure | ±20 | 20-bar breakouts and breakdowns, support/resistance proximity, Bollinger stretch |

The score maps to a signal: ≥ 50 is STRONG BUY, ≥ 20 BUY, -19 to 19 NEUTRAL, ≤ -20 SELL, ≤ -50 STRONG SELL.

**Trade plan.** The stop goes just beyond the nearest support or resistance zone. If that zone
is more than 2.5× ATR away, a 2× ATR volatility stop is used instead. Targets are the next
opposing zones that pay at least 1R, capped at 3R or 4 ATR for T1 and 5R or 6 ATR for T2.

**Setup grade:**
- **A:** score ≥ 50 and reward:risk ≥ 2
- **B:** score ≥ 35 and reward:risk ≥ 1.5
- **C:** actionable, but the edge is weaker
- **D:** reward:risk below 1

**Scanner ranking.** "Best opportunity" is upside to T1 × conviction × min(R:R, 3)/3.

## Layout

```
server.js            HTTP server and JSON API (/api/chart, /api/scan, /api/quote, /api/search)
lib/market.js        Yahoo Finance data, caching, market state
lib/indicators.js    EMA, RSI, MACD, Bollinger, ATR, Stochastic, OBV, VWAP, swing points
lib/analysis.js      Scoring engine, key levels, trade plan
public/              UI (TradingView Lightweight Charts)
```

## Disclaimer

This is an educational tool, not financial advice. The signals are purely technical and can be
wrong. Some exchanges' data is delayed by 15–20 minutes.
