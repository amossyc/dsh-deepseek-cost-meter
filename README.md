# DeepSeek cost meter for DSH

A local plugin for the [DeepSeek Harness](https://deepseek-harness.github.io/deepseek-harness/en/guide/quickstart) Web UI. It adds an estimated DeepSeek API cost in CNY and SGD, the price window, and the current account balance to each completed reply's footer.

**Before — stock DSH footer**

![Stock DSH reply footer showing only Usage and a 24-hour clock](docs/assets/before-stock-footer.png)

**After — an earlier version of the meter, before the layout changed**

![DSH reply footer with Off-peak, CNY and SGD, time and account balance](docs/assets/after-cost-meter.png)

Both screenshots are footer-only crops from a real local DSH session. They predate later footer-order changes; see the current layout below.

## What it shows

To the right of the usual action icons and Usage reading, the current footer shows:

```text
12:34 AM Off-peak · Balance ¥18.26 · Est. ¥0.0179 ≈ S$0.0035
```

- **12-hour local time + Peak / Off-peak window** in one closer cluster, with no dot between them. Both use the state colour: green for Off-peak and amber for Peak.
- **Current DeepSeek account balance**, refreshed from DSH's signed-in account service on startup and about once a minute.
- **Estimated cost**, `Est. ¥… ≈ S$…`, calculated from the completed turn's token usage at DeepSeek's CNY list prices and converted using ECB reference FX rates.

Click anywhere on the meter to open a DSH-style details dialog above it. It shows the price window, reply time, estimated CNY and SGD, the weekday/holiday reason for the window, and FX source/rate date. Click the trigger again, click outside, or press Escape to close it. It deliberately does **not** repeat the model, cache-hit or token-bucket rows from DSH's own Usage popup.

Earlier-reply footers carrying the meter stay visible without hovering. There is **no** balance-delta sanity check or debit-verification badge.

## Installation

Requires DeepSeek Harness with the Web client plugin API. Developed and tested on DSH **0.3.0-rc.4**.

1. Clone this repository to any local folder.
2. In DSH, open **Plugins**, choose **Add plugin**, and select that folder (or install the absolute folder path through DSH's `plugin_manager`).
3. Refresh the DSH page if the footer does not appear immediately.

No build step or npm install is needed. The bundle is `@local/dsh-deepseek-cost-meter`.

## Pricing and currencies

- Token prices: DeepSeek's official [Models & pricing](https://api-docs.deepseek.com/quick_start/pricing/) page, **CNY table**. Flash is the main tested route; the V4 Pro CNY table is included too. Flash aliases are recognised.
- The public CNY price table is a manual constant in `client.js`; it is not scraped.
- Both displayed currencies are currently **fixed to CNY and SGD**. The SGD amount is a conversion for display; it is not a native SGD price list. Other-country users can edit the currency constants, but there is no in-app currency selector yet.
- FX comes from [Frankfurter](https://frankfurter.dev/) using ECB reference rates: USD/CNY and USD/SGD give the CNY→SGD cross-rate. It refreshes on each DSH start/reopen and every 24 hours, and caches the last good rates in browser localStorage.
- Displayed amounts are rounded to four decimal places, then trailing zeros and a bare decimal point are removed. Currency amounts in the footer are blue.
- Peak hours are official Mon–Fri 01:00–04:00 and 06:00–10:00 UTC, excluding Chinese public holidays. All-day holiday exceptions for the official 2026–2027 State Council schedules are included; adjusted working weekends stay off-peak as weekends.

Estimates use the turn's recorded completion time and aggregated DSH token usage. They are not invoices. See [`docs/DETAIL.md`](docs/DETAIL.md) for formulas, sources and limitations.

## Privacy and network

The plugin is client-side and makes no additional model calls.

- A CORS-enabled `GET` to `api.frankfurter.dev` fetches exchange rates.
- DSH's own `remote.account.getBalance` supplies the current wallet balance.
- No API key is requested or stored. Account credentials remain inside DSH.
- FX rates are cached in localStorage. Balance values are held in memory and are not persisted.
- Old `dsh-deepseek-cost-meter.debits.v1` and `.v2` localStorage records are removed on load.

## Development

```powershell
node --check client.js
node tests/cost.mjs
```

The tests cover price-window boundaries (including UTC→Singapore time and all official 2026–2027 holiday dates), adjusted working weekends, CNY/SGD arithmetic and formatting, FX parsing and rate storage, balance formatting, footer ordering and the clickable dialog content. No dependencies are needed.

## License

[MIT](LICENSE).
