import { Fragment, useContext, useEffect, useMemo, useState } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { IoChevronForward, IoDownloadOutline, IoOptionsOutline, IoReceiptOutline, IoRefresh } from 'react-icons/io5'
import ContextProvider from '../../Resources/ContextProvider'
import { generateExcel, generatePDF } from '../../utils/exportUtils'
import { Button, Card, Empty, Field, Loading, LoadFailed, Notice, Paged, SectionHead, SlideOver, Stat, Switch, Tabs, Tag } from '../Shared/ui/kit'
import PaymentReceiptsModal, { useReopenReceipts } from './PaymentReceiptsModal'
import { KINDS, kindsIn, MixBar, MonthlyChart, NetMissing, RankBars, TrendChart } from './charts'
import { APPROVAL_PAGES } from '../Notifications/notificationRules'
import { approvalsWaiting, changeOf, count, dayText, insightsFor, marginText, money, movedText, outcome, PERIODS, periodDates, pricedBelowCost, QUARTERS, rangeText, revenueOf, revenueParts, soldCost, totalOf, withNet } from './dashboardFigures'
import useDashboard from './useDashboard'
import { EXPECTED_LABEL, useExpectedCosts } from '../Shared/expectedCosts'
import { fitsIndustry } from '../Shared/industryFit'
import { useStaffDebt } from '../Shared/staffDebt'
import { wordsOf } from '../Shared/industryWords'
import { MODULE_PAGES } from '../Shared/modulePages'
import { layoutOfCompany, leadWith, wordFor } from '../Shared/industryLayout'
import './DashView.css'

const DASH_BLOCKS = ['trend', 'activity', 'operations', 'monthly', 'top', 'places']
const DASH_CARDS = ['stock', 'pos', 'delivery']

const plural = (n, one, many = `${one}s`) => `${count(n)} ${n === 1 ? one : many}`
const when = (value) => {
    const date = new Date(value)
    return value && !Number.isNaN(date.getTime()) ? date.toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' }) : 'Not recorded'
}

const runsOut = (days) => (days === null || days === undefined ? 'No recent sales' : days <= 0 ? 'Out of stock' : days < 1 ? 'Less than a day' : `About ${plural(Math.round(days), 'day')}`)

const ViewSwitch = ({ label, value, onChange }) => (
    <div className='dash-switch' role='group' aria-label={label}>
        {[['chart', 'Chart'], ['table', 'Table']].map(([key, text]) => (
            <button key={key} type='button' aria-pressed={value === key} onClick={() => onChange(key)}>{text}</button>
        ))}
    </div>
)

// What came in, what it cost, what is left. Purchases come after the net total
// because they are not part of it.
const [BEFORE_NET, AFTER_NET] = [['sales', 'accommodations', 'rentals', 'other', 'cogs', 'adjustments', 'expenses'], ['purchases']]
    .map((keys) => keys.map((key) => KINDS.find((kind) => kind.key === key)))
const MONEY_KEYS = KINDS.map((kind) => kind.key)
const beforeNet = (rows) => BEFORE_NET.filter((kind) => kindsIn(rows).includes(kind))
const amount = (value) => (value === null || value === undefined ? 'Not known yet' : money(value))
const costOf = (figures) => soldCost(figures.cogs, figures.stockAdjustments)
const tone = (value) => (value > 0 ? 'is-good' : value < 0 ? 'is-bad' : '')

const MoneyCells = ({ row, kinds }) => (
    <>
        {kinds.map((kind) => <td key={kind.key} data-label={kind.label} className='is-num'>{row[kind.key] === undefined && row.net !== null ? '-' : amount(row[kind.key])}</td>)}
        <td data-label='Net total' className='is-num'>
            <span className='dash-net-cell'>
                <strong>{amount(row.net)}</strong>
                {row.net === null ? null : <Tag tone={row.net > 0 ? 'good' : row.net < 0 ? 'bad' : ''}>{outcome(row.net)}</Tag>}
            </span>
        </td>
        <td data-label='Margin' className='is-num'>{marginText(row.margin)}</td>
        <td data-label='Margin change' className={`is-num dash-moved ${tone(row.moved)}`}>
            {row.moved ? <span aria-hidden='true'>{row.moved > 0 ? '▲ ' : '▼ '}</span> : null}{movedText(row.moved)}
        </td>
        {AFTER_NET.map((kind) => <td key={kind.key} data-label={kind.label} className='is-num'>{money(row[kind.key])}</td>)}
    </>
)

/** Lines of each side of the revenue tile: [key, label, always shown]. */
const PAID_LINES = [['sales', 'POS sales', true], ['recovered', 'Staff debts paid back'], ['accommodations', 'Accommodation', true], ['rentals', 'Rentals']]
const OWED_LINES = [['staffDebt', 'Staff debts from POS sessions', true], ['orders', 'Unpaid POS orders, not charged to staff'], ['accommodations', 'Accommodation', true], ['rentals', 'Rentals']]
// Where nobody is charged for a shortage, no line speaks of staff debts. Their
// amounts are already in the other lines (wageserver Summaries/revenuePaid.js).
const linesFor = (lines, staffDebt) => (staffDebt ? lines : lines.filter(([key]) => !['staffDebt', 'recovered'].includes(key)).map(([key, label, always]) => (key === 'orders' ? [key, 'Unpaid POS orders', always] : [key, label, always])))
const sumLines = (side) => Object.values(side || {}).reduce((sum, value) => sum + Number(value || 0), 0)

const sumOther = (rows) => rows.reduce((sum, row) => sum + Number(row.amount || 0), 0)

/** Total revenue, and how much of it has been paid. */
const RevenueTile = ({ revenue, parts, split, other, byIndustry, staffDebt, loading, change }) => {
    const { shortfall = 0, ...owed } = split?.owed || {}
    const both = split ? [['Paid', 'paid', split.paid, linesFor(PAID_LINES, staffDebt)], ['Yet to be paid', 'owed', owed, linesFor(OWED_LINES, staffDebt)]] : []
    // Nothing through a till, a stay or a rental: everything came from
    // invoices, and two zeros would read as if none of it was paid.
    const sides = byIndustry && other.length && both.every(([, , side]) => !sumLines(side)) ? [] : both
    // Nobody will pay what was short and put to an account, so it is neither
    // paid nor waiting to be.
    if (shortfall) sides.push(['Short', 'owed', { shortfall }, [['shortfall', 'Put to accounts']]])
    const part = (value) => (revenue > 0 ? `${((value / revenue) * 100).toFixed(1)}%` : '')
    return (
        <div className='ux-stat dash-revenue'>
            <span className='ux-stat-label'>Total revenue</span>
            {loading ? <Loading label='Loading the revenue' rows={3} /> : (
                <>
                    <strong className='ux-stat-value'>{money(revenue)}</strong>
                    {change ? <span className={`ux-stat-change${change.tone ? ` is-${change.tone}` : ''}`} title={change.title}>{change.text}</span> : null}
                    <span className='ux-note'>{parts[0].toUpperCase() + parts.slice(1)}</span>
                    {split ? (
                        <div className='dash-paid'>
                            {revenue > 0 ? <div className='dash-paid-bar' aria-hidden='true'><i style={{ width: part(Math.max(0, sumLines(split.paid))) }} />{other.length ? <i className='is-other' style={{ width: part(Math.max(0, sumOther(other))) }} /> : null}</div> : null}
                            {sides.map(([title, key, side, lines]) => (
                                <section key={title} className={`is-${key}`} aria-label={title}>
                                    <h4><span>{title}</span><strong>{money(sumLines(side))}</strong><em>{part(sumLines(side))}</em></h4>
                                    <dl>{lines.filter(([line, , always]) => (always && !byIndustry) || Number(side[line])).map(([line, label]) => <div key={line}><dt>{label}</dt><dd>{money(side[line])}</dd></div>)}</dl>
                                </section>
                            ))}
                            {other.length ? (
                                <section className='is-other' aria-label='Invoices and accounts'>
                                    <h4><span>Invoices and accounts</span><strong>{money(sumOther(other))}</strong><em>{part(sumOther(other))}</em></h4>
                                    <dl>{other.map((row) => <div key={row.name}><dt>{row.name}</dt><dd>{money(row.amount)}</dd></div>)}</dl>
                                </section>
                            ) : null}
                        </div>
                    ) : null}
                </>
            )}
        </div>
    )
}

/** The figures behind a chart, by day or by month, with a total. */
const MoneyTable = ({ rows, first, name, label, resetKey }) => {
    const missing = rows.filter((row) => row.net === null).length
    const kinds = beforeNet(rows)
    return (
        <>
            <Paged rows={rows} label={label} size={10} resetKey={resetKey}>{(shown) => (
                <table className='ux-table'>
                    <thead><tr>
                        <th>{first}</th>
                        {kinds.map((kind) => <th key={kind.key} className='is-num'>{kind.label}</th>)}
                        <th className='is-num'>Net total</th><th className='is-num'>Margin</th><th className='is-num'>Margin change</th>
                        {AFTER_NET.map((kind) => <th key={kind.key} className='is-num'>{kind.label}</th>)}
                    </tr></thead>
                    <tbody>
                        {shown.map((row, index) => <tr key={`${name(row)}-${index}`}><td className='dash-when'><strong>{name(row)}</strong></td><MoneyCells row={row} kinds={kinds} /></tr>)}
                        <tr className='is-total'><td className='dash-when'><strong>Total, all {label}</strong></td><MoneyCells row={totalOf(rows, MONEY_KEYS)} kinds={kinds} /></tr>
                    </tbody>
                </table>
            )}</Paged>
            <div className='dash-table-note'>
                <p>Net total is {kinds.some((kind) => kind.key === 'other') ? `${kinds.filter((kind) => ['sales', 'accommodations', 'rentals'].includes(kind.key)).map((kind) => `${kind.label.toLowerCase()}, `).join('')}invoices and accounts` : 'sales, accommodation and rentals'} less cost of goods sold, stock adjustments and expenses. Stock adjustments are stock counts, write-offs and production variances: stock taken off is a cost, and stock added shows as a minus and raises the net total. Margin is the net total as a share of that revenue, and its change is measured from the {first === 'Date' ? 'day' : 'month'} before. Purchases are stock bought: they count as a cost once the stock is sold.</p>
                {missing ? <NetMissing count={missing} of={rows.length} by={first === 'Date' ? 'date' : 'month'} /> : null}
            </div>
        </>
    )
}

const DashView = () => {
    const navigate = useNavigate()
    const { storePath, companyRecord, centralCompany, enabledModules, approvals, products, getSessionEnd } = useContext(ContextProvider)
    const dash = useDashboard()
    const staffDebt = useStaffDebt()
    const expected = useExpectedCosts()
    const { filters, figures, ready, current, loading, error } = dash
    const { kpis } = figures
    const series = useMemo(() => withNet(figures.series), [figures.series])
    const monthlySeries = useMemo(() => withNet(figures.monthlySeries), [figures.monthlySeries])

    const [filtersOpen, setFiltersOpen] = useState(false)
    const [panel, setPanel] = useState('') // '', receipts, stock or prices
    useReopenReceipts(() => setPanel('receipts'))
    const [stockAt, setStockAt] = useState('')
    const [trendView, setTrendView] = useState('chart')
    const [monthView, setMonthView] = useState('chart')
    const [productsBy, setProductsBy] = useState('amount')
    const [staffBy, setStaffBy] = useState('sales')
    const [placesBy, setPlacesBy] = useState('quantity')
    const [saving, setSaving] = useState('')
    const [saveError, setSaveError] = useState('')

    useEffect(() => {
        storePath('dashboard')
        document.title = 'Dashboard | Enterprise Compute Central'
    }, [storePath])

    // A notification pressed anywhere in the app can ask for one of the panels.
    const { state: asked } = useLocation()
    useEffect(() => {
        if (asked?.panel === 'stock') { setStockAt(asked.place || ''); setPanel('stock') }
        else if (asked?.panel === 'prices') setPanel('prices')
        else return
        navigate('/dashboard', { replace: true, state: null })
    }, [asked, navigate])

    // A link only where the page behind it opens for this person.
    const opens = (page) => {
        const held = companyRecord?.permissions || []
        const allowed = companyRecord?.status === 'admin' || held.includes('all') || held.includes(page)
        return allowed && (enabledModules || []).includes(page) ? () => navigate(`/${page}`) : undefined
    }

    const period = rangeText(filters.fromDate, filters.toDate)
    const chosen = PERIODS.find(([key]) => { const dates = periodDates(key); return !filters.seasonFilter && dates.from === filters.fromDate && dates.to === filters.toDate })?.[0] || ''
    const narrowed = [filters.locationFilter, filters.productFilter, filters.employeeFilter, filters.seasonFilter].filter(Boolean).length
    const wrongWay = !!filters.draftFromDate && !!filters.draftToDate && filters.draftFromDate > filters.draftToDate
    const datesChanged = filters.draftFromDate !== filters.fromDate || filters.draftToDate !== filters.toDate

    // ---- Stock ----
    const stock = useMemo(() => {
        const places = new Map()
        dash.reorder.forEach((row) => {
            const place = row.location || 'No location'
            if (!places.has(place)) places.set(place, [])
            places.get(place).push(row)
        })
        return [...places.entries()]
    }, [dash.reorder])
    const stockRows = (stock.find(([place]) => place === stockAt) || ['', []])[1]
    const openStock = (place) => { setStockAt(place); setPanel('stock') }
    const belowCost = useMemo(() => pricedBelowCost(figures.catalog, products), [figures.catalog, products])
    // Epsilon drafts the order and asks before anything is saved. Its window
    // sits under a slide-over, so that closes first.
    const askForOrder = () => {
        setPanel('')
        window.dispatchEvent(new CustomEvent('wc:epsilon-ask', { detail: { question: 'Generate a purchase order for inspection covering the current low-stock items.' } }))
    }
    const orderButton = (
        <Button
            small
            onClick={askForOrder}
            disabled={dash.reorderLoad !== 'ready' || !dash.reorder.length}
            title={dash.reorderLoad !== 'ready' ? 'Waiting for the current stock figures' : dash.reorder.length ? 'Epsilon drafts a purchase order for these items for you to check' : 'Nothing is below its reorder level'}
        >
            Generate PO for inspection
        </Button>
    )

    const overdue = figures.activeSessions.filter((session) => getSessionEnd && getSessionEnd(session.start) <= Date.now())

    // ---- Needs attention ----
    const attention = []
    Object.entries(approvalsWaiting(approvals, companyRecord)).forEach(([module, waiting]) => {
        const page = APPROVAL_PAGES[module] || module
        attention.push({ key: `approval-${module}`, text: `${plural(waiting, `${module} approval`)} waiting for a decision`, open: opens(page) })
    })
    if (dash.reorder.length) attention.push({ key: 'stock', text: `${plural(dash.reorder.length, 'item')} low on stock in ${plural(stock.length, 'location')}`, open: () => openStock(stock[0][0]) })
    if (belowCost.length) attention.push({ key: 'prices', text: `${plural(belowCost.length, 'product')} priced below cost`, open: () => setPanel('prices') })
    if (overdue.length) attention.push({ key: 'sessions', text: `${plural(overdue.length, 'POS session')} still open past closing time`, open: opens('pos') })
    const owed = Number(kpis.debtTotal || 0) - Number(kpis.debtRecovered || 0)
    if (staffDebt.shown && current && owed > 0) attention.push({ key: 'debts', text: `${money(owed)} of debts not yet recovered`, open: opens('sales') })
    if (current && Number(kpis.netProfit || 0) < 0) attention.push({ key: 'loss', text: `A loss of ${money(Math.abs(kpis.netProfit))} in this period` })

    // ---- Headline figures ----
    const change = (key, wanted, value) => {
        if (!dash.comparing) return null
        if (!dash.compared) return { text: 'Comparing...' }
        if (!dash.compared.kpis) return { text: 'Could not compare' }
        const prior = value ? value(dash.compared.kpis) : dash.compared.kpis[key]
        const percent = changeOf(value ? value(kpis) : kpis[key], prior)
        if (percent === null) return { text: 'Nothing to compare with' }
        if (percent === 0) return { text: 'No change' }
        return { text: `${Math.abs(percent).toLocaleString('en-NG')}% ${percent > 0 ? 'up' : 'down'}`, tone: !wanted ? '' : (percent > 0) === (wanted === 'up') ? 'good' : 'bad', title: `${money(prior)} in the period before` }
    }
    const revenue = revenueOf(kpis)
    const share = (value) => (revenue > 0 ? `${((Number(value || 0) / revenue) * 100).toFixed(1)}% of revenue` : '')
    const top = (rows) => rows.map((row) => [row.name, money(row.amount)])

    // ---- Downloads ----
    const download = async (kind, what) => {
        setSaving(`${what}-${kind}`)
        setSaveError('')
        const info = { name: centralCompany?.name || companyRecord?.name || '', address: centralCompany?.address || '', phone: centralCompany?.phone || '', email: centralCompany?.email || '', logoUrl: centralCompany?.logoUrl }
        const applied = {
            ...(filters.locationFilter ? { location: filters.locationFilter } : {}),
            ...(filters.productFilter ? { product: dash.productName(filters.productFilter) } : {}),
            ...(filters.employeeFilter ? { employee: dash.employeeName(filters.employeeFilter) } : {}),
            ...(filters.seasonFilter ? { quarter: filters.seasonFilter } : {}),
        }
        const dates = { startDate: filters.fromDate, endDate: filters.toDate }
        const make = kind === 'pdf' ? generatePDF : generateExcel
        try {
            if (what === 'days' || what === 'months') {
                const inMoney = (item) => ({ name: `${item.label} (NGN)`, reference: item.key, numeric: true })
                const byMonth = what === 'months'
                const columns = [
                    byMonth ? { name: 'Month', reference: 'month' } : { name: 'Date', reference: 'date' }, ...beforeNet(byMonth ? monthlySeries : series).map(inMoney), { name: 'Net total (NGN)', reference: 'net', numeric: true }, { name: 'Result', reference: 'result' },
                    { name: 'Margin (%)', reference: 'margin', numeric: true }, { name: 'Margin change (points)', reference: 'moved', numeric: true }, ...AFTER_NET.map(inMoney),
                ]
                const from = byMonth ? monthlySeries : series
                const total = { ...totalOf(from, MONEY_KEYS), [byMonth ? 'month' : 'date']: 'Total' }
                const rows = [...from, total].map((row) => ({ ...row, cogs: row.cogs ?? '', adjustments: row.adjustments ?? '', net: row.net ?? '', margin: row.margin ?? '', moved: row.moved ?? '', result: outcome(row.net) }))
                await make(rows, columns, info, byMonth ? { startDate: `${year}-01-01`, endDate: filters.toDate } : dates, byMonth ? 'Dashboard Monthly Performance' : 'Dashboard Daily Figures', applied, ...(kind === 'pdf' ? [{ totalsRow: true }] : [false, { skipAutoTotals: true }]))
            } else {
                const line = (section, item, amount, quantity = '') => ({ section, item, quantity, amount })
                const rows = [
                    line('Overview', 'Total revenue', revenue),
                    ...figures.otherRevenue.map((row) => line('Invoices and accounts', row.name, row.amount)),
                    ...(figures.revenuePaid ? [line('Revenue paid', 'All paid', sumLines(figures.revenuePaid.paid)), ...linesFor(PAID_LINES, staffDebt.shown).map(([key, label]) => line('Revenue paid', label, figures.revenuePaid.paid[key])), line('Revenue yet to be paid', 'All yet to be paid', sumLines(figures.revenuePaid.owed) - Number(figures.revenuePaid.owed.shortfall || 0)), ...linesFor(OWED_LINES, staffDebt.shown).map(([key, label]) => line('Revenue yet to be paid', label, figures.revenuePaid.owed[key])), ...(figures.revenuePaid.owed.shortfall ? [line('Revenue not paid', 'Short, put to accounts', figures.revenuePaid.owed.shortfall)] : [])] : []),
                    line('Overview', 'Cost of goods sold', costOf(kpis)), line('Overview', 'Stock adjustments', kpis.stockAdjustments), line('Overview', 'Gross profit', kpis.grossProfit), line('Overview', 'Expenses', kpis.expensesAmount), line('Overview', 'Net profit', kpis.netProfit),
                    line('Activity', 'Product sales', kpis.salesAmount, kpis.salesQty), ...(shows('accommodations', kpis.accommodationsAmount) ? [line('Activity', 'Accommodation', kpis.accommodationsAmount)] : []), ...(shows('rentals', kpis.rentalsAmount) ? [line('Activity', 'Rentals', kpis.rentalsAmount)] : []), ...(staffDebt.shown ? [line('Activity', 'Debts', kpis.debtTotal), line('Activity', 'Debts recovered', kpis.debtRecovered)] : []), line('Activity', 'Purchases', kpis.purchasesAmount, kpis.purchasesQty),
                    line('Inventory', 'Stock on hand at cost', kpis.inventoryValue, kpis.inventoryQty), line('Inventory', 'Stock on hand at selling price', kpis.inventorySales, kpis.inventoryQty), ...(kpis.inventoryNotForSale > 0 ? [line('Inventory', 'Of it, not for sale, at cost', kpis.inventoryNotForSale)] : []),
                    ...figures.topExpenseCategories.map((row) => line('Top expenses', row.name, row.amount)),
                    ...figures.productSales.map((row) => line('Top products by sales amount', row.name, row.totalAmount)),
                    ...figures.topProducts.map((row) => line('Top products by quantity', dash.productName(row.pid), '', row.qty)),
                    ...figures.topLocations.map((row) => line('Top locations', row.location, row.amount)),
                    ...figures.topEmployeesSales.map((row) => line('Top employees, sales', dash.employeeName(row.employeeId), row.amount)),
                    ...figures.topEmployeesServices.map((row) => line('Top employees, accommodation and rentals', dash.employeeName(row.employeeId), row.amount)),
                ].map((row) => ({ ...row, amount: row.amount === '' ? '' : Number(row.amount || 0), quantity: row.quantity === '' ? '' : Number(row.quantity || 0) }))
                const columns = [{ name: 'Section', reference: 'section' }, { name: 'Item', reference: 'item' }, { name: 'Quantity', reference: 'quantity', numeric: true }, { name: 'Amount (NGN)', reference: 'amount', numeric: true }]
                await make(rows, columns, info, dates, 'Dashboard Summary', applied, ...(kind === 'pdf' ? [{}] : [false, { skipAutoTotals: true }]))
            }
        } catch (e) {
            setSaveError('The file could not be made. Try again.')
        } finally {
            setSaving('')
        }
    }
    const downloads = (what) => ['excel', 'pdf'].map((kind) => (
        <Button key={kind} small disabled={!current || !!saving} onClick={() => download(kind, what)}>
            <IoDownloadOutline /> {saving === `${what}-${kind}` ? 'Preparing...' : kind === 'pdf' ? 'PDF' : 'Excel'}
        </Button>
    ))

    const year = filters.fromDate.slice(0, 4)
    const placed = (placesBy === 'quantity' ? figures.productQuantities : figures.productSales)
        .flatMap((row) => (row.locations || []).map((place) => ({ name: row.name, location: place.location, value: placesBy === 'quantity' ? place.qty : place.amount })))
    const insights = useMemo(() => insightsFor({ ...figures, employeeName: dash.employeeName, staffDebt: staffDebt.shown }), [figures, dash.employeeName, staffDebt.shown])

    const layout = layoutOfCompany(centralCompany)
    // A tile for a module outside the industry shows only when it has money on it.
    const fit = fitsIndustry(centralCompany, enabledModules)
    // A hotel on Front Office bills its rooms to folios, so its old bookings
    // tile shows only while there is money on it.
    const shows = (name, value) => (fit.part(`dash:${name}`) && !(name === 'accommodations' && fit.chosen && enabledModules?.includes('front-office'))) || Number(value || 0) !== 0

    const servicesName = [['Accommodation', shows('accommodations', kpis.accommodationsAmount)], ['Rentals', shows('rentals', kpis.rentalsAmount)]].filter(([, on]) => on).map(([name], index) => (index ? name.toLowerCase() : name)).join(' and ')

    const select = (label, value, onChange, options) => (
        <Field label={label}>
            <select value={value} onChange={(event) => onChange(event.target.value)}>
                <option value=''>All</option>
                {options.map(([key, text]) => <option key={key} value={key}>{text}</option>)}
            </select>
        </Field>
    )

    // The sections under the financial overview, by name, so a workspace
    // with an industry sees its own first (Shared/industryLayout.js). The
    // order below is the one every workspace without an industry has.
    // Tills come with some modules a clinic or a school has. Theirs stay out of
    // the way until something is sold on one.
    const showsTill = (value) => (fit.chosen && !(layout?.nav || []).includes('pos') ? Number(value || 0) !== 0 : true)
    const receiptCount = (test) => figures.receipts.filter((receipt) => test(String(receipt.paymentModule || ''))).length
    const [recoveries, tillReceipts] = [receiptCount((module) => module === 'recovery'), receiptCount((module) => module.split(' ').includes('POS'))]
    const receiptKinds = [
        ...(staffDebt.shown && showsTill(recoveries) ? [['Recovery', recoveries]] : []),
        ['Accommodation', receiptCount((module) => module === 'accommodation'), 'accommodations'],
        ['Rentals', receiptCount((module) => module === 'rental'), 'rentals'],
        ...(showsTill(tillReceipts) ? [['POS', tillReceipts, 'pos']] : []),
    ]

    // The industry's own figures, one card for each of its modules.
    const words = wordsOf(centralCompany)
    const own = dash.industryCards
    const figureText = ({ kind, value }) => (kind === 'money' ? money(value) : kind === 'text' ? value : count(value))
    const industrySection = !words || (own && !own.failed && !own.cards.length) ? null : (
        <section className='dash-own' aria-label='Your business'>
            <div className='dash-section-head'><h3 className='ux-section'>{own?.name || 'Your business'}</h3></div>
            {!own ? <Card><Loading label='Loading your figures' rows={3} /></Card> : own.failed ? <Card><LoadFailed onRetry={dash.retryIndustry}>These figures could not be loaded.</LoadFailed></Card> : (
                <div className='ux-stats'>
                    {own.cards.map(({ module, lines: [first, ...rest] }) => (
                        <Stat
                            key={module}
                            label={wordFor(layout, module, MODULE_PAGES.find((page) => page.key === module)?.label || module)}
                            value={figureText(first)}
                            note={first.label}
                            rows={rest.map((line) => [line.label, figureText(line)])}
                            onOpen={opens(module)}
                        />
                    ))}
                </div>
            )}
        </section>
    )

    const cardsOf = {
        stock: (
            <Card title='Stock alerts' description='Items at or below their reorder level.' actions={orderButton} flush>
                {dash.reorderLoad === 'loading' ? <Loading label='Checking stock' rows={3} />
                    : dash.reorderLoad === 'denied' ? <Empty>Your access does not include stock alerts.</Empty>
                        : dash.reorderLoad === 'failed' ? <LoadFailed onRetry={dash.retryReorder}>Stock levels could not be checked.</LoadFailed>
                            : stock.length ? (
                                <Paged rows={stock} label='locations with low stock' size={5}>{(shown) => (
                                    <ul className='dash-attention'>
                                        {shown.map(([place, rows]) => (
                                            <li key={place}><button type='button' onClick={() => openStock(place)}><span>{place}</span><Tag tone='warn'>{plural(rows.length, 'item')}</Tag><IoChevronForward aria-hidden='true' /></button></li>
                                        ))}
                                    </ul>
                                )}</Paged>
                            ) : <Empty>No item is low on stock.</Empty>}
                {belowCost.length ? (
                    <ul className='dash-attention is-after'><li><button type='button' onClick={() => setPanel('prices')}><span>Priced below cost</span><Tag tone='warn'>{plural(belowCost.length, 'product')}</Tag><IoChevronForward aria-hidden='true' /></button></li></ul>
                ) : null}
            </Card>
        ),
        pos: (
            <Card title='POS sessions' description={ready ? `${plural(figures.activeSessions.length, 'session')} open now` : ''} flush>
                {!ready ? <Loading label='Loading sessions' rows={3} /> : (
                    <>
                        {figures.activeSessions.length ? (
                            <Paged rows={figures.activeSessions} label='open sessions' size={5}>{(shown) => (
                                <ul className='dash-sessions'>
                                    {shown.map((session, index) => (
                                        <li key={session._id || `${session.start}-${index}`}>
                                            <strong>{session.wrh || 'No location'}</strong>
                                            {overdue.includes(session) ? <Tag tone='warn'>Past closing</Tag> : <Tag tone='good'>Open</Tag>}
                                            <span>{dash.employeeName(session.employee_id) || 'No cashier recorded'}</span>
                                            <span>Started {when(session.start)}</span>
                                        </li>
                                    ))}
                                </ul>
                            )}</Paged>
                        ) : <Empty>No POS session is open.</Empty>}
                        {figures.lastSessions.length ? (
                            <>
                                <h4 className='dash-subhead'>Last session at each location</h4>
                                <Paged rows={figures.lastSessions} label='locations' size={5}>{(shown) => (
                                    <ul className='dash-sessions'>
                                        {shown.map((session, index) => (
                                            <li key={session._id || `${session.wrh}-${index}`}>
                                                <strong>{session.wrh || 'No location'}</strong>
                                                <span>{session.end ? `Ended ${when(session.end)}` : `Started ${when(session.start)}`}</span>
                                            </li>
                                        ))}
                                    </ul>
                                )}</Paged>
                            </>
                        ) : null}
                    </>
                )}
            </Card>
        ),
        delivery: (
            <Card title='Delivery sessions' description='The most recent ones.' flush>
                {!ready ? <Loading label='Loading sessions' rows={3} /> : figures.deliverySessions.length ? (
                    <Paged rows={figures.deliverySessions} label='delivery sessions' size={5}>{(shown) => (
                        <ul className='dash-sessions'>
                            {shown.map((session, index) => (
                                <li key={session._id || `${session.start}-${index}`}>
                                    <strong>{dash.employeeName(session.employee_id) || `Delivery ${index + 1}`}</strong>
                                    {session.active === true ? <Tag tone='good'>Active</Tag> : <Tag>Closed</Tag>}
                                    <span>{session.wrh || 'No location'}</span>
                                    <span>{session.end ? `Ended ${when(session.end)}` : `Started ${when(session.start)}`}</span>
                                </li>
                            ))}
                        </ul>
                    )}</Paged>
                ) : <Empty>No recent delivery sessions.</Empty>}
            </Card>
        ),
    }
    const blocksOf = {
        trend: (
            <div className={`dash-two is-wide-first${trendView === 'table' ? ' is-stacked' : ''}`}>
                <Card
                    title='Daily trend'
                    description='What came in, what it cost and what was left each day.'
                    actions={<><ViewSwitch label='Daily trend as' value={trendView} onChange={setTrendView} />{downloads('days')}</>}
                    flush={trendView === 'table' && series.length > 0}
                >
                    {!ready ? <Loading label='Loading the trend' rows={6} /> : !series.length ? <Empty>Nothing was recorded in this period.</Empty> : trendView === 'chart'
                        ? <TrendChart series={series} />
                        : <MoneyTable rows={series} first='Date' name={(row) => dayText(row.date)} label='days' resetKey={period} />}
                </Card>
                <Card title='Needs your attention' flush>
                    {attention.length ? (
                        <ul className='dash-attention'>
                            {attention.map((item) => (
                                <li key={item.key}>
                                    {item.open ? <button type='button' onClick={item.open}><span>{item.text}</span><IoChevronForward aria-hidden='true' /></button> : <p>{item.text}</p>}
                                </li>
                            ))}
                        </ul>
                    ) : !ready || dash.reorderLoad === 'loading' ? <Loading label='Checking' rows={3} /> : <Empty>Nothing needs your attention in this period.</Empty>}
                </Card>
            </div>
        ),
        activity: (
            <section aria-label='Activity'>
                <div className='dash-section-head'><h3 className='ux-section'>Activity</h3></div>
                <div className='ux-stats'>
                    {showsTill(kpis.salesAmount) ? <Stat label='Product sales' value={money(kpis.salesAmount)} loading={!ready} change={change('salesAmount', 'up')} {...(fit.chosen ? { note: 'Tills and sales entries. Invoiced goods are under Invoices and accounts.' } : { note: `${count(kpis.salesQty)} units`, rows: top(figures.topProductsBySales) })} onOpen={opens('inventory')} /> : null}
                    {kpis.otherRevenueAmount === undefined ? null : <Stat label='Invoices and accounts' value={money(kpis.otherRevenueAmount)} loading={!ready} change={change('otherRevenueAmount', 'up')} rows={figures.otherRevenue.slice(0, 3).map((row) => [row.name, money(row.amount)])} onOpen={opens('sales') || opens('business-partners')} />}
                    {shows('accommodations', kpis.accommodationsAmount) ? <Stat label='Accommodation' value={money(kpis.accommodationsAmount)} loading={!ready} change={change('accommodationsAmount', 'up')} onOpen={opens('accommodations')} /> : null}
                    {shows('rentals', kpis.rentalsAmount) ? <Stat label='Rentals' value={money(kpis.rentalsAmount)} loading={!ready} change={change('rentalsAmount', 'up')} onOpen={opens('sales')} /> : null}
                    {staffDebt.shown && showsTill(kpis.debtTotal) ? <Stat label='Debts' value={money(kpis.debtTotal)} loading={!ready} change={change('debtTotal', 'down')} rows={[['Recovered', money(kpis.debtRecovered)], ['Remaining', money(owed)]]} onOpen={opens('sales')} /> : null}
                    <Stat label='Inventory' value={`${count(kpis.inventoryQty)} units`} loading={!ready} rows={[['At cost', money(kpis.inventoryValue)], ...(expected.show ? [[EXPECTED_LABEL, money(expected.stock())]] : []), ...(kpis.inventoryNotForSale > 0 && !kpis.inventorySales ? [] : [['At selling price', money(kpis.inventorySales)]]), ...(kpis.inventoryNotForSale > 0 ? [['Not for sale, at cost', money(kpis.inventoryNotForSale)]] : [])]} note='Stock on hand' onOpen={opens('inventory')} />
                    <Stat label='Purchases' value={money(kpis.purchasesAmount)} loading={!ready} change={change('purchasesAmount')} note={`${count(kpis.purchasesQty)} units`} rows={top(figures.topPurchaseItems)} onOpen={opens('purchase')} />
                    <Stat label='Expenses' value={money(kpis.expensesAmount)} loading={!ready} change={change('expensesAmount', 'down')} note={figures.topExpenseCategories.length ? 'Largest categories' : ''} rows={top(figures.topExpenseCategories)} onOpen={opens('expenses')} />
                    <Stat
                        label='Payment receipts'
                        value={count(figures.receipts.length)}
                        loading={!ready}
                        rows={receiptKinds.filter(([, number, part]) => !part || shows(part, number)).map(([name, number]) => [name, count(number)])}
                        onOpen={ready ? () => setPanel('receipts') : undefined}
                        openLabel='View, filter and download payment receipts'
                    />
                </div>
            </section>
        ),
        operations: (
            <div className='dash-three'>
                {leadWith(DASH_CARDS, layout?.dashboard?.cards).filter((key) => fit.part(`dash:${key}`) && (key !== 'pos' || showsTill(kpis.salesAmount))).map((key) => <Fragment key={key}>{cardsOf[key]}</Fragment>)}
            </div>
        ),
        monthly: (
            <div className={`dash-two is-wide-first${monthView === 'table' ? ' is-stacked' : ''}`}>
                <Card title={`Monthly performance, ${year}`} description={`What came in, what it cost and the stock bought each month, up to ${dayText(filters.toDate)}.`} actions={<><ViewSwitch label='Monthly performance as' value={monthView} onChange={setMonthView} />{downloads('months')}</>} flush={monthView === 'table' && monthlySeries.length > 0}>
                    {!ready ? <Loading label='Loading the months' rows={6} /> : !monthlySeries.length ? <Empty>Nothing was recorded this year.</Empty> : monthView === 'chart'
                        ? <MonthlyChart months={monthlySeries} year={year} />
                        : <MoneyTable rows={monthlySeries} first='Month' name={(row) => row.month} label='months' resetKey={year} />}
                </Card>
                <Card title='Revenue mix'>{ready ? <MixBar mix={figures.revenueMix} /> : <Loading label='Loading the mix' rows={3} />}</Card>
            </div>
        ),
        top: (
            <div className='dash-three'>
                <Card title={words?.top || 'Top selling products'}>
                    <Tabs label='Rank products by' value={productsBy} onChange={setProductsBy} items={[{ key: 'amount', label: 'Sales amount' }, { key: 'quantity', label: 'Quantity' }]} />
                    {!ready ? <Loading rows={5} /> : productsBy === 'amount'
                        ? <RankBars rows={figures.productSales.slice(0, 10).map((row) => ({ name: row.name, value: row.totalAmount }))} empty='No product sales in this period.' />
                        : <RankBars rows={figures.topProducts.map((row) => ({ name: dash.productName(row.pid), value: row.qty }))} format={count} empty='No product sales in this period.' />}
                </Card>
                {words && ready && !figures.topLocations.length ? null : <Card title='Top locations' description='By sales amount.'>
                    {ready ? <RankBars rows={figures.topLocations.map((row) => ({ name: row.location, value: row.amount }))} empty='No sales by location in this period.' /> : <Loading rows={5} />}
                </Card>}
                {words && ready && !figures.topEmployeesSales.length && !figures.topEmployeesServices.length ? null : <Card title='Top employees'>
                    {servicesName && <Tabs label='Rank employees by' value={staffBy} onChange={setStaffBy} items={[{ key: 'sales', label: 'Sales' }, { key: 'services', label: servicesName }]} />}
                    {!ready ? <Loading rows={5} /> : (
                        <RankBars rows={(staffBy === 'sales' ? figures.topEmployeesSales : figures.topEmployeesServices).map((row) => ({ name: dash.employeeName(row.employeeId), value: row.amount }))} empty={staffBy === 'sales' ? 'No sales by employee in this period.' : `No ${servicesName.toLowerCase().replace(' and ', ' or ')} by employee in this period.`} />
                    )}
                </Card>}
            </div>
        ),
        places: (
            <div className='dash-two'>
                <Card title='Top products by location' className='dash-places' flush>
                    <div className='dash-card-tabs'><Tabs label='Show' value={placesBy} onChange={setPlacesBy} items={[{ key: 'quantity', label: 'Quantity' }, { key: 'amount', label: 'Sales amount' }]} /></div>
                    {!ready ? <Loading rows={5} /> : placed.length ? (
                        <Paged rows={placed} label='products by location' size={10} resetKey={`${placesBy}|${period}`}>{(shown) => (
                            <table className='ux-table'>
                                <thead><tr><th>Product</th><th>Location</th><th className='is-num'>{placesBy === 'quantity' ? 'Quantity' : 'Amount'}</th></tr></thead>
                                <tbody>
                                    {shown.map((row, index) => (
                                        <tr key={`${row.name}-${row.location}-${index}`}>
                                            <td><strong>{row.name}</strong></td>
                                            <td data-label='Location'>{row.location}</td>
                                            <td data-label={placesBy === 'quantity' ? 'Quantity' : 'Amount'} className='is-num'>{placesBy === 'quantity' ? count(row.value) : money(row.value)}</td>
                                        </tr>
                                    ))}
                                </tbody>
                            </table>
                        )}</Paged>
                    ) : <Empty>No product sales in this period.</Empty>}
                </Card>
                <Card title='Insights'>
                    {ready ? (
                        <ul className='dash-insights'>
                            {insights.map((item) => <li key={item.text} className={item.tone ? `is-${item.tone}` : ''}>{item.text}</li>)}
                        </ul>
                    ) : <Loading rows={6} />}
                </Card>
            </div>
        ),
    }

    return (
        <main className='ux dash'>
            <PaymentReceiptsModal open={panel === 'receipts'} onClose={() => setPanel('')} paymentReceipts={figures.receipts} />

            <SectionHead
                title='Dashboard'
                description={(
                    <span role='status'>
                        {period}
                        {loading ? ', updating...' : current && dash.updatedAt ? `, updated ${when(dash.updatedAt)}` : ''}
                    </span>
                )}
                actions={(
                    <>
                        <Button onClick={() => setPanel('receipts')} disabled={!ready}><IoReceiptOutline /> Payment receipts</Button>
                        <Button variant='primary' onClick={dash.refresh} disabled={loading}><IoRefresh /> {loading ? 'Loading...' : 'Refresh'}</Button>
                    </>
                )}
            />

            <section className={`dash-filters${filtersOpen ? ' is-open' : ''}`} aria-label='Filters'>
                <div className='dash-periods'>
                    <div className='dash-switch' role='group' aria-label='Period'>
                        {PERIODS.map(([key, text]) => (
                            <button key={key} type='button' aria-pressed={chosen === key} disabled={dash.currentDayOnly && key !== 'today'} onClick={() => dash.pickPeriod(key)}>{text}</button>
                        ))}
                    </div>
                    <select className='ux-input' aria-label='Period' value={chosen} disabled={dash.currentDayOnly} onChange={(event) => event.target.value && dash.pickPeriod(event.target.value)}>
                        {!chosen ? <option value=''>{period}</option> : null}
                        {PERIODS.map(([key, text]) => <option key={key} value={key}>{text}</option>)}
                    </select>
                    <Button className='dash-more' aria-expanded={filtersOpen} onClick={() => setFiltersOpen((open) => !open)}><IoOptionsOutline /> Filters{narrowed ? ` (${narrowed})` : ''}</Button>
                </div>
                <div className='dash-filter-fields'>
                    <Field label='From'><input type='date' value={filters.draftFromDate} disabled={dash.currentDayOnly} onChange={(event) => dash.setDraftFromDate(event.target.value)} /></Field>
                    <Field label='To'><input type='date' value={filters.draftToDate} disabled={dash.currentDayOnly} onChange={(event) => dash.setDraftToDate(event.target.value)} /></Field>
                    <Button disabled={!filters.draftFromDate || !filters.draftToDate || wrongWay || !datesChanged} onClick={dash.applyDates}>Apply dates</Button>
                    {select('Location', filters.locationFilter, dash.setLocationFilter, dash.locationOptions.map((place) => [place, place]))}
                    {select('Product', filters.productFilter, dash.setProductFilter, dash.productOptions.map((item) => [item.value, item.label]))}
                    {select('Employee', filters.employeeFilter, dash.setEmployeeFilter, dash.employeeOptions.map((item) => [item.value, item.label]))}
                    <Field label='Season'>
                        <select value={filters.seasonFilter} disabled={dash.currentDayOnly} onChange={(event) => dash.pickSeason(event.target.value)}>
                            <option value=''>All</option>
                            {QUARTERS.map(([key, text]) => <option key={key} value={key}>{text}</option>)}
                        </select>
                    </Field>
                    <Button variant='quiet' onClick={dash.clearFilters}>Clear all filters</Button>
                </div>
                {wrongWay ? <p className='dash-filter-note is-bad' role='alert'>The end date is before the start date.</p> : null}
                {dash.currentDayOnly ? <p className='dash-filter-note'>Your access covers the current day only, so the dates are fixed.</p> : null}
            </section>

            {error && ready ? (
                <Notice tone='warn' title={current ? 'These are the last figures saved on this device' : 'The figures for this choice could not be loaded'} action={<Button small onClick={dash.retry}>Try again</Button>}>{error}</Notice>
            ) : null}
            {saveError ? <Notice tone='warn' title='Download'>{saveError}</Notice> : null}

            {error && !current ? <Card className='dash-gap'><LoadFailed onRetry={dash.retry}>{error}</LoadFailed></Card> : (
                // While another choice loads, the figures of the last one stay, faded.
                <div className={`dash-body${ready && !current ? ' is-stale' : ''}`} aria-busy={loading}>
                    <section aria-label='Financial overview'>
                        <div className='dash-section-head'>
                            <h3 className='ux-section'>Financial overview</h3>
                            {dash.currentDayOnly ? null : (
                                <div className='dash-compare'><Switch label={dash.comparing ? `Compared with ${rangeText(dash.before.from, dash.before.to)}` : 'Compare with the period before'} checked={dash.comparing} onChange={(event) => dash.setComparing(event.target.checked)} /></div>
                            )}
                            <div className='ux-actions'>{downloads('summary')}</div>
                        </div>
                        <div className='ux-stats is-headline dash-headline'>
                            <RevenueTile revenue={revenue} parts={revenueParts(kpis)} other={figures.otherRevenue} byIndustry={kpis.otherRevenueAmount !== undefined} split={figures.revenuePaid} staffDebt={staffDebt.shown} loading={!ready} change={change('', 'up', revenueOf)} />
                            <Stat label='Cost of goods sold' value={money(costOf(kpis))} loading={!ready} change={change('', '', costOf)} note={share(costOf(kpis))} rows={expected.show && !filters.locationFilter && !filters.productFilter && !filters.employeeFilter ? [[EXPECTED_LABEL, money(expected.between(filters.fromDate, filters.toDate).sales)]] : undefined} onOpen={opens('inventory')} />
                            <Stat label='Stock adjustments' value={kpis.stockAdjustments === undefined ? '-' : money(kpis.stockAdjustments)} loading={!ready} change={kpis.stockAdjustments === undefined ? null : change('stockAdjustments')} note={kpis.stockAdjustments === undefined ? 'Counted in cost of goods sold' : kpis.stockAdjustments < 0 ? 'Stock added, so it raises profit' : 'Counts, write-offs and variances'} onOpen={opens('inventory')} />
                            <Stat label='Gross profit' value={money(kpis.grossProfit)} loading={!ready} tone={Number(kpis.grossProfit || 0) < 0 ? 'bad' : ''} change={change('grossProfit', 'up')} note={share(kpis.grossProfit)} />
                            <Stat label='Total expenses' value={money(kpis.expensesAmount)} loading={!ready} change={change('expensesAmount', 'down')} note={share(kpis.expensesAmount)} onOpen={opens('expenses')} />
                            <Stat label='Net profit' value={money(kpis.netProfit)} loading={!ready} tone={Number(kpis.netProfit || 0) < 0 ? 'bad' : 'good'} change={change('netProfit', 'up')} note={share(kpis.netProfit)} />
                        </div>
                    </section>

                    {industrySection}
                    {leadWith(DASH_BLOCKS, layout?.dashboard?.blocks).map((key) => <Fragment key={key}>{blocksOf[key]}</Fragment>)}
                </div>
            )}

            {panel === 'stock' ? (
                <SlideOver wide title={`Low stock at ${stockAt}`} subtitle={plural(stockRows.length, 'item')} onClose={() => setPanel('')} footer={<>{orderButton}<Button variant='primary' onClick={() => setPanel('')}>Close</Button></>}>
                    <Field label='Location'>
                        <select value={stockAt} onChange={(event) => setStockAt(event.target.value)}>
                            {stock.some(([place]) => place === stockAt) ? null : <option value={stockAt}>{stockAt}</option>}
                            {stock.map(([place, rows]) => <option key={place} value={place}>{`${place} (${rows.length})`}</option>)}
                        </select>
                    </Field>
                    <div className='dash-panel-list'>
                        {stockRows.length ? (
                            <Paged rows={stockRows} label='low stock items' resetKey={stockAt}>{(shown) => (
                                <table className='ux-table'>
                                    <thead><tr><th>Product</th><th className='is-num'>In stock</th><th className='is-num'>Reorder at</th><th>Runs out in</th></tr></thead>
                                    <tbody>
                                        {shown.map((row, index) => (
                                            <tr key={`${row.productId}-${index}`}>
                                                <td><strong>{row.productName}</strong></td>
                                                <td data-label='In stock' className='is-num'>{count(row.currentStock)}</td>
                                                <td data-label='Reorder at' className='is-num'>{count(Math.ceil(row.threshold))}</td>
                                                <td data-label='Runs out in'>{runsOut(row.daysUntilStockout)}</td>
                                            </tr>
                                        ))}
                                    </tbody>
                                </table>
                            )}</Paged>
                        ) : dash.reorderLoad === 'loading' ? <Loading label='Checking stock' rows={4} /> : <Empty>Nothing here is low on stock any more.</Empty>}
                    </div>
                </SlideOver>
            ) : null}

            {panel === 'prices' ? (
                <SlideOver wide title='Priced below cost' subtitle='Each of these loses money when it is sold.' onClose={() => setPanel('')} footer={<>{opens('inventory') ? <Button onClick={opens('inventory')}>Open Inventory</Button> : null}<Button variant='primary' onClick={() => setPanel('')}>Close</Button></>}>
                    <Paged rows={belowCost} label='products priced below cost'>{(shown) => (
                        <table className='ux-table'>
                            <thead><tr><th>Product</th><th className='is-num'>Cost</th><th className='is-num'>Selling price</th><th className='is-num'>Loss per unit</th></tr></thead>
                            <tbody>
                                {shown.map((row) => (
                                    <tr key={row.id}>
                                        <td><strong>{row.name}</strong></td>
                                        <td data-label='Cost' className='is-num'>{money(row.cost)}</td>
                                        <td data-label='Selling price' className='is-num'>{money(row.price)}</td>
                                        <td data-label='Loss per unit' className='is-num'>{money(row.cost - row.price)}</td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    )}</Paged>
                </SlideOver>
            ) : null}
        </main>
    )
}

export default DashView
