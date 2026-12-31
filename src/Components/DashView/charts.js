import { useState } from 'react'
import { Bar, BarChart, CartesianGrid, Cell, Line, LineChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { Empty } from '../Shared/ui/kit'
import { dayText, marginText, money, movedText, outcome, shortMoney } from './dashboardFigures'

// One colour per kind of money, the same in every chart. Checked for colour
// blindness in this order; accommodation and rentals are dashed as well, since
// seven lines crossing cannot rely on colour alone.
export const KINDS = [
    { key: 'sales', label: 'Sales', color: '#178a50' },
    { key: 'cogs', label: 'Cost of goods sold', color: '#d1458f' },
    { key: 'adjustments', label: 'Stock adjustments', color: '#8e2c0b', dash: '1 3' },
    { key: 'expenses', label: 'Expenses', color: '#d95926' },
    { key: 'purchases', label: 'Purchases', color: '#2a78d6' },
    { key: 'accommodations', label: 'Accommodation', color: '#4a3aa7', dash: '7 4' },
    { key: 'rentals', label: 'Rentals', color: '#c08a00', dash: '2 4' },
    // Sent only to a workspace with an industry (wageserver Summaries/otherRevenue.js).
    { key: 'other', label: 'Invoices and accounts', color: '#1b3a4b', dash: '10 3' },
]
/**
 * The kinds these rows hold. Only a workspace with an industry is sent the
 * last one, and there a kind of income it never had is left out as well.
 */
export const kindsIn = (rows = []) => {
    if (!rows.some((row) => row.other !== undefined)) return KINDS.filter(({ key }) => key !== 'other')
    return KINDS.filter(({ key }) => !['sales', 'accommodations', 'rentals'].includes(key) || rows.some((row) => Number(row[key] || 0)))
}
const AXIS = { fontSize: 12, fill: '#5d6c63' }
const LINE = '#e3e9e5'

/** A legend whose entries switch their series on and off. */
const Legend = ({ kinds, off, onToggle, line }) => (
    <div className='dash-legend' role='group' aria-label='Show or hide'>
        {kinds.map(({ key, label, color, dash }) => (
            <button key={key} type='button' aria-pressed={!off.includes(key)} onClick={() => onToggle(key)}>
                {line
                    ? <svg width='20' height='8' aria-hidden='true'><line x1='0' y1='4' x2='20' y2='4' stroke={color} strokeWidth='2.5' strokeDasharray={dash} /></svg>
                    : <i style={{ background: color }} aria-hidden='true' />}
                {label}
            </button>
        ))}
    </div>
)

const useSeries = () => {
    const [off, setOff] = useState([])
    return [off, (key) => setOff((held) => (held.includes(key) ? held.filter((k) => k !== key) : [...held, key]))]
}

const PROFIT = '#008060'
const LOSS = '#b3382c'
const NetLines = ({ row }) => (
    <div className='dash-tip-net'>
        <strong>{row.net === null ? outcome(null) : money(row.net)}</strong>
        <span>{row.net === null ? 'Net total' : `Net total, ${outcome(row.net).toLowerCase()}`}</span>
        {row.margin === null ? null : <span>Margin {marginText(row.margin)}{row.moved === null ? '' : `, ${movedText(row.moved).toLowerCase()}`}</span>}
    </div>
)

const ChartTip = ({ active, payload, label, title }) => {
    if (!active || !payload?.length) return null
    return (
        <div className='dash-tip'>
            <p>{title(label)}</p>
            {payload.filter((row) => row.dataKey !== 'net').map((row) => (
                <div key={row.dataKey}>
                    <i style={{ background: row.color }} aria-hidden='true' />
                    <strong>{money(row.value)}</strong>
                    <span>{row.name}</span>
                </div>
            ))}
            <NetLines row={payload[0].payload} />
        </div>
    )
}

/**
 * Profit or loss for each day or month, on its own scale below the chart it
 * belongs to. Losses hang below the line, so colour is not the only sign.
 */
export const NetChart = ({ rows, by, tick, title, label }) => {
    const missing = rows.filter((row) => row.net === null).length
    return (
        <div className='dash-net'>
            <div className='dash-net-head'>
                <h4>Net total</h4>
                <span><i style={{ background: PROFIT }} aria-hidden='true' />Profit</span>
                <span><i style={{ background: LOSS }} aria-hidden='true' />Loss</span>
            </div>
            {missing === rows.length ? null : (
                <div className='dash-chart is-short' role='img' aria-label={label}>
                    <ResponsiveContainer width='100%' height='100%'>
                        <BarChart data={rows} margin={{ top: 4, right: 12, left: 0, bottom: 0 }}>
                            <CartesianGrid vertical={false} stroke={LINE} />
                            <XAxis dataKey={by} tick={AXIS} tickFormatter={tick} tickLine={false} axisLine={false} interval='preserveStartEnd' minTickGap={by === 'date' ? 24 : 4} />
                            <YAxis width={58} tick={AXIS} tickFormatter={shortMoney} tickLine={false} axisLine={false} tickCount={4} />
                            <ReferenceLine y={0} stroke='#8a9990' />
                            <Tooltip content={<ChartTip title={title} />} cursor={{ fill: 'rgba(23, 56, 41, 0.05)' }} />
                            <Bar dataKey='net' name='Net total' maxBarSize={22} isAnimationActive={false}>
                                {rows.map((row, index) => <Cell key={index} fill={row.net < 0 ? LOSS : PROFIT} />)}
                            </Bar>
                        </BarChart>
                    </ResponsiveContainer>
                </div>
            )}
            {missing ? <NetMissing count={missing} of={rows.length} by={by} /> : null}
        </div>
    )
}
export const NetMissing = ({ count: missing, of, by }) => {
    const what = by === 'date' ? 'day' : 'month'
    return <p className='dash-net-note'>{missing === of ? `Cost of goods sold for each ${what} is still being worked out, so the net total is not shown yet.` : `Cost of goods sold for ${missing} of ${of} ${what}s is still being worked out. Their net total will appear here once it is ready.`}</p>
}

export const TrendChart = ({ series }) => {
    const [off, toggle] = useSeries()
    const title = (date) => dayText(date, { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' })
    const tick = (date) => dayText(date, series.length > 92 ? { month: 'short', year: '2-digit' } : { day: 'numeric', month: 'short' })
    return (
        <>
            <Legend kinds={kindsIn(series)} off={off} onToggle={toggle} line />
            <div className='dash-chart' role='img' aria-label='Line chart of money in and out by day. The table view holds the same figures.'>
                <ResponsiveContainer width='100%' height='100%'>
                    <LineChart data={series} margin={{ top: 8, right: 12, left: 0, bottom: 0 }}>
                        <CartesianGrid vertical={false} stroke={LINE} />
                        <XAxis dataKey='date' tick={AXIS} tickFormatter={tick} tickLine={false} axisLine={{ stroke: LINE }} minTickGap={24} />
                        <YAxis width={58} tick={AXIS} tickFormatter={shortMoney} tickLine={false} axisLine={false} />
                        <Tooltip content={<ChartTip title={title} />} cursor={{ stroke: '#8a9990' }} />
                        {kindsIn(series).filter(({ key }) => !off.includes(key)).map(({ key, label, color, dash }) => (
                            <Line key={key} type='linear' dataKey={key} name={label} stroke={color} strokeWidth={2} strokeDasharray={dash} dot={series.length < 3 ? { r: 4, fill: color } : false} activeDot={{ r: 4 }} isAnimationActive={false} />
                        ))}
                    </LineChart>
                </ResponsiveContainer>
            </div>
            <NetChart rows={series} by='date' tick={tick} title={title} label='Bar chart of profit or loss by day. The table view holds the same figures.' />
        </>
    )
}

// Three bars a month: what came in, what it cost, and stock bought. Purchases
// stand alone because the part of them that was sold is already in the cost of
// goods sold.
const STACK = { sales: 'in', accommodations: 'in', rentals: 'in', other: 'in', cogs: 'cost', adjustments: 'cost', expenses: 'cost', purchases: 'stock' }
export const MonthlyChart = ({ months, year }) => {
    const [off, toggle] = useSeries()
    return (
        <>
            <Legend kinds={kindsIn(months)} off={off} onToggle={toggle} />
            <div className='dash-chart' role='img' aria-label={`Bar chart of money in and out for each month of ${year}. The table view holds the same figures.`}>
                <ResponsiveContainer width='100%' height='100%'>
                    <BarChart data={months} margin={{ top: 8, right: 12, left: 0, bottom: 0 }} barGap={2} barCategoryGap='18%' stackOffset='sign'>
                        <CartesianGrid vertical={false} stroke={LINE} />
                        <XAxis dataKey='month' tick={AXIS} tickLine={false} axisLine={{ stroke: LINE }} interval='preserveStartEnd' minTickGap={4} />
                        <YAxis width={58} tick={AXIS} tickFormatter={shortMoney} tickLine={false} axisLine={false} />
                        <Tooltip content={<ChartTip title={(month) => `${month} ${year}`} />} cursor={{ fill: 'rgba(23, 56, 41, 0.05)' }} />
                        {kindsIn(months).filter(({ key }) => !off.includes(key)).map(({ key, label, color }) => (
                            <Bar key={key} dataKey={key} name={label} stackId={STACK[key]} fill={color} stroke='#fff' strokeWidth={1} maxBarSize={22} isAnimationActive={false} />
                        ))}
                    </BarChart>
                </ResponsiveContainer>
            </div>
            <NetChart rows={months} by='month' title={(month) => `${month} ${year}`} label={`Bar chart of profit or loss for each month of ${year}. The table view holds the same figures.`} />
        </>
    )
}

/** Ranked names with a bar and the figure beside each. rows: [{ name, value }] */
export const RankBars = ({ rows, format = money, empty }) => {
    const top = Math.max(...rows.map((row) => Number(row.value || 0)), 0)
    if (!rows.length) return <Empty>{empty}</Empty>
    return (
        <ol className='dash-rank'>
            {rows.map((row, index) => (
                <li key={`${row.name}-${index}`}>
                    <span className='dash-rank-name'>{row.name}</span>
                    <span className='dash-rank-value'>{format(row.value)}</span>
                    <span className='dash-rank-bar' aria-hidden='true'><i style={{ width: `${top > 0 ? Math.max((Number(row.value || 0) / top) * 100, 1) : 0}%` }} /></span>
                </li>
            ))}
        </ol>
    )
}

const MIX_KEYS = { Sales: 'sales', Accommodation: 'accommodations', Rentals: 'rentals', 'Invoices and accounts': 'other' }
export const MixBar = ({ mix }) => {
    // Same as kindsIn: with an industry, only the income it has.
    const rows = mix.filter((part) => Number(part.value || 0) || !mix.some((one) => MIX_KEYS[one.name] === 'other')).map((part) => ({ ...part, value: Number(part.value || 0), color: KINDS.find((kind) => kind.key === MIX_KEYS[part.name])?.color || '#8a9990' }))
    const total = rows.reduce((sum, part) => sum + Math.max(part.value, 0), 0)
    if (!total) return <Empty>No revenue in this period.</Empty>
    return (
        <div className='dash-mix'>
            <div className='dash-mix-bar' aria-hidden='true'>
                {rows.filter((part) => part.value > 0).map((part) => <i key={part.name} style={{ flexGrow: part.value, background: part.color }} />)}
            </div>
            <ul>
                {rows.map((part) => (
                    <li key={part.name}>
                        <i style={{ background: part.color }} aria-hidden='true' />
                        <span>{part.name}</span>
                        <strong>{money(part.value)}</strong>
                        <span className='dash-mix-share'>{((Math.max(part.value, 0) / total) * 100).toFixed(1)}%</span>
                    </li>
                ))}
            </ul>
        </div>
    )
}
