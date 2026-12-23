import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import PayrollPanel from './PayrollPanel'

// jsdom has no Web Crypto; the panel makes its settle key with it.
if (!window.crypto?.getRandomValues) Object.defineProperty(window, 'crypto', { value: require('crypto').webcrypto })

// CRA resets jest.fn implementations before each test, so plain functions
// record the calls instead.
const spy = (fn) => { const recorded = (...args) => { recorded.calls.push(args); return fn(...args) }; recorded.calls = []; return recorded }

const line = (over = {}) => ({
    key: '1|1', no: 1, documentNo: 'ATT-1', month: 'DECEMBER', year: '2026', period: '2026-12', id: '1', listed: true, name: 'Ada Obi',
    department: 'Store', position: 'Storekeeper', days: 30, hours: 0, expected: 30, absent: 0, daysChecked: true, salary: 60000, monthDays: 31,
    posted: 0, fromSalary: 60000, fromSalaryDays: 30, pay: 60000, needsPay: false, noSalary: false, notPaid: false, saved: false,
    adjustment: 0, bonus: 0, prevDebt: 0, debtDue: 0, shortages: 0, penalties: 0, now: { prevDebt: 0, debtDue: 0, shortages: 0 }, stock: 0,
    gross: 60000, additions: 0, deductions: 0, net: 60000, version: 'v1',
    ...over,
})
const show = (given, onSave) => render(
    <PayrollPanel
        ask={async () => ({ lines: [] })} line={given} side='slip' onSide={() => {}} locked='' maySetPay photoOf={() => null}
        openPerson={() => undefined} candidates={[]} onWorkOut={() => {}} onFix={async () => ''} onSave={onSave}
        onView={() => {}} onNext={() => {}} onOpenMonth={() => {}} onClose={() => {}}
    />,
)

test('reconciliation charges due are added to Penalties and sent with the save', async () => {
    const onSave = spy(async (body) => ({ line: line({ penalties: 500, saved: true, version: 'v2', bcCharges: { due: 500, taken: 500, owing: 1250, after: 750, items: [] } }) }))
    show(line({ bcCharges: { due: 500, taken: 0, owing: 1250, after: 1250, items: [{ caseId: 'c1', allocation: 'a1', reportTitle: 'Trial Balance', lineText: '1010', owing: 1250, mode: 'percent', percent: 40 }] } }), onSave)
    expect(screen.getByText(/of reconciliation charges due this month/)).toBeInTheDocument()
    expect(screen.getByText(/Trial Balance: 1010/)).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: /Add .* to Penalties/ }))
    expect(screen.getByLabelText('Penalties')).toHaveValue(500)
    fireEvent.click(screen.getByRole('button', { name: 'Save pay' }))
    await waitFor(() => expect(onSave.calls.length).toBeGreaterThan(0))
    expect(onSave.calls[0][0]).toEqual(expect.objectContaining({ takeCharges: 500, penalties: '500' }))
})

test('a slip of someone with no charges says nothing about them and sends nothing extra', async () => {
    const onSave = spy(async () => ({ line: line({ saved: true, version: 'v2' }) }))
    show(line(), onSave)
    expect(screen.queryByText(/reconciliation charges/)).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Save pay' }))
    await waitFor(() => expect(onSave.calls.length).toBeGreaterThan(0))
    expect(onSave.calls[0][0]).not.toHaveProperty('takeCharges')
})
