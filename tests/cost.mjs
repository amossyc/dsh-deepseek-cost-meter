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
  isPeak, estimate, formatAmount, formatClock12, CostMeter, DEFAULT_RATES,
  parseFrankfurter, ratesSnapshot, subscribeRates, publishRates, makeRates,
  balanceLabel, formatWalletBalance, balanceSnapshot, subscribeBalance, publishBalance, CN_PUBLIC_HOLIDAYS,
  windowReason, CostDetailsDialog,
} = plugin.__test
const peak = (s) => isPeak(new Date(s))
const treeText = (node) => typeof node === 'string' ? node
  : Array.isArray(node) ? node.map(treeText).join('')
    : node && node.children ? treeText(node.children) : ''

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
const r = estimate(usage, Date.parse('2026-12-18T15:04:00Z'))
assert.equal(r.window, 'off-peak')
assert.ok(Math.abs(r.cny - 0.15927084) < 1e-12)
assert.ok(Math.abs(r.sgd - 0.15927084 * (1.3017 / 6.7051)) < 1e-12)
assert.equal(r.displayCny, '¥0.1593')
assert.equal(r.displaySgd, 'S$0.0309')
const peakR = estimate(usage, Date.parse('2026-12-18T02:00:00Z'))
assert.equal(peakR.window, 'peak')
assert.ok(Math.abs(peakR.cny - r.cny * 2) < 1e-12)
const holidayR = estimate(usage, Date.parse('2026-10-01T02:00:00Z'))
assert.equal(holidayR.window, 'off-peak', 'National Day uses the off-peak price')
assert.ok(Math.abs(holidayR.cny - r.cny) < 1e-12)
assert.equal(estimate({ ...usage, routes: undefined }, Date.now()), null)
assert.equal(estimate({ ...usage, routes: [{ provider: 'x', model: 'unknown' }] }, Date.now()), null)

assert.equal(formatAmount('S$', 0.004), 'S$0.004')
assert.equal(formatAmount('¥', 1.5), '¥1.5')
assert.equal(formatAmount('¥', 1), '¥1')
assert.equal(formatAmount('S$', 12.34567), 'S$12.3457')
const day = new Date(2026, 11, 18, 12, 0, 0).getTime()
assert.equal(formatClock12(new Date(2026, 11, 18, 23, 4).getTime(), day), '11:04 PM')
assert.equal(formatClock12(new Date(2026, 11, 18, 0, 7).getTime(), day), '12:07 AM')
assert.equal(formatClock12(new Date(2026, 11, 18, 12, 5).getTime(), day), '12:05 PM')
assert.match(windowReason(Date.parse('2026-10-01T02:00:00Z')), /^Off-peak.*public-holiday/)
assert.match(windowReason(Date.parse('2026-12-18T02:00:00Z')), /^Peak/)
assert.match(windowReason(Date.parse('2026-12-19T02:00:00Z')), /^Off-peak.*weekend/)

const live = parseFrankfurter({ base: 'USD', date: '2026-12-18', rates: { CNY: 6.8, SGD: 1.34 } })
assert.equal(live.usdCny, 6.8)
assert.equal(live.usdSgd, 1.34)
assert.equal(live.source, 'Frankfurter (ECB)')
assert.ok(live.fetchedAt > 0)
assert.equal(parseFrankfurter({ base: 'USD', rates: { CNY: 0, SGD: 1.34 } }), null)
assert.equal(parseFrankfurter({ base: 'EUR', rates: { CNY: 7.2, SGD: 1.5 } }), null)
assert.equal(makeRates({ usdCny: NaN, usdSgd: 1.34 }), null)
let notified = 0
const unsubscribe = subscribeRates(() => { notified += 1 })
publishRates(live)
assert.equal(notified, 1)
assert.equal(ratesSnapshot().usdCny, 6.8)
publishRates(DEFAULT_RATES)
unsubscribe()
assert.equal(ratesSnapshot().usdCny, 6.7051)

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

const when = Date.parse('2026-12-18T15:04:00Z')
const snapshot = { nodes: { values: () => [{ kind: 'turn-tail', data: { tokenUsage: usage, closing: { time: when, finalNode: { messageId: 'm1' } } } }] } }
const tree = CostMeter({ messageId: 'm1', useChat: (selector) => selector(snapshot), t: (key) => (key === 'offPeak' ? 'Off-peak' : 'Peak') })
assert.equal(tree.props['data-window'], 'off-peak')
assert.equal(tree.props.title, undefined, 'native hover title was replaced by the click dialog')
assert.equal(treeText(tree), formatClock12(when) + 'Off-peak·Balance ¥10.50·Est. ¥0.1593 ≈ S$0.0309')
const trigger = tree.children[0]
assert.equal(trigger.type, 'button')
assert.equal(trigger.props['aria-haspopup'], 'dialog')
assert.equal(trigger.props['aria-expanded'], false)
assert.equal(trigger.props.title, undefined)
const whenNode = trigger.children[0]
assert.equal(whenNode.props.className, 'dsh-cost-meter__when')
assert.equal(whenNode.children[0].props.className, 'dsh-cost-meter__time')
assert.equal(whenNode.children[1].props.className, 'dsh-cost-meter__window')
assert.equal(trigger.children.filter((child) => child && child.children && child.children.join('') === '·').length, 2, 'one dot before balance, one before estimate; none between time and window')
assert.doesNotMatch(treeText(tree), /Deducted|⏳|✓|≠|⚠|sanity/i)

const detailsTree = CostDetailsDialog({ usage, when, result: r, windowText: 'Off-peak', panelRef: null, anchorName: '--test' })
const detailsText = treeText(detailsTree)
assert.equal(detailsTree.props.role, 'dialog')
assert.match(detailsText, /Estimated cost¥0\.1593 ≈ S\$0\.0309/)
assert.match(detailsText, /Price windowOff-peak/)
assert.match(detailsText, /Reply time/)
assert.match(detailsText, /bundled snapshot: US\$1 = ¥6\.7051 = S\$1\.3017/)
assert.match(detailsText, /not an invoice/)
assert.doesNotMatch(detailsText, /Provider \/ model|Cache hit|Turn total|Uncached input|Cache read|Cache write|Output/)
assert.doesNotMatch(detailsText, /Balance check|Actual deduction|Difference|wallet|⏳|✓|≠|⚠/)

console.log('DeepSeek cost meter: pricing, holidays, FX, footer and dialog tests passed; turn-25 example', r.displayCny, r.displaySgd, r.window)
