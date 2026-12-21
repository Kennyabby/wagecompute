import { approvalEntries, isUnread, partnerEntries, salesEntries, stayEntries, stockEntries, systemEntries, tidyRead, unpostedDays } from './notificationRules'

const opens = () => true
const ask = (over) => ({ module: 'expense', section: 'postexpense', createdAt: 5, handlerId: 'ada@x.test', postingDate: '2026-12-10', data: { expensesAmount: 2000 }, ...over })

test('an approval goes to those who decide, its answer to the one who asked', () => {
    const list = [ask(), ask({ createdAt: 6, approved: true }), ask({ createdAt: 7, message: 'No receipt' })]
    const boss = approvalEntries({ approvals: list, me: 'boss@x.test', canDecide: () => true, opens })
    expect(boss.map((e) => e.id)).toEqual(['approval:expense:5:waiting'])
    expect(boss[0]).toMatchObject({ to: '/expenses', state: { openApproval: { module: 'expense', section: 'postexpense', createdAt: 5 } } })
    expect(boss[0].detail).toContain('₦2,000')
    const asker = approvalEntries({ approvals: list, me: 'ADA@x.test', opens })
    expect(asker.map((e) => e.title)).toEqual(['Expense request declined', 'Expense request approved'])
    expect(asker[0].detail).toContain('No receipt')
    expect(approvalEntries({ approvals: list, me: 'other@x.test', opens })).toEqual([])
})

test('someone who has approved their part is not asked again', () => {
    expect(approvalEntries({ approvals: [ask({ approvers: ['boss@x.test'] })], me: 'boss@x.test', canDecide: () => true, opens })).toEqual([])
})

test('a page the person cannot open is not linked to', () => {
    expect(approvalEntries({ approvals: [ask()], me: 'b', canDecide: () => true, opens: () => false })[0].to).toBeUndefined()
})

test('low stock is one entry for each location', () => {
    const out = stockEntries({
        lowStock: [{ location: 'bar', productName: 'Beer', currentStock: 0 }, { location: 'bar', productName: 'Malt', currentStock: 3 }, { location: 'store', productName: 'Rice', currentStock: 1 }],
        products: [{ i_d: 1, name: 'Oil', costPrice: 10, salesPrice: 8 }], canSeePrices: true, openStock: (place) => ({ to: '/dashboard', state: { place } }), openPrices: () => ({}),
    })
    expect(out.map((e) => [e.id, e.value, e.tone])).toEqual([['stock:bar', 2, 'bad'], ['stock:store', 1, 'warn'], ['stock-prices', 1, 'warn']])
    expect(out[0].state.place).toBe('bar')
})

test('only sessions past their end are reported, and only to those concerned', () => {
    const sessions = [{ active: true, start: 100, employee_id: 'a' }, { active: true, start: 900, employee_id: 'a' }, { active: false, start: 100, employee_id: 'a' }]
    const of = (me, seesAll) => salesEntries({ sessions, me, seesAll, endOf: (s) => s + 500, now: 1000, opens }).length
    expect([of('a'), of('b'), of('b', true)]).toEqual([1, 0, 1])
})

test('closed days with sessions and no posted sales', () => {
    const sessions = [{ start: '2026-12-10' }, { start: '2026-12-11' }, { start: '2026-12-12', active: true }, { start: '2026-12-13' }]
    expect(unpostedDays({ sessions, posted: [{ postingDate: '2026-12-10' }], dateOf: (d) => d, today: '2026-12-13' })).toEqual(['2026-12-11'])
})

test('guests leaving, unpaid stays and late invoices', () => {
    const stays = [{ departureDate: '2026-12-13', roomNo: 1, paymentStatus: 'Fully Paid' }, { departureDate: '2026-12-10', roomNo: 2 }, { departureDate: '2026-12-09', roomNo: 3, paymentStatus: 'Fully Paid' }]
    expect(stayEntries({ stays, today: '2026-12-13', opens }).map((e) => e.value)).toEqual([1, 1])
    const late = partnerEntries({ receivables: [{ partnerName: 'Musa', daysPastDue: 4, balance: 50 }, { partnerName: 'Ngozi', daysPastDue: 0, balance: 50 }], opens })
    expect(late).toHaveLength(1)
    expect(late[0].detail).toContain('Musa, 4 days late')
})

test('someone else\'s booking without its money is not counted as unpaid', () => {
    const stays = [{ departureDate: '2026-12-10', roomNo: 2, limited: true }, { departureDate: '2026-12-10', roomNo: 3 }]
    expect(stayEntries({ stays, today: '2026-12-13', opens }).map((e) => e.value)).toEqual([1])
})

test('the plan is an admin matter', () => {
    const subscription = { warningActive: true, daysToExpiry: 3 }
    expect(systemEntries({ subscription, isAdmin: true }).map((e) => e.id)).toEqual(['plan-ending'])
    expect(systemEntries({ subscription })).toEqual([])
})

test('a read entry is new again when there is more of it, or when it comes back', () => {
    const entry = (value) => ({ id: 'stock:bar', value })
    expect(isUnread(entry(5), { 'stock:bar': 5 })).toBe(false)
    expect(isUnread(entry(6), { 'stock:bar': 5 })).toBe(true)
    expect(tidyRead({ 'stock:bar': 5 }, [entry(2)], { stock: true })).toEqual({ 'stock:bar': 2 })
    expect(tidyRead({ 'stock:bar': 5 }, [], { stock: true })).toEqual({})
    expect(tidyRead({ 'stock:bar': 5 }, [], { stock: false })).toEqual({ 'stock:bar': 5 })
})
