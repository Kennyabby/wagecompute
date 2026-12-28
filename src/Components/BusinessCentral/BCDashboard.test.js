import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import BCDashboard from './BCDashboard'
import { BCAccessProvider, makeAccess } from './bcAccess'
import BCFilterBar from './BCFilterBar'

// The printout is checked in bcDashboardPdf.test.js. Here only what the
// dashboard hands to it matters.
// Plain functions where a value is needed: the test setup resets jest.fn
// implementations before each test.
jest.mock('./bcDashboardPdf', () => ({ downloadDashboardPdf: jest.fn() }))
jest.mock('../../utils/exportAddress', () => ({ letterheadFor: async () => ({ name: 'Sample Company Ltd' }) }))

// The chart library measures its container, which the test environment has
// no way to do.
global.ResizeObserver = class { observe() {} unobserve() {} disconnect() {} }

const dashboard = {
    comparedWith: { days: 30 },
    kpis: [
        { key: 'sales', label: 'Sales', value: 450000, format: 'money', link: { report: 'salesAnalysis', params: { from: '2026-09-01', to: '2026-09-30', branches: ['NORTH'] } } },
        { key: 'plain', label: 'No report behind this', value: 1, format: 'number' },
    ],
    charts: [],
    lists: { lowStock: [], idleStock: [] },
}

test('a dashboard tile opens the report behind it with the dashboard filters', async () => {
    const onOpenReport = jest.fn()
    const api = { getDashboard: jest.fn().mockResolvedValue({ dashboard }) }
    render(<BCDashboard api={api} lookups={{ hasBranch: true, locations: [], branches: [] }} live onOpenReport={onOpenReport} />)

    fireEvent.click(await screen.findByRole('button', { name: /Sales/ }))
    expect(onOpenReport).toHaveBeenCalledWith('salesAnalysis', { from: '2026-09-01', to: '2026-09-30', branches: ['NORTH'] })
    // A figure with no report to open is shown as a plain tile.
    expect(screen.queryByRole('button', { name: /No report behind this/ })).toBeNull()
    expect(screen.getByText('No report behind this')).toBeInTheDocument()
})

test('changing the loaded callback does not request the dashboard again', async () => {
    const api = { getDashboard: jest.fn().mockResolvedValue({ dashboard }) }
    const props = { api, lookups: { hasBranch: true, locations: [], branches: [] }, live: true, onOpenReport: () => {} }
    const { rerender } = render(<BCDashboard {...props} onLoaded={() => {}} />)

    expect(await screen.findByText('No report behind this')).toBeInTheDocument()
    rerender(<BCDashboard {...props} onLoaded={() => {}} />)

    await waitFor(() => expect(api.getDashboard).toHaveBeenCalledTimes(1))
})

test('the reports a person opens most are offered at the top and open on the dashboard period', async () => {
    const onOpenReport = jest.fn()
    const api = {
        getDashboard: jest.fn().mockResolvedValue({ dashboard: { ...dashboard, params: { from: '2026-10-01', to: '2026-10-25' } } }),
        getFrequentReports: jest.fn().mockResolvedValue({ reports: [{ key: 'incomeStatement', title: 'Income Statement', count: 12, lastAt: Date.now() }, { key: 'stock', title: 'Stock Report', count: 1, lastAt: Date.now() }] }),
    }
    render(<BCDashboard api={api} lookups={{ hasBranch: false, locations: [] }} live onOpenReport={onOpenReport} />)
    const section = await screen.findByRole('region', { name: 'Your most opened reports' })
    expect(section).toHaveTextContent('Opened 12 times')
    expect(section).toHaveTextContent('Opened 1 time,')
    fireEvent.click(screen.getByRole('button', { name: /Income Statement/ }))
    expect(onOpenReport).toHaveBeenCalledWith('incomeStatement', { from: '2026-10-01', to: '2026-10-25' })
})

test('without the Reports tab the list of most opened reports is not asked for', async () => {
    const api = { getDashboard: jest.fn().mockResolvedValue({ dashboard }), getFrequentReports: jest.fn() }
    render(
        <BCAccessProvider value={makeAccess({ admin: false, tabs: ['dashboard'], actions: [], reports: { all: false, custom: false, domains: [], keys: [] } })}>
            <BCDashboard api={api} lookups={{ hasBranch: false, locations: [] }} live onOpenReport={() => {}} />
        </BCAccessProvider>,
    )
    await screen.findByText('Sales')
    expect(api.getFrequentReports).not.toHaveBeenCalled()
})

test('a filter with nothing to choose from is left off, once the lists have loaded', () => {
    const filters = [
        { key: 'customers', type: 'multi', label: 'Customer', lookup: 'customers' },
        { key: 'salespeople', type: 'multi', label: 'Salesperson', lookup: 'salespeople', optional: true },
    ]
    const values = { customers: [], salespeople: [] }
    const { rerender } = render(<BCFilterBar filters={filters} values={values} onChange={() => {}} lookups={null} onSubmit={() => {}} />)
    // Before the lists arrive nothing is known, so nothing is hidden.
    expect(screen.getByText('Salesperson')).toBeInTheDocument()

    rerender(<BCFilterBar filters={filters} values={values} onChange={() => {}} lookups={{ customers: [{ value: 'C001', label: 'C001 - Alpha Stores' }], salespeople: [] }} onSubmit={() => {}} />)
    expect(screen.queryByText('Salesperson')).toBeNull()
    expect(screen.getByText('Customer')).toBeInTheDocument()

    rerender(<BCFilterBar filters={filters} values={values} onChange={() => {}} lookups={{ customers: [], salespeople: [{ value: 'SP1', label: 'SP1 - Ada Obi' }] }} onSubmit={() => {}} />)
    expect(screen.getByText('Salesperson')).toBeInTheDocument()
})

test('quick periods offer days, weeks, quarters, last year and each earlier year with data', () => {
    const onChange = jest.fn()
    const filters = [{ key: 'dateRange', type: 'dateRange', label: 'Period' }]
    const thisYear = new Date().getFullYear()
    const years = [thisYear, thisYear - 1, thisYear - 2, thisYear - 3].map(String)
    render(<BCFilterBar filters={filters} values={{ from: '', to: '' }} onChange={onChange} lookups={null} onSubmit={() => {}} years={years} />)
    const select = screen.getByLabelText('Quick period')
    const labels = Array.from(select.options).map((option) => option.textContent)
    expect(labels).toEqual(['Quick period', 'Today', 'Yesterday', 'This week', 'Last week', 'Last 7 days', 'This month', 'Last month', 'Last 30 days', 'This quarter', 'Previous quarter', 'First quarter (Jan to Mar)', 'Second quarter (Apr to Jun)', 'Third quarter (Jul to Sep)', 'Last quarter (Oct to Dec)', 'Year to date', 'Last year', `Year ${thisYear - 2}`, `Year ${thisYear - 3}`])
    expect(select.value).toBe('')
    fireEvent.change(select, { target: { value: 'q3' } })
    expect(onChange).toHaveBeenLastCalledWith(expect.objectContaining({ from: `${thisYear}-07-01`, to: `${thisYear}-09-30` }))
    fireEvent.change(select, { target: { value: 'lastYear' } })
    expect(onChange).toHaveBeenLastCalledWith(expect.objectContaining({ from: `${thisYear - 1}-01-01`, to: `${thisYear - 1}-12-31` }))
    fireEvent.change(select, { target: { value: `year:${thisYear - 3}` } })
    expect(onChange).toHaveBeenLastCalledWith(expect.objectContaining({ from: `${thisYear - 3}-01-01`, to: `${thisYear - 3}-12-31` }))
})

test('dates that match a quick period show its name', () => {
    const year = new Date().getFullYear() - 1
    const filters = [{ key: 'dateRange', type: 'dateRange', label: 'Period' }]
    render(<BCFilterBar filters={filters} values={{ from: `${year}-01-01`, to: `${year}-12-31` }} onChange={() => {}} lookups={null} onSubmit={() => {}} />)
    expect(screen.getByLabelText('Quick period').value).toBe('lastYear')
})

test('profit is shown step by step, with the working behind net profit', async () => {
    const onOpenReport = jest.fn()
    const financial = {
        revenue: 450000, cogs: 180000, grossProfit: 270000, expenses: 600, netProfit: 269400, grossMargin: 60, netMargin: 59.87, hasCostOfSales: true,
        change: {},
        link: { report: 'incomeStatement', params: { from: '2026-09-01', to: '2026-09-30' } },
        steps: [
            { kind: 'income', label: 'Revenue', amount: 450000, parts: [] },
            { kind: 'less', label: 'Cost of sales', amount: 180000, parts: [] },
            { kind: 'subtotal', label: 'Gross profit', amount: 270000, parts: [] },
            { kind: 'less', label: 'Costs', amount: 600, parts: [{ no: '6000', label: 'Rent', amount: 400 }, { no: '6100', label: 'Fuel', amount: 200 }] },
            { kind: 'total', label: 'Net profit', amount: 269400, parts: [] },
        ],
    }
    const api = { getDashboard: jest.fn().mockResolvedValue({ dashboard: { ...dashboard, financial, notes: ['2 item entries were posted with no branch and have been given one.'] } }) }
    render(<BCDashboard api={api} lookups={{ hasBranch: false, locations: [] }} live onOpenReport={onOpenReport} />)

    const cogs = await screen.findByRole('button', { name: /Cost of goods sold/ })
    expect(cogs).toHaveTextContent('180,000')
    expect(screen.getByRole('button', { name: /Total expenses/ })).toHaveTextContent('600')
    expect(screen.getByRole('button', { name: /Net profit/ })).toHaveTextContent('Margin 59.87%')
    expect(screen.getByText('2 item entries were posted with no branch and have been given one.')).toBeInTheDocument()

    // The working is one click away and lists what each step is made of.
    expect(screen.queryByText('Less: Cost of sales')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'How net profit was reached' }))
    expect(screen.getByText('Less: Cost of sales')).toBeInTheDocument()
    expect(screen.getByText('Gives: Gross profit')).toBeInTheDocument()
    expect(screen.getByText('Rent')).toBeInTheDocument()
    expect(screen.getByText('(180,000.00)')).toBeInTheDocument()

    fireEvent.click(cogs)
    expect(onOpenReport).toHaveBeenCalledWith('incomeStatement', { from: '2026-09-01', to: '2026-09-30' })
})

test('monthly performance shows a year as a chart and a table, and another year on a click', async () => {
    const monthly = {
        year: '2026',
        years: ['2026', '2025'],
        rows: [
            { month: '2026-09', revenue: 450000, cogs: 180000, grossProfit: 270000, expenses: 600, netProfit: 269400 },
            { month: '2026-10', revenue: 5600, cogs: 3000, grossProfit: 2600, expenses: 0, netProfit: 2600 },
        ],
    }
    const api = {
        getDashboard: jest.fn().mockResolvedValue({ dashboard: { ...dashboard, params: { branches: ['NORTH'] }, monthly } }),
        getMonthly: jest.fn().mockResolvedValue({ monthly: { year: '2025', rows: [{ month: '2025-12', revenue: 1000, cogs: 400, grossProfit: 600, expenses: 100, netProfit: 500 }] } }),
    }
    render(<BCDashboard api={api} lookups={{ hasBranch: true, locations: [], branches: [] }} live onOpenReport={() => {}} />)

    expect(await screen.findByRole('cell', { name: 'September 2026' })).toBeInTheDocument()
    expect(screen.getByRole('cell', { name: 'Total for 2026' })).toBeInTheDocument()
    // Net profit for the year is the sum of its months.
    expect(screen.getByRole('cell', { name: '272,000.00' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: '2026' })).toHaveAttribute('aria-pressed', 'true')

    fireEvent.click(screen.getByRole('button', { name: '2025' }))
    expect(await screen.findByRole('cell', { name: 'December 2025' })).toBeInTheDocument()
    // The other year keeps the dashboard's branch filter.
    expect(api.getMonthly).toHaveBeenCalledWith({ year: '2025', branches: ['NORTH'] })
    expect(screen.queryByRole('cell', { name: 'September 2026' })).toBeNull()
    expect(screen.getByRole('button', { name: '2025' })).toHaveAttribute('aria-pressed', 'true')

    // Back to the dashboard's own year without asking the server again.
    fireEvent.click(screen.getByRole('button', { name: '2026' }))
    expect(await screen.findByRole('cell', { name: 'September 2026' })).toBeInTheDocument()
    expect(api.getMonthly).toHaveBeenCalledTimes(1)
})

test('monthly performance loads separately when the dashboard does not include its rows', async () => {
    const monthly = { year: '2026', years: ['2026'], rows: null }
    const rows = [{ month: '2026-10', revenue: 5600, cogs: 3000, grossProfit: 2600, expenses: 0, netProfit: 2600 }]
    const api = {
        getDashboard: jest.fn().mockResolvedValue({ dashboard: { ...dashboard, params: { branches: [] }, monthly } }),
        getMonthly: jest.fn().mockResolvedValue({ monthly: { year: '2026', rows } }),
    }

    render(<BCDashboard api={api} lookups={{ hasBranch: true, locations: [], branches: [] }} live onOpenReport={() => {}} />)

    expect(await screen.findByRole('cell', { name: 'October 2026' })).toBeInTheDocument()
    expect(api.getMonthly).toHaveBeenCalledWith({ year: '2026', branches: [] })
})

test('inventory adjustments get their own tile, which opens their breakdown, and a negative cost is explained', async () => {
    const onOpenReport = jest.fn()
    const financial = {
        revenue: 1000, cogs: 400, adjustments: -50, otherCosts: 0, grossProfit: 650, expenses: 80, netProfit: 570, grossMargin: 65, netMargin: 57,
        hasCostOfSales: true, hasAdjustments: true, hasOtherCosts: false, change: {},
        link: { report: 'incomeStatement', params: { from: '2026-10-01', to: '2026-10-10' } },
        adjustmentsLink: { report: 'ledgerAdjustments', params: { from: '2026-10-01', to: '2026-10-10', branches: ['TRANSAMADI'] } },
        steps: [
            { kind: 'income', label: 'Revenue', amount: 1000, signed: 1000, parts: [] },
            { kind: 'less', label: 'Cost of goods sold', amount: 400, signed: 400, parts: [] },
            { kind: 'less', label: 'Inventory adjustments', amount: -50, signed: -50, parts: [] },
            { kind: 'subtotal', label: 'Gross profit', amount: 650, signed: 650, parts: [] },
            { kind: 'less', label: 'Expense', amount: 80, signed: 80, parts: [] },
            { kind: 'total', label: 'Net profit', amount: 570, signed: 570, parts: [] },
        ],
    }
    const api = { getDashboard: jest.fn().mockResolvedValue({ dashboard: { ...dashboard, financial } }) }
    render(<BCDashboard api={api} lookups={{ hasBranch: false, locations: [] }} live onOpenReport={onOpenReport} />)

    const tile = await screen.findByRole('button', { name: /Inventory adjustments/ })
    expect(tile).toHaveTextContent('-50')
    expect(tile).toHaveTextContent('A net credit: it adds to profit.')
    // A kind of cost this chart does not have gets no tile.
    expect(screen.queryByRole('button', { name: /Other costs/ })).toBeNull()
    fireEvent.click(tile)
    expect(onOpenReport).toHaveBeenCalledWith('ledgerAdjustments', { from: '2026-10-01', to: '2026-10-10', branches: ['TRANSAMADI'] })

    // In the working, a cost is in brackets and a credit carries a plus.
    fireEvent.click(screen.getByRole('button', { name: 'How net profit was reached' }))
    expect(screen.getByText('(400.00)')).toBeInTheDocument()
    expect(screen.getByText('+50.00')).toBeInTheDocument()
})

test('a kept answer is shown at once and replaced when the fresh one arrives', async () => {
    jest.useFakeTimers()
    const kept = { ...dashboard, kpis: [{ key: 'sales', label: 'Sales kept', value: 1, format: 'money' }] }
    const fresh = { ...dashboard, kpis: [{ key: 'sales', label: 'Sales fresh', value: 2, format: 'money' }] }
    const api = { getDashboard: jest.fn().mockResolvedValueOnce({ dashboard: kept, stale: true, cachedAt: Date.now() - 600000 }).mockResolvedValue({ dashboard: fresh, stale: false }) }
    render(<BCDashboard api={api} lookups={{ hasBranch: false, locations: [] }} live onOpenReport={() => {}} />)

    expect(await screen.findByText('Sales kept')).toBeInTheDocument()
    expect(screen.getByRole('status')).toHaveTextContent(/Showing figures saved at .* Bringing them up to date/)
    await act(async () => { jest.advanceTimersByTime(4100); await Promise.resolve(); await Promise.resolve() })
    expect(await screen.findByText('Sales fresh')).toBeInTheDocument()
    expect(screen.queryByText('Sales kept')).toBeNull()
    expect(screen.queryByRole('status')).toBeNull()
    expect(api.getDashboard).toHaveBeenCalledTimes(2)
    jest.useRealTimers()
})

test('each profit tile opens the accounts it is made of, for the same period', async () => {
    const onOpenReport = jest.fn()
    const period = { from: '2026-09-01', to: '2026-09-30', branches: [] }
    const financial = {
        revenue: 450000, cogs: 180000, grossProfit: 270000, expenses: 600, netProfit: 269400, grossMargin: 60, netMargin: 59.87, hasCostOfSales: true,
        change: {},
        link: { report: 'incomeStatement', params: { from: '2026-09-01', to: '2026-09-30' } },
        links: Object.fromEntries(['revenue', 'cogs', 'grossProfit', 'expenses', 'netProfit'].map((section) => [section, { report: 'accountSection', params: { ...period, section } }])),
        steps: [],
    }
    const api = { getDashboard: jest.fn().mockResolvedValue({ dashboard: { ...dashboard, financial } }) }
    render(<BCDashboard api={api} lookups={{ hasBranch: false, locations: [] }} live onOpenReport={onOpenReport} />)

    fireEvent.click(await screen.findByRole('button', { name: /Total expenses/ }))
    expect(onOpenReport).toHaveBeenLastCalledWith('accountSection', { ...period, section: 'expenses' })
    fireEvent.click(screen.getByRole('button', { name: /Total revenue/ }))
    expect(onOpenReport).toHaveBeenLastCalledWith('accountSection', { ...period, section: 'revenue' })
    fireEvent.click(screen.getByRole('button', { name: /Net profit/ }))
    expect(onOpenReport).toHaveBeenLastCalledWith('accountSection', { ...period, section: 'netProfit' })
    // The full statement is still one click away.
    fireEvent.click(screen.getByRole('button', { name: 'Open income statement' }))
    expect(onOpenReport).toHaveBeenLastCalledWith('incomeStatement', { from: '2026-09-01', to: '2026-09-30' })
})

test('an admin arranges the dashboard: a tile hidden, sections reordered, and saved for everyone', async () => {
    let saved = null
    const api = {
        getDashboard: jest.fn().mockResolvedValue({ dashboard }),
        getDashboardLayout: jest.fn().mockResolvedValue({ layout: { hidden: [], order: [] } }),
        saveDashboardLayout: jest.fn(async (layout) => { saved = layout; return { layout } }),
    }
    render(<BCDashboard api={api} lookups={{ hasBranch: false, locations: [] }} live canManage onOpenReport={() => {}} />)
    const firstTile = dashboard.kpis[0]
    expect(await screen.findByText(firstTile.label)).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: 'Arrange dashboard' }))
    // Untick the first tile, and move the lists to the top of the sections.
    fireEvent.click(screen.getByRole('checkbox', { name: firstTile.label }))
    // Up past every other section to the top.
    const up = () => screen.getByRole('button', { name: 'Move Reorder and idle stock lists up' })
    while (!up().disabled) fireEvent.click(up())
    fireEvent.click(screen.getByRole('button', { name: 'Save the layout' }))
    await waitFor(() => expect(saved).not.toBeNull())
    expect(saved.hidden).toEqual([`tile:${firstTile.key}`])
    expect(saved.order[0]).toBe('section:lists')
    // The tile is gone from the page once saved.
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Save the layout' })).toBeNull())
    expect(screen.queryByText(firstTile.label)).toBeNull()
})

test('someone not allowed to arrange the dashboard does not see the button', async () => {
    const api = { getDashboard: jest.fn().mockResolvedValue({ dashboard }), getDashboardLayout: jest.fn().mockResolvedValue({ layout: { hidden: [], order: [] } }) }
    const viewer = makeAccess({ admin: false, tabs: ['dashboard'], actions: [], reports: { all: true } })
    render(<BCAccessProvider value={viewer}><BCDashboard api={api} lookups={{ hasBranch: false, locations: [] }} live onOpenReport={() => {}} /></BCAccessProvider>)
    await screen.findByText(dashboard.kpis[0].label)
    expect(screen.queryByRole('button', { name: 'Arrange dashboard' })).toBeNull()
})

const sectionLink = (extra = {}) => ({ report: 'accountSection', params: { from: '2026-09-01', to: '2026-09-30', branches: [], section: 'expenses', ...extra } })
const withBreakdowns = {
    ...dashboard,
    params: { from: '2026-09-01', to: '2026-09-30' },
    comparedWith: { from: '2026-08-02', to: '2026-08-31', days: 30 },
    breakdowns: {
        expenses: {
            total: 60000, ofRevenue: 13.33, link: sectionLink(),
            groups: [{ label: 'Staff costs', amount: 40000, share: 66.67, link: sectionLink({ accounts: ['6000', '6010'] }) }, { label: 'Utilities', amount: 20000, share: 33.33, link: sectionLink({ accounts: ['6100'] }) }],
            accounts: [{ no: '6000', name: 'Salaries', group: 'Staff costs', amount: 30000, share: 50, link: sectionLink({ accounts: ['6000'] }) }],
            chart: { key: 'expensesByGroup', title: 'Expenses by group', type: 'horizontalBar', xKey: 'label', format: 'money', series: [{ key: 'amount', label: 'Expenses' }], data: [{ label: 'Staff costs', amount: 40000 }], link: sectionLink() },
        },
        costOfSales: {
            note: 'Worked out from the item ledger.',
            lines: [
                { key: 'opening', label: 'Stock at the start', sign: 'start', amount: 100000, link: { report: 'valuation', params: { asOf: '2026-08-31' } } },
                { key: 'sold', label: 'Cost of the items sold', sign: 'result', amount: 180000, link: { report: 'salesAnalysis', params: { from: '2026-09-01', to: '2026-09-30', groupBy: 'item' } } },
            ],
            ledger: { accounts: [], cogs: 179500, difference: -500, explanation: 'The gap is cost not yet posted to the general ledger.', link: sectionLink({ section: 'cogs' }) },
            items: [],
            chart: { key: 'cogsByItem', type: 'horizontalBar', xKey: 'label', format: 'money', series: [{ key: 'cost', label: 'Cost of items sold' }], data: [] },
        },
    },
    insights: [
        { key: 'staff', tone: 'act', area: 'Expenses', title: 'Staff costs take two thirds of expenses', detail: 'Check the salaries account first.', link: sectionLink({ accounts: ['6000', '6010'] }) },
        { key: 'sales', tone: 'good', area: 'Sales', title: 'Sales rose on the 30 days before', detail: 'Keep the stock of the best sellers up.', link: { report: 'salesAnalysis', params: { from: '2026-09-01', to: '2026-09-30' } } },
    ],
}

test('expenses and cost of goods sold are broken down, and each part opens the report behind it', async () => {
    const onOpenReport = jest.fn()
    const api = { getDashboard: jest.fn().mockResolvedValue({ dashboard: withBreakdowns }) }
    render(<BCDashboard api={api} lookups={{ hasBranch: false, locations: [] }} live onOpenReport={onOpenReport} />)

    expect(await screen.findByText('Where the money goes: expenses')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Staff costs' }))
    expect(onOpenReport).toHaveBeenLastCalledWith('accountSection', sectionLink({ accounts: ['6000', '6010'] }).params)
    fireEvent.click(screen.getByRole('button', { name: 'Salaries (6000)' }))
    expect(onOpenReport).toHaveBeenLastCalledWith('accountSection', sectionLink({ accounts: ['6000'] }).params)

    // How cost of goods sold was reached, line by line, beside the ledger.
    expect(screen.getByText('Cost of goods sold: how it was worked out')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Cost of the items sold' }))
    expect(onOpenReport).toHaveBeenLastCalledWith('salesAnalysis', { from: '2026-09-01', to: '2026-09-30', groupBy: 'item' })
    expect(screen.getByText('Difference from the item ledger')).toBeInTheDocument()
    expect(screen.getByText('The gap is cost not yet posted to the general ledger.')).toBeInTheDocument()
})

test('where to focus comes last, says how pressing each point is, and opens the report behind it', async () => {
    const onOpenReport = jest.fn()
    const api = { getDashboard: jest.fn().mockResolvedValue({ dashboard: withBreakdowns }) }
    const { container } = render(<BCDashboard api={api} lookups={{ hasBranch: false, locations: [] }} live onOpenReport={onOpenReport} />)

    const focus = await screen.findByRole('region', { name: 'Where to focus' })
    const sections = Array.from(container.querySelectorAll('section'))
    expect(sections[sections.length - 1]).toBe(focus)
    expect(focus).toHaveTextContent('Act on this')
    expect(focus).toHaveTextContent('Going well')
    fireEvent.click(screen.getAllByRole('button', { name: 'Open the report behind this' })[0])
    expect(onOpenReport).toHaveBeenLastCalledWith('accountSection', sectionLink({ accounts: ['6000', '6010'] }).params)
})

test('the print button hands the dashboard, its sections and its filters to the printout', async () => {
    const { downloadDashboardPdf } = jest.requireMock('./bcDashboardPdf')
    const api = {
        getDashboard: jest.fn().mockResolvedValue({ dashboard: withBreakdowns }),
        getReports: jest.fn().mockResolvedValue({ reports: [{ key: 'accountSection', title: 'Account Section' }] }),
    }
    render(<BCDashboard api={api} lookups={{ hasBranch: true, locations: [], branches: [] }} live onOpenReport={() => {}} />)

    fireEvent.click(await screen.findByRole('button', { name: 'Print dashboard (PDF)' }))
    await waitFor(() => expect(downloadDashboardPdf).toHaveBeenCalledTimes(1))
    const handed = downloadDashboardPdf.mock.calls[0][0]
    expect(handed.dashboard.insights).toHaveLength(2)
    expect(handed.sections).toEqual(expect.arrayContaining(['section:expenses', 'section:costOfSales', 'section:tiles']))
    expect(handed.company).toEqual({ name: 'Sample Company Ltd' })
    expect(handed.reportTitles).toEqual({ accountSection: 'Account Section' })
    expect(handed.filters).toEqual(expect.objectContaining({ locations: [], branches: [], source: 'Read live from Business Central' }))
})

test('Ask Epsilon shows only while Epsilon is there, and opens it with the period and branch typed in', async () => {
    const api = { getDashboard: jest.fn().mockResolvedValue({ dashboard: { ...dashboard, params: { from: '2026-10-01', to: '2026-10-25', branches: ['NORTH'] } } }) }
    const { unmount } = render(<BCDashboard api={api} lookups={{ hasBranch: true, locations: [], branches: [] }} live onOpenReport={() => {}} />)
    expect(await screen.findByText('No report behind this')).toBeInTheDocument()
    // No AI seat, no Epsilon mounted: no button that would do nothing.
    expect(screen.queryByRole('button', { name: 'Ask Epsilon about these figures' })).toBeNull()
    unmount()

    window.__wcEpsilonMounted = true
    const asked = []
    const listen = (event) => asked.push(event.detail.question)
    window.addEventListener('wc:epsilon-ask', listen)
    try {
        render(<BCDashboard api={api} lookups={{ hasBranch: true, locations: [], branches: [] }} live onOpenReport={() => {}} />)
        fireEvent.click(await screen.findByRole('button', { name: 'Ask Epsilon about these figures' }))
        fireEvent.click(screen.getByRole('button', { name: 'Ask Epsilon for a financial analysis' }))
        expect(asked[0]).toBe('Explain my Business Central dashboard for 2026-10-01 to 2026-10-25, branch NORTH: what stands out, and what should I act on first?')
        expect(asked[1]).toMatch(/^Give me a financial analysis of the business for 2026-10-01 to 2026-10-25, branch NORTH/)
    } finally {
        window.removeEventListener('wc:epsilon-ask', listen)
        window.__wcEpsilonMounted = false
    }
})
