import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import ContextProvider from '../../Resources/ContextProvider'
import { useExpectedCosts } from '../Shared/expectedCosts'
import PurchaseInvoice from './PurchaseInvoice'

const ON = [{ name: 'purchaseSteps', enabled: true, account: 21010 }]
const COSTS = { ok: true, waiting: 1000, byLine: { a: -400 }, byRef: { 'SO-1': 400 }, byProduct: { P1: { stock: 600, sales: 400, share: 0.5 } }, byPlace: { 'P1|Main': 600 }, byDay: { '2027-01-01': { sales: 400, making: 0, loss: 0, counts: 0 } } }

const Shown = () => {
    const expected = useExpectedCosts()
    return <p>{expected.show ? `line ${expected.line('a')}, sale ${expected.ref('SO-1')}, stock ${expected.stock()}, part ${expected.part('P1', 300)}, day ${expected.between('2027-01-01', '2027-01-31').sales}` : 'no column'}</p>
}
const show = (settings, answer) => {
    const fetchServer = jest.fn(async () => answer)
    render(<ContextProvider.Provider value={{ settings, company: 'x', server: '', fetchServer }}><Shown /></ContextProvider.Provider>)
    return fetchServer
}

test('the expected cost column shows its figures where goods are bought in two steps', async () => {
    show(ON, COSTS)
    expect(await screen.findByText('line 400, sale 400, stock 600, part 150, day 400')).toBeInTheDocument()
})

test('a workspace that never bought in two steps is not asked and sees no column', () => {
    const fetchServer = show([], COSTS)
    expect(screen.getByText('no column')).toBeInTheDocument()
    expect(fetchServer).not.toHaveBeenCalled()
})

test('someone refused the costs sees no empty column', async () => {
    const fetchServer = show(ON, { ok: false, mess: 'no' })
    await waitFor(() => expect(fetchServer).toHaveBeenCalled())
    expect(screen.getByText('no column')).toBeInTheDocument()
})

test('an invoice starts at what was expected and posts what the vendor charged', async () => {
    const ask = jest.fn(async (path) => (path.endsWith('waiting')
        ? { ok: true, mayInvoice: true, accounts: [], purchases: [{ ref: 7, documentNo: 'PUR-7', lines: [{ id: 'L1', productId: 'P1', name: 'Rice', uom: 'bag', received: 10, quantity: 10, amount: 1000 }] }] }
        : { ok: true, total: 550, tax: 0, expected: 500, actual: 550, difference: 50, goesTo: { stock: 50 }, lines: [] }))
    const onPost = jest.fn()
    render(<ContextProvider.Provider value={{ settings: [], company: 'x' }}><PurchaseInvoice record={{ createdAt: 7, documentNo: 'PUR-7', vendorName: 'Ade Foods' }} ask={ask} onPost={onPost} onClose={() => {}} /></ContextProvider.Provider>)
    const amount = await screen.findByLabelText(/Amount.*Rice/i)
    expect(amount).toHaveValue(1000)
    const quantity = screen.getByLabelText(/Quantity.*Rice/i)
    fireEvent.change(quantity, { target: { value: '5' } })
    expect(amount).toHaveValue(500)
    fireEvent.change(amount, { target: { value: '550' } })
    fireEvent.click(screen.getByText('Post invoice'))
    expect(onPost).not.toHaveBeenCalled()
    fireEvent.change(screen.getByLabelText(/invoice number|number on/i), { target: { value: 'INV-9' } })
    await waitFor(() => expect(ask).toHaveBeenCalledWith('purchase/steps/check', expect.anything()))
    fireEvent.click(screen.getByText('Post invoice'))
    expect(onPost).toHaveBeenCalledWith(expect.objectContaining({ vendorInvoiceNo: 'INV-9', lines: [{ id: 'L1', quantity: 5, amount: 550 }] }))
})
