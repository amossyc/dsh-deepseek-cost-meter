/* DeepSeek cost meter — adds a price-window label, CNY list-price cost and
 * SGD conversion to the built-in per-turn usage footer.
 * Pricing snapshot: DeepSeek 中文模型价格页, 2026-12-18, quoted in CNY.
 * FX is refreshed from Frankfurter (ECB reference rates) when the client starts
 * and once every 24 h after that. The last good result is cached in localStorage;
 * the bundled snapshot (17 Dec 2026: USD/CNY 6.7051, USD/SGD 1.3017) is the
 * offline first-run fallback. DeepSeek's CNY token prices and the State Council
 * holiday calendar (2026–2027) are manually maintained. */
window.__ModuleLoader__.load({
  id: "@local/dsh-deepseek-cost-meter",
  factory(require) {
    const React = require("react");
    const h = React.createElement;

    const NS = "deepseekCostMeter";
    const DAY_MS = 24 * 60 * 60 * 1000;
    const RATE_URL = "https://api.frankfurter.dev/v1/latest?base=USD&symbols=SGD,CNY";
    const RATE_STORAGE_KEY = "dsh-deepseek-cost-meter.fx.v1";
    const DEFAULT_RATES = Object.freeze({
      usdCny: 6.7051, usdSgd: 1.3017, date: "2026-12-17", fetchedAt: 0, source: "bundled snapshot",
    });
    let rateState = DEFAULT_RATES;
    const rateListeners = new Set();
    const BALANCE_REFRESH_MS = 60_000;
    const BALANCE_REQUEST_GAP_MS = 30_000;
    let balanceState = { status: "idle", wallets: [], bonusWallets: [], fetchedAt: 0, error: null };
    const balanceListeners = new Set();
    let balanceRefresher = null;
    const FLASH = {
      offPeak: { cacheHit: 0.02, cacheMiss: 1, output: 4 },
      peak: { cacheHit: 0.04, cacheMiss: 2, output: 8 },
    };
    const PRO = {
      offPeak: { cacheHit: 0.15, cacheMiss: 4.5, output: 13.5 },
      peak: { cacheHit: 0.3, cacheMiss: 9, output: 27 },
    };
    const MODELS = {
      "deepseek-flash": FLASH,
      "deepseek-v4-flash": FLASH,
      "deepseek-v4-flash-vision-exp": FLASH,
      "deepseek-v4-pro": PRO,
      "deepseek-v4-pro-0813": PRO,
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
      ".dsh-cost-meter{order:10;display:inline-flex;align-items:center;gap:5px;height:calc(28px + var(--dsh-content-font-delta,0px));padding:6px 4px;font-size:calc(var(--dsh-content-font-size-secondary,13px) - 1px);line-height:calc(24px + var(--dsh-content-font-delta,0px));white-space:nowrap;font-variant-numeric:tabular-nums;color:var(--dsw-alias-label-tertiary)}",
      ".dsh-cost-meter__window{font-weight:600}",
      ".dsh-cost-meter[data-window='off-peak'] .dsh-cost-meter__window{color:var(--dsw-alias-state-success-primary)}",
      ".dsh-cost-meter[data-window='peak'] .dsh-cost-meter__window{color:var(--dsw-alias-state-warn-primary)}",
      ".dsh-cost-meter__cost{color:var(--dsw-static-blue-400)}",
      ".dsh-cost-meter__balance{font-weight:400}",
      "[data-turn-tail] span:has(> span > button[aria-haspopup='dialog']){display:contents}",
      "[data-turn-tail] span:has(> span > button[aria-haspopup='dialog']) > span:first-child{margin-left:8px}",
      "[data-turn-tail]:has(.dsh-cost-meter) span:has(> span > button[aria-haspopup='dialog']) > span:last-child{display:none}",
      ".dsh-cost-meter__time{font-weight:400}",
      "[data-turn-tail]:has(.dsh-cost-meter) > div:last-child{opacity:1 !important;transition:none !important}",
      "@media (max-width:640px){.dsh-cost-meter{display:none}}",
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

    function priceTable(usage) {
      const routes = usage && Array.isArray(usage.routes) ? usage.routes : [];
      if (routes.length === 0) return null;
      const tables = routes.map((r) => MODELS[r && r.model]);
      if (tables.some((t) => t === undefined)) return null;
      if (tables.some((t) => t !== tables[0])) return null;
      return tables[0];
    }

    function makeRates(raw, source) {
      if (!raw) return null;
      const usdCny = Number(raw.usdCny);
      const usdSgd = Number(raw.usdSgd);
      if (!Number.isFinite(usdCny) || usdCny <= 0 || !Number.isFinite(usdSgd) || usdSgd <= 0) return null;
      return {
        usdCny,
        usdSgd,
        date: typeof raw.date === "string" ? raw.date : "",
        fetchedAt: Number.isFinite(Number(raw.fetchedAt)) ? Number(raw.fetchedAt) : Date.now(),
        source: source || raw.source || "cached FX rates",
      };
    }

    function parseFrankfurter(payload) {
      if (!payload || payload.base !== "USD" || !payload.rates) return null;
      return makeRates({
        usdCny: payload.rates.CNY, usdSgd: payload.rates.SGD,
        date: payload.date || "", fetchedAt: Date.now(),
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

    function formatAmount(symbol, value) {
      // One rule for both currencies: round to four decimal places, then drop
      // insignificant trailing zeros (and a bare decimal point).
      return symbol + value.toFixed(4).replace(/0+$/, "").replace(/\.$/, "");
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

    function estimate(usage, when, fx = rateState) {
      const table = priceTable(usage);
      if (table === null || usage.cacheReadTokens === undefined) return null;
      const peak = isPeak(new Date(when));
      const rate = peak ? table.peak : table.offPeak;
      const cacheRead = usage.cacheReadTokens || 0;
      const cacheWrite = usage.cacheWriteTokens || 0;
      // DeepSeek lists cache-hit and cache-miss input rates. A cache write is
      // prompt-side input, so it is priced at the cache-miss rate here.
      const cny = ((usage.uncachedInputTokens + cacheWrite) * rate.cacheMiss
        + cacheRead * rate.cacheHit + usage.outputTokens * rate.output) / 1e6;
      const sgdPerCny = fx.usdSgd / fx.usdCny;
      const sgd = cny * sgdPerCny;
      return {
        peak,
        window: peak ? "peak" : "off-peak",
        cny,
        sgd,
        displayCny: formatAmount("¥", cny),
        displaySgd: formatAmount("S$", sgd),
        rate,
        cacheRead,
        cacheWrite,
        fx: { ...fx, sgdPerCny },
      };
    }

    function details(usage, when, result) {
      const n = (v) => Number(v || 0).toLocaleString("en-US");
      const r = result.rate;
      const date = new Date(when);
      return [
        "Estimated with DeepSeek CNY list prices — " + (result.peak ? "Peak" : "Off-peak") + ".",
        "Reply time: " + date.toLocaleString("en-SG", { timeZone: "Asia/Singapore", hour12: false }) + " SGT.",
        "Uncached input: " + n(usage.uncachedInputTokens) + " tok × ¥" + r.cacheMiss + "/M",
        "Cache read: " + n(result.cacheRead) + " tok × ¥" + r.cacheHit + "/M",
        "Cache write: " + n(result.cacheWrite) + " tok × ¥" + r.cacheMiss + "/M",
        "Output: " + n(usage.outputTokens) + " tok × ¥" + r.output + "/M",
        "= ¥" + result.cny.toFixed(5) + " × " + result.fx.sgdPerCny.toFixed(8) + " SGD/CNY = " + result.displaySgd,
        "FX (" + result.fx.source + "): US$1 = ¥" + result.fx.usdCny + " = S$" + result.fx.usdSgd + "; rate date " + result.fx.date + ".",
        result.fx.fetchedAt > 0
          ? "FX fetched: " + new Date(result.fx.fetchedAt).toLocaleString("en-SG", { timeZone: "Asia/Singapore", hour12: true }) + " SGT."
          : "FX fetched: bundled fallback snapshot.",
        "Chinese public-holiday rest dates for 2026–2027 (State Council schedules) are off-peak in full.",
        "Not an invoice. The price table and annual holiday calendar are maintained manually.",
      ].join("\n");
    }

    function CostMeter(props) {
      const fx = React.useSyncExternalStore(subscribeRates, ratesSnapshot, ratesSnapshot);
      const balance = React.useSyncExternalStore(subscribeBalance, balanceSnapshot, balanceSnapshot);
      React.useEffect(() => { void requestBalanceRefresh(); }, []);
      const messageId = props.messageId;
      const tailNode = props.useChat((snapshot) => snapshot.nodes.values().find((node) =>
        node.kind === "turn-tail" && node.data && node.data.closing
        && node.data.closing.finalNode && node.data.closing.finalNode.messageId === messageId));
      if (!tailNode) return null;
      const data = tailNode.data;
      const usage = data.tokenUsage;
      if (!usage) return null;
      const when = data.closing.time;
      const result = estimate(usage, when, fx);
      if (result === null) return null;
      const t = props.t;
      const windowText = t(result.peak ? "peak" : "offPeak");
      const tip = details(usage, when, result);
      const clock = formatClock12(when);
      const balanceText = balance.status === "ready" || balance.status === "stale"
        ? balanceLabel(balance.wallets, balance.bonusWallets) : null;
      return h("span", {
        className: "dsh-cost-meter",
        "data-dsh-cost-meter": "",
        "data-window": result.window,
        title: tip,
        "aria-label": windowText + ", estimated " + result.displayCny + " or " + result.displaySgd
          + (balanceText ? ", " + balanceText : ""),
      },
      h("span", { className: "dsh-cost-meter__window" }, windowText),
      h("span", { className: "dsh-cost-meter__sep", "aria-hidden": true }, "·"),
      h("span", { className: "dsh-cost-meter__cost" }, result.displayCny + " ≈ " + result.displaySgd),
      h("span", { className: "dsh-cost-meter__sep", "aria-hidden": true }, "·"),
      h("span", { className: "dsh-cost-meter__time" }, clock),
      ...(balanceText ? [
        h("span", { className: "dsh-cost-meter__sep", "aria-hidden": true }, "·"),
        h("span", {
          className: "dsh-cost-meter__balance",
          "data-balance-status": balance.status,
          title: "DeepSeek account balance, fetched " + new Date(balance.fetchedAt).toLocaleTimeString("en-SG", { hour12: true }) + " SGT. Refreshes at most once a minute and after new replies.",
        }, balanceText),
      ] : []));
    }

    function apply(ctx) {
      ctx.effect(() => ctx.locale.register(NS, DICT), "deepseek-cost-meter: locale");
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
            publishBalance({
              status: "ready", wallets: value.value || [], bonusWallets: value.bonusWallets || [],
              fetchedAt: Date.now(), error: null,
            });
          } catch (error) {
            publishBalance({
              ...balanceState,
              status: balanceState.wallets.length > 0 ? "stale" : "error",
              error: error && error.message ? error.message : String(error),
            });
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
        isPeak, estimate, formatAmount, formatClock12, priceTable, details, CostMeter, MODELS,
        DEFAULT_RATES, parseFrankfurter, ratesSnapshot, subscribeRates, publishRates, makeRates,
        balanceSnapshot, subscribeBalance, publishBalance, balanceLabel, formatWalletBalance,
        CN_PUBLIC_HOLIDAYS,
      },
    };
  },
});
