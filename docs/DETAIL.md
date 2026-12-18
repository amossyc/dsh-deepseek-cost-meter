# DeepSeek cost meter

Asks for no configuration. Each completed assistant reply shows, beside its built-in **Usage … tok** reading: the local 12-hour time, DeepSeek price window, current account balance, and an estimated cost in CNY and SGD.

Example:

```text
12:34 AM Off-peak · Balance ¥18.26 · Est. ¥0.0179 ≈ S$0.0035
```

## Calculation

The plugin reads DSH's existing per-turn token accounting. It uses the public DeepSeek CNY list prices (yuan per million tokens):

| Bucket | Off-peak | Peak |
| --- | ---: | ---: |
| Cache read | ¥0.02 | ¥0.04 |
| Uncached input | ¥1.00 | ¥2.00 |
| Output | ¥4.00 | ¥8.00 |

`CNY = (uncached input × miss price + cache-write input × miss price + cache-read input × hit price + output × output price) / 1,000,000`.

`SGD = CNY × (USD/SGD ÷ USD/CNY)`. DeepSeek Flash aliases `deepseek-v4-flash` and `deepseek-v4-flash-vision-exp` use the same table. The DeepSeek V4 Pro CNY table is included for that route.

This is deterministic arithmetic performed locally by the plugin from token counts DSH already recorded. It makes no model call and consumes no additional DeepSeek tokens. The only tokens involved are those used by the conversation itself.

## Automatic FX refresh

The plugin fetches `https://api.frankfurter.dev/v1/latest?base=USD&symbols=SGD,CNY`:

- on every DSH Web client start/reopen;
- once every 24 hours while the client stays open.

Frankfurter publishes ECB reference rates and includes the rate date. The latest valid USD/CNY and USD/SGD rates are saved in browser localStorage (`dsh-deepseek-cost-meter.fx.v1`). If a refresh fails, the plugin keeps the last cached good rates, or its bundled 17 December 2026 snapshot on first run.

Currency conversion refreshes automatically; the CNY token price table does not. Both displayed currencies are fixed to CNY and SGD. The SGD figure is an estimated display conversion, not a native SGD price list.

## Peak windows, weekends and Chinese public holidays

DeepSeek's [English pricing page](https://api-docs.deepseek.com/quick_start/pricing/) says peak is 01:00–04:00 and 06:00–10:00 UTC, Monday–Friday, **excluding Chinese public holidays**; all other hours are off-peak, including weekends and Chinese public holidays in full. The [Chinese pricing page](https://api-docs.deepseek.com/zh-cn/quick_start/pricing/) gives the same windows as Beijing time 09:00–12:00 and 14:00–18:00. The window comes from the reply's recorded completion time.

The plugin decides the window in this order:

1. Convert the reply time to its Asia/Shanghai calendar date. An official Chinese mainland holiday rest date is off-peak all day.
2. A UTC Saturday or Sunday is off-peak all day. A weekend made into a make-up working day by 调休 stays off-peak.
3. Otherwise the reply is peak during 01:00–04:00 or 06:00–10:00 UTC; all other times are off-peak.

DeepSeek does not publish a separate holiday-date table. The dates come from the official State Council notices:

| Year | Official holiday rest dates (Asia/Shanghai calendar) | Official notice |
| --- | --- | --- |
| 2026 | Jan 1–3; Feb 15–23; Apr 4–6; May 1–5; Jun 19–21; Sep 25–27; Oct 1–7 | [State Council notice](https://www.gov.cn/zhengce/content/202511/content_7047090.htm) |
| 2027 | Jan 1–3; Feb 5–13; Apr 3–5; May 1–5; Jun 9; Sep 15; Oct 1–7 | [State Council notice](https://www.gov.cn/zhengce/content/202611/content_7085101.htm) |

That is 33 official rest dates in 2026 and 29 in 2027. The make-up working weekends named in those notices are still handled as weekends (off-peak). This is a manual calendar covering 2026–2027; a future year needs its notice added to `CN_PUBLIC_HOLIDAYS`. It does not compute lunar-calendar dates.

## Display

The time follows the user's local clock in a 12-hour format with AM/PM. Today's replies show just the time; older replies include their date. Time and price-window label share a compact `.dsh-cost-meter__when` cluster (4px gap, no dot); both use the state colour: green for Off-peak, amber for Peak.

Both currency amounts use the same display rule: round to four decimal places, then strip insignificant trailing zeros and a bare decimal point. The amounts are blue. The balance follows DSH's own two-decimal display rule.

All earlier assistant-reply footers carrying the cost meter stay visible without hovering. DSH hides non-latest action rows with a hover-only opacity rule; the plugin overrides only that visibility rule for rows with its meter.

## Details dialog

The footer meter is a button. Clicking opens a portaled dialog anchored above the trigger, using DSH's Turn-usage dialog skin and CSS anchor placement with viewport fallbacks and scrolling. Press Escape or click outside to close; pressing Escape returns focus to the trigger. The trigger exposes `aria-haspopup="dialog"` and `aria-expanded`; there is no native hover-title popup.

The dialog shows only information the plugin adds:

- the estimated CNY and SGD cost as the headline;
- price window and reply time;
- the plain-language reason for the selected window;
- FX source, cross-currency rates, rate date and fetch time;
- the public-list-price caveat and holiday-calendar coverage.

It does **not** duplicate the provider/model, cache-hit percentage or token-bucket rows from DSH's own Usage button.

## DeepSeek balance

The footer shows the current signed-in DeepSeek balance from DSH's existing `remote.account.getBalance` service, e.g. `Balance ¥18.26`. Zero wallets in the other display currency are hidden; a positive bonus wallet is appended as `+ bonus ¥…`. The balance is read on startup, when a reply mounts (throttled), when the details dialog is opened, and about once a minute while DSH stays open. It uses DSH's own two-decimal display rule. If the account is signed out or the request fails, the reading is omitted until a later refresh succeeds.

This is a current balance reading only. The plugin does not attempt to attribute a wallet delta to a particular turn or claim that a deduction is correct. Balance API updates are batched; wallet snapshots do not provide reliable per-turn billing evidence.

## Limitations

- This is an estimate at public list prices, not an invoice. Promotional pricing, granted balance and the actual account bill can differ.
- DSH's per-turn accounting is one aggregate for the turn. A turn spanning a peak/off-peak boundary is priced using the window at its final assistant reply.
- The public-holiday calendar covers the official Chinese mainland schedules for 2026–2027 only. Later years or ad-hoc changes need a manual date update. Hong Kong, Macao and Taiwan holidays are not included.
- The CNY price table and holiday calendar are manual. FX updates automatically from Frankfurter's once-per-working-day ECB reference rates; the displayed conversion is indicative.
- Only CNY list prices and SGD conversion are currently provided; there is no target-currency setting.
