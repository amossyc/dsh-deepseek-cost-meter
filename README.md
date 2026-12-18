# DeepSeek cost meter for DSH

A local plugin for the [DeepSeek Harness](https://deepseek-harness.github.io/deepseek-harness/en/guide/quickstart) Web UI. It turns each completed reply's `Usage … tok` footer into a compact, always-visible cost line.

**Before — stock DSH footer**

![Stock DSH reply footer showing only Usage and a 24-hour clock](docs/assets/before-stock-footer.png)

**After — with the cost meter enabled**

![DSH reply footer showing Usage, Off-peak, CNY cost, SGD conversion, 12-hour time and account balance](docs/assets/after-cost-meter.png)

Both screenshots are footer-only crops from a real local DSH session — no conversation, sidebar, or account screen is included. The second footer reads, in part, `Off-peak · ¥1.277 ≈ S$0.248 · 11:35 PM · Balance ¥22.89`.

## What it shows

For every completed assistant reply, to the right of the usual action icons and Usage reading:

- **Peak / Off-peak** price window, green for off-peak and amber for peak
- **Estimated cost in Chinese yuan** at DeepSeek's official CNY list prices
- **Estimated SGD conversion** (both currency amounts blue)
- **12-hour local time** with AM/PM; older replies include the date
- **Current DeepSeek account balance** at the far right, through DSH's signed-in account service

Both currency amounts are rounded to four decimal places, then trailing zeros (and a bare decimal point) are removed. The balance follows DSH's own two-decimal display rule.

Earlier-reply footers that carry the meter stay visible without hovering. The plugin also shows a detailed price/token/FX breakdown in the footer's hover tooltip.

## Installation

Requires DeepSeek Harness with the Web client plugin API. Developed and tested on DSH **0.3.0-rc.4**.

1. Clone this repository to any local folder.
2. In DSH, open **Plugins**, choose **Add plugin**, and select that folder (or install the absolute folder path through DSH's `plugin_manager`).
3. Refresh the DSH page once if the footer does not appear immediately.

There is no build step and no package to install. The bundle is `@local/dsh-deepseek-cost-meter`; its host half is empty and the Client module registers the footer entry in `conversation.chat.assistant-actions`.

## Pricing and FX

- Token prices: DeepSeek's official [Models & pricing](https://api-docs.deepseek.com/quick_start/pricing/) page, CNY table. Flash is the main tested route; the V4 Pro CNY table is included too. DeepSeek Flash aliases are recognised.
- Input and output are priced per million tokens. DSH's disjoint cache-read, uncached-input, cache-write and output buckets are used. Cache writes are treated as input at the cache-miss price, as DeepSeek has no separate published cache-write rate.
- FX comes from [Frankfurter](https://frankfurter.dev/) (ECB reference rates): USD/CNY and USD/SGD give the CNY→SGD cross-rate.
- FX refreshes on every DSH Web client start/reopen and every 24 hours while open. The last good rates are cached in browser `localStorage`; an offline failure keeps those, or the bundled 17 Dec 2026 snapshot on first run.
- The CNY token price table and annual holiday calendar are **manual constants**, not scraped. FX updates automatically; DeepSeek prices and holiday dates do not. The holiday list currently covers 2026–2027.
- Peak is the official Mon–Fri 01:00–04:00 and 06:00–10:00 UTC (09:00–12:00 and 14:00–18:00 Singapore time), **excluding Chinese public holidays**. All-day holiday exceptions for the official 2026 and 2027 State Council schedules are included; adjusted working weekends remain off-peak as weekends.

See [`docs/DETAIL.md`](docs/DETAIL.md) for formulas and the full list of limitations. This is an estimate at public list prices, **not an invoice**.

## Privacy and network

The plugin is client-side. It adds two kinds of read to the existing DSH Web session:

- a CORS-enabled `GET` to `api.frankfurter.dev` for exchange rates;
- DSH's own `remote.account.getBalance` call for the signed-in account.

No API key is requested or stored. Account credentials stay inside DSH. Balance values are held in memory only; only FX rates are cached in local storage.

## Development

```powershell
node --check client.js
node tests/cost.mjs
```

The tests cover price-window boundaries (including UTC→Singapore time and all official 2026–2027 holiday rest dates), CNY and SGD arithmetic, formatting, the 12-hour clock, FX response parsing, rate-store notifications and balance formatting. No dependencies are needed for development.

## License

[MIT](LICENSE).
