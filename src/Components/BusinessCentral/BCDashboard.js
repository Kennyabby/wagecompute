import { useBCAccess } from './bcAccess'
import { Fragment, useCallback, useEffect, useRef, useState } from 'react'
import BCPreparing, { BCUpdating, usePreparingRetry } from './BCPreparing'
import { StatCard, StatCardGrid } from './bcUi'
import BCChart from './BCChart'
import BCFilterBar, { initialFilterValues } from './BCFilterBar'
import { formatKpi, formatValue, formatAgo } from './bcFormat'
import { Button, Loading, Notice, TableRoom } from '../Shared/ui/kit'

const describeChange = (change, comparedWith) => {
    if (change === null || change === undefined) return ''
    const direction = change > 0 ? 'Up' : change < 0 ? 'Down' : 'No change'
    const amount = change === 0 ? '' : ` ${Math.abs(change).toLocaleString(undefined, { maximumFractionDigits: 1 })}%`
    return `${direction}${amount} on the ${comparedWith.days} days before`
}

// `cost` marks a tile where a negative figure is not a mistake: it is a net
// credit, and the tile says so instead of leaving a minus sign unexplained.
const FINANCIAL = [
    { key: 'revenue', label: 'Total revenue' },
    { key: 'cogs', label: 'Cost of goods sold', sign: 'less', cost: true },
    { key: 'adjustments', label: 'Inventory adjustments', sign: 'less', cost: true, when: 'hasAdjustments', link: 'adjustmentsLink' },
    { key: 'otherCosts', label: 'Other costs', sign: 'less', cost: true, when: 'hasOtherCosts' },
    { key: 'grossProfit', label: 'Gross profit', sign: 'equals', result: true },
    { key: 'expenses', label: 'Total expenses', sign: 'less' },
    { key: 'netProfit', label: 'Net profit', sign: 'equals', result: true },
]
const SIGN = { less: 'less', equals: 'gives' }

/**
 * Revenue, cost of goods sold, gross profit, expenses and net profit from the
 * general ledger, in the order one leads to the next, followed by the steps
 * in full so the net profit can be traced back to what it is made of.
 */
// An answer kept from before figures carried a sign has only `amount`.
const signedOf = (figure) => (figure.signed === undefined ? figure.amount : figure.signed)

const FinancialSummary = ({ financial, comparedWith, onOpen, onOpenReport }) => {
    const [open, setOpen] = useState(false)
    // A chart with no cost-of-sales section goes straight from revenue to
    // expenses, and tiles for kinds of cost the chart does not have are left off.
    const cards = FINANCIAL.filter((card) => (financial.hasCostOfSales || (card.key !== 'cogs' && card.key !== 'grossProfit')) && (!card.when || financial[card.when]))
    // Each tile opens the accounts it is made of. An answer kept from before
    // tiles had links of their own falls back to the report it used to open.
    const openCard = (card) => {
        const target = financial.links?.[card.key] || (card.link && financial[card.link])
        if (target) onOpenReport(target.report, target.params)
        else onOpen()
    }
    return (
        <section className='bc-card bc-financial'>
            <header className='bc-chart-head'>
                <h3>Profit for the period</h3>
                <span className='bc-chart-actions'>
                    <button type='button' className='ux-btn is-quiet is-small' aria-expanded={open} onClick={() => setOpen((current) => !current)}>{open ? 'Hide the working' : 'How net profit was reached'}</button>
                    <button type='button' className='ux-btn is-quiet is-small' onClick={onOpen}>Open income statement</button>
                </span>
            </header>
            <div className='bc-financial-row'>
                {cards.map((card) => {
                    const value = financial[card.key]
                    const tone = card.result ? (value >= 0 ? 'bc-profit' : 'bc-loss') : ''
                    return (
                        <button key={card.key} type='button' className={`bc-financial-card ${card.result ? 'bc-financial-result' : ''}`} onClick={() => openCard(card)} title={card.link ? 'See the positive and negative postings, account by account' : 'Open the income statement for this period'}>
                            {card.sign && <span className='bc-financial-sign' aria-hidden='true'>{card.sign === 'less' ? '\u2212' : '='}</span>}
                            <span className='bc-th-label'>{card.sign ? <span className='bc-visually-hidden'>{SIGN[card.sign]} </span> : null}{card.label}</span>
                            <strong className={`bc-financial-amount ${tone}`} title={formatValue(value, 'money')}>{formatKpi(value, 'money')}</strong>
                            <span className='bc-th-line'>
                                {card.key === 'grossProfit' ? `Margin ${formatValue(financial.grossMargin, 'percent')}` : ''}
                                {card.key === 'netProfit' ? `Margin ${formatValue(financial.netMargin, 'percent')}` : ''}
                                {card.cost && value < 0 ? 'A net credit: it adds to profit. ' : ''}
                                {card.key === 'adjustments' && financial.adjustmentClasses?.length
                                    ? financial.adjustmentClasses.map((entry) => `${entry.label}: ${Number(entry.amount).toLocaleString(undefined, { maximumFractionDigits: 0 })}`).join('; ')
                                    : (card.key === 'adjustments' ? 'Click for positive, negative and detail' : '')}
                                {card.key !== 'grossProfit' && card.key !== 'netProfit' && card.key !== 'adjustments' ? describeChange(financial.change?.[card.key], comparedWith) : ''}
                            </span>
                        </button>
                    )
                })}
            </div>
            {open && (
                <TableRoom>
                    <table className='ux-table bc-working bc-dashboard-table'>
                        <thead><tr><th>Step</th><th>Made up of</th><th className='is-num'>Amount</th></tr></thead>
                        <tbody>
                            {financial.steps.map((step, index) => [
                                <tr key={`step-${index}`} className={step.kind === 'subtotal' || step.kind === 'total' ? 'bc-row-strong' : ''}>
                                    <td data-label='Step'>{step.kind === 'less' ? 'Less: ' : (step.kind === 'income' ? '' : 'Gives: ')}{step.label}</td>
                                    <td data-label='Made up of' />
                                    <td data-label='Amount' className={`is-num ${step.kind === 'total' || step.kind === 'subtotal' ? (signedOf(step) >= 0 ? 'bc-pos' : 'bc-neg') : ''}`}>
                                        {/* A cost is in brackets. A cost that came out negative is a credit, shown with a plus. */}
                                        {step.kind === 'less' ? (signedOf(step) < 0 ? `+${formatValue(-signedOf(step), 'money')}` : `(${formatValue(signedOf(step), 'money')})`) : formatValue(signedOf(step), 'money')}
                                    </td>
                                </tr>,
                                ...(step.parts.length > 1 ? step.parts.map((part) => (
                                    <tr key={`part-${index}-${part.no}`} className='bc-working-part'>
                                        <td data-label='Step' />
                                        <td data-label='Made up of'>{part.label}</td>
                                        <td data-label='Amount' className='is-num'>{formatValue(signedOf(part), 'money')}</td>
                                    </tr>
                                )) : []),
                            ])}
                        </tbody>
                    </table>
                    <p className='bc-muted'>From the general ledger. Open the income statement to see every account, and click a figure there for its entries.</p>
                </TableRoom>
            )}
        </section>
    )
}

const MONTH_NAMES = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']
const MONTHLY_COLUMNS = [
    { key: 'revenue', label: 'Revenue' },
    { key: 'cogs', label: 'Cost of goods sold' },
    { key: 'adjustments', label: 'Inventory adjustments', optional: true },
    { key: 'otherCosts', label: 'Other costs', optional: true },
    { key: 'grossProfit', label: 'Gross profit' },
    { key: 'expenses', label: 'Expenses' },
    { key: 'netProfit', label: 'Net profit' },
]

/**
 * Revenue, cost of goods sold, expenses and net profit month by month for
 * one year, as a chart and as a table. Clicking a year shows that year,
 * with the dashboard's branch filter still applied.
 */
const MonthlyPerformance = ({ api, monthly, branches }) => {
    const [year, setYear] = useState(monthly.year)
    const [rowsByYear, setRowsByYear] = useState(() => (Array.isArray(monthly.rows) ? { [monthly.year]: monthly.rows } : {}))
    const [rows, setRows] = useState(() => monthly.rows || [])
    const [loading, setLoading] = useState(() => !Array.isArray(monthly.rows))
    const [error, setError] = useState('')
    const { preparing, awaitData } = usePreparingRetry()
    const selectedYear = useRef(monthly.year)

    const loadYear = useCallback(async (next, isActive = () => true) => {
        setError('')
        setLoading(true)
        try {
            const show = (nextRows) => {
                if (!isActive()) return
                setRowsByYear((current) => ({ ...current, [next]: nextRows }))
                if (selectedYear.current === next) setRows(nextRows)
            }
            const response = await awaitData(() => api.getMonthly({ year: next, branches }), (fresh) => show(fresh.monthly.rows))
            show(response.monthly.rows)
        } catch (failure) {
            if (isActive()) setError(failure.message)
        } finally {
            if (isActive()) setLoading(false)
        }
    }, [api, branches, awaitData])

    useEffect(() => {
        if (Array.isArray(monthly.rows)) return undefined
        let active = true
        loadYear(monthly.year, () => active)
        return () => { active = false }
    }, [loadYear, monthly.year, monthly.rows])

    const choose = (next) => {
        if (next === year || loading) return
        selectedYear.current = next
        setYear(next)
        setError('')
        if (Object.prototype.hasOwnProperty.call(rowsByYear, next)) { setRows(rowsByYear[next]); return }
        setRows([])
        loadYear(next)
    }

    // Columns for kinds of cost this company never posts are left out.
    const columns = MONTHLY_COLUMNS.filter((column) => !column.optional || rows.some((row) => row[column.key]))
    const totals = Object.fromEntries(columns.map((column) => [column.key, rows.reduce((sum, row) => sum + (row[column.key] || 0), 0)]))
    const withAdjustments = columns.some((column) => column.key === 'adjustments')
    const chart = {
        key: 'monthly',
        title: `Monthly performance, ${year}`,
        type: 'bar',
        wide: true,
        xKey: 'period',
        format: 'money',
        series: [{ key: 'revenue', label: 'Revenue' }, { key: 'cogs', label: 'Cost of goods sold' }, ...(withAdjustments ? [{ key: 'adjustments', label: 'Inventory adjustments' }] : []), { key: 'expenses', label: 'Expenses' }, { key: 'netProfit', label: 'Net profit' }],
        data: rows.map((row) => ({ period: row.month, revenue: row.revenue, cogs: row.cogs, ...(withAdjustments ? { adjustments: row.adjustments } : {}), expenses: row.expenses, netProfit: row.netProfit })),
    }
    return (
        <section className='bc-card bc-monthly'>
            <header className='bc-chart-head'>
                <h3>Monthly performance</h3>
                <div className='bc-year-picker' role='group' aria-label='Year'>
                    {monthly.years.map((entry) => (
                        <button key={entry} type='button' className={entry === year ? 'active' : ''} aria-pressed={entry === year} disabled={loading} onClick={() => choose(entry)}>{entry}</button>
                    ))}
                </div>
            </header>
            {error && <Notice tone='warn' title='The monthly figures could not be loaded' action={<Button small onClick={() => loadYear(year)}>Try again</Button>}>{error}</Notice>}
            <BCPreparing progress={preparing} />
            {loading && !Object.prototype.hasOwnProperty.call(rowsByYear, year) ? (
                <Loading label='Loading monthly performance' />
            ) : error && !Object.prototype.hasOwnProperty.call(rowsByYear, year) ? (
                <p className='ux-empty' role='status'>Monthly performance could not be loaded.</p>
            ) : (
                <div className={loading ? 'bc-stale' : ''}>
                    <BCChart chart={chart} />
                    <TableRoom>
                        <table className='ux-table bc-dashboard-table'>
                            <thead><tr><th>Month</th>{columns.map((column) => <th key={column.key} className='is-num'>{column.label}</th>)}</tr></thead>
                            <tbody>
                                {rows.map((row) => (
                                    <tr key={row.month}>
                                        <td data-label='Month'>{MONTH_NAMES[Number(row.month.slice(5, 7)) - 1]} {row.month.slice(0, 4)}</td>
                                        {columns.map((column) => <td key={column.key} data-label={column.label} className={`is-num ${column.key === 'netProfit' || column.key === 'grossProfit' ? (row[column.key] < 0 ? 'bc-neg' : '') : ''}`}>{formatValue(row[column.key], 'money')}</td>)}
                                    </tr>
                                ))}
                                {rows.length === 0 && <tr><td colSpan={columns.length + 1} className='ux-empty'>Nothing was posted in {year}.</td></tr>}
                            </tbody>
                            {rows.length > 0 && (
                                <tfoot>
                                    <tr><td data-label='Month'>Total for {year}</td>{columns.map((column) => <td key={column.key} data-label={column.label} className='is-num'>{formatValue(totals[column.key], 'money')}</td>)}</tr>
                                </tfoot>
                            )}
                        </table>
                    </TableRoom>
                </div>
            )}
        </section>
    )
}

const BLOCK_LABELS = {
    'section:profit': 'Profit for the period',
    'section:frequent': 'Your most opened reports',
    'section:tiles': 'Tiles',
    'section:mainChart': 'Main chart',
    'section:monthly': 'Monthly performance',
    'section:pinned': 'Your pinned reports',
    'section:charts': 'Other charts',
    'section:lists': 'Reorder and idle stock lists',
}

// Everything on the dashboard that can be shown, hidden or moved.
const allBlocks = (dashboard) => [
    { group: 'Sections', items: Object.entries(BLOCK_LABELS).map(([id, label]) => ({ id, label })) },
    { group: 'Tiles', items: (dashboard.kpis || []).map((kpi) => ({ id: `tile:${kpi.key}`, label: kpi.label })) },
    { group: 'Charts', items: (dashboard.charts || []).map((chart) => ({ id: `chart:${chart.key}`, label: chart.title || chart.key })) },
]

/**
 * Lets an admin choose what the dashboard shows and in what order, section
 * by section, tile by tile and chart by chart. Saved for everyone who opens
 * this connection's dashboard.
 */
const ArrangePanel = ({ blocks, layout, onSave, onClose }) => {
    const ordered = (items) => [...items].sort((a, b) => {
        const at = (id) => { const found = (layout.order || []).indexOf(id); return found === -1 ? 1000 + items.findIndex((item) => item.id === id) : found }
        return at(a.id) - at(b.id)
    })
    const [groups, setGroups] = useState(() => blocks.map((block) => ({ ...block, items: ordered(block.items) })))
    const [hidden, setHidden] = useState(() => new Set(layout.hidden || []))
    const move = (groupIndex, index, step) => setGroups(groups.map((group, at) => {
        if (at !== groupIndex) return group
        const items = [...group.items]
        const target = index + step
        if (target < 0 || target >= items.length) return group
        ;[items[index], items[target]] = [items[target], items[index]]
        return { ...group, items }
    }))
    const toggle = (id) => { const next = new Set(hidden); if (next.has(id)) next.delete(id); else next.add(id); setHidden(next) }
    return (
        <section className='bc-card'>
            <h3>Arrange the dashboard</h3>
            <p className='bc-muted'>Untick what should not show, and move things up or down. Saved for everyone who opens this dashboard.</p>
            <div className='bc-arrange'>
                {groups.map((group, groupIndex) => (
                    <div key={group.group}>
                        <h4>{group.group}</h4>
                        <ul className='bc-arrange-list'>
                            {group.items.map((item, index) => (
                                <li key={item.id}>
                                    <label className='bc-einv-switch'><input type='checkbox' checked={!hidden.has(item.id)} onChange={() => toggle(item.id)} /><span>{item.label}</span></label>
                                    <span className='bc-arrange-moves'>
                                        <button type='button' className='ux-btn' aria-label={`Move ${item.label} up`} disabled={index === 0} onClick={() => move(groupIndex, index, -1)}>Up</button>
                                        <button type='button' className='ux-btn' aria-label={`Move ${item.label} down`} disabled={index === group.items.length - 1} onClick={() => move(groupIndex, index, 1)}>Down</button>
                                    </span>
                                </li>
                            ))}
                        </ul>
                    </div>
                ))}
            </div>
            <div className='bc-einv-actions'>
                <button type='button' className='ux-btn is-primary' onClick={() => onSave({ hidden: [...hidden], order: groups.flatMap((group) => group.items.map((item) => item.id)) })}>Save the layout</button>
                <button type='button' className='ux-btn' onClick={() => onSave({ hidden: [], order: [] })}>Back to the standard layout</button>
                <button type='button' className='ux-btn' onClick={onClose}>Cancel</button>
            </div>
        </section>
    )
}

const BCDashboard = ({ api, lookups, lastSyncedAt, syncedAt, live, canManage, onOpenReport, onLoaded, onDiscovered }) => {
    const { can, canTab, limits } = useBCAccess()
    const filters = [
        { key: 'dateRange', type: 'dateRange', label: 'Period' },
        { key: 'locations', type: 'multi', label: 'Location', lookup: 'locations' },
        ...(lookups?.hasBranch ? [{ key: 'branches', type: 'multi', label: 'Branch', lookup: 'branches' }] : []),
    ]
    const [values, setValues] = useState(() => initialFilterValues(filters, limits))
    const [dashboard, setDashboard] = useState(null)
    const [loading, setLoading] = useState(false)
    const [error, setError] = useState('')
    const { preparing, updating, awaitData } = usePreparingRetry()
    const onLoadedRef = useRef(onLoaded)
    onLoadedRef.current = onLoaded
    const [discovering, setDiscovering] = useState(false)
    // Which blocks, tiles and charts show, and in what order, as an admin
    // arranged them. Empty means the dashboard as it comes.
    const [layout, setLayout] = useState({ hidden: [], order: [] })
    const [arranging, setArranging] = useState(false)
    useEffect(() => {
        let active = true
        api.getDashboardLayout?.().then((response) => { if (active && response?.layout) setLayout(response.layout) }).catch(() => {})
        return () => { active = false }
    }, [api])
    const saveLayout = async (next) => {
        try {
            const response = await api.saveDashboardLayout(next)
            setLayout(response.layout)
            setArranging(false)
        } catch (failure) {
            setError(failure.message)
        }
    }
    const hidden = new Set(layout.hidden || [])
    const rank = (id, fallback) => { const at = (layout.order || []).indexOf(id); return at === -1 ? 1000 + fallback : at }
    const visible = (list, kind) => (list || []).map((entry, index) => ({ entry, index })).filter(({ entry }) => !hidden.has(`${kind}:${entry.key}`))
        .sort((a, b) => rank(`${kind}:${a.entry.key}`, a.index) - rank(`${kind}:${b.entry.key}`, b.index)).map(({ entry }) => entry)
    const orderBlocks = (blocks) => blocks.map((block, index) => ({ ...block, index })).filter((block) => !hidden.has(block.id) && block.node)
        .sort((a, b) => rank(a.id, a.index) - rank(b.id, b.index)).map((block) => <Fragment key={block.id}>{block.node}</Fragment>)
    const [discoverNote, setDiscoverNote] = useState('')
    // The reports this person opens most, offered first so they are a click away.
    const [frequent, setFrequent] = useState([])
    const seesReports = canTab('reports')
    useEffect(() => {
        if (!seesReports || !api.getFrequentReports) return undefined
        let active = true
        api.getFrequentReports().then((response) => { if (active) setFrequent(response.reports || []) }).catch(() => {})
        return () => { active = false }
    }, [api, seesReports])

    const load = useCallback(async (params) => {
        setLoading(true)
        setError('')
        try {
            const response = await awaitData(() => api.getDashboard(params), (fresh) => setDashboard(fresh.dashboard))
            setDashboard(response.dashboard)
            if (onLoadedRef.current) onLoadedRef.current()
        } catch (failure) {
            setError(failure.message)
        } finally {
            setLoading(false)
        }
    }, [api, awaitData])

    // Reload when a sync finishes, so the figures follow the data without a
    // manual refresh. `values` is read at that moment, not tracked, because
    // typing in a filter should not fetch until Apply is pressed.
    useEffect(() => {
        load(values)
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [load, lastSyncedAt])

    // Looks for newly published pages, then loads everything again so the
    // reports and tiles that were waiting for them appear.
    const discover = async () => {
        setDiscovering(true)
        setDiscoverNote('')
        const before = (dashboard?.missing || []).length
        try {
            await api.discover()
            if (onDiscovered) await onDiscovered()
            const response = await awaitData(() => api.getDashboard(values))
            setDashboard(response.dashboard)
            const found = before - (response.dashboard.missing || []).length
            setDiscoverNote(found > 0 ? `Found ${found} newly published ${found === 1 ? 'page' : 'pages'}.` : 'No newly published pages were found. Check the service name matches the one shown.')
        } catch (failure) {
            setDiscoverNote(failure.message)
        } finally {
            setDiscovering(false)
        }
    }

    const missing = dashboard?.missing || []
    const needed = missing.filter((entry) => !entry.optional)

    return (
        <div className='bc-page'>
            <BCFilterBar filters={filters} values={values} onChange={setValues} lookups={lookups} onSubmit={() => load(values)} submitLabel='Apply' busy={loading} />
            <p className='bc-muted bc-data-age'>
                {live ? 'Read live from Business Central.' : `Data as of the last sync: ${formatAgo(syncedAt)}.`}
                {' '}Click a tile or a chart to open the report behind it.
            </p>

            {error && <Notice tone='warn' title='The dashboard could not be loaded' action={<Button small onClick={() => load(values)}>Try again</Button>}>{error}</Notice>}
            <BCPreparing progress={preparing} />
            <BCUpdating since={updating} />
            {!dashboard && loading && !preparing && <Loading label='Loading the dashboard' />}

            {dashboard && missing.length > 0 && (
                <section className='bc-card bc-missing'>
                    <header className='bc-chart-head'>
                        <h3>{needed.length ? 'Pages to publish in Business Central' : 'Optional pages not published'}</h3>
                        {canManage && (
                            <button type='button' className='ux-btn is-primary' disabled={discovering} onClick={discover}>
                                {discovering ? 'Looking...' : 'Discover'}
                            </button>
                        )}
                    </header>
                    <p className='bc-muted'>
                        {needed.length ? 'Some reports are waiting for these.' : 'Every report can run. These add detail.'}
                        {' '}Publish each page as a web service under the name shown, then {canManage ? 'press Discover' : 'ask an admin to press Discover'}.
                    </p>
                    <TableRoom>
                        <table className='ux-table bc-dashboard-table'>
                            <thead><tr><th>Page</th><th>Table</th><th>Publish as (service name)</th><th>Needed for</th></tr></thead>
                            <tbody>
                                {missing.map((entry) => (
                                    <tr key={entry.key}>
                                        <td data-label='Page'>{entry.page || ''}</td>
                                        <td data-label='Table'>{entry.label}</td>
                                        <td data-label='Publish as'><code>{entry.service}</code></td>
                                        <td data-label='Needed for'>{entry.optional ? `Optional. ${entry.purpose}` : entry.reports.join(', ')}</td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </TableRoom>
                    {discoverNote && <p className='bc-muted' role='status'>{discoverNote}</p>}
                </section>
            )}

            {dashboard && (dashboard.notes || []).map((note) => <div key={note} className='ux-notice bc-notice'>{note}</div>)}

            {can('dashboard.arrange') && dashboard && (
                <div className='bc-einv-actions'>
                    <button type='button' className='ux-btn' aria-expanded={arranging} onClick={() => setArranging(!arranging)}>{arranging ? 'Close arranging' : 'Arrange dashboard'}</button>
                </div>
            )}
            {arranging && dashboard && <ArrangePanel blocks={allBlocks(dashboard)} layout={layout} onSave={saveLayout} onClose={() => setArranging(false)} />}

            {dashboard && orderBlocks([
                { id: 'section:frequent', node: frequent.length > 0 && (
                    <section className='bc-frequent' aria-label='Your most opened reports'>
                        <h3>Your most opened reports</h3>
                        <div className='bc-frequent-list'>
                            {frequent.map((report) => (
                                <button key={report.key} type='button' className='bc-card bc-frequent-card' title={report.description} onClick={() => onOpenReport(report.key, dashboard.params ? { from: dashboard.params.from, to: dashboard.params.to } : undefined)}>
                                    <strong>{report.title}</strong>
                                    <span className='bc-muted'>Opened {report.count} {report.count === 1 ? 'time' : 'times'}, last {formatAgo(report.lastAt)}</span>
                                </button>
                            ))}
                        </div>
                    </section>
                ) },
                { id: 'section:profit', node: dashboard.financial ? (
                <FinancialSummary financial={dashboard.financial} comparedWith={dashboard.comparedWith} onOpen={() => onOpenReport(dashboard.financial.link.report, dashboard.financial.link.params)} onOpenReport={onOpenReport} />
                ) : null },
                { id: 'section:tiles', node: (
                    <StatCardGrid min={170}>
                        {visible(dashboard.kpis, 'tile').map((kpi) => {
                            const card = (
                                <StatCard
                                    label={kpi.label}
                                    value={<span title={formatValue(kpi.value, kpi.format)}>{formatKpi(kpi.value, kpi.format)}</span>}
                                    description={kpi.hint || describeChange(kpi.change, dashboard.comparedWith)}
                                />
                            )
                            // A tile opens the report that breaks its figure down,
                            // with the dashboard's period and filters carried over.
                            return kpi.link ? (
                                <button key={kpi.key} type='button' className='bc-tile' title={`See what makes up ${kpi.label.toLowerCase()}`} onClick={() => onOpenReport(kpi.link.report, kpi.link.params)}>
                                    {card}
                                </button>
                            ) : <div key={kpi.key}>{card}</div>
                        })}
                    </StatCardGrid>
                ) },
                // The order down the page, unless an admin arranged it: the
                // main trend, the year month by month, pinned reports, then
                // the other charts and the lists.
                { id: 'section:mainChart', node: visible(dashboard.charts, 'chart').slice(0, 1).map((chart) => (
                        <BCChart key={chart.key} chart={chart} onOpen={chart.link ? () => onOpenReport(chart.link.report, chart.link.params) : undefined} />
                    )) },
                // Keyed by when the dashboard was built, so a reload starts it again on the dashboard's own year.
                { id: 'section:monthly', node: dashboard.monthly ? <MonthlyPerformance key={dashboard.generatedAt || 'monthly'} api={api} monthly={dashboard.monthly} branches={dashboard.params?.branches || []} /> : null },
                { id: 'section:pinned', node: (dashboard.pinned || []).length > 0 && (
                        <section className='bc-pinned'>
                            <h3>Your reports</h3>
                            {dashboard.pinned.map((pinned) => (
                                <div key={pinned.key} className='bc-card bc-pinned-report'>
                                    <header className='bc-chart-head'>
                                        <h4>{pinned.title}</h4>
                                        <button type='button' className='ux-btn is-quiet is-small' onClick={() => onOpenReport(pinned.key, { from: dashboard.params.from, to: dashboard.params.to })}>Open report</button>
                                    </header>
                                    {pinned.note && <p className='bc-muted'>{pinned.note}</p>}
                                    {pinned.kpis.length > 0 && (
                                        <StatCardGrid min={170}>
                                            {pinned.kpis.map((kpi) => <StatCard key={kpi.key} label={kpi.label} value={<span title={formatValue(kpi.value, kpi.format)}>{formatKpi(kpi.value, kpi.format)}</span>} />)}
                                        </StatCardGrid>
                                    )}
                                    {pinned.charts.map((chart) => <BCChart key={chart.key} chart={chart} />)}
                                    {!pinned.kpis.length && !pinned.charts.length && !pinned.note && <p className='bc-muted'>This report has no tiles or chart. Add some in the report builder to see them here.</p>}
                                </div>
                            ))}
                        </section>
                    ) },
                { id: 'section:charts', node: visible(dashboard.charts, 'chart').length > 1 && (
                        <div className='bc-chart-grid'>
                            {visible(dashboard.charts, 'chart').slice(1).map((chart) => (
                                <BCChart key={chart.key} chart={chart} onOpen={chart.link ? () => onOpenReport(chart.link.report, chart.link.params) : undefined} />
                            ))}
                        </div>
                    ) },
                { id: 'section:lists', node: (
                    <div className='bc-chart-grid'>
                        <section className='bc-card'>
                            <header className='bc-chart-head'>
                                <h3>At or below reorder point</h3>
                                <button type='button' className='ux-btn is-quiet is-small' onClick={() => onOpenReport('reorder')}>Reorder suggestions</button>
                            </header>
                            {dashboard.lists.lowStock.length === 0 ? (
                                <p className='ux-empty'>No item is at or below its reorder point. Items without a reorder point on the item card are not checked.</p>
                            ) : (
                                <TableRoom>
                                    <table className='ux-table bc-dashboard-table bc-low-stock-table'>
                                        <thead><tr><th>Item</th><th className='is-num'>On hand</th><th className='is-num'>Reorder point</th></tr></thead>
                                        <tbody>
                                            {dashboard.lists.lowStock.map((item) => (
                                                <tr key={item.itemNo}>
                                                    <td data-label='Item'>{item.description}<span className='bc-sub'>{item.itemNo}</span></td>
                                                    <td data-label='On hand' className='is-num'>{formatValue(item.onHand, 'qty')}</td>
                                                    <td data-label='Reorder point' className='is-num'>{formatValue(item.reorderPoint, 'qty')}</td>
                                                </tr>
                                            ))}
                                        </tbody>
                                    </table>
                                </TableRoom>
                            )}
                        </section>

                        <section className='bc-card'>
                            <header className='bc-chart-head'>
                                <h3>Stock with no sales or consumption in the period</h3>
                                <button type='button' className='ux-btn is-quiet is-small' onClick={() => onOpenReport('velocity')}>Item velocity</button>
                            </header>
                            {dashboard.lists.idleStock.length === 0 ? (
                                <p className='ux-empty'>Every item in stock moved during this period.</p>
                            ) : (
                                <TableRoom>
                                    <table className='ux-table bc-dashboard-table bc-idle-table'>
                                        <thead><tr><th>Item</th><th className='is-num'>On hand</th><th className='is-num'>Value</th><th>Last moved out</th></tr></thead>
                                        <tbody>
                                            {dashboard.lists.idleStock.map((item) => (
                                                <tr key={item.itemNo}>
                                                    <td data-label='Item'>{item.description}<span className='bc-sub'>{item.itemNo}</span></td>
                                                    <td data-label='On hand' className='is-num'>{formatValue(item.onHand, 'qty')}</td>
                                                    <td data-label='Value' className='is-num'>{formatValue(item.value, 'money')}</td>
                                                    <td data-label='Last moved out'>{item.lastOut || 'Never'}</td>
                                                </tr>
                                            ))}
                                        </tbody>
                                    </table>
                                </TableRoom>
                            )}
                        </section>
                    </div>
                ) },
            ])}
        </div>
    )
}

export default BCDashboard
