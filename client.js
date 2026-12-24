/* DeepSeek cost meter — adds a price-window label, CNY list-price cost and
 * SGD conversion to the built-in per-turn usage footer.
 * Pricing snapshot: DeepSeek 中文模型价格页, 2026-12-18, quoted in CNY.
 * FX is refreshed from Frankfurter (ECB reference rates) when the client starts
 * and once every 24 h after that. The last good result is cached in localStorage;
 * the bundled snapshot (17 Dec 2026: USD/CNY 6.7051, USD/SGD 1.3017) is the
 * offline first-run fallback. DeepSeek's CNY token prices and the State Council
 * holiday calendar (2026–2027) are manually maintained. A click on the footer
 * opens the formatted estimate/token details dialog. */
window.__ModuleLoader__.load({
  id: "@local/dsh-deepseek-cost-meter",
  factory(require) {
    const React = require("react");
    const { createPortal } = require("react-dom");
    const h = React.createElement;

    const NS = "deepseekCostMeter";
    const DAY_MS = 24 * 60 * 60 * 1000;
    const RATE_URL = "https://api.frankfurter.dev/v1/latest?base=USD";
    const RATE_STORAGE_KEY = "dsh-deepseek-cost-meter.fx.v2";
    const CURRENCY_STORAGE_KEY = "dsh-deepseek-cost-meter.currency.v1";
    const SNAPSHOT_STORAGE_KEY = "dsh-deepseek-cost-meter.balance-snapshots.v1";
    const CAPTURE_WINDOW_MS = 2 * 60 * 1000;
    const CAPTURE_EPOCH = Date.now();
    // All currencies currently published by Frankfurter/ECB (30 including USD).
    // Flags are a representative country/region for the currency, not a claim
    // that the currency belongs to only one country.
    const CURRENCIES = [
      { code: "USD", name: "United States Dollar", flag: "us", symbol: "US$" },
      { code: "EUR", name: "Euro", flag: "eu", symbol: "€" },
      { code: "GBP", name: "British Pound", flag: "gb", symbol: "£" },
      { code: "JPY", name: "Japanese Yen", flag: "jp", symbol: "JP¥" },
      { code: "CNY", name: "Chinese Yuan", flag: "cn", symbol: "¥" },
      { code: "SGD", name: "Singapore Dollar", flag: "sg", symbol: "S$" },
      { code: "AUD", name: "Australian Dollar", flag: "au", symbol: "A$" },
      { code: "BRL", name: "Brazilian Real", flag: "br", symbol: "R$" },
      { code: "CAD", name: "Canadian Dollar", flag: "ca", symbol: "C$" },
      { code: "CHF", name: "Swiss Franc", flag: "ch", symbol: "CHF " },
      { code: "CZK", name: "Czech Koruna", flag: "cz", symbol: "Kč", suffix: true },
      { code: "DKK", name: "Danish Krone", flag: "dk", symbol: "kr", suffix: true },
      { code: "HKD", name: "Hong Kong Dollar", flag: "hk", symbol: "HK$" },
      { code: "HUF", name: "Hungarian Forint", flag: "hu", symbol: "Ft", suffix: true },
      { code: "IDR", name: "Indonesian Rupiah", flag: "id", symbol: "Rp " },
      { code: "ILS", name: "Israeli New Shekel", flag: "il", symbol: "₪" },
      { code: "INR", name: "Indian Rupee", flag: "in", symbol: "₹" },
      { code: "ISK", name: "Icelandic Króna", flag: "is", symbol: "kr", suffix: true },
      { code: "KRW", name: "South Korean Won", flag: "kr", symbol: "₩" },
      { code: "MXN", name: "Mexican Peso", flag: "mx", symbol: "MX$" },
      { code: "MYR", name: "Malaysian Ringgit", flag: "my", symbol: "RM " },
      { code: "NOK", name: "Norwegian Krone", flag: "no", symbol: "kr", suffix: true },
      { code: "NZD", name: "New Zealand Dollar", flag: "nz", symbol: "NZ$" },
      { code: "PHP", name: "Philippine Peso", flag: "ph", symbol: "₱" },
      { code: "PLN", name: "Polish Złoty", flag: "pl", symbol: "zł", suffix: true },
      { code: "RON", name: "Romanian Leu", flag: "ro", symbol: "lei", suffix: true },
      { code: "SEK", name: "Swedish Krona", flag: "se", symbol: "kr", suffix: true },
      { code: "THB", name: "Thai Baht", flag: "th", symbol: "฿" },
      { code: "TRY", name: "Turkish Lira", flag: "tr", symbol: "₺" },
      { code: "ZAR", name: "South African Rand", flag: "za", symbol: "R" },
    ];
    const CURRENCY_BY_CODE = Object.fromEntries(CURRENCIES.map((currency) => [currency.code, currency]));
    const DEFAULT_RATES = Object.freeze({
      base: "USD",
      rates: Object.freeze({
        AUD: 1.5527, BRL: 5.7207, CAD: 1.4438, CHF: 0.86845, CNY: 6.7051, CZK: 22.869,
        DKK: 6.9796, EUR: 0.93362, GBP: 0.78282, HKD: 7.8334, HUF: 341.41, IDR: 18447,
        ILS: 3.3641, INR: 92.3, ISK: 127.35, JPY: 161.19, KRW: 1344.58, MXN: 19.8562,
        MYR: 4.1825, NOK: 10.0457, NZD: 1.8739, PHP: 64.148, PLN: 4.1607, RON: 4.9941,
        SEK: 10.583, SGD: 1.3017, THB: 34.035, TRY: 51.307, ZAR: 17.6791,
      }),
      date: "2026-12-17", fetchedAt: 0, source: "bundled snapshot",
    });
    let rateState = DEFAULT_RATES;
    const rateListeners = new Set();
    let currencyCode = readStoredCurrency();
    const currencyListeners = new Set();
    const BALANCE_REFRESH_MS = 60_000;
    const BALANCE_REQUEST_GAP_MS = 30_000;
    let balanceState = { status: "idle", wallets: [], bonusWallets: [], fetchedAt: 0, error: null };
    const balanceListeners = new Set();
    let balanceRefresher = null;
    const CNY_FLASH = {
      offPeak: { cacheHit: 0.02, cacheMiss: 1, output: 4 },
      peak: { cacheHit: 0.04, cacheMiss: 2, output: 8 },
    };
    const CNY_PRO = {
      offPeak: { cacheHit: 0.15, cacheMiss: 4.5, output: 13.5 },
      peak: { cacheHit: 0.3, cacheMiss: 9, output: 27 },
    };
    // Official English pricing page, USD per million tokens.
    const USD_FLASH = {
      offPeak: { cacheHit: 0.003, cacheMiss: 0.15, output: 0.6 },
      peak: { cacheHit: 0.006, cacheMiss: 0.3, output: 1.2 },
    };
    const USD_PRO = {
      offPeak: { cacheHit: 0.022, cacheMiss: 0.66, output: 1.98 },
      peak: { cacheHit: 0.044, cacheMiss: 1.32, output: 3.96 },
    };
    const PRICES = {
      USD: { flash: USD_FLASH, pro: USD_PRO },
      CNY: { flash: CNY_FLASH, pro: CNY_PRO },
    };
    const MODELS = {
      "deepseek-flash": "flash",
      "deepseek-v4-flash": "flash",
      "deepseek-v4-flash-vision-exp": "flash",
      "deepseek-v4-pro": "pro",
      "deepseek-v4-pro-0813": "pro",
    };
    // Official Chinese mainland holiday rest dates (YYYY-MM-DD), as published
    // by the State Council for 2026 and 2027. DeepSeek's pricing footnote says
    // "Chinese public holidays" are off-peak all day; it does not publish its
    // own date list. Weekends stay off-peak even when 调休 makes them working
    // days, so those dates need no special handling beyond the weekend check.
    // Sources: gov.cn/zhengce/content/202511/content_7047090.htm (2026)
    //          gov.cn/zhengce/content/202611/content_7085101.htm (2027)
    const CN_PUBLIC_HOLIDAYS = new Set([
      // 2026 — New Year, Spring Festival, Qingming, Labour Day, Dragon Boat,
      // Mid-Autumn and National Day rest dates.
      "2026-01-01", "2026-01-02", "2026-01-03",
      "2026-02-15", "2026-02-16", "2026-02-17", "2026-02-18", "2026-02-19",
      "2026-02-20", "2026-02-21", "2026-02-22", "2026-02-23",
      "2026-04-04", "2026-04-05", "2026-04-06",
      "2026-05-01", "2026-05-02", "2026-05-03", "2026-05-04", "2026-05-05",
      "2026-06-19", "2026-06-20", "2026-06-21",
      "2026-09-25", "2026-09-26", "2026-09-27",
      "2026-10-01", "2026-10-02", "2026-10-03", "2026-10-04", "2026-10-05",
      "2026-10-06", "2026-10-07",
      // 2027 — same seven holiday periods.
      "2027-01-01", "2027-01-02", "2027-01-03",
      "2027-02-05", "2027-02-06", "2027-02-07", "2027-02-08", "2027-02-09",
      "2027-02-10", "2027-02-11", "2027-02-12", "2027-02-13",
      "2027-04-03", "2027-04-04", "2027-04-05",
      "2027-05-01", "2027-05-02", "2027-05-03", "2027-05-04", "2027-05-05",
      "2027-06-09", "2027-09-15",
      "2027-10-01", "2027-10-02", "2027-10-03", "2027-10-04", "2027-10-05",
      "2027-10-06", "2027-10-07",
    ]);
    const DICT = {
      en: { offPeak: "Off-peak", peak: "Peak" },
      zh: { offPeak: "低谷时段", peak: "高峰时段" },
    };

    const CSS = [
      ".dsh-cost-meter{order:10;display:inline-flex;min-width:0}",
      ".dsh-cost-meter__trigger{display:inline-flex;align-items:center;gap:5px;height:calc(28px + var(--dsh-content-font-delta,0px));padding:6px 4px;border:0;border-radius:var(--dsw-radius-sm);background:transparent;color:var(--dsw-alias-label-tertiary);font-family:inherit;font-size:calc(var(--dsh-content-font-size-secondary,13px) - 1px);line-height:calc(24px + var(--dsh-content-font-delta,0px));white-space:nowrap;font-variant-numeric:tabular-nums;cursor:pointer}",
      ".dsh-cost-meter__trigger:hover,.dsh-cost-meter__trigger[aria-expanded='true']{background:var(--dsw-alias-interactive-bg-hover)}",
      ".dsh-cost-meter__when{display:inline-flex;align-items:center;gap:4px}",
      ".dsh-cost-meter__window{font-weight:600}",
      ".dsh-cost-meter[data-window='off-peak'] .dsh-cost-meter__when{color:var(--dsw-alias-state-success-primary)}",
      ".dsh-cost-meter[data-window='peak'] .dsh-cost-meter__when{color:var(--dsw-alias-state-warn-primary)}",
      ".dsh-cost-meter__balance{font-weight:400}",
      ".dsh-cost-meter__balance--unrecorded{color:var(--dsw-alias-label-tertiary);font-style:italic}",
      ".dsh-cost-meter__estimate{font-weight:400}",
      ".dsh-cost-meter__amount{color:var(--dsw-static-blue-400)}",
      ".dsh-cost-meter-dialog{position:fixed;z-index:1100;box-sizing:border-box;width:max-content;min-width:min(360px,calc(100vw - 24px));max-width:min(470px,calc(100vw - 24px));padding:16px;border:0;border-radius:var(--dsw-radius-lg);background:var(--dsw-specific-menu);backdrop-filter:var(--dsw-menu-backdrop-filter);--dsw-elevation-stroke-color:var(--dsw-alias-border-l1);box-shadow:var(--dsw-elevation-prominent);font-size:12px;line-height:18px;color:var(--dsw-alias-label-secondary);cursor:default;max-height:calc(100dvh - 12px - max(12px,var(--dsh-frame-overlay-top,12px)));overflow-x:hidden;overflow-y:auto;--dsh-scrollbar-thumb:var(--dsw-alias-scrollbar-bg-l2);--dsh-scrollbar-thumb-hover:var(--dsw-alias-scrollbar-hover-l2);position-area:none;top:max(12px,var(--dsh-frame-overlay-top,12px));bottom:calc(anchor(top) + 8px);left:anchor(left);right:12px;position-try-fallbacks:--dsh-cost-meter-window,--dsh-cost-meter-opposite,--dsh-cost-meter-wide-opposite,--dsh-cost-meter-tall,--dsh-cost-meter-viewport;align-self:end;justify-self:start;height:fit-content;min-height:0;margin:0;text-align:left;font-variant-numeric:tabular-nums}",
      ".dsh-cost-meter-dialog__title{display:flex;justify-content:space-between;align-items:baseline;gap:16px;margin-bottom:8px;color:var(--dsw-alias-label-primary);font-size:13px;font-weight:500;line-height:18px}",
      ".dsh-cost-meter-dialog__title-value{white-space:nowrap;font-variant-numeric:tabular-nums}",
      ".dsh-cost-meter-dialog__rule{margin-bottom:10px;border-top:0.5px solid var(--dsw-alias-border-l2)}",
      ".dsh-cost-meter-dialog__rows{display:grid;grid-template-columns:minmax(100px,auto) minmax(0,1fr);gap:5px 16px}",
      ".dsh-cost-meter-dialog__row{display:contents}",
      ".dsh-cost-meter-dialog__label{color:var(--dsw-alias-label-tertiary)}",
      ".dsh-cost-meter-dialog__value{min-width:0;color:var(--dsw-alias-label-secondary);text-align:right;overflow-wrap:anywhere;font-variant-numeric:tabular-nums}",
      ".dsh-cost-meter-dialog__value--off-peak{color:var(--dsw-alias-state-success-primary);font-weight:600}",
      ".dsh-cost-meter-dialog__value--peak{color:var(--dsw-alias-state-warn-primary);font-weight:600}",
      ".dsh-cost-meter-dialog__value--muted{color:var(--dsw-alias-label-tertiary);font-style:italic}",
      ".dsh-cost-meter-dialog__note{margin-top:8px;color:var(--dsw-alias-label-tertiary);font-size:11px;line-height:17px}",
      ".dsh-cost-meter-dialog__note>div+div{margin-top:3px}",
      "[data-turn-tail] span:has(> span > button[aria-haspopup='dialog']){display:contents}",
      "[data-turn-tail] span:has(> span > button[aria-haspopup='dialog']) > span:first-child{margin-left:8px}",
      "[data-turn-tail]:has(.dsh-cost-meter) span:has(> span > button[aria-haspopup='dialog']) > span:last-child{display:none}",
      ".dsh-cost-meter__time{font-weight:400}",
      "[data-turn-tail]:has(.dsh-cost-meter) > div:last-child{opacity:1 !important;transition:none !important}",
      ".dsh-cost-meter-currency{display:flex;flex-direction:column;gap:6px}",
      ".dsh-cost-meter-currency__label{color:var(--dsw-alias-label-tertiary);font-size:11px;line-height:17px}",
      ".dsh-cost-meter-currency__trigger{display:flex;align-items:center;gap:8px;width:100%;min-height:32px;padding:5px 8px;border:1px solid var(--dsw-alias-border-l2);border-radius:var(--dsw-radius-sm);background:transparent;color:var(--dsw-alias-label-primary);font:inherit;text-align:left;cursor:pointer}",
      ".dsh-cost-meter-currency__trigger:hover,.dsh-cost-meter-currency__trigger[aria-expanded='true']{background:var(--dsw-alias-interactive-bg-hover)}",
      ".dsh-cost-meter-currency__flag{width:20px;height:15px;flex:none;border-radius:2px;object-fit:cover}",
      ".dsh-cost-meter-currency__code{font-weight:600}",
      ".dsh-cost-meter-currency__name{min-width:0;flex:1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:var(--dsw-alias-label-secondary)}",
      ".dsh-cost-meter-currency__chevron{color:var(--dsw-alias-label-tertiary)}",
      ".dsh-cost-meter-currency__menu{display:flex;flex-direction:column;max-height:200px;overflow-y:auto;padding:3px;border:1px solid var(--dsw-alias-border-l2);border-radius:var(--dsw-radius-sm);background:var(--dsw-specific-menu)}",
      ".dsh-cost-meter-currency__option{display:flex;align-items:center;gap:8px;width:100%;padding:5px 6px;border:0;border-radius:4px;background:transparent;color:var(--dsw-alias-label-secondary);font:inherit;text-align:left;cursor:pointer}",
      ".dsh-cost-meter-currency__option:hover,.dsh-cost-meter-currency__option--selected{background:var(--dsw-alias-interactive-bg-hover);color:var(--dsw-alias-label-primary)}",
      ".dsh-cost-meter-currency__option-code{flex:none;width:32px;font-weight:600}",
      ".dsh-cost-meter-currency__option-name{min-width:0;flex:1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}",
      ".dsh-cost-meter-currency__selected{color:var(--dsw-alias-label-primary)}",
      "@media (max-width:640px){.dsh-cost-meter{display:none}}",
      "@position-try --dsh-cost-meter-window{position-area:none;top:max(12px,var(--dsh-frame-overlay-top,12px));bottom:calc(anchor(top) + 8px);left:12px;right:12px;margin:0;align-self:safe end;justify-self:safe end}",
      "@position-try --dsh-cost-meter-opposite{top:calc(anchor(bottom) + 8px);bottom:12px;align-self:start}",
      "@position-try --dsh-cost-meter-wide-opposite{top:calc(anchor(bottom) + 8px);bottom:12px;left:12px;right:12px;align-self:start;justify-self:safe end}",
      "@position-try --dsh-cost-meter-tall{position-area:none;top:max(12px,var(--dsh-frame-overlay-top,12px));bottom:12px;left:anchor(left);right:12px;margin:0;align-self:safe start;justify-self:start}",
      "@position-try --dsh-cost-meter-viewport{position-area:none;inset:max(12px,var(--dsh-frame-overlay-top,12px)) 12px 12px;margin:0;align-self:safe start;justify-self:safe end}",
    ].join("\n");

    function shanghaiDate(date) {
      // en-CA gives YYYY-MM-DD; hourCycle h23 keeps midnight at 00.
      const parts = new Intl.DateTimeFormat("en-CA", {
        timeZone: "Asia/Shanghai", year: "numeric", month: "2-digit", day: "2-digit",
      }).formatToParts(date);
      const get = (type) => parts.find((p) => p.type === type).value;
      return get("year") + "-" + get("month") + "-" + get("day");
    }

    function isPeak(date) {
      // Holidays are whole Beijing calendar days. The peak windows (01:00–10:00
      // UTC) fall on the same calendar date in Beijing, so the UTC weekday below
      // is also the Beijing billing weekday for every peak-window timestamp.
      if (CN_PUBLIC_HOLIDAYS.has(shanghaiDate(date))) return false;
      const utcDay = date.getUTCDay();
      if (utcDay === 0 || utcDay === 6) return false; // all weekend is off-peak
      const minutes = date.getUTCHours() * 60 + date.getUTCMinutes();
      // Official peak: 01:00–04:00 and 06:00–10:00 UTC, weekdays.
      return (minutes >= 60 && minutes < 240) || (minutes >= 360 && minutes < 600);
    }

    function priceTable(usage, currency = "USD") {
      const routes = usage && Array.isArray(usage.routes) ? usage.routes : [];
      if (routes.length === 0) return null;
      const models = routes.map((route) => MODELS[route && route.model]);
      if (models.some((model) => model === undefined)) return null;
      if (models.some((model) => model !== models[0])) return null;
      const tables = PRICES[currency];
      return tables && tables[models[0]] ? tables[models[0]] : null;
    }

    function makeRates(raw, source) {
      if (!raw || typeof raw.rates !== "object") return null;
      const rates = {};
      for (const currency of CURRENCIES) {
        if (currency.code === "USD") continue;
        const value = Number(raw.rates[currency.code]);
        if (!Number.isFinite(value) || value <= 0) return null;
        rates[currency.code] = value;
      }
      return {
        base: "USD",
        rates,
        date: typeof raw.date === "string" ? raw.date : "",
        fetchedAt: Number.isFinite(Number(raw.fetchedAt)) ? Number(raw.fetchedAt) : Date.now(),
        source: source || raw.source || "cached FX rates",
      };
    }

    function parseFrankfurter(payload) {
      if (!payload || payload.base !== "USD" || !payload.rates) return null;
      return makeRates({
        rates: payload.rates, date: payload.date || "", fetchedAt: Date.now(),
      }, "Frankfurter (ECB)");
    }

    function readStoredRates() {
      try {
        const raw = JSON.parse(localStorage.getItem(RATE_STORAGE_KEY) || "null");
        return makeRates(raw, raw && raw.source);
      } catch (error) {
        return null;
      }
    }

    function readStoredCurrency() {
      try {
        const stored = String(localStorage.getItem(CURRENCY_STORAGE_KEY) || "").toUpperCase();
        return CURRENCY_BY_CODE[stored] ? stored : "USD";
      } catch (error) {
        return "USD";
      }
    }

    function currencySnapshot() {
      return currencyCode;
    }

    function subscribeCurrency(listener) {
      currencyListeners.add(listener);
      return () => currencyListeners.delete(listener);
    }

    function setCurrency(code) {
      const next = CURRENCY_BY_CODE[String(code || "").toUpperCase()] ? String(code).toUpperCase() : "USD";
      if (next === currencyCode) return;
      currencyCode = next;
      try { localStorage.setItem(CURRENCY_STORAGE_KEY, next); } catch (error) { /* storage is optional */ }
      for (const listener of [...currencyListeners]) listener();
    }

    function ratesSnapshot() {
      return rateState;
    }

    function subscribeRates(listener) {
      rateListeners.add(listener);
      return () => rateListeners.delete(listener);
    }

    function publishRates(next) {
      if (!next) return;
      rateState = next;
      for (const listener of [...rateListeners]) listener();
    }

    async function refreshRates() {
      try {
        const response = await fetch(RATE_URL, { cache: "no-store" });
        if (!response.ok) throw new Error("HTTP " + response.status);
        const next = parseFrankfurter(await response.json());
        if (!next) throw new Error("unexpected FX response");
        try {
          localStorage.setItem(RATE_STORAGE_KEY, JSON.stringify(next));
        } catch (error) {
          // Storage is optional; the in-memory rate still updates.
        }
        publishRates(next);
        return next;
      } catch (error) {
        console.warn("[deepseek-cost-meter] FX refresh failed; keeping the last available rates.", error && error.message ? error.message : error);
        return null;
      }
    }

    function balanceSnapshot() {
      return balanceState;
    }

    function subscribeBalance(listener) {
      balanceListeners.add(listener);
      return () => balanceListeners.delete(listener);
    }

    function publishBalance(next) {
      balanceState = next;
      for (const listener of [...balanceListeners]) listener();
    }

    function requestBalanceRefresh(force = false) {
      return balanceRefresher ? balanceRefresher(force) : Promise.resolve(null);
    }

    let snapshotsState = { status: "idle", byId: {}, error: null };
    const snapshotListeners = new Set();
    let snapshotsLoadPromise = null;

    function snapshotsSnapshot() {
      return snapshotsState;
    }

    function subscribeSnapshots(listener) {
      snapshotListeners.add(listener);
      return () => snapshotListeners.delete(listener);
    }

    function publishSnapshots(next) {
      snapshotsState = next;
      for (const listener of [...snapshotListeners]) listener();
    }

    function balanceSnapshotFor(messageId) {
      return Object.prototype.hasOwnProperty.call(snapshotsState.byId, messageId)
        ? snapshotsState.byId[messageId] : null;
    }

    function rememberBalanceSnapshot(record) {
      if (!record || typeof record.messageId !== "string") return;
      publishSnapshots({
        ...snapshotsState,
        status: "ready",
        byId: { ...snapshotsState.byId, [record.messageId]: record },
        error: null,
      });
    }

    function validSavedSnapshot(record) {
      return record && typeof record.messageId === "string" && Number.isFinite(record.replyAt)
        && Number.isFinite(record.capturedAt) && Array.isArray(record.wallets) && Array.isArray(record.bonusWallets);
    }

    function readStoredSnapshots() {
      const parsed = JSON.parse(localStorage.getItem(SNAPSHOT_STORAGE_KEY) || "null");
      if (!parsed || parsed.version !== 1 || !Array.isArray(parsed.snapshots)) return [];
      return parsed.snapshots.filter(validSavedSnapshot);
    }

    async function loadBalanceSnapshots(force = false) {
      if (snapshotsLoadPromise) return await snapshotsLoadPromise;
      if (!force && snapshotsState.status === "ready") return null;
      publishSnapshots({ ...snapshotsState, status: "loading", error: null });
      snapshotsLoadPromise = (async () => {
        try {
          const byId = {};
          for (const record of readStoredSnapshots()) byId[record.messageId] = record;
          // In-memory records from this page session win over storage if they differ.
          Object.assign(byId, snapshotsState.byId);
          publishSnapshots({ status: "ready", byId, error: null });
          return byId;
        } catch (error) {
          console.warn("[deepseek-cost-meter] Could not load balance snapshots.", error && error.message ? error.message : error);
          publishSnapshots({
            ...snapshotsState,
            status: snapshotsState.status === "ready" ? "ready" : "error",
            error: error && error.message ? error.message : String(error),
          });
          return null;
        } finally {
          snapshotsLoadPromise = null;
        }
      })();
      return await snapshotsLoadPromise;
    }

    async function saveBalanceSnapshot(messageId, replyAt, live) {
      if (!live || live.status !== "ready") throw new Error("balance is unavailable");
      const existing = balanceSnapshotFor(messageId);
      if (existing) return existing;
      const record = {
        version: 1, messageId, replyAt, capturedAt: live.fetchedAt || Date.now(),
        wallets: live.wallets || [], bonusWallets: live.bonusWallets || [],
      };
      if (!validSavedSnapshot(record) || record.wallets.length === 0) throw new Error("invalid balance snapshot");
      const stored = readStoredSnapshots();
      const duplicate = stored.find((item) => item.messageId === messageId);
      if (duplicate) {
        rememberBalanceSnapshot(duplicate);
        return duplicate;
      }
      stored.push(record);
      localStorage.setItem(SNAPSHOT_STORAGE_KEY, JSON.stringify({ version: 1, snapshots: stored }));
      rememberBalanceSnapshot(record);
      return record;
    }

    function isSnapshotCandidate(when, now = Date.now(), epoch = CAPTURE_EPOCH) {
      return Number.isFinite(when) && when >= epoch - 1000 && when <= now + 5000 && now - when <= CAPTURE_WINDOW_MS;
    }

    function formatWalletBalance(wallet) {
      const symbol = wallet && wallet.currency === "USD" ? "$" : "¥";
      const raw = wallet && wallet.balance;
      const n = Number(raw);
      if (!Number.isFinite(n)) return symbol + String(raw || "0");
      if (n === 0) return symbol + "0.00";
      if (n < 0) return "-" + symbol + (n > -0.01 ? "0.01" : Math.abs(n).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 }));
      if (n < 0.01) return "<" + symbol + "0.01";
      const down = Math.trunc(n * 100) / 100;
      return symbol + down.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    }

    function balanceLabel(wallets, bonusWallets) {
      const allNormal = (wallets || []).filter((w) => w && typeof w.balance === "string");
      if (allNormal.length === 0) return null;
      const nonzero = allNormal.filter((w) => Number(w.balance) !== 0);
      // The Platform returns a zero wallet for the other display currency too.
      // Keep the footer short: show the funded wallet(s), or one zero wallet.
      const normal = nonzero.length > 0 ? nonzero : allNormal.slice(0, 1);
      let text = "Balance " + normal.map(formatWalletBalance).join(" + ");
      const bonus = (bonusWallets || []).filter((w) => w && typeof w.balance === "string" && Number(w.balance) > 0);
      if (bonus.length > 0) text += " + bonus " + bonus.map(formatWalletBalance).join(" + ");
      return text;
    }

    function windowReason(when) {
      const date = new Date(when);
      const localDate = shanghaiDate(date);
      if (CN_PUBLIC_HOLIDAYS.has(localDate)) {
        return "Off-peak — " + localDate + " is an official Chinese public-holiday rest date in Asia/Shanghai.";
      }
      const day = date.getUTCDay();
      const dayName = new Intl.DateTimeFormat("en-US", { weekday: "long", timeZone: "UTC" }).format(date);
      if (day === 0 || day === 6) return "Off-peak — " + dayName + " is a weekend; weekends are off-peak all day.";
      const minutes = date.getUTCHours() * 60 + date.getUTCMinutes();
      const utc = pad2(date.getUTCHours()) + ":" + pad2(date.getUTCMinutes()) + " UTC";
      if ((minutes >= 60 && minutes < 240) || (minutes >= 360 && minutes < 600)) {
        return "Peak — " + utc + " is inside a weekday peak window (" + dayName + ").";
      }
      return "Off-peak — " + utc + " is outside the weekday peak windows (" + dayName + ").";
    }

    function dialogRow(label, value, valueClass) {
      return h("div", { className: "dsh-cost-meter-dialog__row", key: label },
        h("span", { className: "dsh-cost-meter-dialog__label" }, label),
        h("span", { className: "dsh-cost-meter-dialog__value" + (valueClass ? " " + valueClass : "") }, value));
    }

    function CurrencyPicker() {
      const selected = React.useSyncExternalStore(subscribeCurrency, currencySnapshot, currencySnapshot);
      const [open, setOpen] = React.useState(false);
      const rootRef = React.useRef(null);
      const triggerRef = React.useRef(null);
      React.useEffect(() => {
        if (!open) return undefined;
        const onKeyDown = (event) => {
          if (event.key === "Escape") {
            event.stopPropagation();
            event.preventDefault();
            setOpen(false);
            if (triggerRef.current) triggerRef.current.focus();
          }
        };
        const onPointerDown = (event) => {
          if (!rootRef.current?.contains(event.target)) setOpen(false);
        };
        document.addEventListener("keydown", onKeyDown, true);
        document.addEventListener("pointerdown", onPointerDown, true);
        return () => {
          document.removeEventListener("keydown", onKeyDown, true);
          document.removeEventListener("pointerdown", onPointerDown, true);
        };
      }, [open]);
      const meta = CURRENCY_BY_CODE[selected] || CURRENCY_BY_CODE.USD;
      const flag = (entry) => h("img", {
        className: "dsh-cost-meter-currency__flag",
        src: "https://flagcdn.com/" + entry.flag + ".svg",
        alt: "", width: 20, height: 15, loading: "lazy", draggable: false,
      });
      const choose = (code) => {
        setCurrency(code);
        setOpen(false);
        if (triggerRef.current) triggerRef.current.focus();
      };
      return h("div", { className: "dsh-cost-meter-currency", ref: rootRef },
        h("div", { className: "dsh-cost-meter-currency__label" }, "Display currency"),
        h("button", {
          ref: triggerRef,
          type: "button",
          className: "dsh-cost-meter-currency__trigger",
          "aria-haspopup": "listbox",
          "aria-expanded": open,
          "aria-label": "Display currency: " + selected + " — " + meta.name,
          onClick: () => setOpen(!open),
        },
        flag(meta),
        h("span", { className: "dsh-cost-meter-currency__code" }, selected),
        h("span", { className: "dsh-cost-meter-currency__name" }, meta.name),
        h("span", { className: "dsh-cost-meter-currency__chevron", "aria-hidden": true }, open ? "▴" : "▾")),
        open ? h("div", { className: "dsh-cost-meter-currency__menu", role: "listbox", "aria-label": "Select display currency" },
          ...CURRENCIES.map((entry) => h("button", {
            key: entry.code, type: "button", role: "option", "aria-selected": entry.code === selected,
            className: "dsh-cost-meter-currency__option" + (entry.code === selected ? " dsh-cost-meter-currency__option--selected" : ""),
            onClick: () => choose(entry.code),
          }, flag(entry),
          h("span", { className: "dsh-cost-meter-currency__option-code" }, entry.code),
          h("span", { className: "dsh-cost-meter-currency__option-name" }, entry.name),
          entry.code === selected ? h("span", { className: "dsh-cost-meter-currency__selected", "aria-hidden": true }, "✓") : null))) : null);
    }

    function CostDetailsDialog(props) {
      const { when, result, windowText, panelRef, anchorName, savedBalanceText, liveBalanceText } = props;
      const fx = result.fx;
      const estimateRows = [
        dialogRow("Price window", windowText, result.window === "off-peak" ? "dsh-cost-meter-dialog__value--off-peak" : "dsh-cost-meter-dialog__value--peak"),
      ];
      estimateRows.push(dialogRow("Reply time", new Date(when).toLocaleString("en-SG", {
        timeZone: "Asia/Singapore", year: "numeric", month: "short", day: "numeric", hour: "2-digit", minute: "2-digit", hour12: true,
      }) + " SGT"));
      estimateRows.push(dialogRow("Balance at reply completion",
        savedBalanceText ? savedBalanceText.replace(/^Balance /, "") : "Not recorded",
        savedBalanceText ? undefined : "dsh-cost-meter-dialog__value--muted"));
      estimateRows.push(dialogRow("Current balance",
        liveBalanceText ? liveBalanceText.replace(/^Balance /, "") : "Unavailable",
        liveBalanceText ? undefined : "dsh-cost-meter-dialog__value--muted"));
      const notes = [];
      if (result.currency === "CNY") notes.push("Official DeepSeek CNY list price; no currency conversion applied.");
      else if (result.currency === "USD") notes.push("USD and CNY both use their official DeepSeek price lists; no FX conversion between them is applied.");
      else notes.push("CNY uses DeepSeek's official CNY list and USD uses its official USD list. The selected "
        + result.currency + " is converted from USD: 1 USD = " + result.fxRate + " " + result.currency
        + " · " + fx.source + " · rate date " + fx.date + ".");
      if (result.fxRate !== null && fx.fetchedAt > 0) {
        notes.push("FX fetched " + new Date(fx.fetchedAt).toLocaleString("en-SG", { timeZone: "Asia/Singapore", hour12: true }) + " SGT.");
      } else if (result.fxRate !== null) {
        notes.push("FX from bundled fallback snapshot.");
      }
      notes.push("Estimate uses DeepSeek public list prices with the displayed window — not an invoice. USD and CNY are official price lists; other currencies are converted from USD. Holiday calendar covers the 2026–2027 State Council rest dates.");
      notes.push("Balance at reply completion is a frozen observation from when the footer first appeared. DeepSeek may post charges later in batches, so it is not a verified per-turn debit; Current balance is the live wallet reading.");
      return h("div", {
        ref: panelRef,
        className: "dsh-cost-meter-dialog",
        role: "dialog",
        "aria-label": "Cost details for reply at " + formatClock12(when),
        style: { positionAnchor: anchorName },
      },
      h("div", { className: "dsh-cost-meter-dialog__title" },
        h("span", null, "Estimated cost"),
        h("span", { className: "dsh-cost-meter-dialog__title-value" },
          result.currency === "CNY" ? result.display : result.cnyDisplay + " ≈ " + result.display)),
      h("div", { className: "dsh-cost-meter-dialog__rule", "aria-hidden": true }),
      h("div", { className: "dsh-cost-meter-dialog__rows" }, ...estimateRows),
      h("div", { className: "dsh-cost-meter-dialog__note" }, windowReason(when)),
      h("div", { className: "dsh-cost-meter-dialog__rule", "aria-hidden": true }),
      h("div", { className: "dsh-cost-meter-dialog__note" }, ...notes.map((note, index) => h("div", { key: index }, note))),
      h("div", { className: "dsh-cost-meter-dialog__rule", "aria-hidden": true }),
      h(CurrencyPicker, null));
    }

    function formatAmount(symbol, value) {
      // One rule for both currencies: round to four decimal places, then drop
      // insignificant trailing zeros (and a bare decimal point).
      return symbol + value.toFixed(4).replace(/0+$/, "").replace(/\.$/, "");
    }

    function formatMoney(currency, value) {
      const meta = CURRENCY_BY_CODE[currency] || CURRENCY_BY_CODE.USD;
      const amount = formatAmount("", value);
      return meta.suffix ? amount + " " + meta.symbol : meta.symbol + amount;
    }

    function pad2(n) {
      return String(n).padStart(2, "0");
    }

    function formatClock12(when, now = Date.now()) {
      const d = new Date(when);
      const h24 = d.getHours();
      const hour = h24 % 12 || 12;
      const clock = hour + ":" + pad2(d.getMinutes()) + " " + (h24 >= 12 ? "PM" : "AM");
      const n = new Date(now);
      if (d.getFullYear() === n.getFullYear() && d.getMonth() === n.getMonth() && d.getDate() === n.getDate()) return clock;
      const md = d.toLocaleDateString("en-US", { month: "short", day: "numeric" });
      if (d.getFullYear() === n.getFullYear()) return md + ", " + clock;
      return d.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" }) + ", " + clock;
    }

    function estimate(usage, when, fx = rateState, currency = currencyCode) {
      const code = CURRENCY_BY_CODE[currency] ? currency : "USD";
      const priceCurrency = code === "CNY" ? "CNY" : "USD";
      const usdTable = priceTable(usage, "USD");
      const cnyTable = priceTable(usage, "CNY");
      if (usdTable === null || cnyTable === null || usage.cacheReadTokens === undefined) return null;
      const peak = isPeak(new Date(when));
      const cacheRead = usage.cacheReadTokens || 0;
      const cacheWrite = usage.cacheWriteTokens || 0;
      // DeepSeek lists cache-hit and cache-miss input rates. A cache write is
      // prompt-side input, so it is priced at the cache-miss rate here.
      const costOf = (table) => {
        const rate = peak ? table.peak : table.offPeak;
        return {
          amount: ((usage.uncachedInputTokens + cacheWrite) * rate.cacheMiss
            + cacheRead * rate.cacheHit + usage.outputTokens * rate.output) / 1e6,
          rate,
        };
      };
      const usdBase = costOf(usdTable);
      const cnyBase = costOf(cnyTable);
      const table = priceCurrency === "CNY" ? cnyTable : usdTable;
      const rate = peak ? table.peak : table.offPeak;
      let fxRate = null;
      let amount = code === "CNY" ? cnyBase.amount : usdBase.amount;
      if (code !== "USD" && code !== "CNY") {
        fxRate = Number(fx && fx.rates ? fx.rates[code] : NaN);
        if (!Number.isFinite(fxRate) || fxRate <= 0) return null;
        amount = usdBase.amount * fxRate;
      }
      return {
        peak,
        window: peak ? "peak" : "off-peak",
        currency: code,
        currencyName: CURRENCY_BY_CODE[code].name,
        priceCurrency,
        amount,
        fxRate,
        display: formatMoney(code, amount),
        cnyAmount: cnyBase.amount,
        cnyDisplay: formatMoney("CNY", cnyBase.amount),
        usdAmount: usdBase.amount,
        usdDisplay: formatMoney("USD", usdBase.amount),
        rate,
        cacheRead,
        cacheWrite,
        fx,
      };
    }

    function CostMeter(props) {
      const fx = React.useSyncExternalStore(subscribeRates, ratesSnapshot, ratesSnapshot);
      const balance = React.useSyncExternalStore(subscribeBalance, balanceSnapshot, balanceSnapshot);
      const currency = React.useSyncExternalStore(subscribeCurrency, currencySnapshot, currencySnapshot);
      const snapshots = React.useSyncExternalStore(subscribeSnapshots, snapshotsSnapshot, snapshotsSnapshot);
      const dialogId = React.useId();
      const [dialogOpen, setDialogOpen] = React.useState(false);
      const [failedCaptureId, setFailedCaptureId] = React.useState(null);
      const rootRef = React.useRef(null);
      const panelRef = React.useRef(null);
      const anchorName = "--dsh-cost-meter-" + dialogId.replace(/[^\w-]/g, "");
      const messageId = props.messageId;
      const tailNode = props.useChat((snapshot) => snapshot.nodes.values().find((node) =>
        node.kind === "turn-tail" && node.data && node.data.closing
        && node.data.closing.finalNode && node.data.closing.finalNode.messageId === messageId));
      const data = tailNode ? tailNode.data : null;
      const usage = data ? data.tokenUsage : null;
      const when = data && data.closing ? data.closing.time : undefined;
      const saved = validSavedSnapshot(balanceSnapshotFor(messageId)) ? balanceSnapshotFor(messageId) : null;
      const needsCapture = Boolean(usage && when && !saved && isSnapshotCandidate(when));
      React.useEffect(() => { void requestBalanceRefresh(); }, []);
      React.useEffect(() => { void loadBalanceSnapshots(); }, []);
      React.useEffect(() => {
        if (!needsCapture) return undefined;
        let cancelled = false;
        setFailedCaptureId(null);
        void (async () => {
          try {
            const live = await requestBalanceRefresh(true);
            if (!live || live.status !== "ready") throw new Error("balance is unavailable");
            await saveBalanceSnapshot(messageId, when, live);
          } catch (error) {
            if (!cancelled) {
              setFailedCaptureId(messageId);
              console.warn("[deepseek-cost-meter] Could not capture the balance for this reply.", error && error.message ? error.message : error);
            }
          }
        })();
        return () => { cancelled = true; };
      }, [messageId, when, needsCapture]);
      React.useEffect(() => {
        if (!dialogOpen) return undefined;
        const onKeyDown = (event) => {
          if (event.key === "Escape") {
            setDialogOpen(false);
            if (rootRef.current) rootRef.current.querySelector(".dsh-cost-meter__trigger")?.focus();
          }
        };
        const onPointerDown = (event) => {
          if (rootRef.current?.contains(event.target) || panelRef.current?.contains(event.target)) return;
          setDialogOpen(false);
        };
        document.addEventListener("keydown", onKeyDown);
        document.addEventListener("pointerdown", onPointerDown, true);
        return () => {
          document.removeEventListener("keydown", onKeyDown);
          document.removeEventListener("pointerdown", onPointerDown, true);
        };
      }, [dialogOpen]);
      if (!tailNode) return null;
      if (!usage) return null;
      const result = estimate(usage, when, fx, currency);
      if (result === null) return null;
      const t = props.t;
      const windowText = t(result.peak ? "peak" : "offPeak");
      const clock = formatClock12(when);
      const estimateText = result.currency === "CNY" ? result.display : result.cnyDisplay + " ≈ " + result.display;
      const savedBalanceText = saved ? balanceLabel(saved.wallets, saved.bonusWallets) : null;
      const liveBalanceText = balance.status === "ready" || balance.status === "stale"
        ? balanceLabel(balance.wallets, balance.bonusWallets) : null;
      let footerBalanceText;
      let balanceKind;
      if (saved) {
        footerBalanceText = savedBalanceText || "Balance unavailable";
        balanceKind = savedBalanceText ? "snapshot" : "error";
      } else if (needsCapture && failedCaptureId !== messageId) {
        footerBalanceText = "Balance snapshot…";
        balanceKind = "pending";
      } else if (snapshots.status === "idle" || snapshots.status === "loading") {
        footerBalanceText = "Balance loading…";
        balanceKind = "loading";
      } else if (snapshots.status === "error") {
        footerBalanceText = "Balance unavailable";
        balanceKind = "error";
      } else {
        footerBalanceText = "Balance not recorded";
        balanceKind = "unrecorded";
      }
      const children = [
        h("span", { className: "dsh-cost-meter__when" },
          h("span", { className: "dsh-cost-meter__time" }, clock),
          h("span", { className: "dsh-cost-meter__window" }, windowText)),
      ];
      if (footerBalanceText) {
        children.push(
          h("span", { className: "dsh-cost-meter__sep", "aria-hidden": true }, "·"),
          h("span", {
            className: "dsh-cost-meter__balance" + (balanceKind === "snapshot" ? "" : " dsh-cost-meter__balance--unrecorded"),
            "data-balance-status": balanceKind,
          }, footerBalanceText));
      }
      children.push(
        h("span", { className: "dsh-cost-meter__sep", "aria-hidden": true }, "·"),
        h("span", { className: "dsh-cost-meter__estimate" },
          "Est. ",
          h("span", { className: "dsh-cost-meter__amount" }, estimateText)));
      const trigger = h("button", {
        type: "button",
        className: "dsh-cost-meter__trigger",
        "aria-haspopup": "dialog",
        "aria-expanded": dialogOpen,
        "aria-label": clock + ", " + windowText
          + (footerBalanceText ? ", " + footerBalanceText : "") + ", estimated " + estimateText
          + ". Open cost details.",
        onClick: () => {
          if (!dialogOpen) void requestBalanceRefresh();
          setDialogOpen(!dialogOpen);
        },
      }, ...children);
      return h("span", {
        ref: rootRef,
        className: "dsh-cost-meter",
        "data-dsh-cost-meter": "",
        "data-window": result.window,
        style: { anchorName },
      },
      trigger,
      dialogOpen ? createPortal(h(CostDetailsDialog, {
        when, result, windowText, panelRef, anchorName,
        savedBalanceText: savedBalanceText || null,
        liveBalanceText: liveBalanceText || null,
      }), document.body) : null);
    }

    function apply(ctx) {
      try {
        localStorage.removeItem("dsh-deepseek-cost-meter.debits.v1");
        localStorage.removeItem("dsh-deepseek-cost-meter.debits.v2");
        localStorage.removeItem("dsh-deepseek-cost-meter.fx.v1");
      } catch (error) { /* storage optional */ }
      ctx.effect(() => ctx.locale.register(NS, DICT), "deepseek-cost-meter: locale");
      ctx.effect(() => { void loadBalanceSnapshots(); }, "deepseek-cost-meter: load saved balance snapshots");
      ctx.effect(() => {
        publishRates(readStoredRates() || DEFAULT_RATES);
        void refreshRates();
        const timer = setInterval(() => { void refreshRates(); }, DAY_MS);
        return () => { clearInterval(timer); };
      }, "deepseek-cost-meter: refresh FX on open and daily");
      let balanceInFlight = null;
      let lastBalanceAttempt = 0;
      const balanceRefresherForContext = async (force) => {
        if (balanceInFlight) return balanceInFlight;
        if (!force && Date.now() - lastBalanceAttempt < BALANCE_REQUEST_GAP_MS) return null;
        lastBalanceAttempt = Date.now();
        const read = async () => {
          try {
            const result = await ctx.remote.account.getBalance({
              version: (globalThis.process && globalThis.process.env && globalThis.process.env.DSH_CLIENT_VERSION) || "0.3.0-rc.4",
              locale: ctx.locale.getSnapshot().active,
              timezoneOffsetSeconds: -new Date().getTimezoneOffset() * 60,
            });
            if (!result || !result.ok) throw new Error("balance request failed");
            const value = result.value;
            if (!value || value.status !== "ready") throw new Error("balance unavailable");
            const next = {
              status: "ready", wallets: value.value || [], bonusWallets: value.bonusWallets || [],
              fetchedAt: Date.now(), error: null,
            };
            publishBalance(next);
            return next;
          } catch (error) {
            publishBalance({
              ...balanceState,
              status: balanceState.wallets.length > 0 ? "stale" : "error",
              error: error && error.message ? error.message : String(error),
            });
            return null;
          }
        };
        balanceInFlight = read().finally(() => { balanceInFlight = null; });
        return balanceInFlight;
      };
      balanceRefresher = balanceRefresherForContext;
      ctx.effect(() => {
        void balanceRefresherForContext(true);
        const timer = setInterval(() => { void balanceRefresherForContext(true); }, BALANCE_REFRESH_MS);
        return () => {
          clearInterval(timer);
          if (balanceRefresher === balanceRefresherForContext) balanceRefresher = null;
        };
      }, "deepseek-cost-meter: account balance refresh");
      ctx.effect(() => {
        const style = document.createElement("style");
        style.setAttribute("data-dsh-deepseek-cost-meter", "");
        style.textContent = CSS;
        document.head.appendChild(style);
        return () => style.remove();
      }, "deepseek-cost-meter: style");
      ctx.slots.inject("conversation.chat.assistant-actions", () => ctx.slots.register({
        name: "conversation.chat.assistant-actions",
        id: "deepseek-cost-meter",
        order: 20,
        locale: NS,
      }, CostMeter));
    }

    return {
      inject: ["slots", "locale", "remote", "remote.account"],
      apply,
      __test: {
        isPeak, estimate, formatAmount, formatMoney, formatClock12, priceTable, CostMeter, MODELS, PRICES,
        DEFAULT_RATES, parseFrankfurter, ratesSnapshot, subscribeRates, publishRates, makeRates,
        CURRENCIES, CURRENCY_BY_CODE, currencySnapshot, subscribeCurrency, setCurrency,
        CurrencyPicker,
        balanceSnapshot, subscribeBalance, publishBalance, balanceLabel, formatWalletBalance,
        snapshotsSnapshot, subscribeSnapshots, publishSnapshots, balanceSnapshotFor, rememberBalanceSnapshot,
        loadBalanceSnapshots, saveBalanceSnapshot, isSnapshotCandidate,
        CN_PUBLIC_HOLIDAYS,
        windowReason, CostDetailsDialog,
      },
    };
  },
});
