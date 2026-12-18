# DeepSeek cost meter

Asks for no configuration. Each completed assistant reply shows the DeepSeek price window, an estimated yuan cost and its SGD conversion beside its built-in **Usage … tok** reading, followed by a 12-hour timestamp and the current account balance.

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

The time follows the user's local clock in a 12-hour format with AM/PM. Today's replies show just the time; older replies include their date.

Both currency amounts use the same display rule: round to four decimal places, then strip insignificant trailing zeros (and a bare decimal point). The Yuan and SGD readings are blue; the off-peak label is green and the peak label is amber.

All earlier assistant-reply footers carrying the cost meter stay visible without hovering. DSH hides non-latest action rows with a hover-only opacity rule; the plugin overrides only that visibility rule for rows with its meter.

## DeepSeek balance

The far right of the footer shows the current signed-in DeepSeek balance from DSH's existing `remote.account.getBalance` service, e.g. `Balance ¥23.88`. Zero wallets in the other display currency are hidden; a positive bonus wallet is appended as `+ bonus ¥…`. The balance is requested on startup, when a reply mounts, and at most once a minute while DSH stays open. It follows DSH's own balance display rule: two decimal places, rounded down. If the account is signed out or the request fails, the reading is omitted until a later refresh succeeds.

## Limitations

- This is an estimate at public list prices, not an invoice. Promotional pricing, granted balance and the actual account bill can differ.
- DSH's per-turn accounting is one aggregate for the turn. A turn that spans a peak/off-peak boundary gets the window in force at its final assistant reply.
- The public-holiday calendar covers the official Chinese mainland schedules for 2026–2027 only. Later years, or any ad-hoc change, need a manual update to the date set. Hong Kong, Macao and Taiwan holidays are not included.
- The DeepSeek CNY price table is manual. The FX pair updates from Frankfurter, which publishes ECB reference rates once per working day; the displayed cross-rate is therefore an indicative estimate, not a tradable quote or invoice.
