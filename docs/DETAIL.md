# DeepSeek cost meter

Asks for no configuration. Each completed assistant reply shows, beside its built-in **Usage … tok** reading: the local 12-hour time, DeepSeek price window, current account balance, then one deduction block containing the observed CNY debit, its SGD equivalent and a sanity-check result. The original estimated CNY and SGD costs are in the hover tooltip.

Example: `Usage 5.9M tok · Off-peak · ¥0.1593 ≈ S$0.0309 · 11:04 PM`.

## Calculation

The plugin reads DSH's existing per-turn token accounting. It uses the live DeepSeek CNY list prices (yuan per million tokens):

| Bucket | Off-peak | Peak |
| --- | ---: | ---: |
| Cache read | ¥0.02 | ¥0.04 |
| Uncached input | ¥1.00 | ¥2.00 |
| Output | ¥4.00 | ¥8.00 |

`CNY = (uncached input × miss price + cache-write input × miss price + cache-read input × hit price + output × output price) / 1,000,000`.

`SGD = CNY × (USD/SGD ÷ USD/CNY)`. The FX pair is refreshed automatically (see below). DeepSeek Flash aliases `deepseek-v4-flash` and `deepseek-v4-flash-vision-exp` use the same table. DeepSeek V4 Pro CNY prices are included for that route.

## Automatic FX refresh

The plugin fetches `https://api.frankfurter.dev/v1/latest?base=USD&symbols=SGD,CNY` from the browser:

- on every DSH Web client start/reopen;
- once every 24 hours while the client stays open.

Frankfurter publishes European Central Bank reference rates and the response includes its rate date. The latest valid USD/CNY and USD/SGD rates are saved in browser `localStorage` (`dsh-deepseek-cost-meter.fx.v1`). Every open is a fresh network request; if it fails, the plugin keeps the last cached good rates, or the bundled 17 December 2026 snapshot on a first run. The footer re-renders when a new rate arrives. Hovering the footer shows its source, rate date and fetch time.

This automates **currency conversion only**. DeepSeek's yuan token price table above is not scraped or automatically refreshed.

## Peak windows, weekends and Chinese public holidays

DeepSeek's [English pricing page](https://api-docs.deepseek.com/quick_start/pricing/) says peak is 01:00–04:00 and 06:00–10:00 UTC, Monday–Friday, **excluding Chinese public holidays**; all other hours are off-peak, **including weekends and Chinese public holidays in full**. The [Chinese pricing page](https://api-docs.deepseek.com/zh-cn/quick_start/pricing/) gives the same windows as Beijing time 09:00–12:00 and 14:00–18:00. The window is evaluated from the reply's recorded completion time.

The plugin decides the price window in this order:

1. Convert the reply completion time to its **Asia/Shanghai calendar date**. If that date is in the official Chinese mainland holiday rest-day list, the reply is **off-peak all day**.
2. Otherwise, if the UTC weekday is Saturday or Sunday, it is **off-peak all day**. A weekend made into a make-up working day by 调休 remains a weekend and stays off-peak; this also matches DeepSeek's reported API peak/off-peak note ([IT之家, 19 Sep 2026](https://m.ithome.com/html/1004494.htm)).
3. Otherwise, it is **peak** when the UTC time is in 01:00–04:00 or 06:00–10:00. Every other weekday time is off-peak.

DeepSeek does not publish a separate holiday-date table. The dates below come from the official State Council annual holiday notices linked here. They include the whole official rest period (the 调休 holiday days), which is what DeepSeek calls Chinese public holidays in full:

| Year | Official holiday rest dates (Asia/Shanghai calendar) | Official notice |
| --- | --- | --- |
| 2026 | Jan 1–3; Feb 15–23; Apr 4–6; May 1–5; Jun 19–21; Sep 25–27; Oct 1–7 | [State Council notice](https://www.gov.cn/zhengce/content/202511/content_7047090.htm) |
| 2027 | Jan 1–3; Feb 5–13; Apr 3–5; May 1–5; Jun 9; Sep 15; Oct 1–7 | [State Council notice](https://www.gov.cn/zhengce/content/202611/content_7085101.htm) |

That is 33 official rest dates in 2026 and 29 in 2027. The make-up working weekends named in those notices are not in the holiday set and are still handled as ordinary weekends (off-peak).

The holiday calendar is a **manual constant** covering 2026–2027. The State Council normally publishes the next year’s schedule in late autumn, and adjustments are possible, so a future year needs its notice added to `CN_PUBLIC_HOLIDAYS`. Before that update the code falls back to the ordinary weekend/weekday schedule for those dates. It does not compute lunar-calendar dates.

The time follows the user's local clock in a 12-hour format with AM/PM. Today's replies show just the time; older replies include their date. Time and price-window label share a compact `.dsh-cost-meter__when` cluster (4px gap, no dot); both use the state colour: green for Off-peak and amber for Peak.

The deducted CNY and SGD figures use the same display rule: round to four decimal places, then strip insignificant trailing zeros (and a bare decimal point). Both amounts are blue; the off-peak label is green and the peak label is amber. The former inline estimated `CNY ≈ SGD` pair is available in the details dialog.

All earlier assistant-reply footers carrying the cost meter stay visible without hovering. DSH hides non-latest action rows with a hover-only opacity rule; the plugin overrides only that visibility rule for rows with its meter.

## Details dialog

The footer meter is a button. Clicking anywhere on it opens a portaled dialog anchored above the trigger, following DSH's own Turn-usage dialog skin and CSS anchor placement (with viewport fallbacks and vertical scrolling). Click the trigger again, press Escape, or click outside to close it. The trigger exposes `aria-haspopup="dialog"` and `aria-expanded`; no native `title` hover text is used.

The dialog is deliberately limited to information the plugin adds. It does not repeat the provider/model, cache-hit percentage or token-bucket rows from DSH's own Usage popup. Its compact two-column label/value layout shows:

- a headline with the original estimated CNY and SGD cost
- **pricing:** price window and reply time
- the detailed reason for the displayed window
- **balance check:** result status, actual deduction and its SGD equivalent when known, signed difference from the estimate, top-up and bonus wallet before → after, and a plain-language explanation when a comparison is unavailable
- footnotes for the FX source, cross-rate, rate date and fetch time, plus the list-price/non-invoice caveat and holiday coverage

## DeepSeek balance

After the price window, the footer shows the current signed-in DeepSeek balance from DSH's existing `remote.account.getBalance` service, e.g. `Balance ¥23.88`. Zero wallets in the other display currency are hidden; a positive bonus wallet is appended as `+ bonus ¥…`. The balance is requested on startup, when a reply mounts, and at most once a minute while DSH stays open. It follows DSH's own balance display rule: two decimal places, rounded down. If the account is signed out or the request fails, the reading is omitted until a later refresh succeeds.

## Balance-delta sanity check

The check is meant to answer two questions for a completed turn: how much CNY left the account, and whether that agrees with the estimate using the displayed price window.

1. **Capture a baseline before the turn runs.** The plugin's latest successful CNY balance snapshot is frozen when the Chat timeline shows the latest turn as `open`. It must have been fetched before that turn's start timestamp and be no more than five minutes old. It includes both topped-up (`normal_wallets`) and granted (`bonus_wallets`) CNY balances. If no such pre-turn baseline exists — for example on an old loaded message or a reload during a turn — the check says it was not performed.
2. **Detect the completed turn.** When the latest turn becomes `closed` and its final `turn-tail` has exact `tokenUsage`, the plugin computes the expected CNY cost with the same `estimate()` used by the footer. That means the check is tied to the displayed Peak/Off-peak label, completion time, rates and holiday calendar.
3. **Read the settled wallet.** DeepSeek posts wallet debits in batches; the previous turn's final charge can arrive well over a minute after its close. After closure the plugin therefore reads `remote.account.getBalance` again. It polls every 1.2 seconds for the first 15 seconds, then every 5 seconds, up to 150 seconds. An exact match may finish after the total stays unchanged for 3.6 seconds. A difference is only final after the CNY total stays unchanged for **45 seconds**, so a partial debit is not declared a mismatch while more charges are still arriving.
4. **Compare.**

```text
actualCny     = baseline.totalCny − settled.totalCny
expectedCny   = DSH turn token buckets × displayed window's CNY rates
differenceCny = actualCny − expectedCny
```

`totalCny` is the sum of the CNY entries in both `normal_wallets` and `bonus_wallets`. A result matches when `|differenceCny| <= ¥0.000001` (one millionth of a yuan). The observed debit is read from the DeepSeek wallet itself; the expected amount is the public-list estimate, not an official invoice line.

While settlement is in progress, and when a check is unavailable, the footer shows `Est. ¥… ≈ S$…` using the same four-decimal display rule and blue amount colour. This is the token-based list-price calculation from `estimate()` (including the Peak/Off-peak window, selected model and completed-turn usage). It is labelled as an estimate, never as an observed deduction. Once a check completes, the final `Deducted ¥… ≈ S$…` block replaces it. Abbreviations and icons keep the single footer row compact enough for the stock Usage reading to remain visible; the tooltip spells out every status.

Results displayed in the reply footer:

| Status | Footer text | Meaning |
| --- | --- | --- |
| `checking` | `Est. ¥… ≈ S$… · ⏳` | Rough token-based cost is visible while waiting for the post-turn wallet read to settle |
| `match` | `Deducted ¥… ≈ S$… ✓` | Actual CNY wallet decrease equals the expected displayed-window cost within tolerance |
| `mismatch` | `Deducted ¥… ≈ S$… · ≠ Est. ¥…` | A settled deduction was observed but differs from the estimate |
| `mixed` | `Deducted ¥… ≈ S$… · ⚠ window mixed` | The actual debit was observed, but the turn's start-to-end interval crossed a Peak/Off-peak boundary; aggregated usage priced at one closing-time rate is not a reliable comparison |
| `unavailable` | `Est. ¥… ≈ S$… · ?` | Rough token-based cost is shown, but there is no trustworthy comparison: missing/stale pre-turn baseline, concurrent turn activity, balance rose, balance request failed, no debit appeared within 150 seconds, or balance had not settled |

The details dialog records the full status wording, before/after total and wallet split, actual deduction and its SGD equivalent, expected amount, signed difference, matching tolerance and the weekday/weekend/holiday reason for the displayed window. Status text/icons are green for match and amber for mismatch/mixed, while the currency amounts remain blue. Final records persist in `localStorage` key `dsh-deepseek-cost-meter.debits.v2` (latest 100); a `checking` record is not persisted. The obsolete v1 timing heuristic's saved results are discarded.

This is a sanity check, not an audit. A `mismatch` can come from real concurrent API usage on the same account outside DSH, a promotional or changed DeepSeek price, or platform rounding larger than the tolerance. If another tracked turn is active during capture or settlement, or balance rises during the check, the plugin reports `unavailable` rather than attributing the delta.

## Limitations

- This is an estimate at public list prices, not an invoice. Promotional pricing, granted balance and the actual account bill can differ.
- DSH's per-turn accounting is one aggregate for the turn. A turn that spans a peak/off-peak boundary gets the window in force at its final assistant reply.
- The public-holiday calendar covers the official Chinese mainland schedules for 2026–2027 only. Later years, or any ad-hoc change, need a manual update to the date set. Hong Kong, Macao and Taiwan holidays are not included.
- The DeepSeek CNY price table is manual. The FX pair updates from Frankfurter, which publishes ECB reference rates once per working day; the displayed cross-rate is therefore an indicative estimate, not a tradable quote or invoice.
- The balance check only covers turns whose opening was observed while the plugin was active and whose starting CNY balance was fresh. It cannot separate same-account activity outside this DSH session. A turn crossing a pricing boundary is reported as `mixed`, because DSH exposes aggregate turn usage rather than per-request cost.
- DeepSeek posts wallet debits with a lag. The checker waits through a 45-second quiet period before finalizing a difference, but it cannot prove that an external or unusual delayed charge will never arrive later.
