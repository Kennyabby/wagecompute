import { buildDashboardPdf } from './bcDashboardPdf'

// Every piece of text and every filled box is recorded with its page, so the
// test can check what was printed, in what order, and that nothing runs past
// the bottom of an A4 page.
jest.mock('jspdf', () => {
    // jsPDF needs these, and the test browser does not have them.
    const { TextDecoder, TextEncoder } = jest.requireActual('util')
    global.TextEncoder = TextEncoder
    global.TextDecoder = TextDecoder
    const actual = jest.requireActual('jspdf')
    return {
        ...actual,
        jsPDF: function mockDocument(...args) {
            const doc = new actual.jsPDF(...args)
            const drawn = []
            const pageOf = () => doc.getCurrentPageInfo().pageNumber
            const text = doc.text.bind(doc)
            doc.text = (value, x, y, options) => {
                // Where each line ends on the right, from its width in the font in use.
                ;[].concat(value).forEach((line, index) => {
                    const width = doc.getTextWidth(String(line))
                    const align = options?.align || 'left'
                    const right = align === 'right' ? x : align === 'center' ? x + width / 2 : x + width
                    drawn.push({ kind: 'text', page: pageOf(), text: String(line), y: y + index * 4, right })
                })
                return text(value, x, y, options)
            }
            const rect = doc.rect.bind(doc)
            doc.rect = (x, y, w, h, style) => { drawn.push({ kind: 'box', page: pageOf(), top: y, bottom: y + h }); return rect(x, y, w, h, style) }
            doc.drawn = drawn
            return doc
        },
    }
})

const link = (report, params = {}) => ({ report, params: { from: '2026-09-01', to: '2026-09-30', ...params } })
const many = (count, make) => Array.from({ length: count }, (_, index) => make(index))

const dashboard = {
    params: { from: '2026-09-01', to: '2026-09-30' },
    comparedWith: { from: '2026-08-02', to: '2026-08-31', days: 30 },
    notes: ['2 item entries were posted with no branch and have been given one.'],
    kpis: [],
    financial: {
        revenue: 450000, cogs: 180000, grossProfit: 270000, expenses: 60000, netProfit: 210000, grossMargin: 60, netMargin: 46.67, hasCostOfSales: true,
        steps: [
            { kind: 'income', label: 'Revenue', amount: 450000, parts: [] },
            { kind: 'less', label: 'Cost of sales', amount: 180000, parts: [] },
            { kind: 'subtotal', label: 'Gross profit', amount: 270000, parts: [] },
            { kind: 'less', label: 'Costs', amount: 60000, parts: [{ no: '6000', label: 'Rent', amount: 40000 }, { no: '6100', label: 'Fuel', amount: 20000 }] },
            { kind: 'total', label: 'Net profit', amount: 210000, parts: [] },
        ],
    },
    monthly: { year: 2026, years: [2026], rows: many(9, (index) => ({ month: `2026-0${index + 1}`, revenue: 40000 + index * 1000, cogs: 16000, grossProfit: 24000, expenses: 6000, netProfit: 18000 - index * 3000 })) },
    breakdowns: {
        expenses: {
            total: 60000, ofRevenue: 13.33, link: link('accountSection', { section: 'expenses' }),
            groups: many(14, (index) => ({ label: `Expense group ${index + 1}`, amount: 6000 - index * 300, share: 10 - index * 0.5, before: 5000, change: 4, link: link('accountSection', { section: 'expenses', accounts: [`6${index}00`] }) })),
            accounts: many(15, (index) => ({ no: `6${index}00`, name: `Account ${index + 1}`, group: `Expense group ${index + 1}`, amount: 3000, share: 5, before: 2900, change: 3.4, link: link('accountSection') })),
            chart: { key: 'expensesByGroup', title: 'Expenses by group', type: 'horizontalBar', xKey: 'label', format: 'money', series: [{ key: 'amount', label: 'Expenses' }], data: many(13, (index) => ({ label: `Expense group ${index + 1}`, amount: 6000 - index * 300 })) },
        },
        costOfSales: {
            note: 'Opening stock plus what came in, less what is still on hand at the end. The rest left the business as sales.',
            lines: [
                { key: 'opening', label: 'Stock at the start', sign: 'start', amount: 100000, link: link('valuation') },
                { key: 'purchases', label: 'Purchases', sign: 'add', amount: 150000, link: link('itemMovement') },
                { key: 'negative', label: 'Negative adjustments', sign: 'less', amount: 2000, note: 'Write-offs and counts below the books', link: link('adjustments') },
                { key: 'closing', label: 'Stock at the end', sign: 'less', amount: 68000, link: link('valuation') },
                { key: 'sold', label: 'Cost of the items sold', sign: 'result', amount: 180000, link: link('salesAnalysis') },
            ],
            ledger: { accounts: [{ no: '5000', name: 'Cost of goods', amount: 179500, link: link('accountSection') }], cogs: 179500, difference: -500, explanation: 'Run Adjust Cost - Item Entries and Post Inventory Cost to G/L to close the gap.', link: link('accountSection', { section: 'cogs' }) },
            items: many(10, (index) => ({ itemNo: `I${index}`, label: `Item ${index}`, cost: 18000 - index * 1000, sales: 30000, margin: index === 9 ? -4 : 40, link: link('salesAnalysis') })),
            chart: { key: 'cogsByItem', type: 'horizontalBar', xKey: 'label', format: 'money', series: [{ key: 'cost', label: 'Cost of items sold' }], data: many(10, (index) => ({ label: `Item ${index}`, cost: 18000 - index * 1000 })) },
        },
    },
    insights: [
        { key: 'good', tone: 'good', area: 'Sales', title: 'Sales rose 12% on the 30 days before', detail: 'Most of the rise came from two customers.', link: link('salesAnalysis') },
        { key: 'act', tone: 'act', area: 'Expenses', title: 'Expense group 1 takes the most money', detail: 'It is 10% of all expenses. Check the largest accounts in it first.', link: link('accountSection', { section: 'expenses' }) },
        ...many(8, (index) => ({ key: `watch${index}`, tone: 'watch', area: 'Stock', title: `Stock note ${index}`, detail: 'A longer explanation that wraps onto a second line when it is printed on the page, so the box has to grow to hold it all. '.repeat(2) })),
    ],
    lists: {
        lowStock: many(25, (index) => ({ itemNo: `L${index}`, description: `Low item ${index}`, onHand: 2, reorderPoint: 10 })),
        idleStock: many(25, (index) => ({ itemNo: `D${index}`, description: `Idle item ${index}`, onHand: 5, value: 1000, lastOut: index ? '2026-03-01' : '' })),
    },
}

const tiles = many(9, (index) => ({ key: `t${index}`, label: `Tile ${index}`, value: 1000 * index, format: 'money', change: index % 2 ? 5 : null }))
const charts = [
    { key: 'trend', title: 'Sales and purchases', type: 'line', xKey: 'period', format: 'money', series: [{ key: 'sales', label: 'Sales' }, { key: 'purchases', label: 'Purchases' }], data: many(30, (index) => ({ period: `2026-09-${String(index + 1).padStart(2, '0')}`, sales: 15000 + (index % 7) * 1000, purchases: 9000 })) },
    { key: 'topCustomers', title: 'Top customers', type: 'horizontalBar', xKey: 'label', format: 'money', series: [{ key: 'value', label: 'Sales' }], data: many(10, (index) => ({ label: `Customer ${index} (C00${index})`, value: 50000 - index * 4000 })) },
    { key: 'byBranch', title: 'Sales by branch', type: 'bar', xKey: 'label', format: 'money', series: [{ key: 'sales', label: 'Sales' }, { key: 'margin', label: 'Gross profit' }], data: many(4, (index) => ({ label: `Branch ${index}`, sales: 100000, margin: index === 3 ? -5000 : 30000 })) },
]
const sections = ['section:profit', 'section:tiles', 'section:mainChart', 'section:monthly', 'section:expenses', 'section:costOfSales', 'section:charts', 'section:lists']
const filters = { period: '2026-09-01 to 2026-09-30', compared: '2026-08-02 to 2026-08-31', locations: [], branches: ['North (NORTH)'], source: 'Data as of the last sync' }

const build = (extra = {}) => buildDashboardPdf({ dashboard, sections, tiles, charts, frequent: [], company: { name: 'Jazmyne Foods' }, filters, reportTitles: { accountSection: 'Account Section' }, ...extra })
const textOf = (doc) => doc.drawn.filter((entry) => entry.kind === 'text').map((entry) => entry.text)
const firstAt = (doc, text) => doc.drawn.findIndex((entry) => entry.kind === 'text' && entry.text.includes(text))

test('the printout carries the filters, every section in page order, and where to focus last', () => {
    const doc = build()
    const texts = textOf(doc).join('\n')

    // The filters it was printed for, including the ones left open.
    expect(texts).toContain('2026-09-01 to 2026-09-30')
    expect(texts).toContain('2026-08-02 to 2026-08-31')
    expect(texts).toContain('All locations')
    expect(texts).toContain('North (NORTH)')

    // Sections in the order the dashboard shows them, then the insights.
    const order = ['Profit for the period', 'Key figures', 'Sales and purchases', 'Monthly performance, 2026', 'Where the money goes: expenses', 'Cost of goods sold: how it was worked out', 'More charts', 'At or below reorder point', 'Where to focus']
    const positions = order.map((text) => firstAt(doc, text))
    positions.forEach((position, index) => expect([order[index], position]).not.toEqual([order[index], -1]))
    expect([...positions].sort((a, b) => a - b)).toEqual(positions)

    // Nothing is cut: every group, account, item and list row is printed.
    for (let index = 1; index <= 14; index += 1) expect(texts).toContain(`Expense group ${index}`)
    expect(texts).toContain('Account 15 (61400)')
    expect(texts).toContain('Cost of the items sold')
    expect(texts).toContain('Difference from the item ledger')
    expect(texts).toContain('Item 9 (I9)')
    expect(texts).toContain('Low item 24 (L24)')
    expect(texts).toContain('Idle item 24 (D24)')
    expect(texts).toContain('Tile 8')
    expect(texts).toContain('Customer 9 (C009)')
    expect(texts).toContain('Total for 2026')

    // The most pressing insight first, each with the report behind it.
    expect(firstAt(doc, 'Expense group 1 takes the most money')).toBeLessThan(firstAt(doc, 'Stock note 0'))
    expect(firstAt(doc, 'Stock note 7')).toBeLessThan(firstAt(doc, 'Sales rose 12%'))
    expect(texts).toContain('Shown by: Account Section, 2026-09-01 to 2026-09-30')
    expect(texts).toContain('Act on this')
})

test('everything stays inside the printable part of each A4 page', () => {
    const doc = build()
    expect(doc.internal.pageSize.getWidth()).toBeCloseTo(210, 0)
    expect(doc.internal.pageSize.getHeight()).toBeCloseTo(297, 0)
    expect(doc.getNumberOfPages()).toBeGreaterThan(3)

    // The page number line sits at 290; the content ends 16 mm from the edge.
    const overflow = doc.drawn.filter((entry) => (entry.kind === 'text' ? entry.y > 282 && !/^Page \d+ of \d+$/.test(entry.text) && !entry.text.startsWith('Business Central dashboard, ') : entry.bottom > 282.5))
    expect(overflow).toEqual([])

    // And nothing runs past the right margin.
    const wide = doc.drawn.filter((entry) => entry.kind === 'text' && entry.right > 198.5).map((entry) => entry.text)
    expect(wide).toEqual([])
})

test('a period with no expenses or monthly rows says so instead of leaving a gap', () => {
    const quiet = {
        ...dashboard,
        monthly: { year: 2026, years: [2026] },
        breakdowns: { expenses: { ...dashboard.breakdowns.expenses, groups: [], accounts: [], total: 0 } },
        insights: [],
        lists: { lowStock: [], idleStock: [] },
    }
    const texts = textOf(build({ dashboard: quiet, branches: null, filters: { ...filters, branches: null, compared: '' } })).join('\n')
    expect(texts).toContain('No expenses were posted in this period.')
    expect(texts).toContain('The monthly figures had not loaded when this was printed.')
    expect(texts).toContain('Nothing stands out for this period.')
    expect(texts).toContain('No comparison')
    expect(texts).not.toContain('All branches')
})
