import { permissionFits, permissionLabel } from './permissionLabels'

test('a module key gets the name its page uses', () => {
    expect(permissionLabel('business-partners')).toBe('Customers & Vendors')
    expect(permissionLabel('pos')).toBe('POS')
})

test('a sales point permission names the sales point', () => {
    expect(permissionLabel('pos_bar1', ['bar1'])).toBe('Sell at bar1')
    expect(permissionLabel('delivery_bar1', ['bar1'])).toBe('Deliver for bar1')
    expect(permissionLabel('override_bar1', ['bar1'])).toBe('Override at bar1')
})

test('override_pos_receipts is not mistaken for a sales point', () => {
    expect(permissionLabel('override_pos_receipts', ['bar1'])).toBe('Override POS receipts')
})

test('joined words in older keys are spelled out', () => {
    expect(permissionLabel('approve_postsales')).toBe('Approve sales posting')
    expect(permissionLabel('override_accomodation')).toBe('Override accommodation')
})

test('a key with no special name is written as a sentence', () => {
    expect(permissionLabel('see_open_session_sales')).toBe('See open session sales')
    expect(permissionLabel('')).toBe('')
})

test('search matches the key or the name', () => {
    expect(permissionFits('pos_bar1', 'sell', ['bar1'])).toBe(true)
    expect(permissionFits('allowBacklogs', 'backlog')).toBe(true)
    expect(permissionFits('allowBacklogs', 'payroll')).toBe(false)
    expect(permissionFits('allowBacklogs', '  ')).toBe(true)
})
