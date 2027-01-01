import { render, screen, fireEvent, waitFor, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import ContextProvider from '../../Resources/ContextProvider'
import LandedCost from '../LandedCost/LandedCost'
import RecurringBilling from '../RecurringBilling/RecurringBilling'
import DeliveryRuns from '../DeliveryRuns/DeliveryRuns'
import CorrectionsTab from '../Inventory/CorrectionsTab'

// Landed cost, Recurring billing, Delivery runs and Cost corrections, with a
// row in every list.
jest.mock('../Inventory/useWho', () => () => (login) => login)
jest.mock('../../Resources/ClientServerAPIConn/API/fileCrudApi', () => ({ uploadFile: jest.fn() }))
jest.mock('../../utils/statementPdf', () => ({ statementPdf: jest.fn(async () => true) }))

const AT = Date.UTC(2026, 11, 30, 9)
const history = [{ at: AT, by: 'owner', action: 'posted' }]
const goesTo = { sales: 100, making: 0, loss: 0, counts: 0, used: 0, records: 3, stock: 1900 }
const show = (Page, answers, path = '/') => {
    const fetchServer = jest.fn(async (method, body, route) => {
        const answer = answers[route]
        return typeof answer === 'function' ? answer(body) : answer || { ok: false, mess: `not expected: ${route}` }
    })
    const modules = ['landed-cost', 'recurring-billing', 'delivery-runs', 'inventory', 'purchase', 'business-partners', 'pos', 'folios']
    const value = { fetchServer, server: 's', company: 'acme', companyRecord: { permissions: modules }, enabledModules: modules, chartOfAccounts: [], fileSrc: (id) => `/f/${id}`, setAlert: jest.fn(), setAlertState: jest.fn(), setAlertTimeout: jest.fn() }
    render(<MemoryRouter initialEntries={[path]}><ContextProvider.Provider value={value}><Page /></ContextProvider.Provider></MemoryRouter>)
    return fetchServer
}
const sent = (fetchServer, route) => fetchServer.mock.calls.filter((c) => c[2] === route).map((c) => c[1])
const pick = (label, value, box) => fireEvent.change(box ? within(box).getByLabelText(label) : screen.getByLabelText(label), { target: { value } })
beforeEach(() => { window.sessionStorage.clear(); window.history.replaceState(null, '', '/') })

const landed = {
    ok: true, today: '2026-12-31', settings: { quantityPct: 0, pricePct: 2, amount: 0, invoiceBeforePayment: false }, vendors: [{ _id: 'v1', name: 'Clear Agents', vendorNo: 'V2' }],
    bills: [{ _id: 'b1', billNo: 'VB-1', vendorName: 'Clear Agents', left: 2000, what: 'Haulage' }],
    purchases: [{ ref: 11, documentNo: 'PUR-2', vendor: 'Rice Mills', amount: 14000, day: '2026-12-26', location: 'store', invoice: null }],
    costs: [{ _id: 'c1', costNo: 'LC-1', kind: 'landed', status: 'posted', ledger: 'posted', basis: 'value', amount: 2000, billNo: 'VB-1', billId: 'b1', vendorName: 'Clear Agents', vendorNo: 'V2', purchases: [{ ref: 11, documentNo: 'PUR-2' }], postingDate: '2026-12-31', createdAt: AT, createdBy: 'buyer', words: 'Landed cost LC-1', goesTo, runNo: 'CC-1', history, lines: [{ key: 'l1', productId: 'P1', name: 'Rice', location: 'store', purchaseNo: 'PUR-2', quantity: 100, uom: 'bag', value: 14000, share: 2000 }] }],
    invoices: [{ _id: 'i1', matchNo: 'PI-1', vendorInvoiceNo: 'I-1', invoiceDate: '2026-12-30', purchaseRef: 11, purchaseNo: 'PUR-2', vendorName: 'Rice Mills', vendorNo: 'V1', status: 'held', mayDecide: true, mine: false, requestedBy: 'buyer', reason: 'Price went up', goodsReceived: 14000, total: 15000, difference: 1000, problems: [], tolerance: { quantityPct: 0, pricePct: 2, amount: 0 }, approvals: [{ by: 'boss', level: 1, at: AT }], createdAt: AT, history, lines: [{ productId: 'P1', name: 'Rice', ordered: { quantity: 100, unitPrice: 140 }, received: { quantity: 100, unitPrice: 140, value: 14000 }, billed: { quantity: 100, unitPrice: 150, total: 15000 }, difference: 1000, problems: ['Priced above the order'] }] }],
    may: { post: true, invoice: true, setup: true, approve: true },
}

describe('Landed cost', () => {
    it('works out a cost before posting it, and posts it with one key', async () => {
        const f = show(LandedCost, { 'landedCost/overview': landed, 'landedCost/costs/preview': { ok: true, lines: landed.costs[0].lines, goesTo }, 'landedCost/costs/post': { ok: false, mess: 'The period is locked.' } })
        fireEvent.click(await screen.findByRole('button', { name: /Add landed cost/ }))
        const panel = await screen.findByRole('dialog', { name: 'Add landed cost' })
        pick('Bill', 'b1', panel)
        expect(within(panel).getByLabelText('Amount to put on the goods')).toHaveValue(2000)
        fireEvent.click(within(panel).getByRole('checkbox', { name: /PUR-2/ }))
        fireEvent.click(within(panel).getByRole('button', { name: 'Work it out' }))
        expect(await within(panel).findByText('Cost of goods already sold')).toBeInTheDocument()
        fireEvent.click(within(panel).getByRole('button', { name: 'Post landed cost' }))
        expect(await within(panel).findByText('The period is locked.')).toBeInTheDocument()
        fireEvent.click(within(panel).getByRole('button', { name: 'Post landed cost' }))
        await waitFor(() => expect(sent(f, 'landedCost/costs/post')).toHaveLength(2))
        const [one, two] = sent(f, 'landedCost/costs/post')
        expect(one.key).toBe(two.key)
        expect(one).toMatchObject({ billId: 'b1', purchases: [11], basis: 'value' })
    })
    it('opens a cost, and lets an approver decide a held invoice with a reason', async () => {
        const f = show(LandedCost, { 'landedCost/overview': landed, 'landedCost/invoices/decide': { ok: true, mess: 'Declined.' } })
        fireEvent.click(await screen.findByRole('button', { name: 'LC-1' }))
        expect(await screen.findByText('Where it went')).toBeInTheDocument()
        fireEvent.click(screen.getByRole('button', { name: 'Close' }))
        fireEvent.click(screen.getByRole('tab', { name: 'Vendor invoices (1 for you)' }))
        fireEvent.click(await screen.findByRole('button', { name: 'PI-1' }))
        expect(await screen.findByText('Priced above the order')).toBeInTheDocument()
        fireEvent.click(screen.getByRole('button', { name: 'Decline' }))
        const ask = await screen.findByRole('dialog', { name: 'Decline PI-1?' })
        expect(within(ask).getByRole('button', { name: 'Decline it' })).toBeDisabled()
        pick('Why it is declined', 'Wrong price', ask)
        fireEvent.click(within(ask).getByRole('button', { name: 'Decline it' }))
        await waitFor(() => expect(sent(f, 'landedCost/invoices/decide')[0]).toMatchObject({ id: 'i1', approve: false, note: 'Wrong price' }))
    })
    it('shows an approver only the invoices, and a reader no buttons', async () => {
        show(LandedCost, { 'landedCost/overview': { ok: true, approverOnly: true, invoices: landed.invoices, may: { approve: true } } })
        expect(await screen.findByRole('button', { name: 'PI-1' })).toBeInTheDocument()
        expect(screen.queryByRole('button', { name: /Add landed cost/ })).toBeNull()
        expect(screen.queryByRole('tab', { name: 'Landed costs' })).toBeNull()
    })
})

const schedule = { _id: 's1', scheduleNo: 'BSC-1', name: 'Shop rent', cycle: 'monthly', status: 'active', autoRun: false, billAt: 'start', prorate: true, dueDays: null, startDate: '2026-12-01', billFrom: '2026-12-01', endDate: '', terms: [], lines: [{ description: 'Rent', quantity: 1, unitPrice: 1000, taxPct: 0 }], members: [{ customerId: 'k1', name: 'Ada Stores', customerNo: 'C1', from: '', to: '' }], next: { start: '2026-12-01', end: '2026-12-31', billDay: '2026-12-01', name: '' }, due: 1, each: 1000, everBilled: true, updatedAt: 5, history }
const billing = {
    ok: true, today: '2026-12-31', lastMonth: { from: '2026-11-01', to: '2026-11-30' }, automatic: false, settings: { remindersOn: true, reminderDays: [1, 7], statementsOn: false, statementDay: 1, statementScope: 'owing' }, schedules: [schedule],
    runs: [{ _id: 'r1', scheduleId: 's1', periodStart: '2026-11-01', periodEnd: '2026-11-30', term: '', lastRunAt: AT, lastRunBy: 'automatic billing', invoices: [{ customerId: 'k1', name: 'Ada Stores', invoiceNo: 'CSI-1', total: 1000 }] }],
    customers: [{ _id: 'k1', name: 'Ada Stores', customerNo: 'C1', email: 'ada@example.com', status: 'active' }], overdue: [{ invoiceNo: 'CSI-1', customerId: 'k1', customerName: 'Ada Stores', dueDate: '2026-12-01', total: 1000, left: 400, daysLate: 30 }],
    log: [{ _id: 'l1', at: AT, kind: 'reminder', customerId: 'k1', customerName: 'Ada Stores', to: 'ada@example.com', invoiceNo: 'CSI-1', step: 7, amount: 400, by: 'automatic billing', status: 'sent' }], may: { manage: true, run: true, setup: true },
}
const preview = { ok: true, due: 1, periods: [{ start: '2026-12-01', end: '2026-12-31', billDay: '2026-12-01', total: 1000, rows: [{ customerId: 'k1', name: 'Ada Stores', customerNo: 'C1', from: '2026-12-01', to: '2026-12-31', part: 100, total: 1000, invoiceNo: '', refused: '' }] }] }
const statement = { from: '2026-11-01', to: '2026-11-30', opening: 0, charged: 1000, paid: 600, closing: 400, credit: 0, ageing: { notDue: 400, days1to30: 0, days31to60: 0, days61to90: 0, over90: 0 }, customer: { id: 'k1', name: 'Ada Stores' }, fleetTotal: 90, fleet: [{ day: '2026-11-05', plate: 'KJA-1', driver: '', orderNumber: 'ORD-9', folioNo: 'FOL-1', amount: 90 }], rows: [{ date: '2026-11-01', documentNo: 'CSI-1', what: 'Invoice', detail: 'Rent', dueDate: '2026-12-01', charged: 1000, paid: 0, balance: 1000 }] }

describe('Recurring billing', () => {
    it('shows who is billed next and bills after a question', async () => {
        const f = show(RecurringBilling, { 'recurringBilling/overview': billing, 'recurringBilling/schedules/preview': preview, 'recurringBilling/schedules/run': { ok: true, mess: '1 invoice raised.' } })
        fireEvent.click(await screen.findByRole('button', { name: 'BSC-1' }))
        expect(await screen.findByText('Due now')).toBeInTheDocument()
        fireEvent.click(await screen.findByRole('button', { name: 'Bill now' }))
        const ask = await screen.findByRole('dialog', { name: 'Bill Shop rent now?' })
        expect(within(ask).getByText(/1 invoice for ₦1,000.00/)).toBeInTheDocument()
        expect(sent(f, 'recurringBilling/schedules/run')).toHaveLength(0)
        fireEvent.click(within(ask).getByRole('button', { name: 'Bill now' }))
        await waitFor(() => expect(sent(f, 'recurringBilling/schedules/run')[0]).toMatchObject({ id: 's1' }))
    })
    it('changes a schedule with its id and the version it was opened at', async () => {
        const f = show(RecurringBilling, { 'recurringBilling/overview': billing, 'recurringBilling/schedules/preview': preview, 'recurringBilling/schedules/save': { ok: true, id: 's1' } })
        fireEvent.click(await screen.findByRole('button', { name: 'BSC-1' }))
        fireEvent.click(await screen.findByRole('button', { name: 'Change' }))
        const form = await screen.findByRole('dialog', { name: 'Change BSC-1' })
        expect(within(form).getByLabelText('How often')).toBeDisabled()
        pick('Name', 'Shop rent 2027', form)
        fireEvent.click(within(form).getByRole('button', { name: 'Save schedule' }))
        await waitFor(() => expect(sent(f, 'recurringBilling/schedules/save')[0].schedule).toMatchObject({ id: 's1', updatedAt: 5, name: 'Shop rent 2027' }))
    })
    it('shows late invoices, a statement, the emails sent and the settings', async () => {
        show(RecurringBilling, { 'recurringBilling/overview': billing, 'recurringBilling/statements/get': { ok: true, statement } })
        fireEvent.click(await screen.findByRole('tab', { name: 'Late invoices (1)' }))
        expect(await screen.findByRole('button', { name: /Send a reminder/ })).toBeInTheDocument()
        fireEvent.click(screen.getByRole('tab', { name: 'Statements' }))
        pick('Customer', 'k1')
        expect(await screen.findByText('KJA-1')).toBeInTheDocument()
        expect(screen.getByRole('button', { name: 'CSI-1' })).toBeInTheDocument()
        fireEvent.click(screen.getByRole('tab', { name: 'Emails sent' }))
        expect(await screen.findByText('Sent automatically')).toBeInTheDocument()
        fireEvent.click(screen.getByRole('tab', { name: 'Reminders and statements' }))
        expect(await screen.findByLabelText('Days after the due day')).toHaveValue('1, 7')
    })
})

const stop = { id: 't1', key: 'shipment:SHP-1', kind: 'shipment', no: 'SHP-1', status: 'waiting', customerName: 'Ada Stores', address: '1 Broad St', phone: '0800 1', note: '', owed: 800, lines: [{ at: 0, productId: 'P1', name: 'Rice', location: 'store', quantity: 4, back: 0 }] }
const run = { _id: 'd1', runNo: 'DR-1', status: 'out', day: '2026-12-31', vehicle: 'KJA-1', driverId: 'driver', driverName: 'Dan Rider', mine: true, expectedCash: 0, stops: [stop], createdAt: AT, createdBy: 'planner', startedAt: AT, history }
const runs = { ok: true, today: '2026-12-31', runs: [run], methods: ['cash', 'transfer'], reasons: ['Nobody there'], may: { drive: true } }

describe('Delivery runs', () => {
    it('lets the driver record a part delivery', async () => {
        const f = show(DeliveryRuns, { 'deliveryRuns/overview': runs, 'deliveryRuns/stops/record': { ok: false, mess: 'Get a signature or take a photo as proof.' } })
        fireEvent.click(await screen.findByRole('button', { name: 'DR-1' }))
        expect(screen.queryByRole('button', { name: /Plan a run/ })).toBeNull()
        expect(await screen.findByRole('button', { name: '1 still to record' })).toBeDisabled()
        fireEvent.click(screen.getByRole('button', { name: 'Record this stop' }))
        const form = await screen.findByRole('dialog', { name: 'SHP-1, Ada Stores' })
        pick('What happened', 'part', form)
        pick('Rice coming back', '1', form); pick('Why', 'Nobody there', form); pick('Who took the goods', 'Ada', form); pick('Amount', '600', form); pick('Paid by', 'cash', form)
        fireEvent.click(within(form).getByRole('button', { name: 'Save' }))
        expect(await within(form).findByText('Get a signature or take a photo as proof.')).toBeInTheDocument()
        expect(sent(f, 'deliveryRuns/stops/record')[0]).toMatchObject({ id: 'd1', stopId: 't1', result: 'delivered', recipient: 'Ada', back: [{ at: 0, quantity: '1' }], collected: { amount: '600', method: 'cash' } })
    })
    it('will not close with cash missing until the shortage is accepted', async () => {
        const back = { ...run, status: 'back', mine: false, expectedCash: 600, stops: [{ ...stop, status: 'part', recipient: 'Ada', reason: 'Nobody there', proofId: 'p1', collected: { amount: 600, method: 'cash' }, lines: [{ ...stop.lines[0], back: 1 }] }] }
        const f = show(DeliveryRuns, { 'deliveryRuns/overview': { ...runs, runs: [back], may: { close: true, all: true } }, 'deliveryRuns/close': { ok: true, mess: 'Closed.' }, 'deliveryRuns/proof': { ok: true, proof: { recipient: 'Ada', at: AT, by: 'driver', signature: '', photoId: 'file1' } } })
        fireEvent.click(await screen.findByRole('button', { name: 'DR-1' }))
        fireEvent.click(await screen.findByRole('button', { name: 'See the proof' }))
        expect(await screen.findByAltText('The goods as delivered')).toHaveAttribute('src', '/f/file1')
        fireEvent.click(within(screen.getByRole('dialog', { name: 'Proof for SHP-1' })).getAllByRole('button', { name: 'Close' })[0])
        fireEvent.click(screen.getByRole('button', { name: 'Count and close' }))
        const form = await screen.findByRole('dialog', { name: 'Close DR-1' })
        const close = within(form).getByRole('button', { name: 'Close the run' })
        fireEvent.click(within(form).getByRole('checkbox', { name: /I have these goods/ }))
        pick('Cash counted', '500', form)
        expect(close).toBeDisabled()
        fireEvent.click(within(form).getByRole('checkbox', { name: /₦100.00 is missing/ }))
        fireEvent.click(close)
        await waitFor(() => expect(sent(f, 'deliveryRuns/close')[0]).toMatchObject({ id: 'd1', counted: '500', goodsReceived: true, acceptShort: true }))
    })
    it('plans a run from a shipment', async () => {
        const f = show(DeliveryRuns, { 'deliveryRuns/overview': { ...runs, shipments: [{ kind: 'shipment', no: 'SHP-2', customerName: 'Bode', day: '2026-12-31', total: 50, orderNo: 'SO-2' }], employees: [{ id: 'driver', name: 'Dan Rider' }], vehicles: ['KJA-1'], may: { plan: true, all: true } }, 'deliveryRuns/save': { ok: true, id: 'd1' } })
        fireEvent.click(await screen.findByRole('button', { name: /Plan a run/ }))
        const form = await screen.findByRole('dialog', { name: 'Plan a delivery run' })
        pick('Driver', 'driver', form); pick('Vehicle', 'KJA-1', form)
        fireEvent.click(within(form).getByRole('checkbox', { name: /SHP-2/ }))
        fireEvent.click(within(form).getByRole('button', { name: 'Save the run' }))
        await waitFor(() => expect(sent(f, 'deliveryRuns/save')[0]).toMatchObject({ driverId: 'driver', vehicle: 'KJA-1', stops: [{ kind: 'shipment', no: 'SHP-2' }] }))
    })
})

describe('Cost corrections in Inventory', () => {
    it('lists each correction and its entries, and only an admin can run a stopped one again', async () => {
        const row = { id: 'x1', runNo: 'CC-1', status: 'failed', error: 'The period is locked.', words: 'Purchase PUR-2 entered late', reference: 'PUR-2', by: 'owner', at: AT, fromDay: '2026-12-26', firstDay: '2026-12-28', lastDay: '2026-12-28', moved: 1, totals: { sales: 200, making: 0, used: 0, loss: 0, counts: 0, records: 1 } }
        const line = { _id: 'n1', postingDate: '2026-12-28', correctsDay: '2026-11-28', productId: 'P1', name: 'Rice', location: 'store', correctionKind: 'sales', corrects: 1, totalCost: -200 }
        const ask = jest.fn(async (path, body) => (path === 'inventory/retryCostCorrection' ? { ok: true, mess: 'CC-1 is finished.' } : { ok: true, runs: [row], lines: body?.id ? [line] : [], mayRetry: true }))
        show(() => <CorrectionsTab ask={ask} linkTo={() => jest.fn()} />, {})
        fireEvent.click(await screen.findByRole('button', { name: 'CC-1' }))
        const panel = await screen.findByRole('dialog', { name: 'CC-1' })
        expect(await within(panel).findByText('Rice (P1)')).toBeInTheDocument()
        fireEvent.click(within(panel).getByRole('button', { name: 'Run it again' }))
        await waitFor(() => expect(ask).toHaveBeenCalledWith('inventory/retryCostCorrection', { id: 'x1' }))
    })
})

describe('Older records in Cost corrections', () => {
    const t = (sales, records) => ({ sales, used: 0, making: 0, loss: 0, counts: 0, moves: 0, records })
    const rows = [
        { key: '1', document: 'PUR-1', vendor: 'Ade', names: ['Rice'], products: 1, fromDay: '2026-03-01', at: AT, cost: 5000, all: t(300, 3) },
        { key: '2', document: 'PUR-2', vendor: 'Bola', names: ['Oil'], products: 1, fromDay: '2026-04-01', at: AT, cost: 900, all: t(50, 1) },
    ]
    const answers = (admin, plan) => jest.fn(async (path) => {
        if (path === 'inventory/olderCosts') return { ok: true, plan }
        if (path === 'inventory/postOlderCosts') return { ok: true, mess: 'CC-000002 is being posted.' }
        return { ok: true, runs: [], lines: [], mayRetry: admin }
    })
    it('leaves out what was corrected before, and posts the rest after the admin agrees', async () => {
        const ask = answers(true, { status: 'ready', token: 'k', rows: rows.slice(0, 1), corrected: [{ key: '2', document: 'PUR-2', vendor: 'Bola', fromDay: '2026-04-01', whole: 50, journal: { no: 'GL-9', day: '2026-05-01', amount: 50 } }], unmatched: [{ no: 'GL-10', day: '2026-05-02', amount: 75, words: 'Stock fix' }], unchanged: 0, readyAt: AT })
        show(() => <CorrectionsTab ask={ask} linkTo={() => jest.fn()} />, {})
        const go = await screen.findByRole('button', { name: 'Post these corrections' })
        expect(screen.queryByRole('checkbox')).toBeNull()
        expect(screen.getByRole('button', { name: 'GL-9' })).toBeInTheDocument()
        expect(screen.getByRole('button', { name: 'GL-10' })).toBeInTheDocument()
        expect(screen.getAllByText('₦300')).toHaveLength(3)
        fireEvent.click(go)
        expect(ask).not.toHaveBeenCalledWith('inventory/postOlderCosts', expect.anything())
        fireEvent.click(within(await screen.findByRole('dialog', { name: 'Post these corrections?' })).getByRole('button', { name: 'Post them' }))
        await waitFor(() => expect(ask).toHaveBeenCalledWith('inventory/postOlderCosts', { token: 'k' }))
    })
    it('is not shown to anyone but an admin, or where there is nothing that old', async () => {
        const staff = answers(false, { status: 'none', any: true, rows: [] })
        const first = show(() => <CorrectionsTab ask={staff} linkTo={() => jest.fn()} />, {})
        await screen.findByText('No corrections yet')
        expect(staff).not.toHaveBeenCalledWith('inventory/olderCosts')
        first.unmount?.()
        const fresh = answers(true, { status: 'none', any: false, rows: [] })
        show(() => <CorrectionsTab ask={fresh} linkTo={() => jest.fn()} />, {})
        await waitFor(() => expect(fresh).toHaveBeenCalledWith('inventory/olderCosts'))
        expect(screen.queryByText(/Purchases entered late before/)).toBeNull()
    })
})
