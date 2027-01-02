import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import ContextProvider from '../../Resources/ContextProvider'
import AssetOrders from './AssetOrders'
import AssetPanel from './AssetPanel'
import { depreciationRow, disposalRow, withExpected, COLUMNS } from './assetFields'
import { inView, orderRow } from './orderFields'

const line = { id: 'L1', name: 'Laptop', quantity: 3, received: 2, unitPrice: 1000 }
const order = { _id: 'O1', orderNo: 'AOR-000001', status: 'ordered', vendorId: 'V1', vendorName: 'Kano Machines', vendorNo: 'V-1', requestedBy: 'ada', requestedAt: 1, totals: { charge: 3000 }, reason: 'New staff', lines: [line], history: [{ at: 1, by: 'ada', action: 'requested' }] }
const asset = (id, more = {}) => ({ _id: id, orderId: 'O1', orderNo: 'AOR-000001', vendorId: 'V1', assetNo: `AST-${id}`, name: 'Laptop', status: 'received', receivedCost: 1000, acquisitionCost: 1000, notInvoiced: { cost: 1000, price: 1000 }, postingDate: '2027-01-01', receivedBy: 'store', receiptNo: 'ARC-1', ...more })
const bill = { billNo: 'VB-1', vendorId: 'V1', vendorName: 'Kano Machines', status: 'posted', total: 1100, paid: 400, owed: 700, postingDate: '2027-01-01', assetOrders: [{ id: 'O1' }] }
const data = { settings: { enabled: true }, may: { order: true, receive: true, invoice: true, both: false }, orders: [order], assets: [asset('1', { status: 'active', notInvoiced: { cost: 0 }, acquisitionCost: 1100, billNo: 'VB-1' }), asset('2')], bills: [bill], changes: [] }

const show = (extra = {}) => {
    const props = { data, groups: [], vendors: [{ _id: 'V1', name: 'Kano Machines', vendorNo: 'V-1' }], employees: [], places: [], methods: [{ name: 'cash' }], minDate: '', who: (id) => id, me: 'books', mayPost: true, mayPay: true, run: jest.fn(async () => true), ask: jest.fn(async (path) => (path.endsWith('check') ? { ok: true, total: 1200, expected: 1000, actual: 1200, difference: 200, months: 2, depreciation: 40, lines: [{ id: '2', expected: 1000, actual: 1200, difference: 200 }] } : { ok: true, costs: [] })), query: '', show: 'open', onShow: jest.fn(), openId: 'O1', onOpen: jest.fn(), asking: '', onAsk: jest.fn(), onOpenAsset: jest.fn(), vendorLink: () => undefined, ...extra }
    render(<MemoryRouter><ContextProvider.Provider value={{ settings: [], fetchServer: async () => ({}) }}><AssetOrders {...props} /></ContextProvider.Provider></MemoryRouter>)
    return props
}

test('an order adds up what came in, what is invoiced and what is paid', () => {
    const row = orderRow(order, data)
    expect([row.stateLabel, row.expected, row.paid, row.owed, row.invoice, row.payment]).toEqual(['Received 2 of 3', 1000, 400, 700, '1 of 2 invoiced', 'Part paid'])
    expect(inView(row, 'open')).toBe(true)
    expect(inView(orderRow({ ...order, status: 'withdrawn' }, { assets: [], bills: [] }), 'open')).toBe(false)
})

test('the steps offered follow what the server allows', () => {
    show()
    expect(screen.getByRole('button', { name: 'Receive' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Record the invoice' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Pay' })).toBeInTheDocument()
})

test('someone with no step sees the order and none of the buttons', () => {
    show({ data: { ...data, may: {} }, mayPost: false, mayPay: false })
    for (const name of ['Receive', 'Record the invoice', 'Pay', 'Put into use', 'Close the rest', 'Reverse']) expect(screen.queryByRole('button', { name })).toBeNull()
    expect(screen.getByText('Waiting for the invoice')).toBeInTheDocument()
})

test('the invoice shows the actual cost and what changes, and posts what was typed', async () => {
    const props = show({ asking: 'invoice' })
    fireEvent.change(screen.getByLabelText('Amount for Laptop (AST-2)'), { target: { value: '1200' } })
    fireEvent.change(screen.getByLabelText(/Number on the vendor's invoice/), { target: { value: 'K-77' } })
    expect(await screen.findByText(/2 months of depreciation already charged/, {}, { timeout: 2000 })).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Post invoice' }))
    await waitFor(() => expect(props.run).toHaveBeenCalled())
    const [path, body] = props.run.mock.calls[0]
    expect(path).toBe('assets/orders/invoice')
    expect(body).toMatchObject({ vendorInvoiceNo: 'K-77', assets: [{ id: '2', amount: 1200 }], others: [] })
})

test('receiving sends the quantities and serial numbers, and not more than is to come', async () => {
    const props = show({ asking: 'receive' })
    fireEvent.change(screen.getByLabelText('How many Laptop came in'), { target: { value: '2' } })
    fireEvent.click(screen.getByRole('button', { name: 'Receive' }))
    expect(props.run).not.toHaveBeenCalled()
    fireEvent.change(screen.getByLabelText('How many Laptop came in'), { target: { value: '1' } })
    fireEvent.change(screen.getByLabelText(/Serial numbers/), { target: { value: 'S-9' } })
    expect(screen.queryByText(/The invoice came with it/)).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Receive' }))
    await waitFor(() => expect(props.run).toHaveBeenCalledWith('assets/orders/receive', expect.objectContaining({ id: 'O1', lines: [{ id: 'L1', quantity: 1, serials: ['S-9'], location: '' }] }), expect.any(String)))
})

test('a request needs a reason, a name and a price', async () => {
    const props = show({ asking: 'request', openId: null })
    fireEvent.click(screen.getByRole('button', { name: 'Send for approval' }))
    expect(props.run).not.toHaveBeenCalled()
    fireEvent.change(screen.getByLabelText(/What it is needed for/), { target: { value: 'New staff' } })
    fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'Desk' } })
    fireEvent.change(screen.getByLabelText(/Price expected for one/), { target: { value: '500' } })
    fireEvent.click(screen.getByRole('button', { name: 'Send for approval' }))
    await waitFor(() => expect(props.run.mock.calls[0][1]).toMatchObject({ reason: 'New staff', lines: [{ name: 'Desk', quantity: 1, unitPrice: 500 }] }))
})

test('the register shows expected cost only where assets are bought this way', () => {
    expect(withExpected(COLUMNS, 'cost', false)).toBe(COLUMNS)
    expect(withExpected(COLUMNS, 'cost', true).map((column) => column.key).join()).toContain('cost,expected,depreciated')
    expect(depreciationRow({ assetId: '2', amount: 50 }, new Set(['2'])).expected).toBe(50)
    expect(disposalRow({ assetId: '2', gainLoss: 10, carryingAmount: 5, corrected: { gainLoss: -10, carryingAmount: 25 } }).result).toBe(-10)
})

test('an asset says whether it was received and invoiced together', () => {
    const one = { _id: '9', assetNo: 'AST-9', name: 'Desk', status: 'active', postedBy: 'ada', acquisitionCost: 100 }
    render(<MemoryRouter><AssetPanel asset={one} depreciations={[]} may={{}} onClose={() => {}} /></MemoryRouter>)
    expect(screen.getByText('Together, by ada')).toBeInTheDocument()
})
