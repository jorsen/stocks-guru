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
| Philippines (PSE) | `JFC.PS`, `SM.PS`, `BDO.PS` | `.PS` |
| Crypto / FX / Futures | `BTC-USD`, `EURUSD=X`, `GC=F` | |

To add your own market list, edit [lib/presets.js](lib/presets.js).

### Philippine stocks

Yahoo Finance doesn't carry PSE stocks, so [lib/pse.js](lib/pse.js) uses two other sources:

- **PSE Edge** (`edge.pse.com.ph`), the exchange's official site, for daily price history.
- **Phisix API** for delayed live prices on every PSE stock, fetched in one request.

Differences from other markets:

- Only Daily and Weekly charts are available, because PSE doesn't publish free intraday data.
- Volume is estimated from PSE's daily traded value (₱ value ÷ close).
- The position sizer rounds orders down to whole PSE board lots.
- Bearish setups read as "sell / avoid", because retail traders generally can't short on the PSE.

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

### How the broker logic decides

- **Entry tactic.** If price has stretched more than 1.5 ATR beyond the 20 EMA, or RSI is extreme, the plan says to wait for a pullback with a limit order. If price is right under resistance, it says to buy only on the break with a stop order. Otherwise it's a market entry.
- **Higher-timeframe check.** Daily signals are checked against the weekly chart, and hourly signals against the daily. A counter-trend setup loses one grade and is ranked lower.
- **Candlestick patterns.** Engulfing, hammer, shooting star, morning and evening star, and doji all feed into the Structure score.
- **Track record.** The same rules are replayed bar by bar over the last ~250 candles of each stock: enter as the plan says, exit at the stop (checked first), at T1, or after 20 bars. The result is win rate, average R and profit factor.
- **Verdict.** Each stock gets one action: BUY, SELL (short), AVOID (bearish where shorting isn't available), or WAIT. Confidence is High, Medium or Low, based on signal strength, R:R, higher-timeframe agreement and the track record.

### UI modes

- **Beginner** (default): a "What to do now" card with numbered steps and exact prices, plain-English labels, and a simple chart.
- **Pro:** adds RSI/MACD panels, EMA 200, VWAP, Bollinger Bands, indicator tables, plan details and the trade-by-trade backtest.

You can set price alerts from any plan price (🔔). They trigger a pop-up, a sound and a desktop notification while the page is open.

### Rug-pull alerts

[lib/risk.js](lib/risk.js) looks for pump-and-dump footprints on the daily chart:
- a fast run-up into new highs on unusual volume
- a fall from that peak
- crash days and gap downs
- a heavy-volume break below the 20-day low
- a blow-off top (a spike to a new high that gets sold off)
- more volume on down days than up days near the top

Penny stocks and thinly traded stocks score extra. The thresholds scale with how much each stock normally moves. One-day bad prints are dropped first. Currencies, indices and futures are skipped.

The result is a level (none / low / elevated / high) and a phase (pump, dump or distribution):
- **Where it shows:** a banner on the "What to do now" card, a "rug risk" badge in the scanner, and the Rug-pull alerts card.
- **Effect on the verdict:** high risk turns a BUY into WAIT during a pump, or AVOID during a dump. Elevated risk lowers a BUY's confidence.
- **Notifications:** every 3 minutes the page checks the watchlist, the scanner list, the open stock and the alert symbols. It sends a pop-up, a sound and a desktop notification, once per stock and level every 3 days. Many warnings at once are grouped into one notice. Notifications only fire while the page is open.

## Fundamentals agent

The page at `/agent` (and a card on the trading desk) reads the business behind a stock. It gives an outlook for the next 1–3 months, lists what's coming, and says how to be ready for both the good case and the bad case.

**What it reads**
- **Fundamentals** ([lib/fundamentals.js](lib/fundamentals.js)):
  - **Philippine stocks:** PSE Edge company pages. These give the latest annual and quarterly financials, from which it computes trailing P/E, P/B, sales and profit growth, ROE, debt-to-equity and the current ratio. It also reads free float and the disclosure list, including insider-trading filings.
  - **Other stocks:** Yahoo Finance, which adds analyst targets, earnings dates, earnings surprises, dividends and rating changes.
- **News** ([lib/news.js](lib/news.js)): Google News, Yahoo headlines and PSE disclosures from the last 30 days. Each headline is scored good, bad or neutral with a finance word list, and tagged by type (earnings, legal, distress, dilution and so on).
- **Chart and market:** the desk's daily analysis, plus the trend of the market index (PSEi, S&P 500 and others). Yahoo has no PSEi history, so the app rebuilds it from its 30 member stocks, scaled to the real index level.

**How it decides**
- **Weights:** fundamentals 50%, news 30%, chart 20%.
- **Adjustments:** crash warnings, a falling market, and serious recent news such as filing delays, fraud or guidance cuts. Serious news can outweigh good numbers.
- **Confidence caps:** confidence is capped before an earnings report and when the call is bullish against a falling market.

**How it learns from its mistakes** ([lib/learning.js](lib/learning.js))
- **Grading:** every outlook is saved to `data/agent-calls.json`, one open outlook per stock. After 20 trading days it's graded: bullish is right if the price rose, bearish if it fell, neutral if it stayed within ±5%.
- **Mistake reviews:** every wrong call gets a review of why it failed, covering both the agent's outlooks and the desk's chart calls. Possible causes:
  - the whole market moved
  - news came out after the call
  - the stop-loss was too tight (price later reached the target)
  - the call went against the market trend
  - the stock was overheated
  - the stock was expensive
  - the call was low confidence
  - plain noise
- **Lessons:** when a kind of call is right clearly less often than normal, it becomes a lesson. Examples are "buying with a stop closer than 2% on PSE stocks" or "bullish before earnings".
  - **Evidence:** lessons come from live calls (counted double) plus a replay of the chart engine over the past year on the PSEi and US lists, graded with the live rules.
  - **Effect:** matching lessons lower the agent's own confidence. On the desk they show as "🧠 Lesson from past mistakes" and lower the chart call's confidence when the evidence is strong (at least 10 calls, right 35% of the time or less).
  - **Context saved:** chart predictions now store their context (market trend, RSI, news tone, fundamentals label), so lessons can learn which conditions fail.
- **Radar:** what's coming on your watchlist. The desk can notify you about big good or bad news from the last 24 hours and events in the next 2 days.

**Deep research with Claude (optional).** The "Deep research with Claude" button runs `claude-opus-5-5` with live web search. It gets all of the data above plus the agent's lessons and past mistakes on that stock, and writes a full report: stance, what's coming with if-good and if-bad plans, news it found, and a reflection on its past mistakes.
- **Setup:** run `ant auth login` (or set `ANTHROPIC_API_KEY`) and restart the app.
- **Cost:** about $0.10–$0.50 per report. Reports are cached for 6 hours in `data/agent-deep.json`.
- **Turn it off:** set `AGENT_LLM=off`. Everything else works without it.

## Predictions page

The page at `/predictions` is a permanent log of every BUY, SELL or AVOID call the app makes on the 15m, 1H, daily or weekly charts. Calls are saved to `data/predictions.json`, which is git-ignored.

- **One call at a time:** each stock and timeframe can have only one active call. The first call stands, and later refreshes can't rewrite it.
- **Checked against real prices:** every 3 minutes, and whenever the page is opened, each open call is checked against the latest prices using the same rules as the backtest:
  - **BUY / SELL:** Won (Target 1 hit first), Lost (stop-loss hit first), Timed out (closed after 20 candles), or Expired (a limit or stop order never filled within 5 candles).
  - **AVOID:** Correct if the price is lower 10 candles later, Wrong if it's higher.
- **What it shows:** overall hit rate and average result per trade, plus accuracy broken down by confidence level, action and market.

## IPO center

The page at `/ipos` lists US IPOs from the Nasdaq IPO calendar: upcoming, recently listed (last ~3 months) and just filed. Results are cached for 10 minutes and deal details for 12 hours.

Each IPO is rated with a checklist that looks at:
- whether it's a SPAC
- the size of the offer
- whether the price is below $5
- which exchange tier it lists on
- how much of the company is sold to the public (the float)
- how much insiders are selling
- its valuation compared with its headcount
- the IPO market mood (the average return of recent IPOs since listing)
- when its lock-up ends

How the rating works:
- **Upcoming:** CONSIDER, WAIT or AVOID.
- **Filed:** WATCH, WAIT or AVOID. These have no price yet, so they never get CONSIDER.
- **Recently listed:** the stock also runs through the chart engine (daily chart, or hourly if it's too new). It's rated BUY only when the chart says BUY and the price is above the IPO price. A "broken IPO" more than 25% below its IPO price is rated AVOID unless the chart turns bullish.

Philippine IPOs aren't covered, because the PSE has no free machine-readable IPO feed. Once a new PSE stock lists, it works on the trading desk like any other `.PS` symbol.

## VUL planner

The page at `/vul` tracks VUL (variable universal life) funds such as PRULink and plans each month's premium. It switches between English and casual Tagalog.

- **Your funds:** units × unit price for each fund. You type the prices in, or paste the Fund holdings text from your insurer's app, because VUL funds have no free price feed. Everything is saved in the browser (localStorage) only.
- **Monthly plan:** pick a risk level (Safer, Balanced, Aggressive) or set your own target %. Type your monthly premium, and the plan sends it to the funds that are furthest below target, rounded to the steps your policy allows (1%, 5% or 10%). If a fund is so far over target that premiums alone would take more than a year to fix it, it suggests a fund switch.
- **Fund switch:** matches the PRULink "Fund switch" screen. "Switch from" gives the switch-out % for each fund that is over target, and "Switch to" gives how to split that money among the funds that are under target. You can fix the mix all the way or halfway, and click any number to copy it. There's a minimum peso amount per fund switched out (₱10,000 by default, the plan's PRULink minimum), and you can change it. Any fund below the minimum is left out. If no fund meets it, the page says a switch won't work and estimates how many months the monthly premium plan will take instead.
- **Switch simulator:** a live copy of the app's Fund switch steps. "Switch from" has a % box, an All button and a trash icon; "Switch to" has a Select button and % boxes. A fund can't be in both lists. Peso amounts, the remainder, the per-fund minimum and the mix after the switch all update as you type. It warns when the app would accept a switch that moves you away from your targets.
- **Premium allocation:** the monthly split laid out like the app's screen, with click-to-copy numbers.
- **Market mood:** the PSEi and the S&P 500 in pesos (`/api/vul/market`). An optional buy-the-dip setting adds up to 10 points to a market that is 10% or more below its 1-year high.
- **Monthly log:** save a snapshot each month to see how the value changes.

## Layout

```
server.js            HTTP server and JSON API (/api/chart, /api/scan, /api/agent, /api/predictions, ...)
lib/market.js        Yahoo Finance data, caching, market state
lib/indicators.js    EMA, RSI, MACD, Bollinger, ATR, Stochastic, OBV, VWAP, swing points
lib/analysis.js      Scoring engine, key levels, trade plan
lib/risk.js          Rug-pull / crash detector
lib/fundamentals.js  Company financials (PSE Edge, Yahoo Finance)
lib/news.js          News + PSE disclosures, headline scoring
lib/agent.js         Fundamentals agent (rules engine + optional Claude deep research)
lib/learning.js      Grading, mistake reviews, lessons, past-year replay
public/              UI (TradingView Lightweight Charts)
```

## Disclaimer

This is an educational tool, not financial advice. The signals are purely technical and can be
wrong. Some exchanges' data is delayed by 15–20 minutes.
