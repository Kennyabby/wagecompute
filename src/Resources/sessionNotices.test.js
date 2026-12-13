import { namesFrom, unfinishedOrdersNotice, sessionLines, notSyncedNotice, humanise } from './sessionNotices'

const nameOf = namesFrom([{ i_d: 7, firstName: 'Ada', lastName: 'Obi' }])
const orders = [
    { orderNumber: 'A1', tableName: 'Table 4', wrh: 'bar1', handlerId: '7', status: 'pending', delivery: 'pending', totalSales: 1300, createdAt: 2, sessionId: 1, items: [{ name: 'Beer', quantity: 3, deliveredQuantity: 1 }] },
    { orderNumber: 'A2', tableName: 'Table 5', handlerId: '7', status: 'completed', delivery: 'pending', totalSales: 400, createdAt: 1, sessionId: 1, items: [{ name: 'Rice', quantity: 1 }] },
    { orderNumber: 'A3', handlerId: '7', status: 'completed', delivery: 'completed', totalSales: 900, sessionId: 1, items: [] },
]

test('unfinished orders are named with table, amount, items and who placed them', () => {
    const notice = unfinishedOrdersNotice(orders, 'Ada Obi (7)', nameOf)
    expect(notice.lists).toHaveLength(2)
    const [line] = notice.lists[0].lines
    expect(line).toMatchObject({ main: 'Table 4', sub: 'Order A1', amount: '₦1,300' })
    const fields = Object.fromEntries(line.fields.map(({ label, value }) => [label, value]))
    expect(fields).toMatchObject({ Location: 'bar1', 'Staff name': 'Ada Obi', 'Staff ID': '7', 'Still to deliver': ['2 x Beer'] })
    expect(notice.lists[1].lines[0].key).toBe('A2')
    expect(JSON.stringify(notice)).not.toContain('A3')
    expect(unfinishedOrdersNotice([orders[2]], 'Ada', nameOf)).toBeNull()
})

test('open sessions name their owner and what is left on them', () => {
    const [line] = sessionLines([{ employee_id: '7', start: 1, wrh: 'bar1' }], nameOf, orders)
    expect(line.main).toBe('Ada Obi')
    expect(line.fields).toContainEqual({ label: 'Staff ID', value: '7' })
    expect(line.fields).toContainEqual({ label: 'Unfinished orders', value: ['Order A1 (Table 4, ₦1,300)', 'Order A2 (Table 5, ₦400)'] })
})

test('a till that has not synced is named with its orders', () => {
    const notice = notSyncedNotice({ tills: [{ terminalId: 'T2', user: '7', count: 1, orders: [{ orderNumber: 'A9', changes: { payment: 1 } }] }] }, 'session', nameOf)
    expect(notice.lists[0].title).toBe('Still on device T2')
    expect(notice.lists[0].fields).toContainEqual({ label: 'Staff name', value: 'Ada Obi' })
    expect(notice.lists[0].lines[0]).toMatchObject({ main: 'Order A9', need: 'payment' })
})

test('server wording gets names in place of IDs', () => {
    expect(humanise('7 already has a session', nameOf)).toBe('Ada Obi (7) already has a session')
})
