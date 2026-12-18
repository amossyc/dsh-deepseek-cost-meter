# DeepSeek cost meter for DSH

A local plugin for the [DeepSeek Harness](https://deepseek-harness.github.io/deepseek-harness/en/guide/quickstart) Web UI. It turns each completed reply's `Usage … tok` footer into a compact, always-visible cost line.

**Before — stock DSH footer**

![Stock DSH reply footer showing only Usage and a 24-hour clock](docs/assets/before-stock-footer.png)

**After — with the cost meter enabled**

![DSH reply footer showing Usage, Off-peak, CNY cost, SGD conversion, 12-hour time and account balance](docs/assets/after-cost-meter.png)

Both screenshots are footer-only crops from a real local DSH session — no conversation, sidebar, or account screen is included. They record an earlier layout before the deduction block was added; the current order is time → window → balance → deduction.

## What it shows

For every completed assistant reply, to the right of the usual action icons and Usage reading, the current footer order is:

- **12-hour local time + Peak / Off-peak label** joined as one compact, state-coloured cluster with no dot between them. Both are green off-peak and amber at peak; older replies include the date.
- **Current DeepSeek account balance** after the window, through DSH's signed-in account service
- **One deduction block** at the end: `Deducted ¥… ≈ S$…` followed by a per-turn sanity result. It compares the observed CNY wallet decrease with the cost implied by the displayed window.

Example: `11:35 PM Off-peak · Balance ¥22.89 · Deducted ¥1.2769 ≈ S$0.2479 ✓`.

The deducted CNY and SGD figures are rounded to four decimal places, then trailing zeros (and a bare decimal point) are removed, and both are blue. The original list-price estimate in CNY and SGD is also shown in the details dialog rather than taking space in the footer. The balance follows DSH's own two-decimal display rule.

Earlier-reply footers that carry the meter stay visible without hovering. Click anywhere on the footer meter to open a DSH-style details dialog above it; click again, press Escape, or click outside to close it.

The balance check currently appears on turns tracked while the plugin was running. The previous screenshots predate that check.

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

## Balance-delta sanity check

Before a new turn starts, the plugin keeps the last successful CNY balance read as its baseline. After the turn closes, it polls the wallet again. DeepSeek can post debits in batches for more than a minute after a turn closes, so the checker distinguishes a provisional difference from a settled one:

- an exact match is shown after the debit stays unchanged for 3.6 seconds;
- a difference is only final after the CNY total stays unchanged for 45 seconds;
- polling slows from 1.2 seconds to 5 seconds after 15 seconds, and gives up after 150 seconds.

It compares:

```text
observed deduction = CNY balance before − CNY balance after
expected cost      = DSH turn token buckets × the displayed Peak/Off-peak rates
difference         = observed deduction − expected cost
```

While the deduction is still settling, or when no trustworthy check is possible, the footer still shows the list-price estimate in both currencies: `Est. ¥0.0117 ≈ S$0.0023 · ⏳` (or `· ?` when the check is unavailable). These amounts are blue like the final deduction figures. The estimate is replaced by the observed wallet deduction once a check completes.

Both the topped-up and bonus CNY wallets are included. A match is within ±¥0.000001. The compact footer uses `⏳` while checking, `✓` for a match, `· ≠ Est. ¥…` for an amber difference, `· ⚠ window mixed` when the turn crossed a pricing boundary, and `?` when no reliable comparison is available. Click the meter to open a formatted dialog with the full status explanation, price window and reply time, original CNY/SGD estimate, before/after top-up and bonus wallets, actual deduction and its SGD equivalent, difference, price-window reason, FX source and holiday-calendar note. It deliberately does not repeat the model, cache-hit or token-bucket rows already available from DSH's own Usage button.

The check is marked inconclusive if there was another active turn, the balance rose, no debit appeared within 150 seconds, the pre-turn baseline was missing or stale, or the turn crossed a pricing-window boundary. A difference is a sanity warning, not proof of overcharging: external API activity, promotional pricing or a changed price table can also explain it. Final check results (including the before/after CNY amounts) are kept in browser `localStorage` (`dsh-deepseek-cost-meter.debits.v2`, last 100); checks in progress are not persisted. Results from the earlier v1 timing heuristic are discarded.

## Privacy and network

The plugin is client-side. It adds two kinds of read to the existing DSH Web session:

- a CORS-enabled `GET` to `api.frankfurter.dev` for exchange rates;
- DSH's own `remote.account.getBalance` call for the signed-in account.

No API key is requested or stored. Account credentials stay inside DSH. FX rates and completed sanity-check results are cached in local storage; active balance state is held in memory.

## Development

```powershell
node --check client.js
node tests/cost.mjs
```

The tests cover price-window boundaries (including UTC→Singapore time and all official 2026–2027 holiday rest dates), CNY and SGD arithmetic, footer order and blue currency spans, formatting, the 12-hour clock, FX response parsing, rate-store notifications, balance formatting and the balance-delta state machine including late-arriving partial charges. No dependencies are needed for development.

## License

[MIT](LICENSE).
