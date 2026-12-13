import { sessionsForViewer, receiptsForViewer, seesOpenSessionSales, OPEN_SALES_PERMISSION } from './openSessionSales'

const till = { status: 'employee', permissions: ['access_pos_reports'] }
const manager = { status: 'employee', permissions: [OPEN_SALES_PERMISSION] }
const order = (extra) => ({
    orderNumber: 'A1', tableName: 'Table 4', handlerId: '7', totalSales: 1300, totalPayment: 1300, salesVat: 91,
    cash: 1300, paymentMethod: 'CASH', status: 'completed', delivery: 'completed',
    items: [{ i_d: 'beer', name: 'Beer', quantity: 2, salesPrice: 650, totalSales: 1300 }], ...extra,
})
const open = { i_d: 1, start: 1, end: null, employee_id: '7', openingCash: 500, totalSales: 1300, closingCount: { tries: [] }, orders: [order()] }

test('admins and holders of the permission get the same sessions back', () => {
    const list = [open]
    expect(sessionsForViewer(list, { status: 'admin' })).toBe(list)
    expect(sessionsForViewer(list, manager)).toBe(list)
    expect(seesOpenSessionSales(till)).toBe(false)
    expect(seesOpenSessionSales(undefined)).toBe(false)
})

test('a finished order in an open session keeps what was sold and loses every amount', () => {
    const [session] = sessionsForViewer([open], till)
    expect(session).toMatchObject({ salesHidden: true, employee_id: '7' })
    expect(session.orders[0]).toMatchObject({ orderNumber: 'A1', tableName: 'Table 4', amountHidden: true, paymentHidden: true, items: [{ name: 'Beer', quantity: 2 }] })
    expect(JSON.stringify(session)).not.toMatch(/1300|650|91|500|CASH/)
})

test.each([
    ['not paid', { status: 'pending', delivery: 'completed' }],
    ['not delivered', { delivery: 'pending' }],
])('an order %s keeps its amount but never how it was paid', (_, state) => {
    const [masked] = sessionsForViewer([{ ...open, orders: [order(state)] }], till)[0].orders
    expect(masked).toMatchObject({ totalSales: 1300, paymentHidden: true })
    expect(masked.cash).toBeUndefined()
    expect(masked.paymentMethod).toBeUndefined()
})

test('a closed session is shown in full, and the original is never changed', () => {
    const closed = { ...open, end: 9 }
    expect(sessionsForViewer([closed, open], till)[0]).toBe(closed)
    expect(open.openingCash).toBe(500)
})

test('receipts leave out POS money of open sessions only', () => {
    const rows = [
        { id: 1, paymentModule: 'POS Order-bar', sessionOpen: true },
        { id: 2, paymentModule: 'POS Order-bar', sessionOpen: false },
        { id: 3, paymentModule: 'accommodation' },
        { id: 4, paymentModule: 'POS Order-bar', sessionOpen: null, paymentApprover: 'Active Session', paymentDate: '2026-12-13' },
        { id: 5, paymentModule: 'POS Order-bar', sessionOpen: null, paymentApprover: 'Active Session', paymentDate: '2026-12-10' },
    ]
    expect(receiptsForViewer(rows, till, '2026-12-13').map((row) => row.id)).toEqual([2, 3, 5])
    expect(receiptsForViewer(rows, manager, '2026-12-13')).toBe(rows)
})
