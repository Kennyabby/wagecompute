import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import '@testing-library/jest-dom'
import { MemoryRouter } from 'react-router-dom'
import ContextProvider from '../../Resources/ContextProvider'
import { receiptHtml } from '../../Resources/receiptPrint'
import { vatSettingsOf } from '../../Resources/vatRules'
import { receiptVat } from './vat'
import SalesDocForm from '../BusinessPartners/SalesDocForm'
import BillForm from '../BusinessPartners/BillForm'
import PartnerForm from '../BusinessPartners/PartnerForm'
import PaymentForm from '../BusinessPartners/PaymentForm'
import CreditNoteForm, { mayCredit } from '../BusinessPartners/CreditNoteForm'
import VatSettings from '../Settings/VatSettings'
import VatChoices from '../Settings/VatChoices'
import VatReturn, { returnLines } from '../Journals/VatReturn'

jest.mock('../../utils/exportUtils', () => ({ generateExcel: jest.fn(), generatePDF: jest.fn() }))

const ON = { name: 'vat', enabled: true, startsOn: '2026-01-01', taxId: 'TIN-1', registrationNo: 'RC-9' }
const show = (ui, context = {}) => render(
    <MemoryRouter><ContextProvider.Provider value={{ settings: [ON], enabledModules: [], companyRecord: { status: 'admin' }, paymentMethods: [], fetchServer: async () => ({ ok: true }), setAlert() {}, setAlertState() {}, setAlertTimeout() {}, getSettings() {}, ...context }}>{ui}</ContextProvider.Provider></MemoryRouter>,
)
const places = [{ name: 'Shop' }]
const products = [{ i_d: 'P1', name: 'Rice', salesPrice: 1000, vatType: 'exclusive' }, { i_d: 'P2', name: 'Bread', salesPrice: 500, vatType: 'zero' }]
const customer = { _id: 'c1', name: 'Ada', customerNo: 'C-1' }

test('an invoice shows each line\'s VAT from the product and sends no tax of its own', () => {
    const onSave = jest.fn()
    show(<SalesDocForm type='invoice' customerId='c1' customers={[customer]} products={products} places={places} accounts={[]} onSave={onSave} onClose={() => {}} />)
    fireEvent.change(screen.getByLabelText('Product, line 1'), { target: { value: 'P1' } })
    expect(screen.getByText(/7.5%, added: ₦75/)).toBeInTheDocument()
    expect(screen.getByText('VAT at 7.5%')).toBeInTheDocument()
    fireEvent.click(screen.getByText('Post invoice'))
    expect(onSave).toHaveBeenCalledTimes(1)
    expect(onSave.mock.calls[0][1].lines[0]).not.toHaveProperty('tax')
})

test('with VAT off the form keeps its typed tax', () => {
    show(<SalesDocForm type='invoice' customerId='c1' customers={[customer]} products={products} places={places} accounts={[]} onSave={() => {}} onClose={() => {}} />, { settings: [] })
    expect(screen.getByLabelText('Tax, line 1')).toBeInTheDocument()
})

test('a bill keeps VAT back for a vendor marked so, and a line can say its own VAT', () => {
    const onSave = jest.fn()
    show(<BillForm vendorId='v1' vendors={[{ _id: 'v1', name: 'Bayo', withholdsVat: true }]} accounts={[]} onSave={onSave} onClose={() => {}} />)
    fireEvent.change(screen.getByLabelText('What it is for, line 1'), { target: { value: 'Repairs' } })
    fireEvent.change(screen.getByLabelText('Unit price, line 1'), { target: { value: '1000' } })
    fireEvent.change(screen.getByLabelText('VAT, line 1'), { target: { value: 'exclusive' } })
    expect(screen.getByText(/Bayo is paid ₦1,000/)).toBeInTheDocument()
    expect(screen.getByText('No tax ID for this vendor')).toBeInTheDocument()
    fireEvent.click(screen.getByText('Post bill'))
    expect(onSave.mock.calls[0][0].lines[0].vatType).toBe('exclusive')
})

test('a new customer needs a VAT choice; one saved before follows each product', () => {
    const onSave = jest.fn()
    const { unmount } = show(<PartnerForm kind='customer' onSave={onSave} onClose={() => {}} />)
    fireEvent.change(screen.getByLabelText(/^Name/), { target: { value: 'Ngozi' } })
    fireEvent.click(screen.getByText('Save customer'))
    expect(onSave).not.toHaveBeenCalled()
    fireEvent.change(screen.getByLabelText(/^VAT/), { target: { value: 'product' } })
    fireEvent.click(screen.getByText('Save customer'))
    expect(onSave.mock.calls[0][0]).toMatchObject({ vatType: 'product', withholdsVat: false })
    unmount()
    show(<PartnerForm kind='customer' partner={customer} onSave={onSave} onClose={() => {}} />)
    fireEvent.click(screen.getByText('Save changes'))
    expect(onSave.mock.calls[1][0].vatType).toBe('product')
})

test('VAT a customer kept back is part of the payment', () => {
    const onSave = jest.fn()
    show(<PaymentForm kind='received' partnerId='c1' against='INV-1' partners={[{ ...customer, withholdsVat: true }]} openDocs={[{ id: 'INV-1', partnerId: 'c1', owed: 1075 }]} methods={[{ name: 'bank' }]} onSave={onSave} onClose={() => {}} />)
    fireEvent.change(screen.getByLabelText(/VAT they kept back/), { target: { value: '75' } })
    expect(screen.getByText(/₦1,000 reached you/)).toBeInTheDocument()
    fireEvent.click(screen.getByText(/Record ₦1,075/))
    expect(onSave.mock.calls[0][0]).toMatchObject({ amount: 1075, vatWithheld: 75 })
})

test('a credit note fills the amount from the quantity and stops at what is left', async () => {
    const fetchServer = jest.fn(async (_, body, path) => (path.endsWith('start')
        ? { ok: true, invoice: { invoiceNo: 'INV-1', customerName: 'Ada', postingDate: '2026-02-01', total: 2150 }, credited: 0, left: 2150, lines: [{ at: 0, description: 'Rice', quantity: 2, quantityLeft: 2, lineTotal: 2150, left: 2150, canReturn: 2, location: 'Shop' }] }
        : { ok: true, mess: 'done', record: { _id: 'x' } }))
    const onDone = jest.fn()
    show(<CreditNoteForm invoiceNo='INV-1' onDone={onDone} onClose={() => {}} />, { fetchServer })
    fireEvent.change(await screen.findByLabelText('Quantity credited, Rice'), { target: { value: '1' } })
    expect(screen.getByLabelText('Amount credited, Rice')).toHaveValue(1075)
    fireEvent.change(screen.getByLabelText('Back into stock, Rice'), { target: { value: '2' } })
    expect(screen.getByRole('alert')).toHaveTextContent('No more can go back')
    fireEvent.change(screen.getByLabelText('Back into stock, Rice'), { target: { value: '1' } })
    fireEvent.change(screen.getByLabelText(/Why it is credited/), { target: { value: 'Returned' } })
    fireEvent.click(screen.getByText('Post credit note'))
    await waitFor(() => expect(onDone).toHaveBeenCalled())
    expect(fetchServer.mock.calls[1][1].lines).toEqual([{ at: 0, quantity: 1, back: 1, amount: 1075 }])
    expect(mayCredit({ permissions: ['business-partners'] })).toBe(false)
})

test('the set-up page saves what an admin chose and refuses anyone else', async () => {
    const fetchServer = jest.fn(async (_, body, path) => (path === 'vat/setup'
        ? { ok: true, settings: vatSettingsOf(null), accounts: [{ key: 'output', name: 'VAT Charged to Customers', category: 'Liability' }], choices: { Asset: [], Liability: [] }, size: { turnover: 1, assets: 1, small: true }, today: '2027-01-01' }
        : { ok: true, mess: 'ok', setting: ON }))
    const { unmount } = show(<VatSettings isAdmin />, { fetchServer, settings: [] })
    fireEvent.click(await screen.findByLabelText(/records carry no VAT/))
    fireEvent.change(screen.getByLabelText(/Your tax ID/), { target: { value: 'TIN-1' } })
    fireEvent.click(screen.getByText('Save and turn VAT on'))
    await waitFor(() => expect(fetchServer.mock.calls.some(([, body, path]) => path === 'vat/save' && body.enabled && body.taxId === 'TIN-1' && body.rates[0].rate === 7.5)).toBe(true))
    unmount()
    show(<VatSettings isAdmin={false} />)
    expect(screen.getByText('Admins only')).toBeInTheDocument()
})

const totals = { standard: [{ rate: 7.5, net: 1000, tax: 75 }], zero: 0, exempt: 0, outputTax: 75, inputNet: 200, inputTax: 15, claimed: 15, notClaimed: 0, withheldByCustomers: 0, withheldFromSuppliers: 0, byHand: { output: 0, input: 0, withheld: 0 }, due: 60, withheldDue: 0 }
test('the return files the figures on screen, in order', async () => {
    const report = { ok: true, month: '2026-02', settings: { enabled: true, startsOn: '2026-02-01', taxId: 'TIN-1' }, totals, rows: [], hidden: 0, returnDue: '2026-03-21', withheldDue: '2026-03-14', status: 'open', payments: [], paid: { return: 0, withheld: 0 }, owed: 0, nextToFile: '2026-02', mayFile: true, ended: true, returns: [] }
    const fetchServer = jest.fn(async (_, body, path) => (path === 'vat/report' ? report : { ok: true, mess: 'Filed.' }))
    show(<VatReturn />, { fetchServer })
    fireEvent.click(await screen.findByText('File this month'))
    fireEvent.click(within(screen.getByRole('dialog')).getByText('File this month'))
    await waitFor(() => expect(fetchServer.mock.calls.some(([, body, path]) => path === 'vat/file' && body.due === 60 && body.month === '2026-02')).toBe(true))
    expect(returnLines(totals).find((line) => line.label === 'VAT on purchases claimed back').tax).toBe(-15)
})

test('a receipt prints the VAT the order carries and the tax ID', () => {
    const order = { totalSales: 1575, postingDate: '2026-02-01', items: [{ i_d: 'P1', salesPrice: 1075, quantity: 1 }, { i_d: 'P2', salesPrice: 500, quantity: 1 }] }
    const vat = receiptVat({ order, products, settings: vatSettingsOf(ON) })
    expect(vat).toMatchObject({ net: 1500, tax: 75, taxId: 'TIN-1' })
    const html = receiptHtml({ showTax: false }, { name: 'Shop' }, { items: [], total: 1575, vat })
    expect(html).toContain('VAT 7.5%')
    expect(html).toContain('Tax ID TIN-1')
    expect(receiptVat({ order, products, settings: vatSettingsOf(null) })).toBe(null)
})

const CHART = [{ name: 'Expenses', accounts: [{ 'g/l code': 51010, name: 'Repairs', type: 'Income Statement', vatType: 'inclusive' }, { 'g/l code': 51020, name: 'Rent', type: 'Income Statement', vatType: 'exempt' }] }]

test('a bill line starts with the VAT of its expense account', () => {
    show(<BillForm vendorId='v1' vendors={[{ _id: 'v1', name: 'Bayo', taxId: 'T' }]} accounts={CHART[0].accounts} onSave={() => {}} onClose={() => {}} />, { chartOfAccounts: CHART })
    fireEvent.change(screen.getByLabelText('Expense account, line 1'), { target: { value: '51020' } })
    expect(within(screen.getByLabelText('VAT, line 1')).getByText('Usual: Exempt')).toBeInTheDocument()
})

test('one button suggests the VAT of every account not chosen, and saves it on the accounts', async () => {
    const rows = [
        { key: '51010', name: 'Repairs', code: '51010', group: 'Expenses', vatType: '', vatCode: '', suggested: { vatType: 'inclusive', why: 'Most carry 7.5%.' } },
        { key: '51020', name: 'Rent', code: '51020', group: 'Expenses', vatType: 'exempt', vatCode: '', suggested: { vatType: 'exempt', why: 'Land is exempt.' } },
    ]
    const sent = []
    const fetchServer = async (method, body, path) => {
        sent.push([path, body])
        return path === 'vat/choices/list' ? { ok: true, rows: body.kind === 'accounts' ? rows : [] } : { ok: true, changed: 1, missed: 0, mess: '1 account saved.' }
    }
    show(<VatChoices />, { fetchServer, getChartOfAccounts: jest.fn() })
    expect(await screen.findByText('1 of 2 not chosen')).toBeInTheDocument()
    fireEvent.click(screen.getByLabelText('Set up expense accounts for me'))
    expect(screen.getByLabelText('VAT for Repairs')).toHaveValue('inclusive')
    fireEvent.click(screen.getByText('Save 1 account'))
    await waitFor(() => expect(sent.find(([path]) => path === 'vat/choices/save')[1]).toEqual({ kind: 'accounts', rows: [{ key: '51010', was: '', vatType: 'inclusive', vatCode: '' }] }))
})
