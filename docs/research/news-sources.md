# Research: News sources (2026-12-10)

Goal: trustworthy, non-clickbait market news at $0–30/month, as close to Bloomberg/WSJ quality as possible.
Most of the facts below come from secondary sources (comparison blogs). **Verify each one on the vendor's own pricing and terms pages before integrating it.**

## Summary: recommended stack

| Role | Source | Cost | Private app | Public site |
|---|---|---|---|---|
| **Core news feed** | **Alpaca News API (Benzinga)** | Free with an Alpaca account | ✅ | ❌ (check the terms) |
| **Primary sources** | Fed, SEC/EDGAR, BLS RSS (plus BEA, Treasury) | Free | ✅ | ✅ likely (US government works; check each site's terms) |
| **Premium headlines** | WSJ and FT RSS feeds; read the full articles through free university library subscriptions | Free | ✅ (personal use) | ❌ |
| Supplement | Finnhub company news | Free tier | ✅ | ❌ |
| Supplement | Marketaux | Free: 100 requests/day, 3 articles/request | ✅ | ❌ |
| Forecasting "buzz" features | GDELT | Free | ✅ | ✅ (aggregates only) |
| Later / optional | Tiingo News (Power plan, about $30/mo; internal use only) | $30 | ✅ | ❌ |
| Not worth it | IBKR API news (Benzinga Pro, Briefing Trader, Fly on the Wall…): paid per provider | $$ | — | — |

## Details

### Alpaca News API (Benzinga): the core feed
- All news comes directly from Benzinga, a professional trader newswire.
- **History back to 2015.** That matters for forecasting, because we can build news features and backtest them.
- WebSocket real-time stream (`wss://stream.data.alpaca.markets/v1beta1/news`), about 600–900 items a day. The historical archive averages about 130 articles a day.
- Free-plan rate limit: historically about 200 calls a minute. Verify the current figure.
- Benzinga's core news has no sentiment score of its own, so we add ours (FinBERT or Haiku).

### Primary sources: the most trustworthy, and possibly publishable
- **Federal Reserve:** RSS for press releases, speeches, research and data series (federalreserve.gov/feeds).
- **SEC:** RSS for press releases and similar; EDGAR searches can produce RSS feeds of filings (8-K and others).
- **BLS:** news release feeds, including "Latest Numbers" for the main indicators.
- Works of the US federal government are generally not copyrighted. Still to confirm: each agency's terms, and the status of third-party content they link to.

### WSJ and FT: premium quality, for personal use only
- WSJ RSS (Dow Jones): `https://feeds.content.dowjones.io/public/rss/RSSMarketsMain` (the old `feeds.a.dj.com` addresses no longer update).
- FT RSS: `https://www.ft.com/markets?format=rss`. Older FT terms allowed personal viewing but not use in a paid or commercial service.
- WSJ feed terms are not confirmed.
- Use in the **private** dashboard only: show the headline, then click through to read it with your **university library account** (many universities give students free WSJ, FT and NYT access).

### Tiingo
- About 8,000–12,000 articles a day, tagged by ticker.
- News appears to be **not included in the free tier**; it starts with Power at about $30/mo.
- Individual plans are **internal use only**: no showing the data to others.
- Verdict: an optional upgrade, not needed at the start.

### Marketaux
- Free plan: about 100 requests a day, 3 articles per request. Paid plans from about $29/mo.
- Strengths: covers many sources, tags articles with companies, offers basic sentiment.
- Verdict: a supplement for breadth, or for checking our own sentiment scores.

### IBKR API news
- Correction to the earlier chat: news through the API needs **paid subscriptions per provider**. `reqNewsProviders` lists only the sources you subscribe to.
- Verdict: skip. Alpaca gives free Benzinga news.

## Licensing consequences
- The **public site** shows only: primary-source headlines, our **own aggregate analytics** (for example counts, sentiment indices and topic trends), and links out.
- Not settled yet: whether showing **LLM summaries of licensed articles** publicly is allowed. Assume **no** until checked.

## Next steps (when we build)
1. Open a free Alpaca account and test the news endpoint and stream.
2. Collect the primary-source RSS URLs (Fed, SEC, BLS, BEA, Treasury).
3. Test the WSJ and FT RSS feeds and look up their current terms.
4. Define a source whitelist plus a quality and clickbait score.

## Sources
- Alpaca: [News API blog](https://alpaca.markets/blog/introducing-news-api-for-real-time-fiancial-news), [Historical news docs](https://docs.alpaca.markets/us/docs/historical-news-data), [Real-time news docs](https://docs.alpaca.markets/us/docs/streaming-real-time-news)
- IBKR: [TWS API news](https://interactivebrokers.github.io/tws-api/news.html), [Request news providers](https://www.interactivebrokers.com/docs/tws-api/doc/news/news-providers/request-news-providers)
- Tiingo and Marketaux: [gloom.sh Tiingo News](https://gloom.sh/alternatives/tiingo-news-api), [Adanos sentiment APIs 2026](https://adanos.org/insights/blog/best-financial-news-sentiment-apis-2026/), [Forage news APIs](https://forage.ai/blog/best-news-api/), [MarketParquet pricing](https://marketparquet.com/guides/market-data-api-pricing)
- RSS: [Feeder: WSJ RSS feeds](https://feeder.co/knowledge-base/rss-content/wall-street-journal-rss-feeds/), [Feeder: finance feeds](https://feeder.co/knowledge-base/rss-content/finance-news-rss-feeds/), [Fed feeds](https://federalreserve.gov/feeds), [SEC RSS](https://www.sec.gov/about/secrss.shtml), [BLS feeds](https://www.bls.gov/feed)
