# DeepSeek cost meter

Asks for no configuration. USD is the default display currency. Each completed assistant reply shows, beside its built-in **Usage … tok** reading: local 12-hour time, DeepSeek price window, the account balance captured when the reply completed in its native wallet currency, the yuan estimate always, and the selected display currency when it is not CNY.

```text
12:34 AM Off-peak · Balance ¥18.26 · Est. ¥0.1593 ≈ US$0.0239
```

## Calculation

The plugin reads DSH's existing per-turn token accounting. DeepSeek publishes official price lists in both USD and CNY (per million tokens):

| Bucket | USD off-peak | USD peak | CNY off-peak | CNY peak |
| --- | ---: | ---: | ---: | ---: |
| Cache read | $0.003 | $0.006 | ¥0.02 | ¥0.04 |
| Uncached input | $0.15 | $0.30 | ¥1.00 | ¥2.00 |
| Output | $0.60 | $1.20 | ¥4.00 | ¥8.00 |

`baseCost = (uncached input × miss price + cache-write input × miss price + cache-read input × hit price + output × output price) / 1,000,000`.

- **CNY (always shown):** use the official CNY table directly.
- **USD (default selection):** use the official USD table directly and show it beside CNY.
- **Any other supported currency:** use the official USD table, multiply by the USD→target rate from Frankfurter/ECB, and show it beside CNY.

USD and CNY are separate official price lists; they are not derived from one another by FX. The other currencies are display conversions of the USD list. On a CNY selection only ¥ is shown; for USD the footer shows `¥… ≈ US$…`; for EUR it shows the official CNY estimate together with the USD-converted EUR estimate. Cache writes are priced at the cache-miss rate. Flash aliases `deepseek-v4-flash` and `deepseek-v4-flash-vision-exp` use the Flash table; the V4 Pro table is included. Price tables are manual constants.

This is deterministic arithmetic performed locally from token counts DSH already recorded. It makes no model call and consumes no additional DeepSeek tokens.

## Currencies

The picker offers all 30 currencies currently published by Frankfurter: AUD, BRL, CAD, CHF, CNY, CZK, DKK, EUR, GBP, HKD, HUF, IDR, ILS, INR, ISK, JPY, KRW, MXN, MYR, NOK, NZD, PHP, PLN, RON, SEK, SGD, THB, TRY, USD, ZAR.

- Default: **USD**.
- The selection is stored in browser localStorage key `dsh-deepseek-cost-meter.currency.v1`; invalid/missing values fall back to USD.
- Switching currency updates the footer and dialog immediately without a new network request.
- Each currency has a symbol, code, name and representative flag. Suffix currencies such as CZK (`Kč`), HUF (`Ft`), PLN (`zł`) and the Nordic krone/krona display the symbol after the number.
- Flag images are requested from `flagcdn.com` only while the dialog is open. Flags are representative; currencies and countries are not one-to-one. EUR uses the EU flag.
- Frankfurter supports only this set. Currencies outside it are not offered; USD remains the default.

Changing the estimate's display currency does **not** convert the account balance. The balance stays in the native wallet currency returned by DeepSeek (for example CNY even when the estimate is shown in USD).

## Automatic FX refresh

The plugin fetches `https://api.frankfurter.dev/v1/latest?base=USD`. One response includes all 29 non-USD rates.

- on every DSH Web client start/reopen;
- once every 24 hours while the client stays open.

Frankfurter publishes ECB reference rates and includes the rate date. The latest valid full rate set is saved in browser localStorage (`dsh-deepseek-cost-meter.fx.v2`). If a refresh fails, the plugin keeps the last cached good set, or its bundled 17 December 2026 snapshot on first run. An old `fx.v1` cache is removed. USD and CNY estimates do not use FX at all.

## Peak windows, weekends and Chinese public holidays

DeepSeek's [English pricing page](https://api-docs.deepseek.com/quick_start/pricing/) says peak is 01:00–04:00 and 06:00–10:00 UTC, Monday–Friday, excluding Chinese public holidays; all other hours are off-peak, including weekends and Chinese public holidays in full. The [Chinese pricing page](https://api-docs.deepseek.com/zh-cn/quick_start/pricing/) gives the same windows in Beijing time. The window comes from the reply's recorded completion time.

1. An official Chinese mainland holiday rest date in the reply time's Asia/Shanghai calendar is off-peak all day.
2. A UTC Saturday or Sunday is off-peak all day. A make-up working weekend (调休) stays off-peak.
3. Otherwise the reply is peak during 01:00–04:00 or 06:00–10:00 UTC; all other times are off-peak.

DeepSeek does not publish a separate holiday-date table. Dates come from the official State Council notices:

| Year | Official holiday rest dates (Asia/Shanghai calendar) | Official notice |
| --- | --- | --- |
| 2026 | Jan 1–3; Feb 15–23; Apr 4–6; May 1–5; Jun 19–21; Sep 25–27; Oct 1–7 | [State Council notice](https://www.gov.cn/zhengce/content/202511/content_7047090.htm) |
| 2027 | Jan 1–3; Feb 5–13; Apr 3–5; May 1–5; Jun 9; Sep 15; Oct 1–7 | [State Council notice](https://www.gov.cn/zhengce/content/202611/content_7085101.htm) |

That is 33 official rest dates in 2026 and 29 in 2027. The list is manual and covers only 2026–2027; add a future year's notice to `CN_PUBLIC_HOLIDAYS`. It does not compute lunar dates.

## Display

Time uses the local 12-hour clock with AM/PM. Today's replies show just the time; older replies include the date. Time and price-window label share a compact `.dsh-cost-meter__when` cluster (4px gap, no dot); both use the state colour: green for Off-peak, amber for Peak.

Cost amounts round to four decimal places, then strip insignificant trailing zeros and a bare decimal point. They are blue. The balance follows DSH's own two-decimal display rule.

All earlier footers carrying the meter stay visible without hovering. DSH hides non-latest action rows with hover-only opacity; the plugin overrides only that visibility rule for rows with its meter.

## Details dialog

The footer meter is a button. Clicking opens a portaled dialog anchored above it using DSH's Turn-usage dialog skin and CSS anchor placement with viewport fallbacks and scrolling. Click again, click outside, or press Escape to close; Escape returns focus to the trigger. It has `aria-haspopup="dialog"` and `aria-expanded`, with no native hover-title popup.

The dialog shows only plugin-specific information:

- estimated cost as the headline: always official CNY, plus the selected currency when different;
- price window and reply time;
- plain-language weekday/weekend/holiday reason for that window;
- explanation that CNY and USD use official lists directly, while another selected currency converts from USD with its rate source/date/fetch time;
- list-price/non-invoice caveat and holiday coverage;
- at the bottom, **Display currency** with a flag/code/name trigger and a dropdown of all 30 currencies.

The dropdown uses buttons with `role="option"` inside a `role="listbox"`; Escape closes the dropdown before the dialog. It does not duplicate DSH's model/cache/token rows. The dropdown opens in flow inside the scrollable dialog so it is not clipped.

## DeepSeek balance history and live reading

The Client still polls DSH's signed-in `remote.account.getBalance` service for the **Current balance**: on startup, when a reply mounts (throttled), when the dialog opens, and about once a minute. Its live state remains in memory. Zero wallets in other currencies are hidden; a positive bonus wallet is appended as `+ bonus …`. It uses DSH's own two-decimal display rule in the native wallet currency, not converted to the estimate currency.

The footer no longer reads that mutable live state. When a new reply completes — the turn has a closing timestamp, final message id and token usage — the Client forces a balance read and saves the raw normal/bonus wallet entries plus `replyAt` and `capturedAt` into the browser profile's localStorage. The record is keyed by message ID. Only replies whose completion time is after the Client module loaded and within two minutes are eligible, so opening old history does not relabel today's balance as historical.

Snapshots live under localStorage key `dsh-deepseek-cost-meter.balance-snapshots.v1` as `{version: 1, snapshots: [...]}` in the same Electron profile as the saved display currency. The plugin stays dependency-free and client-only; its host entry does nothing. Writes validate the record, preserve any existing snapshot for the same message ID and persist the full array before publishing the new footer state. Reads filter malformed entries. Invalid writes fail without replacing an existing record.

The footer renders the saved record whenever present. Missing legacy records display *Balance not recorded*; pending records display *Balance snapshot…*, loading history *Balance loading…*, and store/route failure *Balance unavailable* in muted italic. Existing history cannot be backfilled accurately because the upstream API exposes only the current balance. The details dialog shows **Balance at reply completion** and **Current balance** as separate rows.

A snapshot is only the observed wallet reading when the footer first appeared — not verified per-turn usage or a debit confirmation. DeepSeek may post charges later in batches. There is still no balance-delta sanity check or per-turn debit verification; that inference was removed because batched wallet updates make it unreliable.

## Limitations

- This is an estimate at public list prices, not an invoice. Promotional pricing and actual billing can differ.
- DSH reports one aggregate usage for a turn. A turn crossing a peak/off-peak boundary is priced at the closing-time window.
- Only USD and CNY are official DeepSeek price lists. Other currencies are FX-converted estimates from USD, not local list prices.
- FX coverage is limited to Frankfurter's 30 currencies. FX refresh happens at most daily and uses ECB reference rates.
- Holiday coverage is limited to official mainland 2026–2027 schedules; other Chinese regions and later years need manual updates.
- Price tables are manual. No model tokens are consumed by the plugin's arithmetic or network lookups.
- Balance snapshots begin only after version 1.11.0 is loaded and a reply completes. Pre-existing replies remain *Balance not recorded*. Snapshots are local only and remain until the store file is manually removed.
