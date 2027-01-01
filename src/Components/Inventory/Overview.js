import { useEffect, useRef, useState } from 'react'
import { Bar, BarChart, CartesianGrid, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { Button, Card, Empty, LoadFailed, Loading, Notice, SectionHead, Stat, TableRoom, Tag } from '../Shared/ui/kit'
import { EXPECTED_HELP, EXPECTED_LABEL, useExpectedCosts } from '../Shared/expectedCosts'
import { countOf, money, nameOf, qty, shortMoney, showDate } from './inventoryFields'
import InventoryLedger from './InventoryLedger'

// Categorical slots in validated order (dataviz palette, light). Three of the
// four sit below 3:1 on white, so every chart here has a legend and a table view.
const SERIES = [
    { key: 'bought', label: 'Bought', color: '#257de0' },
    { key: 'sold', label: 'Sold, at cost', color: '#f47230' },
    { key: 'adjusted', label: 'Counts', color: '#00b894' },
    { key: 'lost', label: 'Damage and loss', color: '#f2a600' },
]
const ONE = '#257de0'
const AXIS = { fontSize: 12, fill: '#5d6c63' }
const GRID = '#e3e9e5'

const Tip = ({ active, payload, label, title }) => {
    if (!active || !payload?.length) return null
    return (
        <div className='inv-tip'>
            <p>{title ? title(label, payload[0].payload) : label}</p>
            {payload.map((row) => (
                <div key={row.dataKey}>
                    <i style={{ background: row.color || row.fill }} aria-hidden='true' />
                    <strong>{money(Math.abs(row.value))}</strong>
                    <span>{row.name}</span>
                </div>
            ))}
        </div>
    )
}

/** A chart card with its own switch to a table of the same figures. */
const ChartCard = ({ title, description, table, empty, children }) => {
    const [asTable, setAsTable] = useState(false)
    return (
        <Card title={title} description={description} actions={empty ? null : <Button small onClick={() => setAsTable(!asTable)}>{asTable ? 'Show the chart' : 'Show as a table'}</Button>}>
            {empty ? <Empty>{empty}</Empty> : asTable ? <TableRoom>{table}</TableRoom> : children}
        </Card>
    )
}

/** Horizontal bars for one measure, named on the axis, value at the end. */
const RankChart = ({ rows, label, value = 'value', format = money, onPick }) => (
    <div className='inv-chart' style={{ height: Math.max(rows.length * 34 + 24, 120) }}>
        <ResponsiveContainer width='100%' height='100%'>
            <BarChart data={rows} layout='vertical' margin={{ top: 4, right: 72, bottom: 4, left: 8 }} barCategoryGap={6}>
                <XAxis type='number' hide />
                <YAxis type='category' dataKey={label} width={150} tick={AXIS} tickLine={false} axisLine={false} interval={0} />
                <Tooltip cursor={{ fill: 'rgba(0,0,0,0.04)' }} content={<Tip />} />
                <Bar dataKey={value} name='Value' fill={ONE} radius={[0, 4, 4, 0]} maxBarSize={18} isAnimationActive={false}
                    label={{ position: 'right', fill: '#33413a', fontSize: 12, formatter: format }}
                    onClick={onPick ? (row) => onPick(row) : undefined} style={onPick ? { cursor: 'pointer' } : undefined} />
            </BarChart>
        </ResponsiveContainer>
    </div>
)

const DailyChart = ({ days }) => {
    const [off, setOff] = useState([])
    // Stock leaving is drawn below the line, so direction does not rest on colour.
    const rows = days.map((day) => ({ ...day, sold: day.sold, lost: day.lost }))
    const shown = SERIES.filter((s) => !off.includes(s.key))
    return (
        <>
            <div className='inv-legend' role='group' aria-label='Show or hide'>
                {SERIES.map((s) => (
                    <button key={s.key} type='button' aria-pressed={!off.includes(s.key)} onClick={() => setOff((was) => (was.includes(s.key) ? was.filter((k) => k !== s.key) : [...was, s.key]))}>
                        <i style={{ background: s.color }} aria-hidden='true' />{s.label}
                    </button>
                ))}
            </div>
            <div className='inv-chart' style={{ height: 260 }}>
                <ResponsiveContainer width='100%' height='100%'>
                    <BarChart data={rows} stackOffset='sign' margin={{ top: 8, right: 8, bottom: 0, left: 8 }} barCategoryGap={2}>
                        <CartesianGrid vertical={false} stroke={GRID} />
                        <XAxis dataKey='day' tick={AXIS} tickLine={false} axisLine={false} tickFormatter={(d) => showDate(d).replace(/ \d{4}$/, '')} minTickGap={18} />
                        <YAxis tick={AXIS} tickLine={false} axisLine={false} tickFormatter={shortMoney} width={56} />
                        <ReferenceLine y={0} stroke='#9aa8a0' />
                        <Tooltip cursor={{ fill: 'rgba(0,0,0,0.04)' }} content={<Tip title={(d) => showDate(d)} />} />
                        {shown.map((s) => <Bar key={s.key} dataKey={s.key} name={s.label} stackId='a' fill={s.color} stroke='#fff' strokeWidth={1} maxBarSize={22} isAnimationActive={false} />)}
                    </BarChart>
                </ResponsiveContainer>
            </div>
            <p className='ux-note'>Above the line adds stock value, below takes it away. Transfers only move stock between places, so they are left out.</p>
        </>
    )
}

/** The old Overview's filters, tiles and transactions first, then the charts and insights. */
const Overview = (props) => (
    <>
        <InventoryLedger {...props} />
        <SectionHead title='Charts and insights' description='Stock value, what sells, what does not, and what needs attention.' />
        <Insights {...props} />
    </>
)

const Insights = ({ ask, may, onOpenProduct, onOpenTab, onRestock, places }) => {
    const [days, setDays] = useState(30)
    const [view, setView] = useState(null)
    const [failed, setFailed] = useState('')
    const expected = useExpectedCosts()
    const turn = useRef(0)
    const load = async (span = days) => {
        const mine = turn.current + 1
        turn.current = mine
        setFailed('')
        const resp = await ask('inventory/overview', { days: span })
        if (turn.current !== mine) return
        if (resp?.err || !resp?.ok) setFailed(resp?.mess || 'The overview could not be loaded. Check the connection and try again.')
        else setView(resp)
    }
    useEffect(() => { load(days) }, [days]) // eslint-disable-line react-hooks/exhaustive-deps

    if (failed && !view) return <LoadFailed onRetry={() => load()}>{failed}</LoadFailed>
    if (!view) return <Loading label='Working out the overview' rows={6} />
    const t = view.totals
    const period = `the last ${days} days`
    const daily = view.daily || []
    const moved = daily.some((d) => SERIES.some((s) => Math.abs(d[s.key]) > 0))
    return (
        <div className='inv-overview'>
            <div className='ux-toolbar'>
                <div className='inv-span' role='group' aria-label='Period'>
                    {[7, 30, 90].map((n) => <Button key={n} small variant={n === days ? 'primary' : 'secondary'} aria-pressed={n === days} onClick={() => setDays(n)}>{n} days</Button>)}
                </div>
                <span className='ux-muted ux-push'>{showDate(view.from)} to {showDate(view.to)}</span>
            </div>
            <div className='ux-stats'>
                <Stat label='Stock value' value={money(t.value)} rows={expected.show ? [[EXPECTED_LABEL, money(expected.stock())]] : undefined} note={`${countOf(t.goods, 'stocked product', 'stocked products')} at ${countOf(t.places, 'place', 'places')}`} />
                <Stat label={`Sold at cost, ${period}`} value={money(t.soldCost)} note={t.coverDays === null ? 'Nothing sold in this period' : `Stock lasts about ${countOf(t.coverDays, 'day', 'days')} at this pace`} />
                <Stat label='Running low' value={t.low + t.out ? countOf(t.low + t.out, 'product', 'products') : 'Nothing'} tone={t.out ? 'bad' : t.low ? 'warn' : ''} note={t.out ? `${t.out} out of stock somewhere` : 'At or under the restock level'} onOpen={t.low + t.out ? () => onOpenTab('products', { low: '1' }) : undefined} openLabel='Show them' />
                <Stat label={`Did not sell, ${period}`} value={money(t.stillValue)} tone={t.stillValue > t.value * 0.3 && t.stillValue > 0 ? 'warn' : ''} note={countOf(t.stillCount, 'product with stock', 'products with stock')} />
            </div>
            {t.pendingTransfers || t.draftOrders || t.negative || t.expiring ? (
                <div className='inv-alerts'>
                    {t.pendingTransfers ? <Notice tone='warn' title={`${countOf(t.pendingTransfers, 'transfer order waits', 'transfer orders wait')} for approval`} action={<Button small onClick={() => onOpenTab('transfers', { status: 'requested' })}>{may.approve ? 'Review them' : 'See them'}</Button>}>Stock moves only once each one is approved.</Notice> : null}
                    {t.negative ? <Notice tone='bad' title={`${countOf(t.negative, 'product is', 'products are')} below zero somewhere`} action={<Button small onClick={() => onOpenTab('counts', { fresh: '1' })}>Count the stock</Button>}>The records show more sold or moved out than came in. A stock count sets the real figure.</Notice> : null}
                    {t.expiring ? <Notice tone='warn' title={`${countOf(t.expiring, 'batch expires', 'batches expire')} soon or already has`} action={<Button small onClick={() => onOpenTab('production', { damage: '1' })}>Write off expired stock</Button>}>Listed under Expiring below.</Notice> : null}
                    {t.draftOrders ? <Notice title={`${countOf(t.draftOrders, 'production order is', 'production orders are')} still a draft`} action={<Button small onClick={() => onOpenTab('production')}>Open production</Button>}>Drafts change no stock until they are posted.</Notice> : null}
                </div>
            ) : null}

            <ChartCard
                title='Stock value moved each day'
                description={`At cost, ${period}.`}
                empty={moved ? '' : 'Nothing was bought, sold, counted or written off in this period.'}
                table={(
                    <table className='ux-table'>
                        <thead><tr><th>Date</th>{SERIES.map((s) => <th key={s.key} className='is-number'>{s.label}</th>)}</tr></thead>
                        <tbody>{[...daily].reverse().filter((d) => SERIES.some((s) => d[s.key])).map((d) => <tr key={d.day}><td><span className='ux-date'>{showDate(d.day)}</span></td>{SERIES.map((s) => <td key={s.key} className='is-number'>{money(d[s.key])}</td>)}</tr>)}</tbody>
                    </table>
                )}
            >
                <DailyChart days={daily} />
            </ChartCard>

            <div className='inv-pair'>
                <ChartCard
                    title='Where the stock value sits'
                    description='By place, at cost price.'
                    empty={view.byPlace.length ? '' : 'No place holds stock yet.'}
                    table={<table className='ux-table'><thead><tr><th>Place</th><th className='is-number'>Quantity</th><th className='is-number'>Value</th></tr></thead><tbody>{view.byPlace.map((p) => <tr key={p.location}><td>{p.location}</td><td className='is-number'>{qty(p.qty)}</td><td className='is-number'>{money(p.value)}</td></tr>)}</tbody></table>}
                >
                    <RankChart rows={[...view.byPlace].sort((a, b) => b.value - a.value)} label='location' format={shortMoney} onPick={(row) => onOpenTab('stock', { location: row.location })} />
                </ChartCard>
                <ChartCard
                    title='Stock value by category'
                    description='Every place together.'
                    empty={view.byCategory.length ? '' : 'No stocked product has a quantity yet.'}
                    table={<table className='ux-table'><thead><tr><th>Category</th><th className='is-number'>Value</th></tr></thead><tbody>{view.byCategory.map((c) => <tr key={c.name}><td>{c.name}</td><td className='is-number'>{money(c.value)}</td></tr>)}</tbody></table>}
                >
                    <RankChart rows={view.byCategory.slice(0, 10)} label='name' format={shortMoney} />
                </ChartCard>
            </div>

            <div className='inv-pair'>
                <ChartCard
                    title='Best sellers'
                    description={`By sales, ${period}. Press a bar to open the product.`}
                    empty={view.top.length ? '' : 'Nothing was sold in this period.'}
                    table={<table className='ux-table'><thead><tr><th>Product</th><th className='is-number'>Sold</th><th className='is-number'>Sales</th><th className='is-number'>Cost</th>{expected.show ? <th className='is-number' title={EXPECTED_HELP}>{EXPECTED_LABEL}</th> : null}</tr></thead><tbody>{view.top.map((r) => <tr key={r.productId}><td><button type='button' className='ux-row-button' onClick={() => onOpenProduct(r.productId)}>{nameOf(r.name, r.productId)}</button></td><td className='is-number'>{qty(r.qty)}</td><td className='is-number'>{money(r.sales)}</td><td className='is-number'>{money(r.cost)}</td>{expected.show ? <td className='is-number'>{money(Math.min(expected.product(r.productId).sales, Math.abs(r.cost)))}</td> : null}</tr>)}</tbody></table>}
                >
                    <RankChart rows={view.top} label='name' value='sales' format={shortMoney} onPick={(row) => onOpenProduct(row.productId)} />
                </ChartCard>
                <Card title='Did not sell' description={`Stock on hand with no sale in ${period}, largest value first.`}>
                    {view.still.length ? (
                        <TableRoom>
                            <table className='ux-table'>
                                <thead><tr><th>Product</th><th className='is-number'>On hand</th><th className='is-number'>Value</th>{expected.show ? <th className='is-number' title={EXPECTED_HELP}>{EXPECTED_LABEL}</th> : null}</tr></thead>
                                <tbody>{view.still.map((r) => <tr key={r.productId}><td><button type='button' className='ux-row-button' onClick={() => onOpenProduct(r.productId)}>{nameOf(r.name, r.productId)}</button></td><td className='is-number'>{qty(r.qty)}</td><td className='is-number'>{money(r.value)}</td>{expected.show ? <td className='is-number'>{money(expected.product(r.productId).stock)}</td> : null}</tr>)}</tbody>
                            </table>
                        </TableRoom>
                    ) : <Empty>Everything with stock sold at least once.</Empty>}
                </Card>
            </div>

            <div className='inv-pair'>
                <Card title='Running low' description='At or under the restock level set for each place.' actions={view.low.length ? <Button small onClick={() => onOpenTab('products', { low: '1' })}>Show every one</Button> : null}>
                    {view.low.length ? (
                        <TableRoom>
                            <table className='ux-table'>
                                <thead><tr><th>Product</th><th>Place</th><th className='is-number'>On hand</th><th className='is-number'>Restock at</th><th /></tr></thead>
                                <tbody>{view.low.map((l) => (
                                    <tr key={`${l.productId}-${l.location}`}>
                                        <td><button type='button' className='ux-row-button' onClick={() => onOpenProduct(l.productId)}>{nameOf(l.name, l.productId)}</button></td>
                                        <td>{l.location}</td>
                                        <td className='is-number'>{l.out ? <Tag tone='bad'>Out, {qty(l.qty)}</Tag> : qty(l.qty)}</td>
                                        <td className='is-number'>{qty(l.level)}</td>
                                        <td>{onRestock && places.find((p) => p.name === l.location)?.buys !== false ? <Button small onClick={() => onRestock([l])}>Start a purchase request</Button> : null}</td>
                                    </tr>
                                ))}</tbody>
                            </table>
                        </TableRoom>
                    ) : <Empty>Nothing is under its restock level.</Empty>}
                </Card>
                <Card title='Expiring' description='Batches still on hand that expire within the warning days, or already have.'>
                    {view.expiring.length ? (
                        <TableRoom>
                            <table className='ux-table'>
                                <thead><tr><th>Product</th><th>Place</th><th className='is-number'>Quantity</th><th>Expires</th></tr></thead>
                                <tbody>{view.expiring.map((e, i) => <tr key={`${e.productId}-${e.location}-${i}`}><td><button type='button' className='ux-row-button' onClick={() => onOpenProduct(e.productId)}>{nameOf(e.name, e.productId)}</button></td><td>{e.location}</td><td className='is-number'>{qty(e.qty)}</td><td>{e.expired ? <Tag tone='bad'>Expired {showDate(e.expiry)}</Tag> : <span className='ux-date'>{showDate(e.expiry)}</span>}</td></tr>)}</tbody>
                            </table>
                        </TableRoom>
                    ) : <Empty>Nothing expires soon. Expiry dates are kept when expiry tracking is on in Units and settings.</Empty>}
                </Card>
            </div>

            <div className='inv-pair'>
                <Card title='Recent stock counts' description={`Posted in ${period}.`} actions={<Button small onClick={() => onOpenTab('counts', { fresh: '1' })}>Count stock</Button>}>
                    {view.counts.length ? (
                        <TableRoom>
                            <table className='ux-table'>
                                <thead><tr><th>Number</th><th>Date</th><th>Place</th><th className='is-number'>Products</th><th className='is-number'>Value changed</th><th>By</th></tr></thead>
                                <tbody>{view.counts.map((c) => <tr key={c.number}><td><button type='button' className='ux-row-button' onClick={() => onOpenTab('movements', { reference: c.number })}>{c.number}</button></td><td><span className='ux-date'>{showDate(c.day)}</span></td><td>{c.location}</td><td className='is-number'>{c.lines}</td><td className='is-number'>{money(c.value)}</td><td>{c.by || '-'}</td></tr>)}</tbody>
                            </table>
                        </TableRoom>
                    ) : <Empty>No stock count was posted in this period.</Empty>}
                </Card>
                <Card title='Below zero' description='Places where the records show less than nothing.'>
                    {view.negative.length ? (
                        <TableRoom>
                            <table className='ux-table'>
                                <thead><tr><th>Product</th><th>Place</th><th className='is-number'>Records show</th></tr></thead>
                                <tbody>{view.negative.map((n) => <tr key={`${n.productId}-${n.location}`}><td><button type='button' className='ux-row-button' onClick={() => onOpenProduct(n.productId)}>{nameOf(n.name, n.productId)}</button></td><td>{n.location}</td><td className='is-number'><Tag tone='bad'>{qty(n.qty)}</Tag></td></tr>)}</tbody>
                            </table>
                        </TableRoom>
                    ) : <Empty>No place shows less than nothing.</Empty>}
                </Card>
            </div>
        </div>
    )
}

export default Overview
