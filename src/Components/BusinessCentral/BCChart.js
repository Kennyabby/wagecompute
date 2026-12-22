import { useState } from 'react'
import {
    ResponsiveContainer, LineChart, Line, BarChart, Bar,
    XAxis, YAxis, CartesianGrid, Tooltip,
} from 'recharts'
import { formatValue, formatCompact, formatPeriod } from './bcFormat'

// Categorical colours in a fixed order: the first series is always the first
// colour, so "Sales" is the same blue on every chart it appears in. This trio
// was checked for colour-blind separation as a set (worst pair still clearly
// apart under protan, deutan and tritan simulation). The third sits just
// under 3:1 contrast on white, which is why every chart also offers a table
// view and never relies on colour alone.
// The fourth and fifth are for the few charts with more than three series.
// They are told apart from the first three by hue and by lightness, and the
// table view is there for anyone who cannot separate them.
export const SERIES_COLORS = ['#2a78d6', '#eb6834', '#1baf7a', '#8a5cd0', '#a67c00', '#5b6b7a']

const AXIS_TICK = { fontSize: 12, fill: 'var(--gray-500)' }
const GRID = 'var(--gray-200)'
const ROW_HEIGHT = 34

const truncate = (text, max = 22) => (String(text).length > max ? `${String(text).slice(0, max - 1)}…` : String(text))

const ChartTooltip = ({ active, payload, label, format, series }) => {
    if (!active || !payload?.length) return null
    return (
        <div className='bc-tooltip'>
            <div className='bc-tooltip-title'>{formatPeriod(label)}</div>
            {payload.map((entry) => (
                <div key={entry.dataKey} className='bc-tooltip-row'>
                    <span className='bc-swatch' style={{ background: entry.color || entry.fill }} />
                    <span>{series.find((item) => item.key === entry.dataKey)?.label || entry.dataKey}</span>
                    <strong>{formatValue(entry.value, format)}</strong>
                </div>
            ))}
        </div>
    )
}

// In the table every figure opens the report it comes from: the point's own
// report for that series when it has one, otherwise the point's report.
const ChartTable = ({ chart, onOpenLink }) => (
    <div className='bc-chart-table'>
        <table className='ux-table bc-dashboard-table'>
            <thead>
                <tr>
                    <th>{chart.xKey === 'period' ? 'Period' : 'Name'}</th>
                    {chart.series.map((series) => <th key={series.key} className='is-num'>{series.label}</th>)}
                </tr>
            </thead>
            <tbody>
                {chart.data.map((row, index) => (
                    <tr key={index}>
                        <td data-label={chart.xKey === 'period' ? 'Period' : 'Name'}>
                            {onOpenLink && row.link
                                ? <button type='button' className='bc-drill' onClick={() => onOpenLink(row.link)}>{formatPeriod(row[chart.xKey])}</button>
                                : formatPeriod(row[chart.xKey])}
                        </td>
                        {chart.series.map((series) => {
                            const target = row.links?.[series.key] || row.link
                            return (
                                <td key={series.key} data-label={series.label} className='is-num'>
                                    {onOpenLink && target
                                        ? <button type='button' className='bc-drill' title={`Open the report behind ${series.label.toLowerCase()}`} onClick={() => onOpenLink(target)}>{formatValue(row[series.key], chart.format)}</button>
                                        : formatValue(row[series.key], chart.format)}
                                </td>
                            )
                        })}
                    </tr>
                ))}
            </tbody>
        </table>
    </div>
)

const Plot = ({ chart, onOpen, onOpenLink }) => {
    const { type, data, series, xKey, format } = chart
    // Clicking a bar or a point opens its own report when it has one (one
    // customer, one item, one day), otherwise the report behind the chart.
    const pointLinks = !!onOpenLink && data.some((row) => row.link)
    const click = (state) => {
        const row = state?.activePayload?.[0]?.payload
        if (pointLinks && row?.link) onOpenLink(row.link)
        else if (onOpen) onOpen()
    }
    const open = onOpen || pointLinks ? { onClick: click, style: { cursor: 'pointer' } } : {}
    const tooltip = <Tooltip content={<ChartTooltip format={format} series={series} />} cursor={type === 'line' ? { stroke: 'var(--gray-300)' } : { fill: 'rgba(23, 56, 41, 0.05)' }} />

    if (type === 'horizontalBar') {
        return (
            <ResponsiveContainer width='100%' height={Math.max(data.length * ROW_HEIGHT + 30, 150)}>
                <BarChart data={data} layout='vertical' margin={{ top: 4, right: 24, bottom: 4, left: 8 }} {...open}>
                    <CartesianGrid stroke={GRID} horizontal={false} />
                    <XAxis type='number' tick={AXIS_TICK} tickFormatter={formatCompact} tickLine={false} axisLine={false} />
                    <YAxis type='category' dataKey={xKey} width={160} tick={AXIS_TICK} tickFormatter={(value) => truncate(value)} tickLine={false} axisLine={{ stroke: GRID }} />
                    {tooltip}
                    {series.map((item, index) => (
                        <Bar key={item.key} dataKey={item.key} fill={SERIES_COLORS[index]} radius={[0, 4, 4, 0]} maxBarSize={20} isAnimationActive={false} />
                    ))}
                </BarChart>
            </ResponsiveContainer>
        )
    }

    const axes = (
        <>
            <CartesianGrid stroke={GRID} vertical={false} />
            <XAxis dataKey={xKey} tick={AXIS_TICK} tickFormatter={(value) => truncate(formatPeriod(value), 14)} tickLine={false} axisLine={{ stroke: GRID }} minTickGap={16} />
            <YAxis tick={AXIS_TICK} tickFormatter={formatCompact} tickLine={false} axisLine={false} width={56} />
            {tooltip}
        </>
    )

    return (
        <ResponsiveContainer width='100%' height={280}>
            {type === 'line' ? (
                <LineChart data={data} margin={{ top: 8, right: 16, bottom: 4, left: 0 }} {...open}>
                    {axes}
                    {series.map((item, index) => (
                        <Line
                            key={item.key}
                            type='monotone'
                            dataKey={item.key}
                            stroke={SERIES_COLORS[index]}
                            strokeWidth={2}
                            // A single point has no line to draw, so it needs a dot to be visible at all.
                            dot={data.length === 1 ? { r: 4, fill: SERIES_COLORS[index], stroke: '#fff', strokeWidth: 2 } : false}
                            activeDot={{ r: 5, stroke: '#fff', strokeWidth: 2 }}
                            isAnimationActive={false}
                        />
                    ))}
                </LineChart>
            ) : (
                <BarChart data={data} margin={{ top: 8, right: 16, bottom: 4, left: 0 }} barGap={2} {...open}>
                    {axes}
                    {series.map((item, index) => (
                        <Bar key={item.key} dataKey={item.key} fill={SERIES_COLORS[index]} radius={[4, 4, 0, 0]} maxBarSize={24} isAnimationActive={false} />
                    ))}
                </BarChart>
            )}
        </ResponsiveContainer>
    )
}

/**
 * Renders one chart definition as the server sends it:
 * { title, type: 'line' | 'bar' | 'horizontalBar', xKey, format, series: [{ key, label }], data }.
 * Every chart can be flipped to a table of the same numbers. With `onOpen`,
 * the chart also leads to the report its figures come from.
 */
// `plain` drops the card around the chart, for a chart inside another card.
const BCChart = ({ chart, onOpen, onOpenLink, plain = false }) => {
    const [asTable, setAsTable] = useState(false)
    const hasData = chart.data?.length > 0

    return (
        <section className={`bc-card bc-chart ${chart.wide ? 'bc-chart-wide' : ''} ${plain ? 'bc-chart-plain' : ''}`}>
            <header className='bc-chart-head'>
                <h3>{chart.title}</h3>
                {hasData && (
                    <span className='bc-chart-actions'>
                        {onOpen && <button type='button' className='ux-btn is-quiet is-small' onClick={onOpen}>Open report</button>}
                        <button type='button' className='ux-btn is-quiet is-small' onClick={() => setAsTable((value) => !value)}>
                            {asTable ? 'Show chart' : 'Show as table'}
                        </button>
                    </span>
                )}
            </header>
            {hasData && chart.series.length > 1 && !asTable && (
                <div className='bc-legend'>
                    {chart.series.map((series, index) => (
                        <span key={series.key}><span className='bc-swatch' style={{ background: SERIES_COLORS[index] }} />{series.label}</span>
                    ))}
                </div>
            )}
            {!hasData && <p className='ux-empty'>Nothing to show for this selection.</p>}
            {hasData && (asTable ? <ChartTable chart={chart} onOpenLink={onOpenLink} /> : <Plot chart={chart} onOpen={onOpen} onOpenLink={onOpenLink} />)}
            {hasData && onOpenLink && chart.data.some((row) => row.link) && !asTable && <p className='bc-sub'>Click a {chart.type === 'line' ? 'point' : 'bar'} to open its own figures.</p>}
        </section>
    )
}

export default BCChart
