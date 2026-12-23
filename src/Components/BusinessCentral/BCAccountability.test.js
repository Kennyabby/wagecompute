import { render, screen, fireEvent, within, waitFor } from '@testing-library/react'
import BCAccountability from './BCAccountability'
import { BCAccessProvider, makeAccess } from './bcAccess'

// CRA resets jest.fn implementations before each test, so plain functions
// record the calls instead.
const spy = (fn) => { const recorded = (...args) => { recorded.calls.push(args); return fn(...args) }; recorded.calls = []; return recorded }

const row = {
    runId: 'r1', findingId: 'F1', caseId: null, status: 'toReview', reportKey: 'stock', reportTitle: 'Stock Report', kindTitle: 'Stock reconciliation',
    ranAt: Date.now(), ranBy: 'store@jazmyne', period: { from: '2026-11-01', to: '2026-11-30' }, line: 'ITEM1 MAIN', lineKey: 'ITEM1|MAIN',
    type: 'unexplained', typeWords: 'Not explained by any transaction', figure: 'Closing qty (counted)', yours: 90, bc: 100, difference: -10, measure: 'qty', shortfall: true, worth: 500, charged: 0,
}
const difference = (kept = null) => ({
    reportKey: 'stock',
    lineText: 'ITEM1 MAIN',
    typeWords: 'Not explained by any transaction',
    sides: { label: 'Closing qty (counted)', yours: 90, bc: 100 },
    shortfall: true,
    worth: 500,
    unitCost: 50,
    line: { key: 'ITEM1|MAIN', figures: [{ key: 'closingQty', label: 'Closing qty (counted)', sheet: 90, erp: 100, difference: -10, measure: 'qty' }] },
    finding: { id: 'F1', type: 'unexplained', effect: -10, measure: 'qty', detail: 'Your count is 10 below Business Central.', candidates: [{ date: '2026-11-03', documentNo: 'SHP-1', type: 'Sale', effect: -5, entryNos: [11] }], resolution: { action: 'check', headline: 'Count again before adjusting.', options: [] } },
    result: { measure: 'qty' },
    comparison: { report: 'Stock Report', kind: 'Stock reconciliation', period: { from: '2026-11-01', to: '2026-11-30' }, filters: [{ label: 'Location', value: 'MAIN' }], source: 'The stored copy of Business Central', tolerance: null, matchDays: 3, lineStatus: 'Difference', file: { name: 'november count.xlsx', read: 'template' }, ranBy: 'store@jazmyne', ranAt: Date.now(), allowAdjustments: true, notes: [] },
    case: kept,
})
const summary = { statuses: {}, employees: [{ employeeId: '1', name: 'Ada Obi', department: 'Store', charges: 1, original: 250, charged: 250, recovered: 100, owing: 150 }], departments: [{ department: 'Store', charges: 1, original: 250, charged: 250, recovered: 100, owing: 150 }], records: [{ user: 'store@jazmyne', name: 'Ada Obi', department: 'Store', runs: 2, agreed: 1, differed: 1, linesAgree: 5, linesDiffer: 1 }], recordDepartments: [] }

const apiWith = (over = {}) => ({
    accDifferences: spy(async () => ({ rows: [row] })),
    accSummary: spy(async () => ({ summary })),
    accDifference: spy(async () => ({ difference: difference() })),
    accEmployees: spy(async () => ({ employees: [{ id: '1', name: 'Ada Obi', department: 'Store', position: 'Storekeeper' }, { id: '2', name: 'Bayo Eze', department: 'Store', position: 'Assistant' }] })),
    accCorrect: spy(async () => ({ case: { id: 'c1', status: 'inCorrection' } })),
    accCharge: spy(async () => ({ case: { id: 'c1', status: 'charged' } })),
    accChange: spy(async () => ({ case: { id: 'c1', status: 'charged' } })),
    ...over,
})
const show = (api, actions) => render(
    <BCAccessProvider value={makeAccess({ admin: false, tabs: ['accountability'], actions, reports: { all: true, custom: true } })}>
        <BCAccountability api={api} notify={() => {}} />
    </BCAccessProvider>,
)

test('a difference opens with what was entered, what Business Central holds and how they were compared, and is logged as in correction', async () => {
    const api = apiWith()
    show(api, ['accountability.correct'])
    await screen.findAllByText('ITEM1 MAIN')
    fireEvent.click(screen.getAllByTitle('See what makes up this difference')[0])
    const panel = await screen.findByRole('dialog')
    await within(panel).findByText('How they were compared')
    expect(within(panel).getByText('Location: MAIN')).toBeInTheDocument()
    expect(within(panel).getByText('3 days')).toBeInTheDocument()
    expect(within(panel).getByText(/november count\.xlsx/)).toBeInTheDocument()
    expect(within(panel).getByText(/at 500\.00|500\.00/)).toBeInTheDocument()
    // Only correcting was given, so there is no way to charge.
    expect(within(panel).queryByText('It cannot be corrected: charge it')).toBeNull()
    fireEvent.change(within(panel).getByLabelText('Who will correct it'), { target: { value: 'Ada Obi' } })
    fireEvent.click(within(panel).getByRole('button', { name: 'Log as in correction' }))
    await waitFor(() => expect(api.accCorrect.calls[0]?.[0]).toEqual(expect.objectContaining({ runId: 'r1', findingId: 'F1', who: 'Ada Obi', what: 'Count again before adjusting.' })))
})

test('a shortfall that cannot be corrected is charged to the people chosen, split equally', async () => {
    const api = apiWith()
    window.confirm = () => true
    show(api, ['accountability.correct', 'accountability.charge'])
    await screen.findAllByText('ITEM1 MAIN')
    fireEvent.click(screen.getAllByTitle('See what makes up this difference')[0])
    const panel = await screen.findByRole('dialog')
    await within(panel).findByText('It cannot be corrected: charge it')
    await within(panel).findByLabelText('Charge Ada Obi')
    fireEvent.change(within(panel).getByLabelText('Why it cannot be corrected'), { target: { value: 'Bottles missing after the count' } })
    fireEvent.click(within(panel).getByLabelText('Charge Ada Obi'))
    fireEvent.click(within(panel).getByLabelText('Charge Bayo Eze'))
    fireEvent.click(within(panel).getByRole('button', { name: 'Charge to these people' }))
    await waitFor(() => expect(api.accCharge.calls.length).toBeGreaterThan(0))
    expect(api.accCharge.calls[0][0]).toEqual(expect.objectContaining({ runId: 'r1', findingId: 'F1', amount: '500', split: 'equal', people: [{ id: '1', amount: undefined }, { id: '2', amount: undefined }], recovery: { mode: 'full', percent: undefined } }))
})

test('a charged difference shows each share with what payroll took, and the charges and records sections add up by person and department', async () => {
    const kept = {
        id: 'c1', runId: 'r1', findingId: 'F1', status: 'charged',
        charge: { amount: 250, reason: 'Missing', recovery: { mode: 'percent', percent: 40 }, fromPeriod: '2026-12', allocations: [{ key: 'a1', employeeId: '1', name: 'Ada Obi', department: 'Store', amount: 250, original: 250, recovered: 100, owing: 150 }] },
        history: [{ at: Date.now(), by: 'owner', action: 'charged', note: 'Missing', details: { words: '250.00 to Ada Obi (250.00)' } }],
    }
    const api = apiWith({ accDifferences: spy(async () => ({ rows: [{ ...row, status: 'charged', caseId: 'c1', charged: 250 }] })), accDifference: spy(async () => ({ difference: difference(kept) })) })
    show(api, [])
    await screen.findAllByText('ITEM1 MAIN')
    fireEvent.click(screen.getAllByTitle('See what makes up this difference')[0])
    const panel = await screen.findByRole('dialog')
    await within(panel).findByText('Ada Obi (1)')
    expect(within(panel).getByText(/40% of each share a month/)).toBeInTheDocument()
    expect(within(panel).queryByText('Change the charge')).toBeNull()
    expect(within(panel).getByText(/250\.00 to Ada Obi/)).toBeInTheDocument()
    fireEvent.click(within(panel).getAllByRole('button', { name: 'Close' }).pop())

    fireEvent.click(screen.getByRole('tab', { name: 'Charges' }))
    expect(await screen.findAllByText('Store')).not.toHaveLength(0)
    fireEvent.click(screen.getByRole('tab', { name: 'Records checked' }))
    expect(await screen.findByText('Lines differing')).toBeInTheDocument()
})
