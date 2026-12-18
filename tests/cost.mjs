import assert from 'node:assert/strict'
import fs from 'node:fs'
import vm from 'node:vm'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const here = path.dirname(fileURLToPath(import.meta.url))
let loaded
const context = {
  window: { __ModuleLoader__: { load(def) { loaded = def } } },
  Intl,
  Date,
  Number,
  Array,
  Set,
  setTimeout,
  clearTimeout,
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
const treeText = (node) => typeof node === 'string' ? node
  : Array.isArray(node) ? node.map(treeText).join('')
    : node && node.children ? treeText(node.children) : ''
const plugin = loaded.factory((name) => {
  if (name === 'react') return reactStub
  if (name === 'react-dom') return { createPortal: (node) => node }
  assert.fail('unexpected module: ' + name)
})
const {
  isPeak, estimate, formatAmount, formatClock12, CostMeter, DEFAULT_RATES,
  parseFrankfurter, ratesSnapshot, subscribeRates, publishRates, makeRates,
  balanceLabel, formatWalletBalance, balanceSnapshot, publishBalance, subscribeBalance,
  CN_PUBLIC_HOLIDAYS,
  walletTotals, assessBalanceDelta, windowReason, windowChangesDuringTurn,
  beginTrackedTurn, handleTurnClosed, verifyTurnBalance, turnTrackers,
  publishTurnCheck, getTurnCheck, checkLabel, checkChildren, checkDetails, formatExactCny,
  CostDetailsDialog, dialogStatusLabel, dialogStatusNote, formatCacheHitPercent,
  CHECK_TOLERANCE_CNY,
} = plugin.__test
const peak = (s) => isPeak(new Date(s))
assert.equal(peak('2026-12-18T01:00:00Z'), true, 'Friday first peak start')
assert.equal(peak('2026-12-18T03:59:00Z'), true)
assert.equal(peak('2026-12-18T04:00:00Z'), false, 'lunch gap')
assert.equal(peak('2026-12-18T06:00:00Z'), true)
assert.equal(peak('2026-12-18T09:59:00Z'), true)
assert.equal(peak('2026-12-18T10:00:00Z'), false)
assert.equal(peak('2026-12-18T15:04:00Z'), false, 'Friday 23:04 SGT is off-peak')
assert.equal(peak('2026-12-19T01:00:00Z'), false, 'Saturday is off-peak')
assert.equal(peak('2026-12-21T01:00:00Z'), true, 'Monday peak start')
// State Council rest dates: all 33 dates for 2026 and 29 for 2027 are off-peak
// at a time that would otherwise be inside a weekday peak window.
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
// DeepSeek: make-up working weekends remain off-peak as weekends.
for (const workWeekend of ['2026-01-04', '2026-02-14', '2026-05-09', '2026-09-20', '2026-10-10', '2027-02-14', '2027-05-08', '2027-10-09']) {
  assert.equal(peak(workWeekend + 'T02:00:00Z'), false, workWeekend + ' is a weekend even when 调休 makes it a working day')
}
const usage = {
  uncachedInputTokens: 14839,
  cacheReadTokens: 5841792,
  cacheWriteTokens: 0,
  outputTokens: 6899,
  totalTokens: 5863530,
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
assert.equal(formatAmount('S$', 0.004), 'S$0.004')
assert.equal(formatAmount('¥', 1.5), '¥1.5')
assert.equal(formatAmount('¥', 1), '¥1')
assert.equal(formatAmount('S$', 12.34567), 'S$12.3457')
assert.equal(estimate({ ...usage, routes: undefined }, Date.now()), null)
assert.equal(estimate({ ...usage, routes: [{ provider: 'x', model: 'unknown' }] }, Date.now()), null)
const day = new Date(2026, 11, 18, 12, 0, 0).getTime()
assert.equal(formatClock12(new Date(2026, 11, 18, 23, 4).getTime(), day), '11:04 PM')
assert.equal(formatClock12(new Date(2026, 11, 18, 0, 7).getTime(), day), '12:07 AM')
assert.equal(formatClock12(new Date(2026, 11, 18, 12, 5).getTime(), day), '12:05 PM')
const when = Date.parse('2026-12-18T15:04:00Z')
const snapshot = { nodes: { values: () => [{ kind: 'turn-tail', data: { tokenUsage: usage, closing: { time: when, finalNode: { messageId: 'm1' } } } }] } }
const tree = CostMeter({ messageId: 'm1', useChat: (selector) => selector(snapshot), t: (key) => (key === 'offPeak' ? 'Off-peak' : 'Peak') })
assert.equal(tree.props['data-window'], 'off-peak')
assert.equal(treeText(tree), formatClock12(when) + 'Off-peak')
const whenNode = tree.children[0].children[0]
assert.equal(whenNode.props.className, 'dsh-cost-meter__when')
assert.equal(whenNode.children[0].props.className, 'dsh-cost-meter__time')
assert.equal(whenNode.children[1].props.className, 'dsh-cost-meter__window')
assert.equal(tree.children[0].type, 'button')
assert.equal(tree.children[0].props['aria-haspopup'], 'dialog')
assert.equal(tree.children[0].props['aria-expanded'], false)

const live = parseFrankfurter({ base: 'USD', date: '2026-12-18', rates: { CNY: 6.8, SGD: 1.34 } })
assert.equal(live.usdCny, 6.8)
assert.equal(live.usdSgd, 1.34)
assert.equal(live.source, 'Frankfurter (ECB)')
assert.ok(live.fetchedAt > 0)
assert.equal(parseFrankfurter({ base: 'USD', rates: { CNY: 0, SGD: 1.34 } }), null)
assert.equal(parseFrankfurter({ base: 'EUR', rates: { CNY: 7.2, SGD: 1.5 } }), null)
assert.equal(makeRates({ usdCny: NaN, usdSgd: 1.34 }), null)
const liveResult = estimate(usage, when, live)
assert.ok(Math.abs(liveResult.sgd - liveResult.cny * (1.34 / 6.8)) < 1e-12)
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

// Balance-delta reconciliation: a CNY balance decrease is compared with the
// list-price estimate for the displayed pricing window.
const mixedWallets = walletTotals({
  wallets: [{ currency: 'CNY', balance: '100.00000000' }, { currency: 'USD', balance: '0E-16' }],
  bonusWallets: [{ currency: 'CNY', balance: '2.50000000' }],
})
assert.equal(mixedWallets.normalCny, 100)
assert.equal(mixedWallets.bonusCny, 2.5)
assert.equal(mixedWallets.totalCny, 102.5)
const before = { ...mixedWallets, fetchedAt: Date.parse('2026-12-18T15:00:00Z') }
const afterBonus = {
  normalCny: 100, bonusCny: roundTest(2.5 - r.cny), totalCny: roundTest(102.5 - r.cny),
  fetchedAt: Date.parse('2026-12-18T15:00:02Z'),
}
function roundTest(value) { return Math.round(value * 1e8) / 1e8 }
const matched = assessBalanceDelta(r.cny, before, afterBonus)
assert.equal(matched.status, 'match')
assert.ok(Math.abs(matched.actualCny - r.cny) < 1e-8)
assert.ok(Math.abs(matched.differenceCny) < 1e-8)
assert.equal(assessBalanceDelta(r.cny, before, { ...afterBonus, totalCny: roundTest(afterBonus.totalCny - 0.002) }).status, 'mismatch')
assert.equal(assessBalanceDelta(r.cny, before, { ...afterBonus, totalCny: roundTest(afterBonus.totalCny + 0.002) }, { mixed: true }).status, 'mixed')
assert.equal(assessBalanceDelta(r.cny, before, { ...afterBonus, totalCny: 103 }, { concurrent: true }).status, 'unavailable')
const increased = assessBalanceDelta(r.cny, before, { ...afterBonus, totalCny: 103 })
assert.equal(increased.status, 'unavailable')
assert.equal(increased.reason, 'balance-increased')
assert.equal(assessBalanceDelta(r.cny, null, afterBonus).status, 'unavailable')
assert.equal(CHECK_TOLERANCE_CNY, 0.000001)

assert.match(windowReason(Date.parse('2026-10-01T02:00:00Z')), /^Off-peak.*public-holiday/)
assert.match(windowReason(Date.parse('2026-12-18T02:00:00Z')), /^Peak.*inside a weekday peak window/)
assert.match(windowReason(Date.parse('2026-12-19T02:00:00Z')), /^Off-peak.*weekend/)
assert.match(windowReason(Date.parse('2026-12-18T04:00:00Z')), /^Off-peak.*outside the weekday peak windows/)
assert.equal(windowChangesDuringTurn({ end: { time: Date.parse('2026-12-18T03:30:00Z') } }, Date.parse('2026-12-18T03:30:00Z'), Date.parse('2026-12-18T03:00:00Z')), false)
assert.equal(windowChangesDuringTurn({ end: { time: Date.parse('2026-12-18T04:01:00Z') } }, Date.parse('2026-12-18T04:01:00Z'), Date.parse('2026-12-18T03:59:00Z')), true)
assert.equal(windowChangesDuringTurn({ end: { time: Date.parse('2026-12-18T10:01:00Z') } }, Date.parse('2026-12-18T10:01:00Z'), Date.parse('2026-12-18T04:00:00Z')), true, 'both ends off-peak but the turn crossed the 06:00–10:00 UTC window')

assert.equal(formatExactCny(0.15927084), '¥0.15927084')
assert.equal(formatExactCny(1.5), '¥1.5')
assert.equal(formatExactCny(-0.001), '-¥0.001')
assert.equal(checkLabel({ status: 'match', actualCny: r.cny, expectedCny: r.cny, sgdPerCny: 1.3017 / 6.7051 }), 'Deducted ¥0.1593 ≈ S$0.0309 ✓')
assert.equal(checkLabel({ status: 'mismatch', actualCny: 0.9, expectedCny: 1, sgdPerCny: 1.3017 / 6.7051 }), 'Deducted ¥0.9 ≈ S$0.1747 · ≠ Est. ¥1')
assert.equal(checkLabel({ status: 'mixed', actualCny: r.cny, sgdPerCny: 1.3017 / 6.7051 }), 'Deducted ¥0.1593 ≈ S$0.0309 · ⚠ window mixed')
assert.equal(checkLabel({ status: 'unavailable' }), '?')
assert.equal(checkLabel({ status: 'checking', expectedCny: r.cny, sgdPerCny: 1.3017 / 6.7051 }), 'Est. ¥0.1593 ≈ S$0.0309 · ⏳')
assert.equal(checkLabel({ status: 'unavailable', expectedCny: r.cny, sgdPerCny: 1.3017 / 6.7051 }), 'Est. ¥0.1593 ≈ S$0.0309 · ?')
const checkingChildren = checkChildren({ status: 'checking', expectedCny: r.cny, sgdPerCny: 1.3017 / 6.7051 })
assert.equal(checkingChildren.map((part) => typeof part === 'string' ? part : part.children.join('')).join(''), 'Est. ¥0.1593 ≈ S$0.0309 · ⏳')
assert.equal(checkingChildren.find((part) => typeof part !== 'string').props.className, 'dsh-cost-meter__amount')

// End-to-end state transition: open turn -> baseline captured -> close with
// final usage -> polling returns a settled wallet decrease -> MATCH.
turnTrackers.clear()
const trackStart = Date.parse('2026-12-18T15:00:00Z')
const beforeState = {
  status: 'ready', wallets: [{ currency: 'CNY', balance: '100.00000000' }],
  bonusWallets: [{ currency: 'CNY', balance: '2.50000000' }], fetchedAt: trackStart, error: null,
}
publishBalance(beforeState)
beginTrackedTurn('sess-1', { turn: 7, status: 'open', start: { time: trackStart + 1000 } })
const tracker = turnTrackers.get('sess-1:7')
assert.ok(tracker && tracker.baseline)
assert.equal(tracker.baseline.totalCny, 102.5)
const afterState = {
  status: 'ready', wallets: [{ currency: 'CNY', balance: '100.00000000' }],
  bonusWallets: [{ currency: 'CNY', balance: (2.5 - r.cny).toFixed(8) }],
  fetchedAt: trackStart + 3000, error: null,
}
handleTurnClosed('sess-1', {
  turn: 7, status: 'closed', start: { time: trackStart + 1000 }, end: { time: trackStart + 2500 },
}, { turn: 7, tokenUsage: usage, closing: { time: when, finalNode: { messageId: 'm-check' } } })
assert.equal(getTurnCheck('m-check').status, 'checking')
let fakeReads = 0
await verifyTurnBalance(tracker, r, false, async () => (++fakeReads === 1 ? beforeState : afterState), () => false, { pollMs: 5, settleMs: 20, timeoutMs: 1000 })
const settledCheck = getTurnCheck('m-check')
assert.equal(settledCheck.status, 'match')
assert.ok(Math.abs(settledCheck.actualCny - r.cny) < 1e-8)
assert.equal(settledCheck.window, 'off-peak')
assert.equal(settledCheck.before.totalCny, 102.5)
assert.ok(settledCheck.after.bonusCny < 2.5, 'deduction is observed from the bonus wallet too')
assert.match(checkDetails(settledCheck), /Actual wallet deduction: ¥0\.15927084/)
assert.match(checkDetails(settledCheck), /≈ S\$0\.03092017 at the displayed FX rate/)
assert.match(checkDetails(settledCheck), /Expected at displayed Off-peak rates: ¥0\.15927084/)
assert.match(checkDetails(settledCheck), /Window rule: Off-peak/)
assert.match(checkDetails(settledCheck), /Difference \(actual − expected\): ¥0; match tolerance ±¥0\.000001/)
assert.ok(fakeReads >= 2)
assert.equal(turnTrackers.has('sess-1:7'), false)

// A turn whose opening was missed still refreshes the wallet for the next
// turn, but never claims that a deduction was verified.
const noBaselineTracker = {
  key: 'sess-nb:8', sessionId: 'sess-nb', turn: 8, startedAt: trackStart, closedAt: trackStart + 2500,
  phase: 'settling', baseline: null, baselineError: 'missed-turn-start',
  concurrent: false, finalized: false,
  record: { messageId: 'm-nb', status: 'checking', window: 'off-peak', expectedCny: r.cny },
}
turnTrackers.set(noBaselineTracker.key, noBaselineTracker)
await verifyTurnBalance(noBaselineTracker, r, false, async () => afterState, () => false, { pollMs: 5, settleMs: 20, timeoutMs: 1000 })
const noBaselineRecord = getTurnCheck('m-nb')
assert.equal(noBaselineRecord.status, 'unavailable')
assert.equal(noBaselineRecord.reason, 'missed-turn-start')
assert.equal(noBaselineRecord.after.totalCny, afterBonus.totalCny)
assert.equal(turnTrackers.has(noBaselineTracker.key), false)

// Charges can post in several batches after close. A partial debit that does
// not yet equal the estimate must not be declared a mismatch prematurely.
turnTrackers.clear()
const slowStart = trackStart + 10_000
publishBalance({ status: 'ready', wallets: [{ currency: 'CNY', balance: '50.00000000' }], bonusWallets: [], fetchedAt: trackStart, error: null })
beginTrackedTurn('sess-slow', { turn: 9, status: 'open', start: { time: slowStart } })
const slowTracker = turnTrackers.get('sess-slow:9')
handleTurnClosed('sess-slow', { turn: 9, status: 'closed', start: { time: slowStart }, end: { time: slowStart + 1000 } },
  { turn: 9, tokenUsage: usage, closing: { time: when, finalNode: { messageId: 'm-slow' } } })
const slowReadStart = Date.now()
let slowReads = 0
const slowRead = async () => {
  slowReads += 1
  const partial = Date.now() - slowReadStart < 40
  const total = 50 - r.cny * (partial ? 0.25 : 1)
  return { status: 'ready', wallets: [{ currency: 'CNY', balance: total.toFixed(8) }], bonusWallets: [], fetchedAt: Date.now(), error: null }
}
await verifyTurnBalance(slowTracker, r, false, slowRead, () => false, { pollMs: 5, settleMs: 15, quietMs: 80, timeoutMs: 1000 })
const slowCheck = getTurnCheck('m-slow')
assert.equal(slowCheck.status, 'match', 'late batches must be allowed to reconcile before a verdict')
assert.ok(slowReads >= 3)
assert.ok(Date.now() - slowReadStart >= 40)

// A genuine difference is only final after the longer quiet window.
turnTrackers.clear()
publishBalance({ status: 'ready', wallets: [{ currency: 'CNY', balance: '50.00000000' }], bonusWallets: [], fetchedAt: trackStart, error: null })
beginTrackedTurn('sess-diff', { turn: 10, status: 'open', start: { time: slowStart } })
const diffTracker = turnTrackers.get('sess-diff:10')
handleTurnClosed('sess-diff', { turn: 10, status: 'closed', start: { time: slowStart }, end: { time: slowStart + 1000 } },
  { turn: 10, tokenUsage: usage, closing: { time: when, finalNode: { messageId: 'm-diff' } } })
const diffReadStart = Date.now()
await verifyTurnBalance(diffTracker, r, false, async () => ({
  status: 'ready', wallets: [{ currency: 'CNY', balance: (50 - r.cny - 0.05).toFixed(8) }], bonusWallets: [], fetchedAt: Date.now(), error: null,
}), () => false, { pollMs: 5, settleMs: 15, quietMs: 60, timeoutMs: 1000 })
const diffCheck = getTurnCheck('m-diff')
assert.equal(diffCheck.status, 'mismatch')
assert.ok(Date.now() - diffReadStart >= 60, 'a mismatch must wait for the quiet period')
assert.ok(Math.abs(diffCheck.differenceCny - 0.05) < 0.0000001)

const checkSnapshot = { nodes: { values: () => [{ kind: 'turn-tail', data: { turn: 7, tokenUsage: usage, closing: { time: when, finalNode: { messageId: 'm-check' } } } }] } }
const treeWithCheck = CostMeter({ messageId: 'm-check', useChat: (selector) => selector(checkSnapshot), t: (key) => (key === 'offPeak' ? 'Off-peak' : 'Peak') })
assert.equal(treeWithCheck.props.title, undefined)
const treeWithCheckText = treeText(treeWithCheck)
assert.equal(treeWithCheckText, formatClock12(when) + 'Off-peak·Balance ¥50.00·Deducted ¥0.1593 ≈ S$0.0309 ✓')
const checkNode = treeWithCheck.children[0].children.find((child) => child.props && child.props.className === 'dsh-cost-meter__check')
assert.equal(treeText(checkNode), 'Deducted ¥0.1593 ≈ S$0.0309 ✓')
assert.equal(checkNode.children.filter((part) => typeof part !== 'string').every((part) => part.props.className === 'dsh-cost-meter__amount'), true)
assert.equal(formatCacheHitPercent(usage), '99.7')
assert.equal(formatCacheHitPercent({ totalTokens: 541279, outputTokens: 1726, cacheReadTokens: 539392 }), '99.97')
assert.equal(formatCacheHitPercent({ totalTokens: 1, outputTokens: 1, cacheReadTokens: 0 }), null)
const detailsTree = CostDetailsDialog({ usage, when, result: r, check: settledCheck, windowText: 'Off-peak', panelRef: null, anchorName: '--test' })
const detailsText = treeText(detailsTree)
assert.equal(detailsTree.props.role, 'dialog')
assert.match(detailsText, /Estimated cost¥0\.1593 ≈ S\$0\.0309/)
assert.match(detailsText, /Price windowOff-peak/)
assert.match(detailsText, /Reply time/)
assert.doesNotMatch(detailsText, /Provider \/ model|Cache hit|Turn total|Uncached input|Cache read|Cache write|Output/)
assert.match(detailsText, /Balance check✓ Matched/)
assert.match(detailsText, /Actual deduction¥0\.1593 ≈ S\$0\.0309/)
assert.match(detailsText, /The observed wallet deduction agrees/)
assert.equal(dialogStatusLabel({ status: 'match' }), '✓ Matched')
assert.equal(dialogStatusLabel({ status: 'unavailable' }), '? Not checked')
assert.equal(dialogStatusLabel(null), 'Not recorded')
console.log('DeepSeek cost meter: pricing, holiday, FX, balance and reconciliation tests passed; turn-25 example', r.displayCny, r.displaySgd, r.window)
