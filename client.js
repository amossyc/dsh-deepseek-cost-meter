/* DeepSeek cost meter — adds a price-window label, CNY list-price cost and
 * SGD conversion to the built-in per-turn usage footer.
 * Pricing snapshot: DeepSeek 中文模型价格页, 2026-12-18, quoted in CNY.
 * FX is refreshed from Frankfurter (ECB reference rates) when the client starts
 * and once every 24 h after that. The last good result is cached in localStorage;
 * the bundled snapshot (17 Dec 2026: USD/CNY 6.7051, USD/SGD 1.3017) is the
 * offline first-run fallback. DeepSeek's CNY token prices and the State Council
 * holiday calendar (2026–2027) are manually maintained. For new turns, the
 * actual CNY wallet decrease is reconciled against the displayed-window estimate. */
window.__ModuleLoader__.load({
  id: "@local/dsh-deepseek-cost-meter",
  factory(require) {
    const React = require("react");
    const { createPortal } = require("react-dom");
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
    const CHECK_STORAGE_KEY = "dsh-deepseek-cost-meter.debits.v2";
    const LEGACY_CHECK_STORAGE_KEY = "dsh-deepseek-cost-meter.debits.v1";
    const CHECK_POLL_MS = 1_200;
    const CHECK_SLOW_POLL_MS = 5_000;
    const CHECK_SETTLE_MS = 3_600;
    // DeepSeek posts wallet debits in batches after a turn ends. The previous
    // turn's final charge can arrive well over a minute after its close, so a
    // few quiet seconds are not enough to call a difference final.
    const CHECK_QUIET_MS = 45_000;
    const CHECK_TIMEOUT_MS = 150_000;
    const CHECK_TOLERANCE_CNY = 0.000001;
    const BASELINE_MAX_AGE_MS = 5 * 60_000;
    let turnChecks = loadStoredTurnChecks();
    let turnCheckRevision = 0;
    const turnCheckListeners = new Set();
    const activeTurnChecks = new Map();
    let settleBalanceForTurn = null;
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
      ".dsh-cost-meter{order:10;display:inline-flex;min-width:0}",
      ".dsh-cost-meter__trigger{display:inline-flex;align-items:center;gap:5px;height:calc(28px + var(--dsh-content-font-delta,0px));padding:6px 4px;border:0;border-radius:var(--dsw-radius-sm);background:transparent;color:var(--dsw-alias-label-tertiary);font-family:inherit;font-size:calc(var(--dsh-content-font-size-secondary,13px) - 1px);line-height:calc(24px + var(--dsh-content-font-delta,0px));white-space:nowrap;font-variant-numeric:tabular-nums;cursor:pointer}",
      ".dsh-cost-meter__trigger:hover,.dsh-cost-meter__trigger[aria-expanded='true']{background:var(--dsw-alias-interactive-bg-hover)}",
      ".dsh-cost-meter__window{font-weight:600}",
      ".dsh-cost-meter[data-window='off-peak'] .dsh-cost-meter__window{color:var(--dsw-alias-state-success-primary)}",
      ".dsh-cost-meter[data-window='peak'] .dsh-cost-meter__window{color:var(--dsw-alias-state-warn-primary)}",
      ".dsh-cost-meter__balance{font-weight:400}",
      ".dsh-cost-meter__check{font-weight:600}",
      ".dsh-cost-meter__check .dsh-cost-meter__amount{color:var(--dsw-static-blue-400)}",
      ".dsh-cost-meter__check[data-check-status='match']{color:var(--dsw-alias-state-success-primary)}",
      ".dsh-cost-meter__check[data-check-status='mismatch'],.dsh-cost-meter__check[data-check-status='mixed']{color:var(--dsw-alias-state-warn-primary)}",
      ".dsh-cost-meter-dialog{position:fixed;z-index:1100;box-sizing:border-box;width:max-content;min-width:min(360px,calc(100vw - 24px));max-width:min(470px,calc(100vw - 24px));padding:16px;border:0;border-radius:var(--dsw-radius-lg);background:var(--dsw-specific-menu);backdrop-filter:var(--dsw-menu-backdrop-filter);--dsw-elevation-stroke-color:var(--dsw-alias-border-l1);box-shadow:var(--dsw-elevation-prominent);font-size:12px;line-height:18px;color:var(--dsw-alias-label-secondary);cursor:default;max-height:calc(100dvh - 12px - max(12px,var(--dsh-frame-overlay-top,12px)));overflow-x:hidden;overflow-y:auto;--dsh-scrollbar-thumb:var(--dsw-alias-scrollbar-bg-l2);--dsh-scrollbar-thumb-hover:var(--dsw-alias-scrollbar-hover-l2);position-area:none;top:max(12px,var(--dsh-frame-overlay-top,12px));bottom:calc(anchor(top) + 8px);left:anchor(left);right:12px;position-try-fallbacks:--dsh-cost-meter-window,--dsh-cost-meter-opposite,--dsh-cost-meter-wide-opposite,--dsh-cost-meter-tall,--dsh-cost-meter-viewport;align-self:end;justify-self:start;height:fit-content;min-height:0;margin:0;text-align:left;font-variant-numeric:tabular-nums}",
      ".dsh-cost-meter-dialog__title{display:flex;justify-content:space-between;align-items:baseline;gap:16px;margin-bottom:8px;color:var(--dsw-alias-label-primary);font-size:13px;font-weight:500;line-height:18px}",
      ".dsh-cost-meter-dialog__title-value{white-space:nowrap;font-variant-numeric:tabular-nums}",
      ".dsh-cost-meter-dialog__rule{margin-bottom:10px;border-top:0.5px solid var(--dsw-alias-border-l2)}",
      ".dsh-cost-meter-dialog__section{display:flex;justify-content:space-between;align-items:baseline;gap:16px;margin-bottom:6px;color:var(--dsw-alias-label-primary);font-weight:500}",
      ".dsh-cost-meter-dialog__status[data-check-status='match']{color:var(--dsw-alias-state-success-primary)}",
      ".dsh-cost-meter-dialog__status[data-check-status='mismatch'],.dsh-cost-meter-dialog__status[data-check-status='mixed']{color:var(--dsw-alias-state-warn-primary)}",
      ".dsh-cost-meter-dialog__rows{display:grid;grid-template-columns:minmax(100px,auto) minmax(0,1fr);gap:5px 16px}",
      ".dsh-cost-meter-dialog__row{display:contents}",
      ".dsh-cost-meter-dialog__label{color:var(--dsw-alias-label-tertiary)}",
      ".dsh-cost-meter-dialog__value{min-width:0;color:var(--dsw-alias-label-secondary);text-align:right;overflow-wrap:anywhere;font-variant-numeric:tabular-nums}",
      ".dsh-cost-meter-dialog__value--off-peak{color:var(--dsw-alias-state-success-primary);font-weight:600}",
      ".dsh-cost-meter-dialog__value--peak{color:var(--dsw-alias-state-warn-primary);font-weight:600}",
      ".dsh-cost-meter-dialog__amount{color:var(--dsw-static-blue-400)}",
      ".dsh-cost-meter-dialog__note{margin-top:8px;color:var(--dsw-alias-label-tertiary);font-size:11px;line-height:17px}",
      ".dsh-cost-meter-dialog__note>div+div{margin-top:3px}",
      "[data-turn-tail] span:has(> span > button[aria-haspopup='dialog']){display:contents}",
      "[data-turn-tail] span:has(> span > button[aria-haspopup='dialog']) > span:first-child{margin-left:8px}",
      "[data-turn-tail]:has(.dsh-cost-meter) span:has(> span > button[aria-haspopup='dialog']) > span:last-child{display:none}",
      ".dsh-cost-meter__time{font-weight:400}",
      "[data-turn-tail]:has(.dsh-cost-meter) > div:last-child{opacity:1 !important;transition:none !important}",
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

    function cnyWalletTotal(wallets) {
      let total = 0;
      for (const wallet of wallets || []) {
        if (!wallet || wallet.currency !== "CNY") continue;
        const amount = Number(wallet.balance);
        if (!Number.isFinite(amount)) return null;
        total += amount;
      }
      return total;
    }

    function walletTotals(state) {
      if (!state) return null;
      const all = [...(state.wallets || []), ...(state.bonusWallets || [])];
      if (!all.some((wallet) => wallet && wallet.currency === "CNY")) return null;
      const normalCny = cnyWalletTotal(state.wallets);
      const bonusCny = cnyWalletTotal(state.bonusWallets);
      if (normalCny === null || bonusCny === null) return null;
      return { normalCny, bonusCny, totalCny: normalCny + bonusCny };
    }

    function loadStoredTurnChecks() {
      try {
        const raw = JSON.parse(localStorage.getItem(CHECK_STORAGE_KEY) || "[]");
        if (!Array.isArray(raw)) return new Map();
        const allowed = new Set(["match", "mismatch", "mixed", "unavailable"]);
        return new Map(raw.filter((record) => record && typeof record.messageId === "string" && allowed.has(record.status))
          .map((record) => [record.messageId, record]));
      } catch (error) {
        return new Map();
      }
    }

    function saveTurnChecks() {
      try {
        const finalChecks = [...turnChecks.values()].filter((record) => record.status !== "checking")
          .sort((a, b) => (a.closedAt || 0) - (b.closedAt || 0)).slice(-100);
        localStorage.setItem(CHECK_STORAGE_KEY, JSON.stringify(finalChecks));
      } catch (error) {
        // Persistence is optional; in-memory checks still render.
      }
    }

    function turnChecksSnapshot() {
      return turnCheckRevision;
    }

    function subscribeTurnChecks(listener) {
      turnCheckListeners.add(listener);
      return () => turnCheckListeners.delete(listener);
    }

    function getTurnCheck(messageId) {
      return turnChecks.get(messageId);
    }

    function publishTurnCheck(record) {
      turnChecks.set(record.messageId, record);
      turnCheckRevision += 1;
      if (record.status !== "checking") saveTurnChecks();
      for (const listener of [...turnCheckListeners]) listener();
    }

    function roundCny(value) {
      return Math.round((value + Number.EPSILON) * 1e8) / 1e8;
    }

    function formatExactCny(value) {
      if (!Number.isFinite(value)) return "—";
      const sign = value < 0 ? "-" : "";
      const amount = Math.abs(value).toFixed(8).replace(/0+$/, "").replace(/\.$/, "");
      return sign + "¥" + amount;
    }

    function formatSignedCny(value) {
      if (!Number.isFinite(value)) return "—";
      return (value > 0 ? "+" : value < 0 ? "-" : "") + formatExactCny(Math.abs(value));
    }

    function assessBalanceDelta(expectedCny, baseline, after, options = {}) {
      if (!baseline || !after || !Number.isFinite(expectedCny) || !Number.isFinite(baseline.totalCny) || !Number.isFinite(after.totalCny)) {
        return { status: "unavailable", reason: "missing-data", actualCny: null, differenceCny: null };
      }
      const actualCny = roundCny(baseline.totalCny - after.totalCny);
      const differenceCny = roundCny(actualCny - expectedCny);
      const common = { actualCny, differenceCny, toleranceCny: CHECK_TOLERANCE_CNY };
      if (options.concurrent) return { ...common, status: "unavailable", reason: "concurrent-activity" };
      if (actualCny < 0) return { ...common, status: "unavailable", reason: "balance-increased" };
      if (options.mixed) return { ...common, status: "mixed", reason: "window-changed" };
      if (Math.abs(differenceCny) <= CHECK_TOLERANCE_CNY) return { ...common, status: "match", reason: null };
      return { ...common, status: "mismatch", reason: "amount-differs" };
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

    function windowChangesDuringTurn(turnLocation, closingWhen, startedAt) {
      const start = Number(startedAt);
      const end = Math.max(Number(closingWhen), Number(turnLocation && turnLocation.end && turnLocation.end.time) || 0);
      if (!Number.isFinite(start) || !Number.isFinite(end) || end < start || end - start > 7 * 24 * 60 * 60 * 1000) return true;
      const first = isPeak(new Date(start));
      for (let time = Math.ceil(start / 60_000) * 60_000; time <= end; time += 60_000) {
        if (isPeak(new Date(time)) !== first) return true;
      }
      return isPeak(new Date(end)) !== first;
    }

    function turnTrackerKey(sessionId, turn) {
      return String(sessionId || "") + ":" + String(turn);
    }

    function beginTrackedTurn(sessionId, turnLocation) {
      if (!sessionId || !turnLocation) return;
      const turn = Number(turnLocation.turn);
      if (!Number.isFinite(turn)) return;
      const key = turnTrackerKey(sessionId, turn);
      if (activeTurnChecks.has(key)) return;
      const now = Date.now();
      const others = [...activeTurnChecks.values()].filter((entry) => !entry.finalized && now - entry.startedAt < 2 * 60 * 60_000);
      const concurrent = others.length > 0;
      for (const other of others) {
        other.concurrent = true;
      }
      const startedAt = Number(turnLocation.start && turnLocation.start.time);
      const totals = walletTotals(balanceState);
      let baseline = null;
      let baselineError = null;
      if (!Number.isFinite(startedAt)) baselineError = "missing-start-time";
      else if (!totals || balanceState.fetchedAt <= 0) baselineError = "no-before-balance";
      else if (balanceState.fetchedAt > startedAt) baselineError = "baseline-after-start";
      else if (startedAt - balanceState.fetchedAt > BASELINE_MAX_AGE_MS) baselineError = "baseline-too-old";
      else baseline = { ...totals, fetchedAt: balanceState.fetchedAt };
      activeTurnChecks.set(key, {
        key, sessionId: String(sessionId), turn, startedAt, closedAt: 0, phase: "tracking",
        baseline, baselineError, concurrent, finalized: false, record: null,
      });
    }

    function finalizeTurnCheck(tracker, patch) {
      if (tracker.finalized) return;
      tracker.finalized = true;
      tracker.phase = "done";
      const record = { ...tracker.record, ...patch };
      tracker.record = record;
      activeTurnChecks.delete(tracker.key);
      publishTurnCheck(record);
    }

    async function verifyTurnBalance(tracker, result, mixed, readBalance, isCancelled, timing = {}) {
      const pollMs = timing.pollMs || CHECK_POLL_MS;
      const slowPollMs = timing.slowPollMs || CHECK_SLOW_POLL_MS;
      const settleMs = timing.settleMs || CHECK_SETTLE_MS;
      const quietMs = timing.quietMs || timing.settleMs || CHECK_QUIET_MS;
      const timeoutMs = timing.timeoutMs || CHECK_TIMEOUT_MS;
      const startedAt = Date.now();
      const deadline = Date.now() + timeoutMs;
      const hasBaseline = Boolean(tracker.baseline);
      let lastTotal = null;
      let stableSince = null;
      let lastAfter = null;
      while (!isCancelled() && !tracker.finalized) {
        if (tracker.concurrent) {
          finalizeTurnCheck(tracker, {
            status: "unavailable", reason: "concurrent-activity", actualCny: null, differenceCny: null,
          });
          return;
        }
        const snapshot = await readBalance(tracker.closedAt);
        if (isCancelled() || tracker.finalized) return;
        if (tracker.concurrent) continue;
        const now = Date.now();
        const after = snapshot && snapshot.status === "ready" ? walletTotals(snapshot) : null;
        if (after) {
          const same = lastTotal !== null && Math.abs(after.totalCny - lastTotal) < 1e-9;
          if (!same) stableSince = now;
          else if (stableSince === null) stableSince = now;
          lastTotal = after.totalCny;
          lastAfter = { ...after, fetchedAt: snapshot.fetchedAt };
          const observedDebit = hasBaseline ? tracker.baseline.totalCny - after.totalCny : null;
          if (hasBaseline) {
            const assessment = assessBalanceDelta(result.cny, tracker.baseline, lastAfter, { mixed, concurrent: tracker.concurrent });
            // An exact match is safe to accept after a short confirmation. A
            // difference is provisional until the longer quiet period: late
            // charges can still be arriving from this or the previous turn.
            if (!mixed && assessment.status === "match" && now - stableSince >= settleMs) {
              finalizeTurnCheck(tracker, { ...assessment, after: lastAfter, afterAt: lastAfter.fetchedAt });
              return;
            }
            if (now - stableSince >= quietMs) {
              finalizeTurnCheck(tracker, { ...assessment, after: lastAfter, afterAt: lastAfter.fetchedAt });
              return;
            }
          }
          if (!hasBaseline && now - stableSince >= quietMs) {
            finalizeTurnCheck(tracker, {
              status: "unavailable", reason: tracker.baselineError || "no-before-balance",
              after: lastAfter, afterAt: lastAfter.fetchedAt,
            });
            return;
          }
        } else {
          lastTotal = null;
          stableSince = null;
        }
        if (now >= deadline) break;
        const delay = now - startedAt < 15_000 ? pollMs : slowPollMs;
        await new Promise((resolve) => setTimeout(resolve, Math.min(delay, Math.max(1, deadline - Date.now()))));
      }
      if (isCancelled() || tracker.finalized || tracker.concurrent) return;
      if (!hasBaseline) {
        finalizeTurnCheck(tracker, {
          status: "unavailable", reason: tracker.baselineError || "no-before-balance",
          after: lastAfter, afterAt: lastAfter ? lastAfter.fetchedAt : null,
        });
        return;
      }
      const observedDebit = lastAfter ? tracker.baseline.totalCny - lastAfter.totalCny : null;
      finalizeTurnCheck(tracker, {
        status: "unavailable",
        reason: observedDebit > 0 ? "balance-not-settled" : "no-debit-observed",
        actualCny: observedDebit > 0 ? roundCny(observedDebit) : null,
        differenceCny: observedDebit > 0 ? roundCny(observedDebit - result.cny) : null,
        after: lastAfter, afterAt: lastAfter ? lastAfter.fetchedAt : null,
      });
    }

    function handleTurnClosed(sessionId, turnLocation, tailData) {
      if (!sessionId || !turnLocation || !tailData || !tailData.closing || !tailData.closing.finalNode) return;
      const turn = Number(tailData.turn);
      const messageId = tailData.closing.finalNode.messageId;
      if (!Number.isFinite(turn) || !messageId || !tailData.tokenUsage) return;
      const key = turnTrackerKey(sessionId, turn);
      const tracker = activeTurnChecks.get(key);
      // Only turns whose opening was observed can be checked. Ignore already
      // completed history loaded on a page refresh instead of marking it failed.
      if (!tracker) return;
      if (tracker.finalized || tracker.phase === "settling") return;
      const when = tailData.closing.time;
      const result = estimate(tailData.tokenUsage, when, rateState);
      if (!result) { activeTurnChecks.delete(key); return; }
      tracker.phase = "settling";
      tracker.closedAt = Number(turnLocation.end && turnLocation.end.time) || Date.now();
      const mixed = !Number.isFinite(tracker.startedAt) || windowChangesDuringTurn(turnLocation, when, tracker.startedAt);
      const record = {
        messageId, sessionId: String(sessionId), turn,
        status: "checking", reason: null,
        window: result.window, windowReason: windowReason(when),
        sgdPerCny: result.fx.sgdPerCny,
        expectedCny: result.cny,
        actualCny: null, differenceCny: null, toleranceCny: CHECK_TOLERANCE_CNY,
        before: tracker.baseline, beforeAt: tracker.baseline ? tracker.baseline.fetchedAt : null,
        after: null, afterAt: null,
        startedAt: tracker.startedAt, closedAt: tracker.closedAt, mixedWindow: mixed,
      };
      tracker.record = record;
      if (tracker.concurrent) {
        finalizeTurnCheck(tracker, { status: "unavailable", reason: "concurrent-activity" });
        return;
      }
      publishTurnCheck(record);
      if (typeof settleBalanceForTurn === "function") {
        void settleBalanceForTurn(tracker, result, mixed);
      } else if (!tracker.baseline) {
        finalizeTurnCheck(tracker, { status: "unavailable", reason: tracker.baselineError || "no-before-balance" });
      }
    }

    function checkLabel(check) {
      if (!check) return null;
      if (check.status === "checking") {
        return Number.isFinite(check.expectedCny) ? "Est. " + checkEstimateText(check) + " · ⏳" : "⏳";
      }
      if (!Number.isFinite(check.actualCny)) {
        return Number.isFinite(check.expectedCny) ? "Est. " + checkEstimateText(check) + " · ?" : "?";
      }
      const actual = checkAmountText(check);
      if (check.status === "match") return "Deducted " + actual + " ✓";
      if (check.status === "mismatch") {
        return "Deducted " + actual + " · ≠ Est. " + formatAmount("¥", check.expectedCny);
      }
      if (check.status === "mixed") return "Deducted " + actual + " · ⚠ window mixed";
      return "?";
    }

    function checkEstimateText(check) {
      const sgdPerCny = Number.isFinite(check.sgdPerCny) ? check.sgdPerCny : rateState.usdSgd / rateState.usdCny;
      return formatAmount("¥", check.expectedCny) + " ≈ " + formatAmount("S$", check.expectedCny * sgdPerCny);
    }

    function checkAmountText(check) {
      const sgdPerCny = Number.isFinite(check.sgdPerCny) ? check.sgdPerCny : rateState.usdSgd / rateState.usdCny;
      return formatAmount("¥", check.actualCny) + " ≈ " + formatAmount("S$", check.actualCny * sgdPerCny);
    }

    function checkChildren(check) {
      const label = checkLabel(check);
      if (check.status === "checking" || check.status === "unavailable") {
        if (!Number.isFinite(check.expectedCny)) return [label];
        return ["Est. ", h("span", { className: "dsh-cost-meter__amount" }, checkEstimateText(check)),
          check.status === "checking" ? " · ⏳" : " · ?"];
      }
      if (!Number.isFinite(check.actualCny)) return [label];
      const amount = h("span", { className: "dsh-cost-meter__amount" }, checkAmountText(check));
      if (check.status === "match") return ["Deducted ", amount, " ✓"];
      if (check.status === "mismatch") {
        return ["Deducted ", amount, " · ≠ Est. ",
          h("span", { className: "dsh-cost-meter__amount" }, formatAmount("¥", check.expectedCny))];
      }
      return ["Deducted ", amount, " · ⚠ window mixed"];
    }

    function checkDetails(check) {
      if (!check) return "";
      const lines = ["Balance sanity check — " + (check.status || "unknown").toUpperCase() + "."];
      if (check.windowReason) lines.push("Window rule: " + check.windowReason);
      if (check.before) {
        lines.push("Wallet CNY before: " + formatExactCny(check.before.totalCny)
          + " (top-up " + formatExactCny(check.before.normalCny) + ", bonus " + formatExactCny(check.before.bonusCny)
          + ") at " + new Date(check.before.fetchedAt).toLocaleTimeString("en-SG", { timeZone: "Asia/Singapore", hour12: true }) + " SGT.");
      }
      if (check.after) {
        lines.push("Wallet CNY after: " + formatExactCny(check.after.totalCny)
          + " (top-up " + formatExactCny(check.after.normalCny) + ", bonus " + formatExactCny(check.after.bonusCny)
          + ") at " + new Date(check.after.fetchedAt).toLocaleTimeString("en-SG", { timeZone: "Asia/Singapore", hour12: true }) + " SGT.");
      }
      if (Number.isFinite(check.actualCny)) {
        const sgdPerCny = Number.isFinite(check.sgdPerCny) ? check.sgdPerCny : rateState.usdSgd / rateState.usdCny;
        lines.push("Actual wallet deduction: " + formatExactCny(check.actualCny)
          + " (≈ " + formatExactCny(check.actualCny * sgdPerCny).replace("¥", "S$") + " at the displayed FX rate).");
      }
      if (Number.isFinite(check.expectedCny)) {
        lines.push("Expected at displayed " + (check.window === "peak" ? "Peak" : "Off-peak") + " rates: " + formatExactCny(check.expectedCny) + ".");
      }
      if (Number.isFinite(check.differenceCny)) {
        lines.push("Difference (actual − expected): " + formatSignedCny(check.differenceCny)
          + "; match tolerance ±" + formatExactCny(CHECK_TOLERANCE_CNY) + ".");
      }
      if (check.reason) lines.push("Status reason: " + check.reason + ".");
      if (check.status === "checking") lines.push("DeepSeek can post wallet debits in batches after a turn ends; waiting for the balance to go quiet before judging the difference.");
      if (check.mixedWindow) lines.push("This turn crossed a pricing-window boundary, so a single closing-time rate cannot be verified against the aggregate usage.");
      if (check.status === "mismatch") lines.push("Concurrent account activity, a promotional rate, or a price-table change can also cause a difference; this is not an official bill.");
      return lines.join("\n");
    }

    function dialogRow(label, value, valueClass) {
      return h("div", { className: "dsh-cost-meter-dialog__row", key: label },
        h("span", { className: "dsh-cost-meter-dialog__label" }, label),
        h("span", { className: "dsh-cost-meter-dialog__value" + (valueClass ? " " + valueClass : "") }, value));
    }

    function formatCacheHitPercent(usage) {
      if (usage.cacheReadTokens === undefined) return null;
      const promptTokens = (Number(usage.totalTokens) || 0) - (Number(usage.outputTokens) || 0);
      if (!(promptTokens > 0)) return null;
      const hit = Math.min(Math.max(Number(usage.cacheReadTokens) || 0, 0), promptTokens);
      if (hit === promptTokens) return "100";
      const raw = hit / promptTokens * 100;
      let places = 1;
      let text = raw.toFixed(places);
      while (Number(text) >= 100 && places < 8) {
        places += 1;
        text = raw.toFixed(places);
      }
      return text.replace(/\.?0+$/, "");
    }

    function dialogStatusLabel(check) {
      if (!check) return "Not recorded";
      if (check.status === "checking") return "⏳ Checking…";
      if (check.status === "match") return "✓ Matched";
      if (check.status === "mismatch") return "⚠ Difference";
      if (check.status === "mixed") return "⚠ Window mixed";
      return "? Not checked";
    }

    function dialogStatusNote(check) {
      if (!check) return "No balance check was recorded for this earlier reply.";
      if (check.status === "checking") return "DeepSeek posts wallet debits in batches. Waiting for the balance to settle before judging the deduction.";
      if (check.status === "match") return "The observed wallet deduction agrees with the token-based estimate for the displayed price window.";
      if (check.status === "mismatch") return "The settled wallet deduction differs from the estimate. Concurrent account activity, promotional pricing or a changed price table can also explain a difference.";
      if (check.status === "mixed") return "This turn crossed a Peak/Off-peak boundary, so aggregate usage priced at one closing-time rate is not a reliable comparison.";
      const reasons = {
        "no-before-balance": "No balance reading was available before the turn started. Reloading the plugin or opening the reply from history can cause this.",
        "baseline-after-start": "The only available balance reading was taken after the turn started, so it cannot be a clean baseline.",
        "baseline-too-old": "The latest balance reading before the turn was more than five minutes old.",
        "missed-turn-start": "The plugin did not observe the turn opening, so it could not capture a starting balance.",
        "missing-start-time": "The turn start time was unavailable.",
        "missing-data": "There was not enough data to compare the deduction.",
        "concurrent-activity": "Another tracked turn was active during this check, so the wallet debit cannot be attributed safely.",
        "balance-increased": "The CNY wallet balance increased instead of decreasing during this check.",
        "no-debit-observed": "No CNY wallet debit was observed within the 150-second check window.",
        "balance-not-settled": "The wallet balance kept changing and did not settle within the 150-second check window.",
      };
      return reasons[check.reason] || "No trustworthy balance comparison was available for this turn.";
    }

    function CostDetailsDialog(props) {
      const { usage, when, result, check, windowText, panelRef, anchorName } = props;
      const rate = result.rate;
      const fx = result.fx;
      const count = (value) => Number(value || 0).toLocaleString("en-US");
      const actualCny = check && Number.isFinite(check.actualCny) ? check.actualCny : null;
      const sgdPerCny = actualCny !== null
        ? (Number.isFinite(check.sgdPerCny) ? check.sgdPerCny : fx.sgdPerCny)
        : fx.sgdPerCny;
      const headlineCny = actualCny !== null ? actualCny : result.cny;
      const headline = formatAmount("¥", headlineCny) + " ≈ " + formatAmount("S$", headlineCny * sgdPerCny);
      const routes = (usage.routes || []).map((route) => route.provider + "/" + route.model).join(", ");
      const cacheHit = formatCacheHitPercent(usage);
      const estimateRows = [
        dialogRow("Price window", windowText, result.window === "off-peak" ? "dsh-cost-meter-dialog__value--off-peak" : "dsh-cost-meter-dialog__value--peak"),
      ];
      if (routes) estimateRows.push(dialogRow("Provider / model", routes));
      estimateRows.push(dialogRow("Reply time", new Date(when).toLocaleString("en-SG", {
        timeZone: "Asia/Singapore", year: "numeric", month: "short", day: "numeric", hour: "2-digit", minute: "2-digit", hour12: true,
      }) + " SGT"));
      if (cacheHit !== null) estimateRows.push(dialogRow("Cache hit", cacheHit + "%"));
      estimateRows.push(dialogRow("Turn total", count(usage.totalTokens) + " tok"));
      estimateRows.push(dialogRow("Uncached input", count(usage.uncachedInputTokens) + " tok × ¥" + rate.cacheMiss + "/M"));
      estimateRows.push(dialogRow("Cache read", count(result.cacheRead) + " tok × ¥" + rate.cacheHit + "/M"));
      estimateRows.push(dialogRow("Cache write", count(result.cacheWrite) + " tok × ¥" + rate.cacheMiss + "/M"));
      estimateRows.push(dialogRow("Output", count(usage.outputTokens) + " tok × ¥" + rate.output + "/M"));
      estimateRows.push(dialogRow("Estimated cost", h("span", { className: "dsh-cost-meter-dialog__amount" }, result.displayCny + " ≈ " + result.displaySgd)));

      const balanceRows = [];
      if (check) {
        if (actualCny !== null) {
          balanceRows.push(dialogRow("Actual deduction", h("span", { className: "dsh-cost-meter-dialog__amount" },
            formatAmount("¥", actualCny) + " ≈ " + formatAmount("S$", actualCny * sgdPerCny))));
        }
        if (Number.isFinite(check.expectedCny)) {
          balanceRows.push(dialogRow("Expected at " + windowText + " rates", formatAmount("¥", check.expectedCny)));
        }
        if (Number.isFinite(check.differenceCny)) {
          balanceRows.push(dialogRow("Difference", formatSignedCny(check.differenceCny)));
        }
        if (check.before || check.after) {
          const before = check.before;
          const after = check.after;
          balanceRows.push(dialogRow("Top-up wallet", before && after
            ? formatExactCny(before.normalCny) + " → " + formatExactCny(after.normalCny)
            : before ? formatExactCny(before.normalCny) : formatExactCny(after.normalCny)));
          balanceRows.push(dialogRow("Bonus wallet", before && after
            ? formatExactCny(before.bonusCny) + " → " + formatExactCny(after.bonusCny)
            : before ? formatExactCny(before.bonusCny) : formatExactCny(after.bonusCny)));
        }
      }

      const notes = [
        fx.source + ": US$1 = ¥" + fx.usdCny + " = S$" + fx.usdSgd + " · rate date " + fx.date + ".",
        fx.fetchedAt > 0
          ? "FX fetched " + new Date(fx.fetchedAt).toLocaleString("en-SG", { timeZone: "Asia/Singapore", hour12: true }) + " SGT."
          : "FX from bundled fallback snapshot.",
        "Estimate uses public CNY list prices with the displayed window — not an invoice. Holiday calendar covers the 2026–2027 State Council rest dates.",
      ];
      return h("div", {
        ref: panelRef,
        className: "dsh-cost-meter-dialog",
        role: "dialog",
        "aria-label": "Cost and balance details for reply at " + formatClock12(when),
        style: { positionAnchor: anchorName },
      },
      h("div", { className: "dsh-cost-meter-dialog__title" },
        h("span", null, actualCny !== null ? "Deducted from balance" : "Estimated cost"),
        h("span", { className: "dsh-cost-meter-dialog__title-value" }, headline)),
      h("div", { className: "dsh-cost-meter-dialog__rule", "aria-hidden": true }),
      h("div", { className: "dsh-cost-meter-dialog__rows" }, ...estimateRows),
      h("div", { className: "dsh-cost-meter-dialog__note" }, windowReason(when)),
      h("div", { className: "dsh-cost-meter-dialog__rule", "aria-hidden": true }),
      h("div", { className: "dsh-cost-meter-dialog__section" },
        h("span", null, "Balance check"),
        h("span", {
          className: "dsh-cost-meter-dialog__status",
          "data-check-status": check ? check.status : "unavailable",
        }, dialogStatusLabel(check))),
      ...(balanceRows.length > 0 ? [h("div", { className: "dsh-cost-meter-dialog__rows" }, ...balanceRows)] : []),
      h("div", { className: "dsh-cost-meter-dialog__note" }, dialogStatusNote(check)),
      h("div", { className: "dsh-cost-meter-dialog__rule", "aria-hidden": true }),
      h("div", { className: "dsh-cost-meter-dialog__note" }, ...notes.map((note, index) => h("div", { key: index }, note))));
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
        "Window rule: " + windowReason(when),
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
      React.useSyncExternalStore(subscribeTurnChecks, turnChecksSnapshot, turnChecksSnapshot);
      const dialogId = React.useId();
      const [dialogOpen, setDialogOpen] = React.useState(false);
      const rootRef = React.useRef(null);
      const panelRef = React.useRef(null);
      const anchorName = "--dsh-cost-meter-" + dialogId.replace(/[^\w-]/g, "");
      React.useEffect(() => { void requestBalanceRefresh(); }, []);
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
      const clock = formatClock12(when);
      const check = getTurnCheck(messageId);
      const checkText = checkLabel(check);
      const balanceText = balance.status === "ready" || balance.status === "stale"
        ? balanceLabel(balance.wallets, balance.bonusWallets) : null;
      const children = [
        h("span", { className: "dsh-cost-meter__time" }, clock),
        h("span", { className: "dsh-cost-meter__sep", "aria-hidden": true }, "·"),
        h("span", { className: "dsh-cost-meter__window" }, windowText),
      ];
      if (balanceText) {
        children.push(
          h("span", { className: "dsh-cost-meter__sep", "aria-hidden": true }, "·"),
          h("span", {
            className: "dsh-cost-meter__balance",
            "data-balance-status": balance.status,
          }, balanceText));
      }
      if (checkText) {
        children.push(
          h("span", { className: "dsh-cost-meter__sep", "aria-hidden": true }, "·"),
          h("span", {
            className: "dsh-cost-meter__check",
            "data-check-status": check.status,
          }, ...checkChildren(check)));
      }
      const trigger = h("button", {
        type: "button",
        className: "dsh-cost-meter__trigger",
        "aria-haspopup": "dialog",
        "aria-expanded": dialogOpen,
        "aria-label": clock + ", " + windowText
          + (balanceText ? ", " + balanceText : "") + (checkText ? ", " + checkText : "")
          + ". Open cost and balance details.",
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
        usage, when, result, check, windowText, panelRef, anchorName,
      }), document.body) : null);
    }

    function TurnMonitor(props) {
      const sessionId = props.sessionId;
      const latestTurn = props.useChat((snapshot) => {
        const order = snapshot.timeline.turnOrder;
        if (order.length === 0) return null;
        return snapshot.timeline.turns.get(order[order.length - 1]) || null;
      });
      const tail = props.useChat((snapshot) => {
        if (!latestTurn) return null;
        return snapshot.nodes.values().find((node) => node.kind === "turn-tail"
          && node.data && node.data.turn === latestTurn.turn) || null;
      });
      React.useEffect(() => {
        if (latestTurn && latestTurn.status === "open") beginTrackedTurn(sessionId, latestTurn);
      }, [sessionId, latestTurn]);
      React.useEffect(() => {
        if (latestTurn && latestTurn.status === "closed" && tail && tail.data && tail.data.closing) {
          handleTurnClosed(sessionId, latestTurn, tail.data);
        }
      }, [sessionId, latestTurn, tail]);
      return null;
    }

    function apply(ctx) {
      try { localStorage.removeItem(LEGACY_CHECK_STORAGE_KEY); } catch (error) { /* storage optional */ }
      ctx.effect(() => ctx.locale.register(NS, DICT), "deepseek-cost-meter: locale");
      ctx.effect(() => {
        publishRates(readStoredRates() || DEFAULT_RATES);
        void refreshRates();
        const timer = setInterval(() => { void refreshRates(); }, DAY_MS);
        return () => { clearInterval(timer); };
      }, "deepseek-cost-meter: refresh FX on open and daily");
      let disposed = false;
      let balanceInFlight = null;
      let balanceInFlightStartedAt = 0;
      let lastBalanceAttempt = 0;
      const balanceRefresherForContext = async (force) => {
        if (balanceInFlight) return balanceInFlight;
        if (!force && Date.now() - lastBalanceAttempt < BALANCE_REQUEST_GAP_MS) return null;
        lastBalanceAttempt = Date.now();
        balanceInFlightStartedAt = Date.now();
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
      const settleForContext = (tracker, result, mixed) => verifyTurnBalance(tracker, result, mixed, async (notBefore) => {
        if (balanceInFlight && balanceInFlightStartedAt < notBefore) {
          try { await balanceInFlight; } catch (error) { /* the next read reports its own error */ }
        }
        await balanceRefresherForContext(true);
        return balanceState.status === "ready" ? balanceState : null;
      }, () => disposed);
      settleBalanceForTurn = settleForContext;
      ctx.effect(() => {
        void balanceRefresherForContext(true);
        const timer = setInterval(() => { void balanceRefresherForContext(true); }, BALANCE_REFRESH_MS);
        return () => {
          disposed = true;
          clearInterval(timer);
          if (balanceRefresher === balanceRefresherForContext) balanceRefresher = null;
          if (settleBalanceForTurn === settleForContext) settleBalanceForTurn = null;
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
      ctx.slots.inject("conversation.composer.dock", () => ctx.slots.register({
        name: "conversation.composer.dock",
        id: "deepseek-cost-meter-turn-monitor",
        order: 90,
        locale: NS,
      }, TurnMonitor));
    }

    return {
      inject: ["slots", "locale", "remote", "remote.account"],
      apply,
      __test: {
        isPeak, estimate, formatAmount, formatClock12, priceTable, details, CostMeter, MODELS,
        DEFAULT_RATES, parseFrankfurter, ratesSnapshot, subscribeRates, publishRates, makeRates,
        balanceSnapshot, subscribeBalance, publishBalance, balanceLabel, formatWalletBalance,
        CN_PUBLIC_HOLIDAYS,
        walletTotals, assessBalanceDelta, windowReason, windowChangesDuringTurn,
        beginTrackedTurn, handleTurnClosed, verifyTurnBalance, finalizeTurnCheck,
        turnTrackers: activeTurnChecks, publishTurnCheck, getTurnCheck, subscribeTurnChecks,
        turnChecksSnapshot, checkLabel, checkAmountText, checkChildren, checkDetails, formatExactCny, formatSignedCny, TurnMonitor,
        CostDetailsDialog, dialogStatusLabel, dialogStatusNote, formatCacheHitPercent,
        CHECK_TOLERANCE_CNY, CHECK_STORAGE_KEY,
      },
    };
  },
});
