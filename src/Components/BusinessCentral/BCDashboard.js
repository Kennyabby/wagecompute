import { useBCAccess } from './bcAccess'
import { Fragment, useCallback, useContext, useEffect, useRef, useState } from 'react'
import ContextProvider from '../../Resources/ContextProvider'
import { companyInfoFrom } from './bcExport'
import { letterheadFor } from '../../utils/exportAddress'
import { readUrl, updateUrl } from './bcUrl'
import BCPreparing, { BCUpdating, usePreparingRetry } from './BCPreparing'
import { StatCard, StatCardGrid } from './bcUi'
import BCChart from './BCChart'
import BCFilterBar, { initialFilterValues } from './BCFilterBar'
import { formatKpi, formatValue, formatAgo } from './bcFormat'
import { Button, Loading, Notice, TableRoom } from '../Shared/ui/kit'
import { AskEpsilonButton } from '../Epsilon/askEpsilon'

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
// The period, branches and locations a question to Epsilon is about. A
// dashboard kept from before it carried its own params has none to give.
const scopeText = (params) => {
    const asked = params || {}
    return [
        asked.from && asked.to ? ` for ${asked.from} to ${asked.to}` : '',
        asked.branches?.length ? `, branch ${asked.branches.join(', ')}` : '',
        asked.locations?.length ? `, location ${asked.locations.join(', ')}` : '',
    ].join('')
}

const signedOf = (figure) => (figure.signed === undefined ? figure.amount : figure.signed)

const FinancialSummary = ({ financial, comparedWith, period, onOpen, onOpenReport }) => {
    const [open, setOpen] = useState(false)
    // A step of the working, or one part of it, opens just the accounts it
    // is made of. An answer kept from before steps knew their accounts
    // shows them as plain text.
    const openStep = (step, accounts) => {
        if (!step.section) return
        onOpenReport('accountSection', { from: period.from, to: period.to, branches: period.branches || [], section: step.section, ...(accounts?.length ? { accounts } : {}) })
    }
    const drill = (step, accounts, text, label) => (step.section
        ? <button type='button' className='bc-drill' title={`Open the accounts behind ${label}`} onClick={() => openStep(step, accounts)}>{text}</button>
        : text)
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
                                    <td data-label='Step'>{step.kind === 'less' ? 'Less: ' : (step.kind === 'income' ? '' : 'Gives: ')}{drill(step, step.accounts, step.label, step.label.toLowerCase())}</td>
                                    <td data-label='Made up of' />
                                    <td data-label='Amount' className={`is-num ${step.kind === 'total' || step.kind === 'subtotal' ? (signedOf(step) >= 0 ? 'bc-pos' : 'bc-neg') : ''}`}>
                                        {/* A cost is in brackets. A cost that came out negative is a credit, shown with a plus. */}
                                        {drill(step, step.accounts, step.kind === 'less' ? (signedOf(step) < 0 ? `+${formatValue(-signedOf(step), 'money')}` : `(${formatValue(signedOf(step), 'money')})`) : formatValue(signedOf(step), 'money'), step.label.toLowerCase())}
                                    </td>
                                </tr>,
                                ...(step.parts.length > 1 ? step.parts.map((part) => (
                                    <tr key={`part-${index}-${part.no}`} className='bc-working-part'>
                                        <td data-label='Step' />
                                        <td data-label='Made up of'>{drill(step, part.accounts, part.label, part.label.toLowerCase())}</td>
                                        <td data-label='Amount' className='is-num'>{drill(step, part.accounts, formatValue(signedOf(part), 'money'), part.label.toLowerCase())}</td>
                                    </tr>
                                )) : []),
                            ])}
                        </tbody>
                    </table>
                    <p className='bc-muted'>From the general ledger. Click a step or a part of it to see its accounts, and a figure there for its entries.</p>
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
// The first and last day of a month written as 2026-09.
const monthRange = (month) => {
    const [year, number] = month.split('-').map(Number)
    return { from: `${month}-01`, to: new Date(Date.UTC(year, number, 0)).toISOString().slice(0, 10) }
}

const MonthlyPerformance = ({ api, monthly, branches, onOpenReport, onShown }) => {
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

    // What is on screen, for the printout.
    useEffect(() => { if (onShown) onShown({ year, rows }) }, [onShown, year, rows])

    // Each month opens its income statement, and each figure the accounts it
    // is made of. The column keys are the sections of the Profit and Loss
    // Accounts report.
    const openMonth = (month) => onOpenReport('incomeStatement', { ...monthRange(month), branches })
    const openFigure = (range, key) => onOpenReport('accountSection', { ...range, branches, section: key })
    const yearRange = { from: `${year}-01-01`, to: `${year}-12-31` }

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
        link: { report: 'profitByPeriod', params: { ...yearRange, branches } },
        data: rows.map((row) => ({
            period: row.month, revenue: row.revenue, cogs: row.cogs, ...(withAdjustments ? { adjustments: row.adjustments } : {}), expenses: row.expenses, netProfit: row.netProfit,
            link: { report: 'incomeStatement', params: { ...monthRange(row.month), branches } },
            links: Object.fromEntries(['revenue', 'cogs', 'adjustments', 'expenses', 'netProfit'].map((key) => [key, { report: 'accountSection', params: { ...monthRange(row.month), branches, section: key } }])),
        })),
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
                    <BCChart chart={chart} onOpen={() => onOpenReport(chart.link.report, chart.link.params)} onOpenLink={(target) => onOpenReport(target.report, target.params)} />
                    <TableRoom>
                        <table className='ux-table bc-dashboard-table'>
                            <thead><tr><th>Month</th>{columns.map((column) => <th key={column.key} className='is-num'>{column.label}</th>)}</tr></thead>
                            <tbody>
                                {rows.map((row) => (
                                    <tr key={row.month}>
                                        <td data-label='Month'><button type='button' className='bc-drill' title='Open the income statement for this month' onClick={() => openMonth(row.month)}>{MONTH_NAMES[Number(row.month.slice(5, 7)) - 1]} {row.month.slice(0, 4)}</button></td>
                                        {columns.map((column) => (
                                            <td key={column.key} data-label={column.label} className={`is-num ${column.key === 'netProfit' || column.key === 'grossProfit' ? (row[column.key] < 0 ? 'bc-neg' : '') : ''}`}>
                                                <button type='button' className='bc-drill' title={`Open the accounts behind ${column.label.toLowerCase()}`} onClick={() => openFigure(monthRange(row.month), column.key)}>{formatValue(row[column.key], 'money')}</button>
                                            </td>
                                        ))}
                                    </tr>
                                ))}
                                {rows.length === 0 && <tr><td colSpan={columns.length + 1} className='ux-empty'>Nothing was posted in {year}.</td></tr>}
                            </tbody>
                            {rows.length > 0 && (
                                <tfoot>
                                    <tr>
                                        <td data-label='Month'><button type='button' className='bc-drill' title='Open the income statement for the year' onClick={() => onOpenReport('incomeStatement', { ...yearRange, branches })}>Total for {year}</button></td>
                                        {columns.map((column) => <td key={column.key} data-label={column.label} className='is-num'><button type='button' className='bc-drill' onClick={() => openFigure(yearRange, column.key)}>{formatValue(totals[column.key], 'money')}</button></td>)}
                                    </tr>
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
    'section:expenses': 'Expenses breakdown',
    'section:costOfSales': 'Cost of goods sold, how it was worked out',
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

const changeText = (change) => {
    if (change === null || change === undefined) return ''
    if (!change) return 'No change'
    return `${change > 0 ? 'Up' : 'Down'} ${Math.abs(change).toLocaleString(undefined, { maximumFractionDigits: 1 })}%`
}

/**
 * Expenses for the period as the chart of accounts groups them, as a chart
 * and as tables, with the largest accounts. Every bar, group and account
 * opens the accounts behind it, and that report's total is the figure.
 */
const ExpensesBreakdown = ({ expenses, comparedWith, onOpenLink }) => {
    const compare = expenses.groups.some((group) => group.before !== undefined)
    const head = (label) => (compare ? [label, 'Amount', 'Share', `${comparedWith.days} days before`, 'Change'] : [label, 'Amount', 'Share'])
    return (
        <section className='bc-card bc-breakdown'>
            <header className='bc-chart-head'>
                <h3>Where the money goes: expenses</h3>
                <span className='bc-chart-actions'>
                    <button type='button' className='ux-btn is-quiet is-small' onClick={() => onOpenLink(expenses.link)}>Open every expense account</button>
                </span>
            </header>
            <p className='bc-muted'>
                Total expenses {formatValue(expenses.total, 'money')}{expenses.ofRevenue !== null ? `, ${formatValue(expenses.ofRevenue, 'percent')} of revenue` : ''}.
                {' '}Grouped the way the chart of accounts groups them. Click a bar, a group or an account for its accounts and entries.
            </p>
            {expenses.groups.length === 0 ? <p className='ux-empty'>No expenses were posted in this period.</p> : (
                <>
                    <div className='bc-breakdown-grid'>
                        <BCChart plain chart={expenses.chart} onOpen={() => onOpenLink(expenses.chart.link)} onOpenLink={onOpenLink} />
                        <TableRoom>
                            <table className='ux-table bc-dashboard-table'>
                                <thead><tr>{head('Group').map((label, index) => <th key={label} className={index ? 'is-num' : ''}>{label}</th>)}</tr></thead>
                                <tbody>
                                    {expenses.groups.map((group) => (
                                        <tr key={group.label}>
                                            <td data-label='Group'><button type='button' className='bc-drill' onClick={() => onOpenLink(group.link)}>{group.label}</button></td>
                                            <td data-label='Amount' className='is-num'><button type='button' className='bc-drill' onClick={() => onOpenLink(group.link)}>{formatValue(group.amount, 'money')}</button></td>
                                            <td data-label='Share' className='is-num'>{formatValue(group.share, 'percent')}</td>
                                            {compare && <td data-label='Before' className='is-num'>{formatValue(group.before, 'money')}</td>}
                                            {compare && <td data-label='Change' className='is-num'>{changeText(group.change)}</td>}
                                        </tr>
                                    ))}
                                </tbody>
                            </table>
                        </TableRoom>
                    </div>
                    <div className='bc-breakdown-part'>
                        <h4>Largest expense accounts</h4>
                        <TableRoom>
                            <table className='ux-table bc-dashboard-table'>
                                <thead><tr>{['Account', 'Group', 'Amount', 'Share', ...(compare ? [`${comparedWith.days} days before`, 'Change'] : [])].map((label, index) => <th key={label} className={index > 1 ? 'is-num' : ''}>{label}</th>)}</tr></thead>
                                <tbody>
                                    {expenses.accounts.map((account) => (
                                        <tr key={account.no}>
                                            <td data-label='Account'><button type='button' className='bc-drill' onClick={() => onOpenLink(account.link)}>{account.name} ({account.no})</button></td>
                                            <td data-label='Group'>{account.group}</td>
                                            <td data-label='Amount' className='is-num'><button type='button' className='bc-drill' onClick={() => onOpenLink(account.link)}>{formatValue(account.amount, 'money')}</button></td>
                                            <td data-label='Share' className='is-num'>{formatValue(account.share, 'percent')}</td>
                                            {compare && <td data-label='Before' className='is-num'>{formatValue(account.before, 'money')}</td>}
                                            {compare && <td data-label='Change' className='is-num'>{changeText(account.change)}</td>}
                                        </tr>
                                    ))}
                                </tbody>
                            </table>
                        </TableRoom>
                    </div>
                </>
            )}
        </section>
    )
}

const SIGN_TEXT = { start: '', add: 'Add', less: 'Less', result: 'Gives' }

/**
 * Cost of goods sold, worked out from the item ledger line by line, set
 * beside what the general ledger carries, with the items that cost the most.
 */
const CostOfSalesBreakdown = ({ costOfSales, onOpenLink }) => {
    const { ledger } = costOfSales
    return (
        <section className='bc-card bc-breakdown'>
            <header className='bc-chart-head'>
                <h3>Cost of goods sold: how it was worked out</h3>
                <span className='bc-chart-actions'>
                    {ledger && <button type='button' className='ux-btn is-quiet is-small' onClick={() => onOpenLink(ledger.link)}>Open the cost of goods sold accounts</button>}
                </span>
            </header>
            <p className='bc-muted'>{costOfSales.note}</p>
            <div className='bc-breakdown-grid'>
                <div className='bc-breakdown-part'>
                    <h4>From the item ledger, at cost</h4>
                    <TableRoom>
                        <table className='ux-table bc-dashboard-table bc-working'>
                            <thead><tr><th>Step</th><th>What</th><th className='is-num'>Amount</th></tr></thead>
                            <tbody>
                                {costOfSales.lines.map((line) => (
                                    <tr key={line.key} className={line.sign === 'result' ? 'bc-row-strong' : ''}>
                                        <td data-label='Step'>{SIGN_TEXT[line.sign]}</td>
                                        <td data-label='What'>
                                            <button type='button' className='bc-drill' onClick={() => onOpenLink(line.link)}>{line.label}</button>
                                            {line.note && <span className='bc-sub'>{line.note}</span>}
                                        </td>
                                        <td data-label='Amount' className='is-num'><button type='button' className='bc-drill' onClick={() => onOpenLink(line.link)}>{formatValue(line.amount, 'money')}</button></td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </TableRoom>
                </div>
                {ledger && (
                    <div className='bc-breakdown-part'>
                        <h4>In the general ledger</h4>
                        <TableRoom>
                            <table className='ux-table bc-dashboard-table'>
                                <thead><tr><th>Account</th><th className='is-num'>Amount</th></tr></thead>
                                <tbody>
                                    {ledger.accounts.map((account) => (
                                        <tr key={account.no}>
                                            <td data-label='Account'><button type='button' className='bc-drill' onClick={() => onOpenLink(account.link)}>{account.name} ({account.no})</button></td>
                                            <td data-label='Amount' className='is-num'><button type='button' className='bc-drill' onClick={() => onOpenLink(account.link)}>{formatValue(account.amount, 'money')}</button></td>
                                        </tr>
                                    ))}
                                    {ledger.accounts.length === 0 && <tr><td colSpan={2} className='ux-empty'>Nothing was posted to these accounts in the period.</td></tr>}
                                </tbody>
                                <tfoot>
                                    <tr><td>Cost of goods sold in the income statement</td><td className='is-num'><button type='button' className='bc-drill' onClick={() => onOpenLink(ledger.link)}>{formatValue(ledger.cogs, 'money')}</button></td></tr>
                                    <tr><td>Difference from the item ledger</td><td className='is-num'>{formatValue(ledger.difference, 'money')}</td></tr>
                                </tfoot>
                            </table>
                        </TableRoom>
                        <p className='bc-muted'>{ledger.explanation}</p>
                    </div>
                )}
            </div>
            {costOfSales.items.length > 0 && (
                <div className='bc-breakdown-grid'>
                    <BCChart plain chart={costOfSales.chart} onOpen={() => onOpenLink(costOfSales.chart.link)} onOpenLink={onOpenLink} />
                    <TableRoom>
                        <table className='ux-table bc-dashboard-table'>
                            <thead><tr><th>Item</th><th className='is-num'>Cost of items sold</th><th className='is-num'>Sales</th><th className='is-num'>Margin</th></tr></thead>
                            <tbody>
                                {costOfSales.items.map((item) => (
                                    <tr key={item.itemNo}>
                                        <td data-label='Item'><button type='button' className='bc-drill' onClick={() => onOpenLink(item.link)}>{item.label}</button><span className='bc-sub'>{item.itemNo}</span></td>
                                        <td data-label='Cost' className='is-num'>{formatValue(item.cost, 'money')}</td>
                                        <td data-label='Sales' className='is-num'>{formatValue(item.sales, 'money')}</td>
                                        <td data-label='Margin' className={`is-num ${item.margin !== null && item.margin < 0 ? 'bc-neg' : ''}`}>{item.margin === null ? '' : formatValue(item.margin, 'percent')}</td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </TableRoom>
                </div>
            )}
        </section>
    )
}

export const INSIGHT_TONES = {
    act: { label: 'Act on this', className: 'is-act' },
    watch: { label: 'Keep an eye on', className: 'is-watch' },
    good: { label: 'Going well', className: 'is-good' },
}

/**
 * Read across every part of the dashboard, most pressing first. Each says
 * what was found and what to look at, and opens the report that shows it.
 * Always the last thing on the page, as it is on the printout.
 */
const Insights = ({ insights, period, onOpenLink }) => (
    <section className='bc-card bc-insights' aria-label='Where to focus'>
        <header className='bc-chart-head'>
            <h3>Where to focus</h3>
        </header>
        <p className='bc-muted'>
            Read from every part of this dashboard for {period.from} to {period.to}: sales, customers, branches, items, margins, cost of goods sold, expenses, stock, cash, receivables and payables. The most pressing come first.
        </p>
        {insights.length === 0 ? <p className='ux-empty'>Nothing stands out for this period.</p> : (
            <ol className='bc-insight-list'>
                {insights.map((insight) => {
                    const tone = INSIGHT_TONES[insight.tone] || INSIGHT_TONES.watch
                    return (
                        <li key={insight.key} className={`bc-insight ${tone.className}`}>
                            <div className='bc-insight-tags'>
                                <span className='bc-insight-tone'>{tone.label}</span>
                                <span className='bc-insight-area'>{insight.area}</span>
                            </div>
                            <strong className='bc-insight-title'>{insight.title}</strong>
                            <p className='bc-insight-detail'>{insight.detail}</p>
                            {insight.link && (
                                <div>
                                    <button type='button' className='ux-btn is-quiet is-small' onClick={() => onOpenLink(insight.link)}>Open the report behind this</button>
                                </div>
                            )}
                        </li>
                    )
                })}
            </ol>
        )}
    </section>
)

// Dashboards already shown in this visit, by connection and filters. Going
// back to a period seen before, or Back from a report, shows it at once
// while the server is asked again behind it.
const shownBefore = new WeakMap()
const KEPT = 30
const keptFor = (api) => {
    if (!shownBefore.has(api)) shownBefore.set(api, new Map())
    return shownBefore.get(api)
}
const keyOf = (params) => JSON.stringify(Object.keys(params).sort().map((key) => [key, params[key]]))
const remember = (api, key, dashboard) => {
    const kept = keptFor(api)
    kept.delete(key)
    kept.set(key, dashboard)
    if (kept.size > KEPT) kept.delete(kept.keys().next().value)
}

// The filters last applied, kept in the address (`dash`) so Back from a
// report opens the dashboard on the same period and places. Only values of
// the right kind for a filter the page has are taken from it.
const DATE = /^\d{4}-\d{2}-\d{2}$/
const filtersFromUrl = (defaults) => {
    let saved = null
    try { saved = JSON.parse(readUrl('dash') || 'null') } catch (error) { saved = null }
    if (!saved || typeof saved !== 'object' || Array.isArray(saved)) return defaults
    const next = { ...defaults }
    Object.keys(defaults).forEach((key) => {
        const value = saved[key]
        if ((key === 'from' || key === 'to') && DATE.test(String(value || ''))) next[key] = value
        else if (Array.isArray(defaults[key]) && Array.isArray(value)) next[key] = value.filter((entry) => typeof entry === 'string').slice(0, 500)
    })
    if (next.from > next.to) return defaults
    return next
}

// Where the page scrolls, so Back from a report can return to the same spot.
const SCROLL_KEY = 'bc:dashboard:scroll'
const scrollerOf = (node) => {
    let at = node?.parentElement
    while (at && at !== document.body) {
        const { overflowY } = window.getComputedStyle(at)
        if ((overflowY === 'auto' || overflowY === 'scroll') && at.scrollHeight > at.clientHeight) return at
        at = at.parentElement
    }
    return document.scrollingElement || document.documentElement
}

const BCDashboard = ({ api, lookups, lastSyncedAt, syncedAt, live, canManage, onOpenReport, onLoaded, onDiscovered }) => {
    const { can, canTab, limits } = useBCAccess()
    const context = useContext(ContextProvider)
    const filters = [
        { key: 'dateRange', type: 'dateRange', label: 'Period' },
        { key: 'locations', type: 'multi', label: 'Location', lookup: 'locations' },
        ...(lookups?.hasBranch ? [{ key: 'branches', type: 'multi', label: 'Branch', lookup: 'branches' }] : []),
    ]
    const [values, setValues] = useState(() => filtersFromUrl(initialFilterValues(filters, limits)))
    const [dashboard, setDashboard] = useState(() => keptFor(api).get(keyOf(values)) || null)
    // Which filters the dashboard on screen was made for, so one kept from
    // before can be shown dimmed until the one asked for arrives.
    const [shownKey, setShownKey] = useState(() => (keptFor(api).has(keyOf(values)) ? keyOf(values) : ''))
    const [askedKey, setAskedKey] = useState(() => keyOf(values))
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
    const [printing, setPrinting] = useState(false)
    const [printError, setPrintError] = useState('')
    // The year and months the monthly section shows, for the printout.
    const monthlyShown = useRef(null)
    const onMonthlyShown = useCallback((shown) => { monthlyShown.current = shown }, [])
    const pageRef = useRef(null)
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
    const arrangeBlocks = (blocks) => blocks.map((block, index) => ({ ...block, index })).filter((block) => !hidden.has(block.id) && block.node)
        .sort((a, b) => rank(a.id, a.index) - rank(b.id, b.index))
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

    // Only the answer to the latest question is shown: a slow answer to an
    // earlier one must not replace it.
    const latest = useRef(0)
    const load = useCallback(async (params) => {
        const key = keyOf(params)
        const ticket = latest.current + 1
        latest.current = ticket
        setAskedKey(key)
        setError('')
        const kept = keptFor(api).get(key)
        if (kept) { setDashboard(kept); setShownKey(key) }
        setLoading(true)
        const show = (next) => {
            remember(api, key, next)
            if (latest.current !== ticket) return
            setDashboard(next)
            setShownKey(key)
        }
        try {
            const response = await awaitData(() => api.getDashboard(params), (fresh) => show(fresh.dashboard))
            show(response.dashboard)
            if (latest.current === ticket && onLoadedRef.current) onLoadedRef.current()
        } catch (failure) {
            if (latest.current === ticket) setError(failure.message)
        } finally {
            if (latest.current === ticket) setLoading(false)
        }
    }, [api, awaitData])

    // Reload when a sync finishes, so the figures follow the data without a
    // manual refresh. `values` is read at that moment, not tracked, because
    // typing in a filter should not fetch until Apply is pressed.
    useEffect(() => {
        load(values)
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [load, lastSyncedAt])

    const apply = () => {
        updateUrl({ dash: JSON.stringify(values) }, { replace: true })
        load(values)
    }

    // Opening a report remembers where the page was, so Back lands there.
    const openReport = useCallback((report, params) => {
        try { window.sessionStorage.setItem(SCROLL_KEY, JSON.stringify({ key: askedKey, top: scrollerOf(pageRef.current).scrollTop })) } catch (failure) { /* Private windows may refuse storage; Back then starts at the top. */ }
        onOpenReport(report, params)
    }, [askedKey, onOpenReport])
    const openLink = useCallback((target) => { if (target?.report) openReport(target.report, target.params) }, [openReport])
    useEffect(() => {
        if (!dashboard || shownKey !== askedKey) return
        let saved = null
        try { saved = JSON.parse(window.sessionStorage.getItem(SCROLL_KEY) || 'null') } catch (failure) { saved = null }
        if (!saved || saved.key !== askedKey) return
        window.sessionStorage.removeItem(SCROLL_KEY)
        window.requestAnimationFrame(() => { scrollerOf(pageRef.current).scrollTop = saved.top })
    }, [dashboard, shownKey, askedKey])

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
            setShownKey(keyOf(values))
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
    const params = dashboard?.params || {}
    const breakdowns = dashboard?.breakdowns || {}
    const namesOf = (list, lookup) => (list || []).map((value) => (lookups?.[lookup] || []).find((option) => option.value === value)?.label || value)

    const blocks = !dashboard ? [] : arrangeBlocks([
        { id: 'section:frequent', node: frequent.length > 0 && (
            <section className='bc-frequent' aria-label='Your most opened reports'>
                <h3>Your most opened reports</h3>
                <div className='bc-frequent-list'>
                    {frequent.map((report) => (
                        <button key={report.key} type='button' className='bc-card bc-frequent-card' title={report.description} onClick={() => openReport(report.key, dashboard.params ? { from: dashboard.params.from, to: dashboard.params.to } : undefined)}>
                            <strong>{report.title}</strong>
                            <span className='bc-muted'>Opened {report.count} {report.count === 1 ? 'time' : 'times'}, last {formatAgo(report.lastAt)}</span>
                        </button>
                    ))}
                </div>
            </section>
        ) },
        { id: 'section:profit', node: dashboard.financial ? (
            <FinancialSummary financial={dashboard.financial} comparedWith={dashboard.comparedWith} period={params} onOpen={() => openReport(dashboard.financial.link.report, dashboard.financial.link.params)} onOpenReport={openReport} />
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
                        <button key={kpi.key} type='button' className='bc-tile' title={`See what makes up ${kpi.label.toLowerCase()}`} onClick={() => openReport(kpi.link.report, kpi.link.params)}>
                            {card}
                        </button>
                    ) : <div key={kpi.key}>{card}</div>
                })}
            </StatCardGrid>
        ) },
        // The order down the page, unless an admin arranged it: the main
        // trend, the year month by month, where the money goes, pinned
        // reports, then the other charts and the lists. Where to focus
        // always comes last.
        { id: 'section:mainChart', node: visible(dashboard.charts, 'chart').slice(0, 1).map((chart) => (
            <BCChart key={chart.key} chart={chart} onOpen={chart.link ? () => openReport(chart.link.report, chart.link.params) : undefined} onOpenLink={openLink} />
        )) },
        // Keyed by when the dashboard was built, so a reload starts it again on the dashboard's own year.
        { id: 'section:monthly', node: dashboard.monthly ? <MonthlyPerformance key={dashboard.generatedAt || 'monthly'} api={api} monthly={dashboard.monthly} branches={dashboard.params?.branches || []} onOpenReport={openReport} onShown={onMonthlyShown} /> : null },
        { id: 'section:expenses', node: breakdowns.expenses ? <ExpensesBreakdown expenses={breakdowns.expenses} comparedWith={dashboard.comparedWith} onOpenLink={openLink} /> : null },
        { id: 'section:costOfSales', node: breakdowns.costOfSales ? <CostOfSalesBreakdown costOfSales={breakdowns.costOfSales} onOpenLink={openLink} /> : null },
        { id: 'section:pinned', node: (dashboard.pinned || []).length > 0 && (
            <section className='bc-pinned'>
                <h3>Your reports</h3>
                {dashboard.pinned.map((pinned) => (
                    <div key={pinned.key} className='bc-card bc-pinned-report'>
                        <header className='bc-chart-head'>
                            <h4>{pinned.title}</h4>
                            <button type='button' className='ux-btn is-quiet is-small' onClick={() => openReport(pinned.key, { from: dashboard.params.from, to: dashboard.params.to })}>Open report</button>
                        </header>
                        {pinned.note && <p className='bc-muted'>{pinned.note}</p>}
                        {pinned.kpis.length > 0 && (
                            <StatCardGrid min={170}>
                                {pinned.kpis.map((kpi) => (
                                    <button key={kpi.key} type='button' className='bc-tile' title='Open the report this figure comes from' onClick={() => openReport(pinned.key, { from: dashboard.params.from, to: dashboard.params.to })}>
                                        <StatCard label={kpi.label} value={<span title={formatValue(kpi.value, kpi.format)}>{formatKpi(kpi.value, kpi.format)}</span>} />
                                    </button>
                                ))}
                            </StatCardGrid>
                        )}
                        {pinned.charts.map((chart) => <BCChart key={chart.key} chart={chart} onOpen={() => openReport(pinned.key, { from: dashboard.params.from, to: dashboard.params.to })} />)}
                        {!pinned.kpis.length && !pinned.charts.length && !pinned.note && <p className='bc-muted'>This report has no tiles or chart. Add some in the report builder to see them here.</p>}
                    </div>
                ))}
            </section>
        ) },
        { id: 'section:charts', node: visible(dashboard.charts, 'chart').length > 1 && (
            <div className='bc-chart-grid'>
                {visible(dashboard.charts, 'chart').slice(1).map((chart) => (
                    <BCChart key={chart.key} chart={chart} onOpen={chart.link ? () => openReport(chart.link.report, chart.link.params) : undefined} onOpenLink={openLink} />
                ))}
            </div>
        ) },
        { id: 'section:lists', node: (
            <div className='bc-chart-grid'>
                <section className='bc-card'>
                    <header className='bc-chart-head'>
                        <h3>At or below reorder point</h3>
                        <button type='button' className='ux-btn is-quiet is-small' onClick={() => openReport('reorder')}>Reorder suggestions</button>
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
                                            <td data-label='Item'>{item.link ? <button type='button' className='bc-drill' onClick={() => openLink(item.link)}>{item.description}</button> : item.description}<span className='bc-sub'>{item.itemNo}</span></td>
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
                        <button type='button' className='ux-btn is-quiet is-small' onClick={() => openReport('velocity')}>Item velocity</button>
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
                                            <td data-label='Item'>{item.link ? <button type='button' className='bc-drill' onClick={() => openLink(item.link)}>{item.description}</button> : item.description}<span className='bc-sub'>{item.itemNo}</span></td>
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
    ])

    // The printout follows the page: the same sections in the same order,
    // the tiles and charts the layout shows, the year the monthly section is
    // on, and where to focus at the end.
    const print = async () => {
        if (!dashboard) return
        setPrinting(true)
        setPrintError('')
        try {
            const where = { branch: params.branches || [], location: params.locations || [] }
            const letterhead = await letterheadFor(companyInfoFrom(context || {}), where, 'Business Central dashboard')
            // Null means the address prompt was closed: nothing is printed.
            if (letterhead === null) return
            const { downloadDashboardPdf } = await import('./bcDashboardPdf')
            // Insights name the report behind them. Without the list the
            // printout still goes out, naming reports by their key.
            const catalogue = await api.getReports().catch(() => null)
            const reportTitles = Object.fromEntries((catalogue?.reports || []).map((report) => [report.key, report.title]))
            await downloadDashboardPdf({
                dashboard,
                sections: blocks.map((block) => block.id),
                tiles: visible(dashboard.kpis, 'tile'),
                charts: visible(dashboard.charts, 'chart'),
                monthly: monthlyShown.current,
                frequent,
                reportTitles,
                company: letterhead,
                filters: {
                    period: `${params.from} to ${params.to}`,
                    // Named only for a reader who sees comparisons.
                    compared: (dashboard.kpis || []).some((kpi) => kpi.change !== null && kpi.change !== undefined) ? `${dashboard.comparedWith.from} to ${dashboard.comparedWith.to}` : '',
                    locations: namesOf(params.locations, 'locations'),
                    branches: lookups?.hasBranch ? namesOf(params.branches, 'branches') : null,
                    source: live ? 'Read live from Business Central' : `Data as of the last sync, ${syncedAt ? new Date(syncedAt).toLocaleString('en-GB') : 'not yet synced'}`,
                },
            })
        } catch (failure) {
            setPrintError(failure.message || 'The PDF could not be made.')
        } finally {
            setPrinting(false)
        }
    }

    const behind = !!dashboard && shownKey !== askedKey

    return (
        <div className='bc-page' ref={pageRef}>
            <BCFilterBar filters={filters} values={values} onChange={setValues} lookups={lookups} onSubmit={apply} submitLabel='Apply' busy={loading} years={dashboard?.years} />
            <p className='bc-muted bc-data-age'>
                {live ? 'Read live from Business Central.' : `Data as of the last sync: ${formatAgo(syncedAt)}.`}
                {' '}Click any tile, figure, bar or line to open the report behind it.
            </p>

            {error && <Notice tone='warn' title='The dashboard could not be loaded' action={<Button small onClick={() => load(values)}>Try again</Button>}>{error}</Notice>}
            <BCPreparing progress={preparing} />
            <BCUpdating since={updating} />
            {!dashboard && loading && !preparing && <Loading label='Loading the dashboard' />}
            {behind && loading && <p className='bc-muted' role='status'>Showing the last figures while the new period loads.</p>}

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

            {dashboard && (
                <div className='bc-einv-actions'>
                    {can('reports.export') && (
                        <button type='button' className='ux-btn is-primary' disabled={printing || behind} onClick={print} title='Everything on the dashboard, with its filters and where to focus, on A4 pages'>
                            {printing ? 'Making the PDF...' : 'Print dashboard (PDF)'}
                        </button>
                    )}
                    {can('dashboard.arrange') && (
                        <button type='button' className='ux-btn' aria-expanded={arranging} onClick={() => setArranging(!arranging)}>{arranging ? 'Close arranging' : 'Arrange dashboard'}</button>
                    )}
                    <AskEpsilonButton question={() => `Explain my Business Central dashboard${scopeText(dashboard.params)}: what stands out, and what should I act on first?`}>Ask Epsilon about these figures</AskEpsilonButton>
                    <AskEpsilonButton question={() => `Give me a financial analysis of the business${scopeText(dashboard.params)}: profitability, working capital and cash, what to watch and what to do.`}>Ask Epsilon for a financial analysis</AskEpsilonButton>
                </div>
            )}
            {printError && <Notice tone='warn' title='The PDF could not be made' action={<Button small onClick={print}>Try again</Button>}>{printError}</Notice>}
            {arranging && dashboard && <ArrangePanel blocks={allBlocks(dashboard)} layout={layout} onSave={saveLayout} onClose={() => setArranging(false)} />}

            {dashboard && (
                <div className={`bc-page ${behind && loading ? 'bc-stale' : ''}`} aria-busy={behind && loading}>
                    {blocks.map((block) => <Fragment key={block.id}>{block.node}</Fragment>)}
                    <Insights insights={dashboard.insights || []} period={params} onOpenLink={openLink} />
                </div>
            )}
        </div>
    )
}

export default BCDashboard
