import { inDates, inOrder, matches, personLabel, productsRefOf, recoveryRow, rentRow, requestState, saleFigures, saleRow } from './salesFields'

const employees = [{ i_d: 'E1', firstName: 'Ada', lastName: 'Obi' }]
const reasons = [{ i_d: 1, value: 'Sales Debt' }, { i_d: 2, value: 'Unpresented POS Receipt' }, { i_d: 3, value: 'Mismatched POS Pay Point' }]

describe('sales lists', () => {
    it('names people as Name (ID), and keeps an unknown ID as it is', () => {
        expect(personLabel(employees, 'E1')).toBe('Ada Obi (E1)')
        expect(personLabel(employees, 'E9')).toBe('E9')
        expect(personLabel(employees, '')).toBe('')
    })

    it('reads a request as waiting, approved or sent back', () => {
        expect(requestState({})).toBe('waiting')
        expect(requestState({ approved: true })).toBe('approved')
        expect(requestState({ approved: true, message: 'Wrong amount' })).toBe('rejected')
    })

    it('works out a sales day the way the old card did', () => {
        const sale = { totalCashSales: 100, totalBankSales: 200, totalDebt: 50, totalSalesDebt: 20, totalShortage: 10, totalDebtRecovered: 15, record: [{ isSession: true, debt: 20 }, {}] }
        const figures = saleFigures(sale)
        expect(figures.total).toBe(340)
        expect(figures.debts).toBe(45)
        expect(figures.recovered).toBe(15)
        expect(figures.entries).toBe(2)
        expect(saleFigures(sale, 70).shortage).toBe(70)
        expect(saleFigures({ ...sale, totalInventoryShortageDue: 30 }).shortage).toBe(30)
    })

    it('counts a stay owed as sales and a session shortfall only once', () => {
        // An unpaid stay: nothing paid, all of it owed.
        expect(saleFigures({ totalCashSales: 0, totalBankSales: 0, totalDebt: 35000, totalSalesDebt: 35000, record: [{ isAccommodation: true, totalSales: 35000, debt: 35000 }] }).total).toBe(35000)
        // A session whose orders came to 10,000 with 1,000 of the cash missing.
        expect(saleFigures({ totalCashSales: 10000, totalBankSales: 0, totalDebt: 1000, record: [{ isSession: true, totalSales: 10000, cashSales: 10000, debt: 1000 }] }).total).toBe(10000)
    })

    it('treats a day without debts to account for as having its products', () => {
        expect(productsRefOf({ record: [{ unAccountedSales: 150 }] })).toBe('auto-generated')
        expect(productsRefOf({ record: [{ unAccountedSales: 500 }] })).toBe(null)
        expect(productsRefOf({ record: [{ isDebtSales: true }], productsRef: 'REF1' })).toBe('REF1')
        expect(productsRefOf({ record: [{ isDebtSales: true }] })).toBe(null)
        // A Session Manager day has its products even with money no order explains.
        expect(productsRefOf({ autoPosted: true, record: [{ unAccountedSales: 22500, isSession: true }] })).toBe('auto-generated')
        expect(productsRefOf({ autoPosted: true, productsRef: 'REF2', record: [{ unAccountedSales: 22500 }] })).toBe('REF2')
    })

    it('shows a sales request with its sender and totals', () => {
        const row = saleRow({ isApproval: true, createdAt: 5, postingDate: '2026-12-01', handlerId: 'E1', data: [{ totalSales: 300, cashSales: 100, bankSales: 200 }] }, { employees })
        expect(row.request).toBe(true)
        expect(row.total).toBe(300)
        expect(row.by).toBe('Ada Obi (E1)')
        expect(row.stateLabel).toBe('Waiting for approval')
    })

    it('shows a rental request from its data', () => {
        const row = rentRow({ isApproval: true, createdAt: 1, approved: true, data: { rentalSpace: 'Suya Space', paymentAmount: 500, expectedPayment: 800, balanceRemaining: 300 } })
        expect(row.space).toBe('Suya Space')
        expect(row.balance).toBe(300)
        expect(row.state).toBe('approved')
    })

    it('flags a recovery sent with a receipt used before', () => {
        const row = recoveryRow({ createdAt: 1, data: { recoveryEmployeeId: 'E1', recoveryFields: [{ recoveryAmount: 100, recoveryReason: '2' }, { recoveryAmount: 50, recoveryReason: '1' }] } }, { employees, reasons })
        expect(row.person).toBe('Ada Obi (E1)')
        expect(row.amount).toBe(150)
        expect(row.flags.reason).toBe('Unpresented POS Receipt')
        expect(row.flagged).toBe(true)
    })

    it('filters by dates, words and order', () => {
        expect(inDates('2026-12-05', '2026-12-01', '2026-12-10')).toBe(true)
        expect(inDates('2026-12-11', '2026-12-01', '2026-12-10')).toBe(false)
        const rows = [{ date: '2026-12-01', createdAt: 1, kind: 'Sales day' }, { date: '2026-12-03', createdAt: 2, kind: 'Approval request' }]
        expect(inOrder(rows).map((row) => row.createdAt)).toEqual([2, 1])
        expect(rows.filter((row) => matches(row, ['approval'])).length).toBe(1)
    })
})
