import { approvedOn, expenseRow, inOrder, legsOf, linesTotal, matches, salaryRows } from './expenseFields'

const employees = [{ i_d: '102', firstName: 'Chidi', lastName: 'Okeke' }]
const months = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']
const monthDays = { January: 31, February: 28, March: 31, April: 30, May: 31, June: 30, July: 31, August: 31, September: 30, October: 31, November: 30, December: 31 }

test('an old expense keeps its single payment method', () => {
    expect(legsOf({ expensesBank: 'cash', expensesAmount: 9000 })).toEqual([{ payPoint: 'cash', amount: 9000 }])
    expect(legsOf({ expensesBank: 'cash', paymentMethods: [{ payPoint: 'cash', amount: 5 }, { payPoint: 'transfer', amount: 2 }] }).map((leg) => leg.payPoint)).toEqual(['cash', 'transfer'])
    expect(legsOf({})).toEqual([])
})

test('the approval date is the server time, or the moment an older one was recorded', () => {
    const at = new Date(2026, 11, 10, 9).getTime()
    expect(approvedOn({ approvedAt: at, createdAt: at - 864e5 * 5, approvedBy: 'a' })).toBe('2026-12-10')
    expect(approvedOn({ createdAt: at, approvedBy: 'a' })).toBe('2026-12-10')
    expect(approvedOn({ createdAt: at })).toBe('')
})

test('a row names the person beside their ID and lists every payment', () => {
    const row = expenseRow({ documentNo: 'EXP-000002', createdAt: 5, postingDate: '2026-12-12', expensesHandler: '102', expensesAmount: 7500, paymentMethods: [{ payPoint: 'cash', amount: 5000 }, { payPoint: 'transfer', amount: 2500 }] }, { employees })
    expect(row.handler).toBe('Chidi Okeke (102)')
    expect(row.paidFrom).toBe('cash, transfer')
    expect(matches(row, ['chidi', 'exp-000002'])).toBe(true)
})

test('lines add up to the amount', () => {
    expect(linesTotal([{ quantity: 2, unitPrice: 2500 }, { quantity: '1', unitPrice: '2500' }, { quantity: '', unitPrice: 100 }])).toBe(7500)
})

test('salaries are one line a month, after deductions', () => {
    const attendance = [
        { month: 'November', year: '2026', payees: [{ 'Total Pay': 50000, bonus: 5000, penalties: 1000 }, { 'Total Pay': 40000, debtDue: 2000 }] },
        { month: 'December', year: '2026', payees: [{ 'Total Pay': 30000 }] },
        { month: 'September', year: '2026', payees: [{ 'Total Pay': 99999 }] },
    ]
    const rows = salaryRows(attendance, { from: '2026-11-01', to: '2026-12-15', months, monthDays })
    expect(rows.map((row) => [row.month, row.amount, row.people])).toEqual([['November 2026', 92000, 2], ['December 2026', 30000, 1]])
    expect(rows.every((row) => row.kind === 'salary' && row.record === null)).toBe(true)
})

test('the newest expense comes first by ID', () => {
    const rows = [{ createdAt: 1, date: '2026-12-01' }, { createdAt: 3, date: '2026-11-01' }, { createdAt: 2, date: '2026-12-05' }]
    expect(inOrder(rows, { key: 'id', down: true }).map((row) => row.createdAt)).toEqual([3, 2, 1])
})
