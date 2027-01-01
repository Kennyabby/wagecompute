import { useEffect, useMemo, useState } from 'react'
import { IoAdd, IoArrowForward } from 'react-icons/io5'
import { Button, Card, Dialog, Empty, Field, Notice, Paged, SearchBox, SlideOver, TableRoom, Tag } from '../Shared/ui/kit'
import { SortHeading } from '../Shared/lists/sorting'
import Lines, { emptyLine, filledLines, linesProblem } from './Lines'
import { EXPECTED_HELP, EXPECTED_LABEL, useExpectedCosts } from '../Shared/expectedCosts'
import useWho from './useWho'
import StockTrail from './StockTrail'
import { TRANSFER_ACTIONS, TRANSFER_STATUS, isRequest, countOf, inOrder, matches, money, nameOf, qty, showDate, showWhen, today } from './inventoryFields'

const COLUMNS = [
    { key: 'transferNo', label: 'Order' },
    { key: 'postingDate', label: 'Date', date: true },
    { key: 'route', label: 'From and to' },
    { key: 'count', label: 'Products', number: true },
    { key: 'value', label: 'Value', number: true },
    { key: 'expected', label: EXPECTED_LABEL, number: true },
    { key: 'status', label: 'Where it is' },
    { key: 'lastAt', label: 'Last action', date: true },
]
const OPEN = ['draft', 'requested', 'rejected']
const FILTERS = [['', 'Every order'], ['forme', 'Waiting for my approval'], ['requested', 'Waiting for approval'], ['draft', 'Drafts'], ['rejected', 'Turned down'], ['posted', 'Posted'], ['withdrawn', 'Withdrawn'], ['mine', 'Written by me']]

const TransferForm = ({ start, snap, minDate, may, busy, problem, onSave, onClose }) => {
    const places = (snap.places || []).map((p) => p.name)
    const goods = (snap.products || []).filter((p) => (p.type || 'goods') === 'goods')
    const byId = new Map(goods.map((p) => [p.i_d, p]))
    const [form, setForm] = useState(() => ({
        from: start?.from || '', to: start?.to || '', postingDate: start?.postingDate && start.postingDate >= (minDate || '') ? start.postingDate : today(), notes: start?.notes || '',
        lines: start?.lines?.length ? start.lines.map((l) => ({ productId: l.productId, quantity: String(l.quantity) })) : [emptyLine()],
    }))
    const set = (name) => (event) => setForm((was) => ({ ...was, [name]: event.target.value }))
    const over = filledLines(form.lines).find((l) => form.from && l.quantity > (byId.get(l.productId)?.onHand?.[form.from] || 0))
    const wrong = !form.from || !form.to ? 'Choose where the stock leaves from and where it goes.' : form.from === form.to ? 'The two places must be different.' : linesProblem(form.lines)
    const send = (then) => { if (!wrong && !busy) onSave({ order: { ...(start?._id ? { _id: start._id } : {}), from: form.from, to: form.to, postingDate: form.postingDate, notes: form.notes, lines: filledLines(form.lines).map(({ productId, quantity }) => ({ productId, quantity })) }, then }) }
    return (
        <SlideOver
            wide
            title={start?.transferNo ? `Edit ${start.transferNo}` : 'New transfer order'}
            subtitle='Stock moves only when the order is posted, at each product’s cost price then.'
            onClose={onClose}
            footer={(
                <>
                    <Button onClick={onClose}>Cancel</Button>
                    <span className='ux-push' />
                    <Button onClick={() => send('draft')} disabled={busy || !form.from || !form.to}>Save as a draft</Button>
                    {/* Nobody posts a transfer directly. A final-rank approver's own
                        request carries their approval and posts at once. */}
                    <Button variant='primary' onClick={() => send('request')} disabled={busy || !!wrong}>{finalRank(may) ? 'Approve and post' : 'Send for approval'}</Button>
                </>
            )}
        >
            {problem ? <div className='ux-message'><Notice tone='warn' title='Not saved'>{problem}</Notice></div> : null}
            <div className='inv-fields'>
                <Field label='From'><select value={form.from} onChange={set('from')}><option value=''>Choose a place</option>{places.map((p) => <option key={p} value={p}>{p}</option>)}</select></Field>
                <Field label='To'><select value={form.to} onChange={set('to')}><option value=''>Choose a place</option>{places.filter((p) => p !== form.from).map((p) => <option key={p} value={p}>{p}</option>)}</select></Field>
                <Field label='Date' hint={minDate ? 'Without backlog access only today can be used.' : 'Up to today.'}><input type='date' value={form.postingDate} min={minDate || undefined} max={today()} onChange={set('postingDate')} /></Field>
                <Field label='Notes' wide><input value={form.notes} maxLength={500} onChange={set('notes')} placeholder='What it is for, who is carrying it' /></Field>
            </div>
            <h3 className='ux-section inv-gap'>What moves</h3>
            <Lines
                lines={form.lines}
                products={goods}
                onChange={(lines) => setForm((was) => ({ ...was, lines }))}
                stockAt={(line) => (line.productId && form.from ? byId.get(line.productId)?.onHand?.[form.from] || 0 : null)}
                unitOf={(id) => byId.get(id)?.salesUom || ''}
                quantityLabel='Move'
                extra={[{ key: 'value', label: 'Value', number: true, render: (line) => (line.productId && Number(line.quantity) > 0 ? money(Number(line.quantity) * (Number(byId.get(line.productId)?.costPrice) || 0)) : '-') }]}
            />
            {over ? <div className='ux-message'><Notice tone='warn' title={`${byId.get(over.productId)?.name} has ${qty(byId.get(over.productId)?.onHand?.[form.from] || 0)} at ${form.from}`} action={<Button small onClick={() => setForm((was) => ({ ...was, lines: was.lines.map((l) => (l.productId === over.productId ? { ...l, quantity: String(Math.max(byId.get(over.productId)?.onHand?.[form.from] || 0, 0)) } : l)) }))}>Move what is there</Button>}>It can be saved, but it cannot be posted until the stock is there.</Notice></div> : null}
            {wrong && form.lines.some((l) => l.productId) ? <p className='inv-error' role='alert'>{wrong}</p> : null}
        </SlideOver>
    )
}

const finalRank = (may) => !!may.rank && may.rank.level >= may.rank.final
const lowerOf = (value) => String(value || '').trim().toLowerCase()
const topRankOf = (order) => (order.approvals || []).reduce((most, a) => Math.max(most, Number(a.level) || 0), 0)
// The same test the server makes in /inventory/decideTransfer: on the
// approval rules, not the one who asked, not approved by them already, and
// ranked above every approval it has so far.
const canDecide = (order, me, may) => !!may.rank && order.status === 'requested'
    && lowerOf(order.requestedBy) !== lowerOf(me)
    && !(order.approvals || []).some((a) => lowerOf(a.by) === lowerOf(me))
    && may.rank.level > topRankOf(order)

const TransferPanel = ({ order, snap, me, may, busy, problem, onEdit, onRequest, onApprove, onReject, onWithdraw, onMovements, onClose }) => {
    const status = TRANSFER_STATUS[order.status] || { label: order.status, tone: '' }
    const byId = new Map((snap.products || []).map((p) => [p.i_d, p]))
    const who = useWho()
    const expected = useExpectedCosts()
    const mine = order.createdBy === me || may.admin
    const open = OPEN.includes(order.status)
    const decides = canDecide(order, me, may)
    const top = topRankOf(order)
    const requests = (order.history || []).filter(isRequest).length
    const value = order.status === 'posted' ? order.value : (order.lines || []).reduce((sum, l) => sum + (Number(l.quantity) || 0) * (Number(byId.get(l.productId)?.costPrice) || 0), 0)
    return (
        <SlideOver
            wide
            title={order.transferNo}
            subtitle={<span className='inv-route'>{order.from} <IoArrowForward aria-label='to' /> {order.to}</span>}
            onClose={onClose}
            footer={(
                <>
                    {open && mine ? <Button variant='danger' onClick={onWithdraw} disabled={busy}>Withdraw</Button> : null}
                    {order.status === 'posted' ? <Button onClick={onMovements}>See the stock lines</Button> : null}
                    <span className='ux-push' />
                    {open && mine ? <Button onClick={onEdit} disabled={busy}>Edit</Button> : null}
                    {['draft', 'rejected'].includes(order.status) && mine ? <Button onClick={onRequest} disabled={busy}>{finalRank(may) ? 'Approve and post' : order.status === 'rejected' ? 'Send it again' : 'Send for approval'}</Button> : null}
                    {decides ? <Button onClick={onReject} disabled={busy}>Turn it down</Button> : null}
                    {decides ? <Button variant='primary' onClick={onApprove} disabled={busy}>{may.rank.level >= may.rank.final ? 'Approve and post' : `Approve at rank ${may.rank.level}`}</Button> : null}
                </>
            )}
        >
            {problem ? <div className='ux-message'><Notice tone='warn' title='Not done'>{problem}</Notice></div> : null}
            {order.status === 'requested' && !decides ? <div className='ux-message'><Notice title='Waiting for approval'>{top ? `It has approval up to rank ${top}. It waits for an approver above rank ${top}.` : 'Someone who approves transfers decides it.'} Stock moves once it is fully approved.</Notice></div> : null}
            {decides && may.rank.level < may.rank.final ? <div className='ux-message'><Notice title={`You approve at rank ${may.rank.level} of ${may.rank.final}`}>Your approval is recorded and the order then waits for an approver above your rank. Stock moves when the final rank approves it.</Notice></div> : null}
            {order.status === 'rejected' && order.decisionNote ? <div className='ux-message'><Notice tone='warn' title={`Turned down by ${who(order.decidedBy)}${order.decidedAt ? `, ${showWhen(order.decidedAt)}` : ''}`}>{order.decisionNote}{mine ? ' Change it and send it again, or withdraw it.' : ''}</Notice></div> : null}
            <dl className='ux-facts inv-facts'>
                <div><dt>Where it is</dt><dd><Tag tone={status.tone}>{status.label}</Tag></dd></div>
                <div><dt>Date</dt><dd><span className='ux-date'>{showDate(order.postingDate)}</span></dd></div>
                <div><dt>Value</dt><dd>{money(value)}{order.status === 'posted' ? '' : <small className='inv-sub'>At today’s cost prices</small>}</dd></div>
                {expected.show ? <div title={EXPECTED_HELP}><dt>{EXPECTED_LABEL}</dt><dd>{money(expectedOf(expected, order, byId))}</dd></div> : null}
                <div><dt>Written by</dt><dd>{who(order.createdBy) || '-'}<small className='inv-sub'>{showWhen(order.createdAt)}</small></dd></div>
                {requests ? <div><dt>Sent for approval</dt><dd>{countOf(requests, 'time', 'times')}{order.requestedBy ? <small className='inv-sub'>Last by {who(order.requestedBy)}, {showWhen(order.requestedAt)}</small> : null}</dd></div> : null}
                {(order.approvals || []).map((a, i) => <div key={`${a.by}-${a.at}-${i}`}><dt>{`Approved at rank ${a.level}`}</dt><dd>{who(a.by)}<small className='inv-sub'>{showWhen(a.at)}{a.note ? `, ${a.note}` : ''}</small></dd></div>)}
                {order.decidedBy ? <div><dt>{order.status === 'rejected' ? 'Turned down by' : 'Approved by'}</dt><dd>{who(order.decidedBy)}<small className='inv-sub'>{showWhen(order.decidedAt)}</small></dd></div> : null}
                {order.postedBy ? <div><dt>Posted by</dt><dd>{who(order.postedBy)}<small className='inv-sub'>{showWhen(order.postedAt)}</small></dd></div> : null}
                {order.notes ? <div><dt>Notes</dt><dd>{order.notes}</dd></div> : null}
            </dl>
            <h3 className='ux-section inv-gap'>What moves</h3>
            <TableRoom>
                <table className='ux-table'>
                    <thead><tr><th>Product</th><th className='is-number'>Quantity</th>{order.status !== 'posted' ? <th className='is-number'>At {order.from} now</th> : null}{order.status !== 'posted' ? <th className='is-number'>At {order.to} now</th> : null}<th className='is-number'>Value</th>{expected.show && order.status !== 'posted' ? <th className='is-number' title={EXPECTED_HELP}>{EXPECTED_LABEL}</th> : null}</tr></thead>
                    <tbody>{(order.lines || []).map((l) => {
                        const product = byId.get(l.productId)
                        const have = product?.onHand?.[order.from] || 0
                        return (
                            <tr key={l.productId}>
                                <td>{nameOf(l.name || product?.name, l.productId)}</td>
                                <td className='is-number'>{qty(l.quantity, l.unit)}</td>
                                {order.status !== 'posted' ? <td className='is-number'>{have < l.quantity ? <Tag tone='bad'>{qty(have)}, short</Tag> : qty(have)}</td> : null}
                                {order.status !== 'posted' ? <td className='is-number'>{qty(product?.onHand?.[order.to] || 0)}</td> : null}
                                <td className='is-number'>{money((Number(l.quantity) || 0) * (Number(product?.costPrice) || 0))}</td>
                                {expected.show && order.status !== 'posted' ? <td className='is-number'>{money(expected.part(l.productId, (Number(l.quantity) || 0) * (Number(product?.costPrice) || 0)))}</td> : null}
                            </tr>
                        )
                    })}</tbody>
                </table>
            </TableRoom>
            {order.status !== 'draft' || order.hasStockTrail ? (
                <StockTrail
                    body={{ kind: 'transfer', id: order._id }}
                    version={`${order.status}-${(order.history || []).length}`}
                    names={new Map((snap.products || []).map((p) => [p.i_d, p.name]))}
                    status={order.status}
                />
            ) : null}
            <h3 className='ux-section inv-gap'>Who did what</h3>
            <ol className='inv-timeline'>
                {[...(order.history || [])].reverse().map((h, i) => (
                    <li key={`${h.at}-${i}`} className={`is-${String(h.action).replace(/ /g, '-')}`}>
                        <strong>{TRANSFER_ACTIONS[h.action] || h.action}</strong>
                        <span>{who(h.by) || 'Someone'}, {showWhen(h.at)}</span>
                        {h.note ? <p>{h.note}</p> : null}
                    </li>
                ))}
            </ol>
        </SlideOver>
    )
}

/** What is expected of a transfer's value: from its lines once posted, worked out from today's stock before. */
const expectedOf = (expected, order, byId) => (order.status === 'posted' ? expected.ref(order.transferNo) : (order.lines || []).reduce((n, l) => n + expected.part(l.productId, (Number(l.quantity) || 0) * (Number(byId.get(l.productId)?.costPrice) || 0)), 0))

const TransfersTab = ({ draft, onDraftUsed, snap, me, may, minDate, kept, ask, act, busy, problem, setProblem, onMovements }) => {
    const { query, setQuery, filter, setFilter, sort, setSort, openId, setOpenId } = kept
    const who = useWho()
    const [editing, setEditing] = useState(null)
    // The Stock list can hand over lines typed against it; they open as a new
    // order, which is then checked and approved like any other.
    useEffect(() => {
        if (!draft) return
        setProblem('')
        setEditing({ start: draft })
        onDraftUsed()
    }, [draft]) // eslint-disable-line react-hooks/exhaustive-deps
    const [asking, setAsking] = useState('') // approve, reject, withdraw
    const [note, setNote] = useState('')
    const expected = useExpectedCosts()
    const byId = useMemo(() => new Map((snap.products || []).map((p) => [p.i_d, p])), [snap.products])
    const orders = useMemo(() => snap.transfers || [], [snap.transfers])
    const rows = useMemo(() => orders.map((o) => {
        const last = (o.history || [])[o.history?.length - 1] || {}
        return {
            key: o._id, order: o, transferNo: o.transferNo, postingDate: o.postingDate, route: `${o.from} to ${o.to}`, count: (o.lines || []).length, value: Number(o.value) || 0, expected: expectedOf(expected, o, byId),
            status: o.status, lastAt: last.at || o.createdAt, lastBy: last.by || o.createdBy, lastAction: TRANSFER_ACTIONS[last.action] || '',
            requests: (o.history || []).filter(isRequest).length,
            search: `${o.transferNo} ${o.from} ${o.to} ${o.createdBy} ${(o.lines || []).map((l) => `${l.name} ${l.productId}`).join(' ')} ${o.notes || ''}`,
        }
    }), [orders, byId, expected.waiting]) // eslint-disable-line react-hooks/exhaustive-deps
    const shown = useMemo(() => inOrder(rows.filter((r) => matches(r, query) && (!filter || (filter === 'mine' ? r.order.createdBy === me : filter === 'forme' ? canDecide(r.order, me, may) : r.status === filter))), sort, COLUMNS), [rows, query, filter, sort, me, may])
    const waiting = rows.filter((r) => canDecide(r.order, me, may))
    const open = openId ? orders.find((o) => o._id === openId) : null

    const save = (body) => act('inventory/saveTransfer', body, 'The transfer order could not be saved.', (resp) => { setEditing(null); if (resp.order?._id) setOpenId(resp.order._id) })
    const decide = (approve) => act('inventory/decideTransfer', { orderId: open._id, approve, note }, approve ? 'The order could not be approved.' : 'The order could not be turned down.', () => { setAsking(''); setNote('') })

    return (
        <>
            {waiting.length ? (
                <div className='ux-message'>
                    <Notice tone='warn' title={`${countOf(waiting.length, 'request waits', 'requests wait')} for your approval`} action={<Button small onClick={() => setFilter('forme')}>Show them</Button>}>
                        Open each one to see what moves before you approve it or turn it down.
                    </Notice>
                </div>
            ) : null}
            <div className='ux-toolbar'>
                <SearchBox label='Search transfer orders' placeholder='Search by number, place, product or person' value={query} onChange={(event) => setQuery(event.target.value)} />
                <select className='ux-input' aria-label='Show' value={filter} onChange={(event) => setFilter(event.target.value)}>
                    {FILTERS.map(([value, label]) => <option key={value} value={value}>{label}{value === 'forme' ? ` (${waiting.length})` : value && value !== 'mine' ? ` (${rows.filter((r) => r.status === value).length})` : ''}</option>)}
                </select>
                <span className='ux-muted ux-push'>{shown.length} of {countOf(rows.length, 'order', 'orders')}</span>
                {may.request ? <Button variant='primary' onClick={() => { setProblem(''); setEditing({ start: null }) }}><IoAdd /> New transfer order</Button> : null}
            </div>
            {rows.length ? (
                <Card flush>
                    {shown.length ? (
                        <Paged rows={shown} label='orders' keepAs='transfers' resetKey={`${query}|${filter}|${sort.key}${sort.down}`}>{(page) => (
                            <table className='ux-table'>
                                <thead><tr>{COLUMNS.filter((c) => c.key !== 'expected' || expected.show).map((c) => <SortHeading key={c.key} column={c} sort={sort} onSort={setSort} className={c.number ? 'is-number' : undefined} />)}</tr></thead>
                                <tbody>{page.map((r) => (
                                    <tr key={r.key} className={openId === r.key ? 'is-selected' : undefined}>
                                        <td><button type='button' className='ux-row-button' onClick={() => { setProblem(''); setOpenId(r.key) }}>{r.transferNo}</button></td>
                                        <td><span className='ux-date'>{showDate(r.postingDate)}</span></td>
                                        <td><span className='inv-route'>{r.order.from} <IoArrowForward aria-label='to' /> {r.order.to}</span></td>
                                        <td className='is-number'>{r.count}</td>
                                        <td className='is-number'>{money(r.status === 'posted' ? r.value : (r.order.lines || []).reduce((s, l) => s + l.quantity * (Number((snap.products || []).find((p) => p.i_d === l.productId)?.costPrice) || 0), 0))}</td>
                                        {expected.show ? <td className='is-number'>{r.expected ? money(r.expected) : '-'}</td> : null}
                                        <td><Tag tone={TRANSFER_STATUS[r.status]?.tone}>{TRANSFER_STATUS[r.status]?.label || r.status}</Tag>{r.requests > 1 ? <small className='inv-sub'>Sent {r.requests} times</small> : null}</td>
                                        <td>{r.lastAction}<small className='inv-sub'>{who(r.lastBy)}, {showWhen(r.lastAt)}</small></td>
                                    </tr>
                                ))}</tbody>
                            </table>
                        )}</Paged>
                    ) : <Empty title='No order matches'><Button small onClick={() => { setQuery(''); setFilter('') }}>Clear the search and filter</Button></Empty>}
                </Card>
            ) : <Empty title='No transfer orders yet'>{may.request ? 'Write one with New transfer order. Each order has its own number, and any number of them can wait for approval at once.' : 'Moving stock between places needs the Internal transfer permission.'}</Empty>}

            {open && !editing ? (
                <TransferPanel
                    order={open} snap={snap} me={me} may={may} busy={busy} problem={asking ? '' : problem}
                    onEdit={() => { setProblem(''); setEditing({ start: open }) }}
                    onRequest={() => save({ order: open, then: 'request' })}
                    onApprove={() => { setProblem(''); setNote(''); setAsking('approve') }}
                    onReject={() => { setProblem(''); setNote(''); setAsking('reject') }}
                    onWithdraw={() => { setProblem(''); setNote(''); setAsking('withdraw') }}
                    onMovements={() => onMovements(open.transferNo)}
                    onClose={() => { setProblem(''); setOpenId(null) }}
                />
            ) : null}
            {editing ? <TransferForm start={editing.start} snap={snap} minDate={minDate} may={may} busy={busy} problem={problem} onSave={save} onClose={() => { setProblem(''); setEditing(null) }} /> : null}
            {asking === 'approve' && open ? (
                <Dialog wide title={`Approve ${open.transferNo} and move the stock?`} onClose={() => setAsking('')} onSubmit={() => decide(true)} footer={<><Button onClick={() => setAsking('')}>Not yet</Button><Button variant='primary' type='submit' disabled={busy}>{busy ? 'Posting...' : 'Approve and post'}</Button></>}>
                    {problem ? <div className='ux-message'><Notice tone='warn' title='Not approved'>{problem}</Notice></div> : null}
                    <p>{countOf((open.lines || []).length, 'product moves', 'products move')} from {open.from} to {open.to}, dated {showDate(open.postingDate)}, written by {who(open.createdBy)}.</p>
                    <ul className='inv-list'>{(open.lines || []).map((l) => <li key={l.productId}>{qty(l.quantity, l.unit)} {nameOf(l.name, l.productId)}</li>)}</ul>
                    <Field label='Note' hint='Kept with the order’s history.'><input value={note} maxLength={500} onChange={(event) => setNote(event.target.value)} /></Field>
                </Dialog>
            ) : null}
            {asking === 'reject' && open ? (
                <Dialog title={`Turn down ${open.transferNo}?`} onClose={() => setAsking('')} onSubmit={() => { if (note.trim()) decide(false) }} footer={<><Button onClick={() => setAsking('')}>Cancel</Button><Button variant='danger' type='submit' disabled={busy || !note.trim()}>Turn it down</Button></>}>
                    {problem ? <div className='ux-message'><Notice tone='warn' title='Not changed'>{problem}</Notice></div> : null}
                    <p>No stock moves. {who(open.createdBy)} sees why, and can change the order and send it again.</p>
                    <Field label='Why'><input value={note} maxLength={500} onChange={(event) => setNote(event.target.value)} autoFocus /></Field>
                </Dialog>
            ) : null}
            {asking === 'withdraw' && open ? (
                <Dialog title={`Withdraw ${open.transferNo}?`} onClose={() => setAsking('')} onSubmit={() => act('inventory/withdrawTransfer', { orderId: open._id, note }, 'The order could not be withdrawn.', () => setAsking(''))} footer={<><Button onClick={() => setAsking('')}>Keep it</Button><Button variant='danger' type='submit' disabled={busy}>Withdraw it</Button></>}>
                    {problem ? <div className='ux-message'><Notice tone='warn' title='Not withdrawn'>{problem}</Notice></div> : null}
                    <p>It stays in the list with its history, and can no longer be sent or posted. No stock has moved.</p>
                    <Field label='Note'><input value={note} maxLength={500} onChange={(event) => setNote(event.target.value)} /></Field>
                </Dialog>
            ) : null}
        </>
    )
}

export default TransfersTab
