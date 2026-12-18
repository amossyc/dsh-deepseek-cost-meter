import assert from 'node:assert/strict'
import fs from 'node:fs'
import vm from 'node:vm'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const here = path.dirname(fileURLToPath(import.meta.url))
let loaded
const context = {
  window: { __ModuleLoader__: { load(def) { loaded = def } } },
  Intl, Date, Number, Array, Set,
  setTimeout, clearTimeout,
}
vm.runInNewContext(fs.readFileSync(path.join(here, '..', 'client.js'), 'utf8'), context)
assert.equal(loaded.id, '@local/dsh-deepseek-cost-meter')

const reactStub = {
  createElement: (...args) => ({ type: args[0], props: args[1], children: args.slice(2) }),
  useSyncExternalStore: (_subscribe, get) => get(),
  useEffect: () => {},
  useState: (initial) => [typeof initial === 'function' ? initial() : initial, () => {}],
  useRef: (initial) => ({ current: initial }),
  useId: () => ':cost-test:',
}
const plugin = loaded.factory((name) => {
  if (name === 'react') return reactStub
  if (name === 'react-dom') return { createPortal: (node) => node }
  assert.fail('unexpected module: ' + name)
})
const {
  isPeak, estimate, formatAmount, formatMoney, formatClock12, CostMeter, DEFAULT_RATES,
  parseFrankfurter, ratesSnapshot, subscribeRates, publishRates, makeRates,
  balanceLabel, formatWalletBalance, balanceSnapshot, subscribeBalance, publishBalance,
  CN_PUBLIC_HOLIDAYS, windowReason, CostDetailsDialog, CURRENCIES, CURRENCY_BY_CODE,
  currencySnapshot, subscribeCurrency, setCurrency, PRICES, CurrencyPicker,
} = plugin.__test
const peak = (s) => isPeak(new Date(s))
const treeText = (node) => typeof node === 'string' ? node
  : Array.isArray(node) ? node.map(treeText).join('')
    : node && node.children ? treeText(node.children) : ''

assert.equal(CURRENCIES.length, 30)
assert.equal(CURRENCIES.filter((c) => c.code === 'USD').length, 1)
assert.ok(CURRENCIES.every((c) => CURRENCY_BY_CODE[c.code] === c && c.name && c.flag && c.symbol))
assert.equal(currencySnapshot(), 'USD', 'currency defaults to USD')
assert.equal(Object.keys(DEFAULT_RATES.rates).length, 29)
for (const c of CURRENCIES) {
  if (c.code === 'USD') continue
  assert.ok(Number.isFinite(DEFAULT_RATES.rates[c.code]) && DEFAULT_RATES.rates[c.code] > 0, 'bundled rate ' + c.code)
}

assert.equal(peak('2026-12-18T01:00:00Z'), true, 'Friday first peak start')
assert.equal(peak('2026-12-18T03:59:00Z'), true)
assert.equal(peak('2026-12-18T04:00:00Z'), false, 'lunch gap')
assert.equal(peak('2026-12-18T06:00:00Z'), true)
assert.equal(peak('2026-12-18T09:59:00Z'), true)
assert.equal(peak('2026-12-18T10:00:00Z'), false)
assert.equal(peak('2026-12-18T15:04:00Z'), false, 'Friday 23:04 SGT is off-peak')
assert.equal(peak('2026-12-19T01:00:00Z'), false, 'Saturday is off-peak')
assert.equal(peak('2026-12-21T01:00:00Z'), true, 'Monday peak start')
assert.equal(peak('2026-12-25T02:00:00Z'), true, 'an ordinary Friday is not a Chinese holiday')

// All 33 official rest dates for 2026 and 29 for 2027 are off-peak at a time
// that would otherwise be inside a weekday peak window.
assert.equal(CN_PUBLIC_HOLIDAYS.size, 62)
for (const holiday of CN_PUBLIC_HOLIDAYS) {
  assert.equal(peak(holiday + 'T02:00:00Z'), false, holiday + ' is a public-holiday rest date')
}
assert.equal(peak('2026-02-24T02:00:00Z'), true, 'Tuesday after Spring Festival is peak')
assert.equal(peak('2026-09-24T02:00:00Z'), true, 'Thursday before Mid-Autumn is peak')
assert.equal(peak('2026-10-08T02:00:00Z'), true, 'Thursday after National Day is peak')
assert.equal(peak('2027-02-15T02:00:00Z'), true, 'Monday after Spring Festival is peak')
assert.equal(peak('2027-05-06T02:00:00Z'), true, 'Thursday after Labour Day is peak')
assert.equal(peak('2027-10-08T02:00:00Z'), true, 'Friday after National Day is peak')
for (const workWeekend of ['2026-01-04', '2026-02-14', '2026-05-09', '2026-09-20', '2026-10-10', '2027-02-14', '2027-05-08', '2027-10-09']) {
  assert.equal(peak(workWeekend + 'T02:00:00Z'), false, workWeekend + ' remains a weekend despite 调休')
}

const usage = {
  uncachedInputTokens: 14839, cacheReadTokens: 5841792, cacheWriteTokens: 0,
  outputTokens: 6899, totalTokens: 5863530,
  routes: [{ provider: 'deepseek-account', model: 'deepseek-flash' }],
}
const when = Date.parse('2026-12-18T15:04:00Z')
const usd = estimate(usage, when)
assert.equal(usd.currency, 'USD')
assert.equal(usd.window, 'off-peak')
assert.ok(Math.abs(usd.amount - 0.023890626) < 1e-12)
assert.equal(usd.display, 'US$0.0239')
const cny = estimate(usage, when, DEFAULT_RATES, 'CNY')
assert.equal(cny.currency, 'CNY')
assert.ok(Math.abs(cny.amount - 0.15927084) < 1e-12)
assert.equal(cny.display, '¥0.1593')
const sgd = estimate(usage, when, DEFAULT_RATES, 'SGD')
assert.ok(Math.abs(sgd.amount - 0.023890626 * 1.3017) < 1e-12)
assert.equal(sgd.display, 'S$0.0311')
const eur = estimate(usage, when, DEFAULT_RATES, 'EUR')
assert.ok(Math.abs(eur.amount - 0.023890626 * 0.93362) < 1e-12)
assert.equal(eur.display, '€0.0223')
const jpy = estimate(usage, when, DEFAULT_RATES, 'JPY')
assert.ok(Math.abs(jpy.amount - 0.023890626 * 161.19) < 1e-12)
assert.equal(jpy.display, 'JP¥3.8509')
assert.ok(Math.abs(cny.amount / usd.amount - 6.667) < 0.001, 'CNY and USD use different official price tables, not a pure FX conversion')
const peakUsd = estimate(usage, Date.parse('2026-12-18T02:00:00Z'))
assert.equal(peakUsd.window, 'peak')
assert.ok(Math.abs(peakUsd.amount - usd.amount * 2) < 1e-12)
const holidayUsd = estimate(usage, Date.parse('2026-10-01T02:00:00Z'))
assert.equal(holidayUsd.window, 'off-peak')
assert.ok(Math.abs(holidayUsd.amount - usd.amount) < 1e-12)
assert.equal(estimate({ ...usage, routes: undefined }, when), null)
assert.equal(estimate({ ...usage, routes: [{ provider: 'x', model: 'unknown' }] }, when), null)
// Unknown target currencies fall back to USD rather than producing NaN.
assert.equal(estimate(usage, when, DEFAULT_RATES, 'XYZ').currency, 'USD')

assert.equal(formatAmount('S$', 0.004), 'S$0.004')
assert.equal(formatAmount('¥', 1.5), '¥1.5')
assert.equal(formatAmount('¥', 1), '¥1')
assert.equal(formatMoney('USD', 0.023890626), 'US$0.0239')
assert.equal(formatMoney('CNY', 1), '¥1')
assert.equal(formatMoney('JPY', 3.85093000494), 'JP¥3.8509')
assert.equal(formatMoney('CZK', 1234.56789), '1234.5679 Kč')
const day = new Date(2026, 11, 18, 12, 0, 0).getTime()
assert.equal(formatClock12(new Date(2026, 11, 18, 23, 4).getTime(), day), '11:04 PM')
assert.equal(formatClock12(new Date(2026, 11, 18, 0, 7).getTime(), day), '12:07 AM')
assert.equal(formatClock12(new Date(2026, 11, 18, 12, 5).getTime(), day), '12:05 PM')
assert.match(windowReason(Date.parse('2026-10-01T02:00:00Z')), /^Off-peak.*public-holiday/)
assert.match(windowReason(Date.parse('2026-12-18T02:00:00Z')), /^Peak/)
assert.match(windowReason(Date.parse('2026-12-19T02:00:00Z')), /^Off-peak.*weekend/)
assert.ok(PRICES.USD.flash && PRICES.CNY.flash && PRICES.USD.pro && PRICES.CNY.pro)

const live = parseFrankfurter({ base: 'USD', date: '2026-12-18', rates: DEFAULT_RATES.rates })
assert.equal(live.base, 'USD')
assert.equal(live.rates.EUR, DEFAULT_RATES.rates.EUR)
assert.equal(live.source, 'Frankfurter (ECB)')
assert.ok(live.fetchedAt > 0)
assert.equal(parseFrankfurter({ base: 'USD', date: '2026-12-18', rates: { CNY: 6.8 } }), null)
assert.equal(parseFrankfurter({ base: 'EUR', rates: DEFAULT_RATES.rates }), null)
assert.equal(makeRates({ rates: { ...DEFAULT_RATES.rates, SGD: 0 } }), null)
let notified = 0
const unsubscribe = subscribeRates(() => { notified += 1 })
publishRates(live)
assert.equal(notified, 1)
assert.equal(ratesSnapshot().date, '2026-12-18')
publishRates(DEFAULT_RATES)
unsubscribe()
assert.equal(ratesSnapshot().date, '2026-12-17')

let currencyNotifications = 0
const unsubscribeCurrency = subscribeCurrency(() => { currencyNotifications += 1 })
setCurrency('EUR')
assert.equal(currencySnapshot(), 'EUR')
assert.equal(currencyNotifications, 1)
setCurrency('not-a-currency')
assert.equal(currencySnapshot(), 'USD')
assert.equal(currencyNotifications, 2)
setCurrency('USD')
unsubscribeCurrency()

assert.equal(formatWalletBalance({ currency: 'CNY', balance: '12.349' }), '¥12.34')
assert.equal(formatWalletBalance({ currency: 'CNY', balance: '0E-16' }), '¥0.00')
assert.equal(formatWalletBalance({ currency: 'CNY', balance: '0.005' }), '<¥0.01')
assert.equal(formatWalletBalance({ currency: 'USD', balance: '1234.569' }), '$1,234.56')
assert.equal(balanceLabel([{ currency: 'CNY', balance: '10.50' }], []), 'Balance ¥10.50')
assert.equal(balanceLabel([{ currency: 'CNY', balance: '10.50' }], [{ currency: 'CNY', balance: '0' }]), 'Balance ¥10.50')
assert.equal(balanceLabel([{ currency: 'CNY', balance: '10.50' }], [{ currency: 'CNY', balance: '2.5' }]), 'Balance ¥10.50 + bonus ¥2.50')
assert.equal(balanceLabel([{ currency: 'USD', balance: '0E-16' }, { currency: 'CNY', balance: '23.8834832500000000' }], [{ currency: 'USD', balance: '0' }]), 'Balance ¥23.88')
assert.equal(balanceLabel([], []), null)
let balanceNotified = 0
const unsubscribeBalance = subscribeBalance(() => { balanceNotified += 1 })
publishBalance({ status: 'ready', wallets: [{ currency: 'CNY', balance: '10.50' }], bonusWallets: [], fetchedAt: Date.now(), error: null })
assert.equal(balanceNotified, 1)
assert.equal(balanceSnapshot().status, 'ready')
unsubscribeBalance()

const snapshot = { nodes: { values: () => [{ kind: 'turn-tail', data: { tokenUsage: usage, closing: { time: when, finalNode: { messageId: 'm1' } } } }] } }
const tree = CostMeter({ messageId: 'm1', useChat: (selector) => selector(snapshot), t: (key) => (key === 'offPeak' ? 'Off-peak' : 'Peak') })
assert.equal(tree.props['data-window'], 'off-peak')
assert.equal(tree.props.title, undefined, 'native hover title was replaced by the click dialog')
assert.equal(treeText(tree), formatClock12(when) + 'Off-peak·Balance ¥10.50·Est. ¥0.1593 ≈ US$0.0239')
const trigger = tree.children[0]
assert.equal(trigger.type, 'button')
assert.equal(trigger.props['aria-haspopup'], 'dialog')
assert.equal(trigger.props['aria-expanded'], false)
const whenNode = trigger.children[0]
assert.equal(whenNode.props.className, 'dsh-cost-meter__when')
assert.equal(whenNode.children[0].props.className, 'dsh-cost-meter__time')
assert.equal(whenNode.children[1].props.className, 'dsh-cost-meter__window')
assert.equal(trigger.children.filter((child) => child && child.children && child.children.join('') === '·').length, 2)

// The currency choice is reactive: the same mounted row switches immediately.
setCurrency('EUR')
const eurTree = CostMeter({ messageId: 'm1', useChat: (selector) => selector(snapshot), t: (key) => (key === 'offPeak' ? 'Off-peak' : 'Peak') })
assert.equal(treeText(eurTree), formatClock12(when) + 'Off-peak·Balance ¥10.50·Est. ¥0.1593 ≈ €0.0223')
setCurrency('CNY')
const cnyTree = CostMeter({ messageId: 'm1', useChat: (selector) => selector(snapshot), t: (key) => (key === 'offPeak' ? 'Off-peak' : 'Peak') })
assert.equal(treeText(cnyTree), formatClock12(when) + 'Off-peak·Balance ¥10.50·Est. ¥0.1593')
setCurrency('USD')

const detailsTree = CostDetailsDialog({ when, result: usd, windowText: 'Off-peak', panelRef: null, anchorName: '--test' })
const detailsText = treeText(detailsTree)
assert.equal(detailsTree.props.role, 'dialog')
assert.match(detailsText, /Estimated cost¥0\.1593 ≈ US\$0\.0239/)
assert.match(detailsText, /Price windowOff-peak/)
assert.match(detailsText, /Reply time/)
assert.match(detailsText, /USD and CNY both use their official DeepSeek price lists; no FX conversion between them is applied\./)
assert.match(detailsText, /not an invoice/)
assert.match(treeText(CurrencyPicker()), /Display currencyUSDUnited States Dollar▾/)
assert.doesNotMatch(detailsText, /Provider \/ model|Cache hit|Turn total|Uncached input|Cache read|Cache write|Output/)
assert.doesNotMatch(detailsText, /Balance check|Actual deduction|Difference|wallet|⏳|✓|≠|⚠/)
setCurrency('EUR')
const eurDetails = treeText(CostDetailsDialog({ when, result: eur, windowText: 'Off-peak', panelRef: null, anchorName: '--test' }))
assert.match(eurDetails, /Estimated cost¥0\.1593 ≈ €0\.0223/)
assert.match(eurDetails, /The selected EUR is converted from USD: 1 USD = 0\.93362 EUR/)
assert.match(eurDetails, /bundled snapshot.*rate date 2026-12-17/)
assert.match(treeText(CurrencyPicker()), /Display currencyEUREuro▾/)
setCurrency('USD')

console.log('DeepSeek cost meter: USD-default multi-currency pricing, holidays, FX, footer and dialog tests passed; USD example', usd.display)
