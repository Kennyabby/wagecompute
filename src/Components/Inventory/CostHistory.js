import { useEffect, useMemo, useRef, useState } from 'react'
import { CartesianGrid, ComposedChart, Line, ResponsiveContainer, Scatter, Tooltip, XAxis, YAxis } from 'recharts'
import { Button, Dialog, Empty, LoadFailed, Loading, Notice, Stat, TableRoom, Tag } from '../Shared/ui/kit'
import { EXPECTED_HELP, EXPECTED_LABEL, useExpectedCosts } from '../Shared/expectedCosts'
import useWho from './useWho'
import { countOf, money, nameOf, qty, shortMoney, showDate, showWhen } from './inventoryFields'

const AVERAGE = '#257de0'
const PAID = '#f47230'
const AXIS = { fontSize: 12, fill: '#5d6c63' }

const Tip = ({ active, payload }) => {
    if (!active || !payload?.length) return null
    const row = payload[0].payload
    return (
        <div className='inv-tip'>
            <p>{showDate(row.day)}{row.purchaseNo ? `, ${row.purchaseNo}` : ''}</p>
            <div><i style={{ background: AVERAGE }} aria-hidden='true' /><strong>{money(row.after)}</strong><span>Average cost after it</span></div>
            <div><i style={{ background: PAID }} aria-hidden='true' /><strong>{money(row.unitCost)}</strong><span>{row.kind === 'cost' ? 'Added on its own' : row.kind === 'return' ? 'Each, taken back' : 'Paid each'}</span></div>
        </div>
    )
}

/** One sentence on how a step moved the average. */
const told = (step, unit) => {
    const how = step.kind === 'cost' ? `${money(Math.abs(step.cost))} ${step.cost < 0 ? 'taken off' : 'added'} by ${step.costNo || 'landed cost'}, with no goods`
        : step.kind === 'return'
        ? `${qty(Math.abs(step.quantity), unit)} taken back at ${money(step.unitCost)} each`
        : `${qty(step.quantity, unit)} received at ${money(step.unitCost)} each`
    const total = `${qty(step.totalQty, unit)} bought in all for ${money(step.totalCost)}`
    if (step.after === null) return `${how}. Nothing is left on the books, so the cost stays as it was.`
    if (step.before === null) return `${how}. The first receipt sets the cost: ${money(step.after)}.`
    const moved = step.change > 0 ? `up ${money(step.change)}` : step.change < 0 ? `down ${money(-step.change)}` : 'unchanged'
    return `${how}. ${total}, so the average is ${money(step.after)}, ${moved}.`
}

const CostHistory = ({ productId, ask, mayFix, purchaseLink, costLink, onChanged, onClose }) => {
    const who = useWho()
    const expected = useExpectedCosts()
    const [data, setData] = useState(null)
    const [failed, setFailed] = useState('')
    const [busy, setBusy] = useState(false)
    const [problem, setProblem] = useState('')
    const [note, setNote] = useState('')
    const turn = useRef(0)
    const load = async () => {
        const mine = turn.current + 1
        turn.current = mine
        setFailed('')
        const resp = await ask('inventory/costHistory', { productId })
        if (turn.current !== mine) return
        if (resp?.err || !resp?.ok) setFailed(resp?.mess || 'The cost history could not be loaded.')
        else setData(resp)
    }
    useEffect(() => { load() }, [productId]) // eslint-disable-line react-hooks/exhaustive-deps

    const fix = async () => {
        if (busy) return
        setBusy(true)
        setProblem('')
        const resp = await ask('inventory/recalculateCost', { productId })
        setBusy(false)
        if (resp?.err || !resp?.ok) { setProblem(resp?.mess || 'The cost could not be brought up to date.'); return }
        setNote(resp.mess)
        load()
        if (onChanged) onChanged()
    }

    const trend = useMemo(() => (data ? [...data.steps].reverse().filter((s) => s.after !== null) : []), [data])
    const product = data?.product
    const unit = product?.unit || ''
    const first = trend[0]
    const last = trend[trend.length - 1]

    const body = () => {
        if (failed && !data) return <LoadFailed onRetry={load}>{failed}</LoadFailed>
        if (!data) return <Loading label='Working out the cost history' rows={5} />
        const typed = data.changes.filter((c) => c.how === 'typed')
        return (
            <>
                {note ? <div className='ux-message'><Notice tone='good' title='Up to date'>{note}</Notice></div> : null}
                {problem ? <div className='ux-message'><Notice tone='warn' title='Not changed'>{problem}</Notice></div> : null}
                <p className='inv-lead'>
                    The cost price is the average of every purchase receipt: everything paid for this product divided by everything received.
                    Freight, duty and invoice differences posted in Landed cost are part of what was paid. A receipt that was taken back comes off both. Sales, transfers, counts and production use this cost but do not change it.
                </p>
                <div className='ux-stats is-headline'>
                    <Stat label='Cost price now' value={money(product.costPrice)} note={product.salesPrice > 0 ? `Sells for ${money(product.salesPrice)}, margin ${Math.round(((product.salesPrice - product.costPrice) / product.salesPrice) * 100)}%` : 'No sales price set'} />
                    <Stat label='Receipts counted' value={countOf(data.stepCount, 'step', 'steps')} note={data.totals.average === null ? 'No purchase received yet' : `${qty(data.totals.qty, unit)} for ${money(data.totals.cost)}`} />
                    <Stat
                        label='Since the first receipt'
                        value={first && last ? (last.after === first.after ? 'No change' : `${last.after > first.after ? 'Up' : 'Down'} ${money(Math.abs(last.after - first.after))}`) : '-'}
                        tone={first && last && last.after > first.after ? 'warn' : ''}
                        note={first && last ? `${money(first.after)} on ${showDate(first.day)}, ${money(last.after)} now` : 'Needs a purchase receipt'}
                    />
                </div>
                {!data.settled ? (
                    <div className='ux-message'>
                        <Notice tone='warn' title={`The receipts give ${money(data.totals.average)}, the product holds ${money(product.costPrice)}`} action={mayFix ? <Button small onClick={fix} disabled={busy}>{busy ? 'Working...' : `Set it to ${money(data.totals.average)}`}</Button> : null}>
                            A recalculation did not finish, or ran before returns were taken off. {mayFix ? 'Setting it is recorded below with your name.' : 'Someone who may edit product details can set it.'}
                        </Notice>
                    </div>
                ) : null}

                <h3 className='ux-section inv-gap'>How it came to {money(product.costPrice)}</h3>
                {trend.length > 1 ? (
                    <>
                        <div className='inv-legend'>
                            <span><i style={{ background: AVERAGE }} aria-hidden='true' />Average cost after each receipt</span>
                            <span><i className='is-dot' style={{ background: PAID }} aria-hidden='true' />Price paid on that receipt</span>
                        </div>
                        <div className='inv-chart' style={{ height: 240 }}>
                            <ResponsiveContainer width='100%' height='100%'>
                                <ComposedChart data={trend} margin={{ top: 8, right: 12, bottom: 0, left: 8 }}>
                                    <CartesianGrid vertical={false} stroke='#e3e9e5' />
                                    <XAxis dataKey='day' tick={AXIS} tickLine={false} axisLine={false} tickFormatter={(d) => showDate(d)} minTickGap={24} />
                                    <YAxis tick={AXIS} tickLine={false} axisLine={false} tickFormatter={shortMoney} width={60} domain={['auto', 'auto']} />
                                    <Tooltip content={<Tip />} />
                                    <Line type='stepAfter' dataKey='after' stroke={AVERAGE} strokeWidth={2} dot={false} activeDot={{ r: 5, stroke: '#fff', strokeWidth: 2 }} isAnimationActive={false} />
                                    <Scatter dataKey='unitCost' fill={PAID} stroke='#fff' strokeWidth={2} isAnimationActive={false} />
                                </ComposedChart>
                            </ResponsiveContainer>
                        </div>
                    </>
                ) : null}
                {data.steps.length ? (
                    <TableRoom>
                        <table className='ux-table inv-steps'>
                            <thead><tr><th>Date</th><th>What changed it</th><th className='is-number'>Quantity</th><th className='is-number'>Each</th><th className='is-number'>Cost</th>{expected.show ? <th className='is-number' title={EXPECTED_HELP}>{EXPECTED_LABEL}</th> : null}<th className='is-number'>Average after</th><th>How</th></tr></thead>
                            <tbody>{data.steps.map((s, i) => (
                                <tr key={`${s.day}-${s.purchaseNo}-${i}`}>
                                    <td><span className='ux-date'>{showDate(s.day)}</span></td>
                                    <td>
                                        {s.kind === 'cost' ? <Tag tone='good'>Landed cost</Tag> : s.kind === 'return' ? <Tag tone='warn'>Taken back</Tag> : <Tag>Received</Tag>}{' '}
                                        {s.costNo ? <>{costLink?.(s.costNo) ? <button type='button' className='ux-row-button' onClick={costLink(s.costNo)}>{s.costNo}</button> : s.costNo}{' on '}</> : null}
                                        {s.purchaseNo && purchaseLink(s.purchaseNo) ? <button type='button' className='ux-row-button' onClick={purchaseLink(s.purchaseNo)}>{s.purchaseNo}</button> : s.purchaseNo || 'Purchase'}
                                        {s.vendor ? <small className='inv-sub'>from {nameOf(s.vendor, s.vendorNo)}</small> : null}
                                        {s.by ? <small className='inv-sub'>by {who(s.by)}{s.location ? `, into ${s.location}` : ''}</small> : null}
                                    </td>
                                    <td className='is-number'>{s.kind === 'cost' ? '-' : qty(s.quantity, unit)}</td>
                                    <td className='is-number'>{s.kind === 'cost' ? '-' : money(s.unitCost)}</td>
                                    <td className='is-number'>{money(s.cost)}</td>
                                    {expected.show ? <td className='is-number'>{s.kind === 'receipt' && expected.receipt(productId, s.purchaseNo) ? money(expected.receipt(productId, s.purchaseNo)) : '-'}</td> : null}
                                    <td className='is-number'>
                                        <strong>{s.after === null ? '-' : money(s.after)}</strong>
                                        {s.change ? <small className={`inv-sub ${s.change > 0 ? 'is-up' : 'is-down'}`}>{s.change > 0 ? '+' : '-'}{money(Math.abs(s.change))}</small> : null}
                                    </td>
                                    <td className='inv-how'>{told(s, unit)}</td>
                                </tr>
                            ))}</tbody>
                        </table>
                    </TableRoom>
                ) : <Empty title='No purchase received yet'>{product.costPrice > 0 ? `${money(product.costPrice)} was typed in on the product. The first purchase receipt replaces it with what was paid.` : 'The first purchase receipt sets the cost.'}</Empty>}
                {data.stepCount > data.steps.length ? <p className='ux-note'>The latest {data.steps.length} of {data.stepCount} steps are listed. The averages count every one.</p> : null}

                <h3 className='ux-section inv-gap'>When the stored cost changed</h3>
                {data.changes.length ? (
                    <TableRoom>
                        <table className='ux-table'>
                            <thead><tr><th>When</th><th>Why</th><th className='is-number'>From</th><th className='is-number'>To</th><th>By</th></tr></thead>
                            <tbody>{data.changes.map((c, i) => (
                                <tr key={`${c.at}-${i}`}>
                                    <td><span className='ux-date'>{showWhen(c.at)}</span></td>
                                    <td>{c.why}{c.reference ? <small className='inv-sub'>{c.reference}</small> : null}{c.salesTo ? <small className='inv-sub'>Sales price {money(c.salesFrom)} to {money(c.salesTo)} by mark-up</small> : null}</td>
                                    <td className='is-number'>{money(c.from)}</td>
                                    <td className='is-number'>{money(c.to)}</td>
                                    <td>{c.by ? who(c.by) : 'The system'}</td>
                                </tr>
                            ))}</tbody>
                        </table>
                    </TableRoom>
                ) : <p className='ux-note'>Changes are recorded from now on. Earlier ones are rebuilt from the receipts above.</p>}
                {!typed.length && product.createdAt && !data.steps.length && product.costPrice > 0 ? <p className='ux-note'>The cost was typed in when the product was added{product.createdBy ? ` by ${who(product.createdBy)}` : ''}.</p> : null}
            </>
        )
    }

    return (
        <Dialog wide title={product ? `Cost of ${nameOf(product.name, product.i_d)}` : 'Cost history'} onClose={onClose} footer={<Button onClick={onClose}>Close</Button>}>
            {body()}
        </Dialog>
    )
}

export default CostHistory
