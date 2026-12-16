import {
    REPORTS, accountsIn, appliedTo, billRow, formLine, inOrder, lineAmount, linesTotal, nameOf, paidByDocument, partnerRow, proofAllowed, reportRows, salesRow, stateOf, usedLines,
} from './partnerFields'

describe('names', () => {
    it('shows Name (ID), or whichever is known', () => {
        expect(nameOf('Acme', 'VEN-1')).toBe('Acme (VEN-1)')
        expect(nameOf('Acme', '')).toBe('Acme')
        expect(nameOf('', 'VEN-1')).toBe('VEN-1')
    })
    it('reads a partner with its summary', () => {
        const row = partnerRow('vendor', { _id: 'a', name: 'Acme', vendorNo: 'VEN-1', paymentTermsDays: 0, status: 'inactive' }, { total: 100, paid: 40, balance: 60 })
        expect(row).toMatchObject({ key: 'vendor:a', id: 'VEN-1', terms: 0, balance: 60, status: 'inactive' })
    })
})

describe('where documents stand', () => {
    const order = { _id: 'o1', orderNo: 'SO-1', lines: [{ productId: 'P1', location: 'Shop', quantity: 1 }] }
    it('follows an order through shipping and invoicing', () => {
        expect(stateOf('order', order, {}).key).toBe('open')
        expect(stateOf('order', order, { shipments: [{ sourceOrderNo: 'SO-1' }] }).key).toBe('toInvoice')
        expect(stateOf('order', { ...order, invoiceNo: 'INV-1' }, {}).key).toBe('toShip')
        expect(stateOf('order', { ...order, invoiceNo: 'INV-1', lastShipmentNo: 'SHP-1' }, {}).key).toBe('done')
        expect(stateOf('order', { ...order, lines: [{ description: 'Service' }], invoiceNo: 'INV-1' }, {}).key).toBe('invoiced')
        expect(stateOf('order', { ...order, status: 'cancelled' }, {}).key).toBe('cancelled')
    })
    it('marks a quote that moved on', () => {
        expect(stateOf('quote', { convertedTo: 'SO-4' }).label).toBe('Became SO-4')
    })
    it('works out what is still owed, leaving cancelled payments out', () => {
        const paid = paidByDocument([{ invoiceNo: 'INV-1', amount: 30 }, { invoiceNo: 'INV-1', amount: 20.005 }, { invoiceNo: 'INV-1', amount: 99, status: 'cancelled' }], 'invoiceNo')
        expect(paid['INV-1']).toBe(50.01)
        const row = salesRow('invoice', { _id: 'i', invoiceNo: 'INV-1', total: 100, dueDate: '2999-01-01' }, { invoicePaid: paid })
        expect(row.owed).toBe(49.99)
        expect(row.state).toBe('part')
        expect(salesRow('invoice', { _id: 'i', invoiceNo: 'INV-1', total: 100, dueDate: '2000-01-01' }, {}).state).toBe('overdue')
        expect(billRow({ _id: 'b', billNo: 'VB-1', total: 10 }, { billPaid: { 'VB-1': 10 } })).toMatchObject({ owed: 0, state: 'paid' })
    })
    it('names what a payment was against', () => {
        expect(appliedTo({ invoiceNo: 'INV-2' })).toBe('INV-2')
        expect(appliedTo({ sourceCollection: 'Purchase', sourceId: 5 }, [{ createdAt: 5, documentNo: 'PD00005' }])).toBe('Purchase PD00005')
        expect(appliedTo({})).toBe('On account')
    })
})

describe('order', () => {
    it('puts the newest ID first, numbers in number order', () => {
        const rows = [{ id: 'SO-9', createdAt: 1 }, { id: 'SO-10', createdAt: 2 }, { id: 'SO-2', createdAt: 3 }]
        expect(inOrder(rows).map((row) => row.id)).toEqual(['SO-10', 'SO-9', 'SO-2'])
        expect(inOrder(rows, { key: 'id', down: false }).map((row) => row.id)).toEqual(['SO-2', 'SO-9', 'SO-10'])
    })
})

describe('lines', () => {
    it('adds up quantity, price, discount and tax', () => {
        expect(lineAmount({ quantity: '2', unitPrice: '10.5', discount: '1', tax: '0.75' })).toBe(20.75)
        expect(linesTotal([{ quantity: 1, unitPrice: 5 }, { quantity: 3, unitPrice: 1 }])).toBe(8)
    })
    it('leaves empty lines out', () => {
        expect(usedLines([{ quantity: '1', unitPrice: '', description: ' ' }, { description: 'Rent' }])).toHaveLength(1)
    })
    it('brings a saved line back into a form', () => {
        expect(formLine({ productName: 'Rice', quantity: 2, unitPrice: 5, revenueAccount: 41010 })).toMatchObject({ description: 'Rice', quantity: '2', unitPrice: '5', account: '41010' })
    })
})

describe('accounts', () => {
    it('offers posting accounts from the named sections only', () => {
        const chart = [
            { name: 'Revenue', accounts: [{ 'g/l code': 41010, name: 'Sales', type: 'income' }, { 'g/l code': 41000, name: 'Revenue', type: 'income', 'header-type': 'sub-header' }] },
            { name: 'Expenses', accounts: [{ 'g/l code': 61030, name: 'Stock gain', type: 'expense' }] },
        ]
        expect(accountsIn(chart, ['Revenue']).map((account) => account['g/l code'])).toEqual([41010])
    })
})

describe('proof of payment', () => {
    const file = (name, type, size = 1000) => ({ name, type, size })
    it('takes a photo or a PDF', () => {
        expect(proofAllowed(file('a.jpg', 'image/jpeg'))).toBe(true)
        expect(proofAllowed(file('a.pdf', 'application/pdf'))).toBe(true)
        expect(proofAllowed(file('IMG_1.HEIC', ''))).toBe(true)
    })
    it('refuses anything else, and anything too big', () => {
        expect(proofAllowed(file('a.exe', 'application/x-msdownload'))).toBe(false)
        expect(proofAllowed(file('a.html', 'text/html'))).toBe(false)
        expect(proofAllowed(file('a.svg', 'image/svg+xml'))).toBe(false)
        expect(proofAllowed(file('a.svg.exe', ''))).toBe(false)
        expect(proofAllowed(file('a.jpg', 'image/jpeg', 11 * 1024 * 1024))).toBe(false)
        expect(proofAllowed(null)).toBe(false)
    })
})

describe('reports', () => {
    it('shows partners as Name (ID) and balance reports one line each', () => {
        const balances = REPORTS.find((report) => report.key === 'vendor-balances')
        expect(reportRows(balances, { trialBalance: [{ partnerName: 'Acme', partnerNo: 'VEN-1', balance: 5 }], rows: [{}] })).toEqual([expect.objectContaining({ partner: 'Acme (VEN-1)', balance: 5 })])
    })
})
