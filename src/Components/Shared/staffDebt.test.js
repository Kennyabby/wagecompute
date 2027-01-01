import { fireEvent, render, screen } from '@testing-library/react'
import ContextProvider from '../../Resources/ContextProvider'
import { buildDebtRows, buildPaymentReceipts } from '../../Resources/paymentReceipts'
import { totalsOf } from '../../Resources/reconciliationData'
import { movedOf, saleColumns, saleFigures } from '../Sales/salesFields'
import { deductionsOf } from '../Payroll/payrollFields'
import { insightsFor } from '../DashView/dashboardFigures'
import { BlindReview } from '../PointOfSales/SessionCount'
import { settingsNote } from './industryWords'
import { ShortageAccounts, settledLines, staffDebtOn, useStaffDebt } from './staffDebt'

const OFF = [{ name: 'staffDebt', enabled: false, chosenBy: 'manager' }]
const shop = (industry) => ({ industryGuide: { industry, layout: { nav: [] } } })

const Shown = () => <p>{JSON.stringify(useStaffDebt())}</p>
const read = (value) => {
    const { container, unmount } = render(<ContextProvider.Provider value={value}><Shown /></ContextProvider.Provider>)
    const found = JSON.parse(container.textContent)
    unmount()
    return found
}

test('on until an admin switches it off', () => {
    expect([undefined, [], [{ name: 'staffDebt', enabled: true }], [{ name: 'other', enabled: false }]].map(staffDebtOn)).toEqual([true, true, true, true])
    expect(staffDebtOn(OFF)).toBe(false)
})

test('shown where something can be short: not in an industry without a till, stays or deliveries', () => {
    const at = (industry, enabledModules, settings = []) => read({ settings, centralCompany: industry ? shop(industry) : {}, enabledModules, companyRecord: { status: 'user', permissions: [] } })
    expect(at('retail', ['pos', 'sales']).shown).toBe(true)
    expect(at('professional-services', ['projects', 'sales', 'expenses']).shown).toBe(false)
    // Without an industry the pages stay as they were.
    expect(at('', ['sales']).shown).toBe(true)
    expect(at('retail', ['pos'], OFF)).toEqual({ on: false, shown: false, chosenBy: 'manager', mayChoose: false, unpaidLabel: 'Left unpaid' })
    expect(read({ settings: OFF, companyRecord: { permissions: ['manage_session_manager'] } }).mayChoose).toBe(true)
})

test('the last account takes what the others leave, as the server shares it', () => {
    expect(settledLines([{ accountCode: 1, amount: 300 }, { accountCode: 2, amount: 9999 }], 1000)).toEqual([{ accountCode: 1, amount: 300 }, { accountCode: 2, amount: 700 }])
    expect(settledLines([{ accountCode: 1, amount: 5000 }, { accountCode: 2 }], 1000)).toEqual([{ accountCode: 1, amount: 1000 }])
    expect(settledLines([{ accountCode: '' }], 1000)).toEqual([])
})

test('picking: one account, split over two, or left for later', () => {
    const accounts = [{ code: 55030, name: 'Shortages' }, { code: 55040, name: 'Discounts' }]
    const change = jest.fn()
    const { rerender } = render(<ShortageAccounts total={500} lines={[{ accountCode: 55030, amount: 500 }]} onChange={change} accounts={accounts} leave='Leave it for the Session Manager' />)
    fireEvent.change(screen.getByLabelText('Put the shortage to'), { target: { value: '' } })
    expect(change).toHaveBeenLastCalledWith([])
    fireEvent.click(screen.getByText('Split with another account'))
    const split = change.mock.calls[change.mock.calls.length - 1][0]
    expect(split.map((line) => line.accountCode)).toEqual([55030, 55040])
    rerender(<ShortageAccounts total={500} lines={[{ accountCode: 55030, amount: 200 }, { accountCode: 55040, amount: 0 }]} onChange={change} accounts={accounts} />)
    expect(screen.getByDisplayValue('₦300.00')).toBeTruthy()
    rerender(<ShortageAccounts total={500} lines={[]} onChange={change} accounts={[]} />)
    expect(screen.getByText('No shortage account to pick')).toBeTruthy()
})

test('the cashier is told what is short, and no debt', () => {
    render(<BlindReview debt={2500} toAccounts onBack={() => {}} onEnd={() => {}} choice={<p>choose</p>} />)
    expect(screen.getByText('Short in total if this session is ended now')).toBeTruthy()
    expect(screen.getByText('choose')).toBeTruthy()
    expect(screen.queryByText(/debt/i)).toBeNull()
})

test('a day posted with staff debt off still adds up, with no debt columns', () => {
    const sale = {
        totalCashSales: 10000, totalBankSales: 5000, totalDebt: 0, totalShortage: 0,
        record: [
            { isSession: true, cashSales: 10000, bankSales: 0, debt: 0, movedDebt: 50, shortfall: 700, unAccountedSales: 0 },
            { cashSales: 0, bankSales: 2000, debt: 0, movedDebt: 1000, shortfall: 1000 },
            { isAccommodation: true, cashSales: 0, bankSales: 3000, debt: 0, movedDebt: 4000, guestOwes: 4000 },
        ],
    }
    expect(movedOf(sale.record)).toBe(5000)
    const figures = saleFigures(sale)
    expect([figures.total, figures.short, figures.guestOwes, figures.debts]).toEqual([20000, 1700, 4000, 0])
    expect(saleColumns(false).map((column) => column.key)).toEqual(expect.arrayContaining(['short']))
    expect(saleColumns(false).some(({ key }) => ['debts', 'recovered', 'shortage'].includes(key))).toBe(false)
    // On, and nothing was ever put to an account: the list as it always was.
    expect(saleColumns(true, [{ short: 0 }]).some(({ key }) => key === 'short')).toBe(false)
})

test('the reconciliation lists what was short with its account, and no staff debts', () => {
    const start = new Date('2026-10-25T20:00:00').getTime()
    const sessions = [
        { start, end: start + 1, active: false, wrh: 'bar', employee_id: 'ada', debtDue: 0, shortfall: 800, shortfallLines: [{ accountCode: 55030, amount: 800 }] },
        { start: start + 5, end: start + 9, active: false, wrh: 'bar', employee_id: 'bo', debtDue: 400 },
    ]
    const off = buildDebtRows({ sessions, staffDebt: false, wording: () => 'Shortages' })
    expect(off.map((row) => [row.kind, row.paymentAmount, row.paymentFor])).toEqual([['shortfall', 800, 'Closed short, put to Shortages']])
    expect(totalsOf(off)).toMatchObject({ debts: 0, remaining: 0, shortfall: 800 })
    expect(buildDebtRows({ sessions }).map((row) => row.kind)).toEqual(['shortfall', 'debt'])
})

test('pay slips drop the staff debt lines, unless the slip already took them', () => {
    const names = (line, on) => deductionsOf(line, on).map(([name]) => name)
    expect(names({ prevDebt: 0, debtDue: 0, shortages: 0 }, true)).toEqual(['Previous debt', 'Debt due', 'Shortages', 'Penalties'])
    expect(names({ prevDebt: 50, debtDue: 0, shortages: 0 }, false)).toEqual(['Carried from last month', 'Penalties'])
    expect(names({ debtDue: 300 }, false)).toEqual(['Carried from last month', 'Debt due', 'Penalties'])
})

test('the dashboard insights and the payroll hint do not speak of it', () => {
    const say = (staffDebt) => insightsFor({ kpis: { debtTotal: 500, debtRecovered: 0 }, staffDebt }).map((row) => row.text).join(' ')
    expect(say(true)).toMatch(/Debts still to be recovered/)
    expect(say(false)).not.toMatch(/debt/i)
    expect(settingsNote(shop('retail'), 'payroll')).toMatch(/Till shortage/)
    expect(settingsNote(shop('retail'), 'payroll', '', false)).toBe('Columns often added: Sales bonus and Overtime.')
})

test('the note of a short session shows with its debt, its shortage and its payments', () => {
    const closed = { start: 1, i_d: 1, end: 2, active: false, wrh: 'bar', shortfallNote: 'Counted twice' }
    const rows = (session) => buildDebtRows({ sessions: [session] })
    expect(rows({ ...closed, debtDue: 5 })[0].sessionNote).toBe('Counted twice')
    expect(rows({ ...closed, shortfall: 5 })[0].sessionNote).toBe('Counted twice')
    expect(rows({ ...closed, debtDue: 5 })[0].paymentFor).not.toMatch(/Counted/)
    expect(rows({ ...closed, debtDue: 5, shortfallNote: undefined, shortfallNoteMissing: true })[0].sessionNote).toBe('No note was given')
    const order = { orderNumber: 'A', sessionId: 1, salesPosts: { cash: 'bar' }, cash: 5, businessDate: '2027-01-01' }
    expect(buildPaymentReceipts({ orders: [order], sessions: [closed] })[0].sessionNote).toBe('Counted twice')
})
