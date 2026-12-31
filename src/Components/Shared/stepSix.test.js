import { render, screen, fireEvent, waitFor, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import ContextProvider from '../../Resources/ContextProvider'
import CostLines from '../CostLines/CostLines'
import Budgets from '../Budgets/Budgets'
import AssetCare from '../AssetCare/AssetCare'
import { CostLinePicker, useCostLines } from './costLines'

// Cost lines, Budgets, and Asset custody and maintenance, with a row in every list.
jest.mock('../Inventory/useWho', () => () => (login) => login)
jest.mock('../../Resources/ClientServerAPIConn/API/fileCrudApi', () => ({ uploadFile: jest.fn() }))

const AT = Date.UTC(2026, 11, 30, 9)
const all = ['cost-lines', 'budgets', 'asset-care', 'assets', 'employees', 'inventory', 'business-partners', 'journals', 'reports', 'expenses', 'purchase']
const show = (Page, answers, { path = '/', modules = all } = {}) => {
    const fetchServer = jest.fn(async (method, body, route) => {
        const answer = answers[route]
        return typeof answer === 'function' ? answer(body) : answer || { ok: false, mess: `not expected: ${route}` }
    })
    const value = { fetchServer, server: 's', company: 'acme', companyRecord: { permissions: modules }, enabledModules: modules, chartOfAccounts: [], fileSrc: (id) => `/f/${id}`, setAlert: jest.fn(), setAlertState: jest.fn(), setAlertTimeout: jest.fn() }
    render(<MemoryRouter initialEntries={[path]}><ContextProvider.Provider value={value}><Page /></ContextProvider.Provider></MemoryRouter>)
    return fetchServer
}
const sent = (f, route) => f.mock.calls.filter((c) => c[2] === route).map((c) => c[1])
const pick = (label, value, box) => fireEvent.change(within(box).getByLabelText(label), { target: { value } })
const press = (name, box = document.body) => fireEvent.click(within(box).getByRole('button', { name }))
beforeEach(() => { window.sessionStorage.clear(); window.history.replaceState(null, '', '/') })

const pickAnswer = { ok: true, types: [{ _id: 't1', name: 'Project', requiredOn: 'none', accounts: [] }], lines: [{ _id: 'l1', typeId: 't1', name: 'Lekki site', code: 'LK', status: 'active' }, { _id: 'l2', typeId: 't1', name: 'Old site', code: '', status: 'closed' }] }

describe('Cost line picker', () => {
    const Form = () => <CostLinePicker costs={useCostLines()} value={[]} onChange={() => {}} />
    it('offers open values only', async () => {
        show(Form, { 'costLines/pick': pickAnswer })
        const box = await screen.findByLabelText('Project')
        expect(within(box).getAllByRole('option').map((o) => o.textContent)).toEqual(['None', 'Lekki site (LK)'])
    })
    it('asks for nothing without the module', () => {
        const f = show(Form, {}, { modules: ['expenses'] })
        expect(f).not.toHaveBeenCalled()
        expect(screen.queryByRole('combobox')).toBeNull()
    })
})

const care = {
    ok: true, today: '2026-12-31', conditions: ['New', 'Good', 'Damaged'],
    assets: [
        { _id: 'a1', assetNo: 'FA-1', name: 'Hilux', status: 'active', groupName: 'Vehicles', serialNo: 'S1', location: 'Yard', costLines: [], inUse: true, meters: { km: { value: 12000, total: 12000, day: '2026-12-30' }, hours: null }, spent: 25000 },
        { _id: 'a2', assetNo: 'FA-2', name: 'Drill', status: 'active', groupName: 'Tools', location: 'Yard', costLines: [], inUse: true, meters: { km: null, hours: null }, spent: 0 },
    ],
    custody: [{ _id: 'c1', assetId: 'a1', assetNo: 'FA-1', assetName: 'Hilux', live: true, holder: { kind: 'person', id: '101', name: 'Ada Obi' }, day: '2026-12-01', condition: 'Good', note: '', receivedBy: 'Ada Obi', createdAt: AT, createdBy: 'boss' }, { _id: 'c2', assetId: 'a2', assetNo: 'FA-2', assetName: 'Drill', live: false, holder: { kind: 'place', id: '', name: 'Lekki site' }, day: '2026-11-01', condition: 'New', note: '', receivedBy: 'Sam', createdAt: AT, createdBy: 'boss', returned: { day: '2026-11-20', condition: 'Good', to: 'Yard', at: AT, by: 'boss' } }],
    readings: [{ _id: 'r1', assetId: 'a1', assetNo: 'FA-1', assetName: 'Hilux', meter: 'km', value: 12000, total: 12000, day: '2026-12-30', createdAt: AT, createdBy: 'boss' }],
    plans: [{ _id: 'p1', assetId: 'a1', assetNo: 'FA-1', assetName: 'Hilux', name: 'Oil change', notes: '', months: 3, days: 0, meter: 'km', everyMeter: 5000, lastDay: '2026-09-01', lastTotal: 6000, warnDays: 7, warnMeter: 500, status: 'active', due: { day: '2026-12-01', at: 11000, left: -1000, status: 'overdue' }, history: [] }],
    jobs: [{ _id: 'j1', jobNo: 'WO-1', assetId: 'a1', assetNo: 'FA-1', assetName: 'Hilux', planId: 'p1', planName: 'Oil change', title: 'Oil change', kind: 'service', dueDay: '2026-12-20', assignedTo: '101', assignedName: 'Ada Obi', notes: '', parts: [{ productId: 'P1', quantity: 5, location: 'store', name: 'Engine oil', unit: 'litre' }], labour: [{ employeeId: '101', name: 'Ada Obi', hours: 2, rate: 1000 }], costLines: ['l1'], live: true, status: 'started', startedAt: AT, startedBy: 'boss', bills: [{ billId: 'b1', billNo: 'VB-1', vendorName: 'Garage', amount: 20000, at: AT, by: 'boss' }], createdAt: AT, createdBy: 'boss', history: [], cost: { parts: 0, labour: 2000, bills: 20000, total: 22000 } }],
    employees: [{ id: '101', name: 'Ada Obi' }], places: ['Yard'], stockPlaces: ['store'], products: [{ id: 'P1', name: 'Engine oil', unit: 'litre', cost: 900 }], vendors: [{ id: 'v1', name: 'Garage', no: 'V1' }], bills: [], may: { assign: true, maintain: true, bill: true },
}
const careAnswers = { 'assetCare/overview': care, 'costLines/pick': pickAnswer }

describe('Asset custody and maintenance', () => {
    it('shows who has an asset, and hands it over with one key however often it is saved', async () => {
        const f = show(AssetCare, { ...careAnswers, 'assetCare/custody/handover': { ok: false, mess: 'A signature or a photo is needed.' } })
        expect(await screen.findByText('Ada Obi')).toBeInTheDocument()
        press(/Hand over an asset/)
        const box = await screen.findByRole('dialog', { name: 'Hand over an asset' })
        pick('Asset', 'a2', box); pick('Person', '101', box); pick('Condition', 'Good', box)
        press('Save the handover', box)
        expect(await within(box).findByText('A signature or a photo is needed.')).toBeInTheDocument()
        press('Save the handover', box)
        await waitFor(() => expect(sent(f, 'assetCare/custody/handover')).toHaveLength(2))
        const [one, two] = sent(f, 'assetCare/custody/handover')
        expect(one.key).toBe(two.key)
        expect(one).toMatchObject({ assetId: 'a2', holder: { kind: 'person', id: '101' }, condition: 'Good' })
    })
    it('opens the asset a link asked for, with its plans, work orders and holders', async () => {
        show(AssetCare, careAnswers, { path: '/asset-care?asset=FA-1' })
        const panel = await screen.findByRole('dialog', { name: /Hilux/ })
        expect(within(panel).getByText('Overdue')).toBeInTheDocument()
        press('WO-1', panel)
        expect(await screen.findByRole('dialog', { name: 'WO-1' })).toBeInTheDocument()
    })
    it('lists overdue plans, and opens a work order from one', async () => {
        const f = show(AssetCare, { ...careAnswers, 'assetCare/overview': { ...care, plans: care.plans.map((p) => ({ ...p, openJob: '' })) }, 'assetCare/jobs/save': { ok: true, id: 'j1', mess: 'Saved.' } })
        fireEvent.click(await screen.findByRole('tab', { name: 'Service plans (1 due)' }))
        press('Open one')
        const box = await screen.findByRole('dialog', { name: 'New work order' })
        press('Save the work order', box)
        await waitFor(() => expect(sent(f, 'assetCare/jobs/save')[0]).toMatchObject({ planId: 'p1', title: 'Oil change', kind: 'service' }))
    })
    it('asks for the meter when finishing a job whose plan follows it', async () => {
        const f = show(AssetCare, { ...careAnswers, 'assetCare/jobs/finish': { ok: true, mess: 'Finished.' } }, { path: '/asset-care?job=WO-1' })
        press('Finish', await screen.findByRole('dialog', { name: 'WO-1' }))
        const box = await screen.findByRole('dialog', { name: 'Finish WO-1' })
        expect(within(box).getByLabelText(/It reads/)).toBeRequired()
        fireEvent.change(within(box).getByLabelText(/It reads/), { target: { value: '12500' } })
        press('Finish it', box)
        await waitFor(() => expect(sent(f, 'assetCare/jobs/finish')[0]).toMatchObject({ id: 'j1', reading: { meter: 'km', value: '12500' } }))
    })
    it('warns about a budget on a new bill, and sends it again once read', async () => {
        const over = [{ budgetId: 'g1', budgetNo: 'BG-1', budgetName: 'Fleet', control: 'warn', lineKey: 'k', lineName: 'Repairs', period: 0, periodName: 'December', amount: 1000, left: 500, adds: 900, over: 400 }]
        const f = show(AssetCare, { ...careAnswers, 'assetCare/jobs/bill': (b) => (b.budgetSeen ? { ok: true, mess: 'Posted.' } : { ok: false, code: 'BUDGET_WARNING', mess: 'Over.', over }) }, { path: '/asset-care?job=WO-1' })
        press('Add a bill', await screen.findByRole('dialog', { name: 'WO-1' }))
        const box = await screen.findByRole('dialog', { name: /Put a bill on WO-1/ })
        pick('Vendor', 'v1', box); pick('Amount', '900', box)
        press('Post the bill', box)
        press('Save anyway', await screen.findByRole('dialog', { name: 'This goes over a budget' }))
        await waitFor(() => expect(sent(f, 'assetCare/jobs/bill')).toHaveLength(2))
        expect(sent(f, 'assetCare/jobs/bill')[0].key).toBe(sent(f, 'assetCare/jobs/bill')[1].key)
    })
    it('takes a wrong reading out only with a reason, and offers nothing to a reader', async () => {
        show(AssetCare, careAnswers)
        fireEvent.click(await screen.findByRole('tab', { name: 'Meter readings' }))
        press('It is wrong')
        expect(screen.getByRole('button', { name: 'Take it out' })).toBeDisabled()
    })
    it('gives someone who may only read no buttons that change anything', async () => {
        show(AssetCare, { ...careAnswers, 'assetCare/overview': { ...care, may: { assign: false, maintain: false, bill: false } } }, { path: '/asset-care?job=WO-1' })
        const panel = await screen.findByRole('dialog', { name: 'WO-1' })
        for (const name of ['Finish', 'Change', 'Add a bill', 'Take it off']) expect(within(panel).queryByRole('button', { name })).toBeNull()
        expect(screen.queryByRole('button', { name: /Hand over an asset/ })).toBeNull()
    })
})

const tagsPage = {
    ok: true, today: '2026-12-31', may: { manage: true, read: true },
    types: [{ _id: 't1', name: 'Project', requiredOn: 'none', accounts: [], status: 'active' }],
    lines: [{ _id: 'l1', typeId: 't1', name: 'Lekki site', code: 'LK', status: 'active', startDay: '', endDay: '', notes: '', history: [], createdAt: AT, createdBy: 'boss' }],
    splits: [{ _id: 's1', employeeId: '101', employeeName: 'Ada Obi', from: '2026-12', parts: [{ costLines: ['l1'], percent: 100 }], createdAt: AT, createdBy: 'boss' }],
    employees: [{ id: '101', name: 'Ada Obi', left: false }], accounts: [{ code: 5000, name: 'Repairs', section: 'Expenses' }],
}
describe('Cost lines', () => {
    it('closes a cost line only with a reason', async () => {
        const f = show(CostLines, { 'costLines/overview': tagsPage, 'costLines/pick': pickAnswer, 'costLines/lines/status': { ok: true, mess: 'Closed.' } }, { path: '/cost-lines?line=l1' })
        press('Close it', await screen.findByRole('dialog', { name: /Lekki site/ }))
        const box = await screen.findByRole('dialog', { name: /Close/ })
        const go = within(box).getAllByRole('button').find((b) => b.type === 'submit')
        expect(go).toBeDisabled()
        pick('Why', 'Handed over', box)
        fireEvent.click(go)
        await waitFor(() => expect(sent(f, 'costLines/lines/status')[0]).toMatchObject({ id: 'l1', close: true, reason: 'Handed over' }))
    })
    it('shows profit by cost line, with what has none', async () => {
        show(CostLines, { 'costLines/overview': tagsPage, 'costLines/pick': pickAnswer, 'costLines/reports/profit': { ok: true, type: 'Project', from: '2026-12-01', to: '2026-12-31', columns: [{ id: 'l1', name: 'Lekki site', code: 'LK' }, { id: '', name: 'Not tagged' }], rows: [{ account: 5000, name: 'Repairs', section: 'Expenses', by: { l1: 700, '': 300 }, total: 1000 }], result: { l1: -700, '': -300 }, total: -1000 } })
        fireEvent.click(await screen.findByRole('tab', { name: 'Reports' }))
        press('Show the report')
        expect(await screen.findByRole('columnheader', { name: 'Not tagged' })).toBeInTheDocument()
    })
    it('lists types and splits', async () => {
        show(CostLines, { 'costLines/overview': tagsPage, 'costLines/pick': pickAnswer })
        fireEvent.click(await screen.findByRole('tab', { name: 'Pay' }))
        expect(screen.getByText(/Ada Obi/)).toBeInTheDocument()
        fireEvent.click(screen.getByRole('tab', { name: 'Types' }))
        expect(screen.getByRole('cell', { name: /Project/ })).toBeInTheDocument()
    })
})

const one = { amount: 1000, extra: 0, actual: 700, committed: 100, left: 200 }
const lineOf = { key: '5000:', account: 5000, accountName: 'Repairs', costLineId: '', costLineName: '', amounts: [1000] }
const live = { version: 1, name: 'Operations', from: '2026-12-01', to: '2026-12-31', every: 'month', control: 'block', periods: [{ name: 'December 2026', from: '2026-12-01', to: '2026-12-31' }], lines: [lineOf], notes: '', approvedBy: 'boss', approvedAt: AT }
const budget = { _id: 'g1', budgetNo: 'BG-1', name: 'Operations', status: 'active', from: live.from, to: live.to, every: 'month', control: 'block', version: 1, nextStatus: 'requested', nextVersion: 2, ...one, over: false, requestedBy: 'amy', requestedAt: AT, approvals: [], decisionNote: '', approvedBy: 'boss', approvedAt: AT, createdAt: AT, createdBy: 'amy', canDecide: true, mine: false }
const ask = { _id: 'q1', requestNo: 'BR-1', budgetId: 'g1', budgetNo: 'BG-1', budgetName: 'Operations', lineKey: '5000:', lineName: 'Repairs', period: 0, periodName: 'December 2026', amount: 50, reason: 'Burst pipe', forWhat: 'An expense', status: 'requested', requestedBy: 'amy', requestedAt: AT, createdAt: AT, approvals: [], history: [], canDecide: true, mine: false }
const budgetsPage = { ok: true, today: '2026-12-31', hasCostLines: false, budgets: [budget], requests: [ask], accounts: [{ code: 5000, name: 'Repairs', section: 'Expenses' }], costLines: [], may: { manage: true, approve: true } }
const opened = { ok: true, today: '2026-12-31', budget: { ...budget, live, next: { ...live, version: 2, status: 'requested', requestedBy: 'amy', requestedAt: AT, approvals: [], lines: [{ ...lineOf, amounts: [1500] }] }, history: [] }, lines: [{ ...lineOf, ...one, income: false, periods: [one] }], periods: live.periods, revisions: [], requests: [ask] }
describe('Budgets', () => {
    it('opens a budget, and an approver approves the version they read', async () => {
        const f = show(Budgets, { 'budgets/overview': budgetsPage, 'budgets/open': opened, 'budgets/decide': { ok: true, mess: 'Approved.' } }, { path: '/budgets?budget=BG-1' })
        const panel = await screen.findByRole('dialog', { name: 'Operations (BG-1)' })
        press('Approve', panel)
        const box = await screen.findByRole('dialog', { name: 'Approve Operations?' })
        press('Approve', box)
        await waitFor(() => expect(sent(f, 'budgets/decide')[0]).toMatchObject({ id: 'g1', approve: true, requestedAt: AT }))
    })
    it('turns down a request to go over', async () => {
        const f = show(Budgets, { 'budgets/overview': budgetsPage, 'budgets/allowances/decide': { ok: true, mess: 'Done.' } }, { path: '/budgets?request=BR-1' })
        press('Turn down', await screen.findByRole('dialog', { name: /BR-1/ }))
        const box = await screen.findByRole('dialog', { name: 'Turn down BR-1?' })
        pick('Why', 'Wait', box)
        fireEvent.click(within(box).getAllByRole('button').find((b) => b.type === 'submit'))
        await waitFor(() => expect(sent(f, 'budgets/allowances/decide')[0]).toMatchObject({ id: 'q1', approve: false, note: 'Wait' }))
    })
    it('writes a budget with an amount for each period', async () => {
        const f = show(Budgets, { 'budgets/overview': budgetsPage, 'budgets/save': { ok: false, mess: 'Choose an account.' } })
        fireEvent.click(await screen.findByRole('button', { name: /New budget/ }))
        const box = await screen.findByRole('dialog', { name: /New budget|budget/i })
        pick('Name', 'Q1', box)
        const save = within(box).getAllByRole('button').find((b) => /^Save/.test(b.textContent))
        fireEvent.click(save)
        expect(await within(box).findByText('Choose an account.')).toBeInTheDocument()
        expect(sent(f, 'budgets/save')[0]).toMatchObject({ name: 'Q1', every: 'month' })
    })
})
