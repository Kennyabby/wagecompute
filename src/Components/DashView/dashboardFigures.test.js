import { approvalsWaiting, changeOf, insightsFor, money, monthsThrough, periodDates, previousPeriod, pricedBelowCost, rangeText, totalOf, withNet } from './dashboardFigures'

// Half past midnight, when the UTC day is still the 12th in Lagos.
const now = new Date(2026, 11, 13, 0, 30)

test('periods follow the local calendar', () => {
    expect(periodDates('today', now)).toEqual({ from: '2026-12-13', to: '2026-12-13' })
    expect(periodDates('yesterday', now)).toEqual({ from: '2026-12-12', to: '2026-12-12' })
    expect(periodDates('week', now)).toEqual({ from: '2026-12-07', to: '2026-12-13' })
    expect(periodDates('month', now)).toEqual({ from: '2026-12-01', to: '2026-12-13' })
    expect(periodDates('lastMonth', now)).toEqual({ from: '2026-11-01', to: '2026-11-30' })
    expect(periodDates('quarter', now)).toEqual({ from: '2026-10-01', to: '2026-12-13' })
    expect(periodDates('year', now)).toEqual({ from: '2026-01-01', to: '2026-12-13' })
    expect(periodDates('Q1', now)).toEqual({ from: '2026-01-01', to: '2026-03-31' })
    expect(periodDates('Q4', now)).toEqual({ from: '2026-10-01', to: '2026-12-31' })
})

test('a period is compared with the matching one before it', () => {
    expect(previousPeriod('2026-12-01', '2026-12-13')).toEqual({ from: '2026-11-01', to: '2026-11-13' })
    expect(previousPeriod('2026-03-01', '2026-03-31')).toEqual({ from: '2026-02-01', to: '2026-02-28' })
    expect(previousPeriod('2026-02-01', '2026-02-28')).toEqual({ from: '2026-01-01', to: '2026-01-31' })
    expect(previousPeriod('2026-10-01', '2026-12-13')).toEqual({ from: '2026-07-01', to: '2026-09-13' })
    expect(previousPeriod('2026-01-01', '2026-12-13')).toEqual({ from: '2025-01-01', to: '2025-12-13' })
    expect(previousPeriod('2026-12-07', '2026-12-13')).toEqual({ from: '2026-11-30', to: '2026-12-06' })
    expect(previousPeriod('2026-12-01', '2026-12-01')).toEqual({ from: '2026-11-30', to: '2026-11-30' })
})

test('change is left out when there was nothing before', () => {
    expect(changeOf(150, 100)).toBe(50)
    expect(changeOf(50, -100)).toBe(150)
    expect(changeOf(10, 0)).toBeNull()
})

test('text for ranges and amounts', () => {
    expect(rangeText('2026-12-13', '2026-12-13')).toBe('13 Dec 2026')
    expect(rangeText('2026-12-01', '2026-12-13')).toBe('1 Dec to 13 Dec 2026')
    expect(rangeText('2025-12-31', '2026-01-02')).toBe('31 Dec 2025 to 2 Jan 2026')
    expect(money(-1234.5)).toBe('-₦1,234.5')
})

test('every product priced below cost is listed, biggest gap first', () => {
    const catalog = Array.from({ length: 9 }, (_, i) => ({ value: i, label: `P${i}`, costPrice: 100 + i, salesPrice: 100 }))
    const found = pricedBelowCost(catalog)
    expect(found).toHaveLength(8)
    expect(found[0].name).toBe('P8')
})

test('approvals are counted for those who can act on them', () => {
    const list = [{ module: 'sales' }, { module: 'sales', approved: true }, { module: 'expense', message: 'no' }, { module: 'inventory', section: 'posttransfer' }]
    expect(approvalsWaiting(list, { status: 'admin', permissions: ['all'] })).toEqual({ sales: 1, inventory: 1 })
    // An admin the owner narrowed counts only what is still ticked.
    expect(approvalsWaiting(list, { status: 'admin', permissions: ['approve_posttransfer'] })).toEqual({ inventory: 1 })
    expect(approvalsWaiting(list, { permissions: ['approve_posttransfer'] })).toEqual({ inventory: 1 })
    expect(approvalsWaiting(list, {})).toEqual({})
})

test('insights read the figures', () => {
    const text = insightsFor({
        kpis: { salesAmount: 1000, cogs: 700, grossProfit: 300, expensesAmount: 500, netProfit: -200, debtTotal: 90, debtRecovered: 40 },
        series: [{ date: '2026-12-10', sales: 100, expenses: 0 }, { date: '2026-12-11', sales: 300 }, { date: '2026-12-12', sales: 900 }],
        monthlySeries: [{ month: 'Mar', sales: 0, expenses: 5, purchases: 0 }, { month: 'Dec', sales: 10, expenses: 5, purchases: 0 }],
    }).map((row) => row.text).join('\n')
    expect(text).toContain('Best day: Saturday')
    expect(text).toContain('more than double')
    expect(text).toContain('made a loss')
    expect(text).toContain('Debts still to be recovered: ₦50')
    expect(text).toContain('Expenses were higher than sales in Mar.')
    expect(text).toContain('Gross margin is 30.0%')
})

test('an empty period says so and claims no profit', () => {
    const text = insightsFor({}).map((row) => row.text).join('\n')
    expect(text).not.toContain('made a profit')
    expect(text).toContain('No sales by location')
})

test('net is what is left after cost of goods sold and expenses, purchases aside', () => {
    const rows = withNet([
        { month: 'Jan', sales: 800, accommodations: 100, rentals: 100, cogs: 500, expenses: 100, purchases: 9000 },
        { month: 'Feb' , sales: 0, cogs: 0, expenses: 50 },
        { month: 'Mar', sales: 1000, cogs: 900, expenses: 200, adjustments: 300 },
    ])
    expect(rows.map((row) => row.net)).toEqual([400, -50, -100])
    expect(rows.map((row) => row.margin)).toEqual([40, null, -10])
    // A month with no revenue has no margin, so March is measured from January.
    expect(rows.map((row) => row.moved)).toEqual([null, null, -50])
    const total = totalOf(rows, ['sales', 'cogs', 'expenses', 'purchases', 'adjustments'])
    expect(total).toMatchObject({ sales: 1800, cogs: 1100, expenses: 350, purchases: 9000, adjustments: 300, revenue: 2000, net: 250, margin: 12.5 })
})

test('no net is claimed where cost of goods sold is not known yet', () => {
    const rows = withNet([{ date: '2026-12-01', sales: 100 }, { date: '2026-12-02', sales: 100, cogs: 40 }])
    expect(rows.map((row) => row.net)).toEqual([null, 60])
    expect(totalOf(rows, ['sales', 'cogs'])).toMatchObject({ sales: 200, cogs: null, net: null, margin: null })
    expect(insightsFor({ series: [{ date: '2026-12-01', sales: 1, expenses: 50 }] }).some((row) => row.text.includes('closed at a loss'))).toBe(false)
})

test('insights tell of losses, margin and large stock adjustments', () => {
    const text = insightsFor({
        series: [{ date: '2026-12-10', sales: 100, cogs: 160 }, { date: '2026-12-11', sales: 300, cogs: 100 }],
        monthlySeries: [{ month: 'Nov', sales: 1000, cogs: 600 }, { month: 'Dec', sales: 1000, cogs: 200, adjustments: -400 }],
    }).map((row) => row.text).join('\n')
    expect(text).toContain('closed at a loss of ₦60')
    expect(text).toContain('Net margin in Dec is 80.0%, up 40.0 points from Nov.')
    expect(text).toContain("Stock adjustments in Dec added ₦400 to that month's net total. Without them it would be ₦400.")
})

test('months stop at the end of the chosen dates', () => {
    const year = Array.from({ length: 12 }, (_, index) => ({ month: index + 1 }))
    expect(monthsThrough(year, '2026-07-01', '2026-07-31')).toHaveLength(7)
    expect(monthsThrough(year, '2026-01-01', '2026-12-31')).toHaveLength(12)
    expect(monthsThrough(year, '2026-11-01', '2027-01-31')).toHaveLength(12)
})

test('a workspace that earns through invoices is judged on all of its revenue', () => {
    const own = {
        kpis: { salesAmount: 0, accommodationsAmount: 0, rentalsAmount: 0, otherRevenueAmount: 900, grossProfit: 900, netProfit: 500, expensesAmount: 400 },
        series: [{ date: '2026-12-10', sales: 0, accommodations: 0, rentals: 0, other: 900 }, { date: '2026-12-11', sales: 0, accommodations: 0, rentals: 0, other: 0, expenses: 400 }],
        monthlySeries: [{ month: 'Nov', sales: 0, other: 0, expenses: 50 }, { month: 'Dec', sales: 0, other: 900, expenses: 400 }],
    }
    const text = insightsFor(own).map((row) => row.text).join('\n')
    expect(text).toContain('Expenses were higher than revenue in Nov.')
    expect(text).toContain('Money was spent but no revenue was recorded in Nov.')
    expect(text).toMatch(/No revenue recorded on .*11 Dec/)
    expect(text).not.toMatch(/sales were recorded|No sales|best sellers|accommodation|rentals/)
})
