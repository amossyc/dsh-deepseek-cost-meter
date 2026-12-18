# DeepSeek cost meter for DSH

A local plugin for the [DeepSeek Harness](https://deepseek-harness.github.io/deepseek-harness/en/guide/quickstart) Web UI. It adds an estimated DeepSeek API cost — always showing the yuan amount plus a display currency of your choice — the price window, and the current account balance to each completed reply's footer.

**Before — stock DSH footer**

![Stock DSH reply footer showing only Usage and a 24-hour clock](docs/assets/before-stock-footer.png)

**After — current layout, shown with SGD selected (USD is the default)**

![DSH reply footer with time and Off-peak in green, native account balance, and the official CNY estimate beside the selected SGD conversion](docs/assets/after-cost-meter-hd.png)

Both screenshots are footer-only crops from a real local DSH session and are both exactly 777 px wide. The after image is a native-pixel PNG crop; it deliberately shows the persisted SGD selection with official CNY first and the selected display currency beside it.

## What it shows

To the right of the usual action icons and Usage reading, the footer shows:

```text
12:34 AM Off-peak · Balance ¥18.26 · Est. ¥0.1593 ≈ US$0.0239
```

- **12-hour local time + Peak / Off-peak window** in one closer cluster, with no dot between them. Both use the state colour: green for Off-peak, amber for Peak.
- **Current DeepSeek account balance** in its native wallet currency, refreshed from DSH's signed-in account service on startup, when the dialog opens, and about once a minute. Changing the cost display currency does not relabel the actual wallet balance.
- **Estimated cost** always showing **CNY first**, then the selected display currency when it is not CNY; **USD is the default**.

All displayed cost amounts are rounded to four decimal places, then trailing zeros and a bare decimal point are removed. The currency amounts in the footer are blue. Earlier-reply footers carrying the meter stay visible without hovering.

Click anywhere on the meter to open a DSH-style details dialog above it. It shows the selected-currency estimate, price window, reply time, the weekday/holiday reason for the window, FX details and a **Display currency** selector at the bottom. Click again, click outside, or press Escape to close. It deliberately does not repeat the model, cache-hit or token-bucket rows from DSH's own Usage button, and there is no balance-delta sanity check.

## Currencies

The selector offers all **30 currencies currently supported by Frankfurter/ECB**, including USD:

`USD EUR GBP JPY CNY SGD AUD BRL CAD CHF CZK DKK HKD HUF IDR ILS INR ISK KRW MXN MYR NOK NZD PHP PLN RON SEK THB TRY ZAR`

- USD is the default and the only default price base.
- Selecting a currency changes the displayed converted cost immediately and persists in browser localStorage (`dsh-deepseek-cost-meter.currency.v1`).
- The CNY amount always uses DeepSeek's official CNY price list.
- USD uses DeepSeek's official USD price list. USD and CNY are not a simple FX conversion of each other.
- Every other selected currency converts the official USD price using USD-based ECB reference rates. A footer for EUR therefore shows `Est. ¥0.1593 ≈ €0.0223`: CNY official on the left, EUR converted from USD on the right.
- Each option shows a representative flag, currency code and currency name. Flags are not one-to-one with countries (EUR uses the EU flag, USD is used beyond the US, etc.).
- Flag images load from `flagcdn.com` when the dialog is opened. The currency list and FX conversion still work if flag images are unavailable.

Frankfurter does not cover every world currency. Currencies outside those 30 are not offered; USD remains the safe fallback.

## Installation

Requires DeepSeek Harness with the Web client plugin API. Developed and tested on DSH **0.3.0-rc.4**.

1. Clone this repository to any local folder.
2. In DSH, open **Plugins**, choose **Add plugin**, and select that folder (or install the absolute folder path through DSH's `plugin_manager`).
3. Refresh the DSH page if the footer does not appear immediately.

No build step or npm install is needed. The bundle is `@local/dsh-deepseek-cost-meter`.

## Pricing, FX and holidays

- USD prices: DeepSeek's official [Models & pricing](https://api-docs.deepseek.com/quick_start/pricing/) page (USD table). CNY prices: [Chinese pricing page](https://api-docs.deepseek.com/zh-cn/quick_start/pricing/).
- Flash aliases `deepseek-v4-flash` and `deepseek-v4-flash-vision-exp` share the Flash table; V4 Pro prices are included too. Price tables are manual constants.
- FX uses [Frankfurter](https://frankfurter.dev/) with USD as base. One request fetches all supported rates, on each DSH startup/reopen and every 24 hours. The last good rates are cached in localStorage; offline it uses that cache or the bundled 2026-12-17 snapshot.
- Peak hours are official Mon–Fri 01:00–04:00 and 06:00–10:00 UTC, excluding Chinese public holidays. All-day holiday exceptions for the 2026–2027 State Council schedules are included; adjusted working weekends stay off-peak.
- Estimates use the reply's recorded completion time and aggregated DSH token usage. They are not invoices.

See [`docs/DETAIL.md`](docs/DETAIL.md) for formulas, sources and limitations.

## Privacy and network

The plugin is client-side and makes no additional model calls.

- A CORS-enabled `GET` to `api.frankfurter.dev` fetches exchange rates (one request per startup/day, not per currency).
- DSH's own `remote.account.getBalance` supplies the current wallet balance.
- Flag images load from `flagcdn.com` only when the details dialog is open.
- No API key is requested or stored. Account credentials remain inside DSH.
- The selected currency and FX rates are cached in localStorage. Balance values are held in memory and are not persisted.
- Old `dsh-deepseek-cost-meter.debits.v1`, `.v2` and `fx.v1` localStorage records are removed on load.

## Development

```powershell
node --check client.js
node tests/cost.mjs
```

The tests cover the 30-currency list and default USD, official USD and CNY price tables, USD-based conversion to EUR/SGD/JPY, formatting and symbols, price-window boundaries and all 2026–2027 official holiday dates, FX parsing, reactive currency switching, footer layout and the dialog/picker content. No dependencies are needed.

## License

[MIT](LICENSE).
