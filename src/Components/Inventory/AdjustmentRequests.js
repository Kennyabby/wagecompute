import { useEffect, useMemo, useState } from 'react'
import { Button, Card, Empty, LoadFailed, Loading, Notice, Paged, SearchBox, SlideOver, TableRoom, Tag } from '../Shared/ui/kit'
import { countOf, matches, money, nameOf, qty, showDate, showWhen } from './inventoryFields'
import useWho from './useWho'
import { CostLineWords } from '../Shared/costLines'
import StockTrail from './StockTrail'
import { ApprovalFacts, ApprovalNotices, DecideDialog, StatusTag, canDecide, isFinalRank, useMe } from './approvalBits'

const FILTERS = [['', 'Every request'], ['forme', 'Waiting for my approval'], ['requested', 'Waiting for approval'], ['rejected', 'Turned down'], ['posted', 'Posted'], ['withdrawn', 'Withdrawn']]

// Stock counts and adjustments sent for approval. Nothing changes in stock
// until the final rank approves one; the count is then compared with the
// records as of its own date (wageserver /inventory/decideAdjustment).
const AdjustmentRequests = ({ ask, act, busy, problem, setProblem, may, onMovements, onCounted, openFirst = '' }) => {
    const who = useWho()
    const me = useMe()
    const [data, setData] = useState(null)
    const [failed, setFailed] = useState('')
    const [query, setQuery] = useState('')
    const [filter, setFilter] = useState(openFirst ? '' : 'forme')
    const [openId, setOpenId] = useState(null)
    const [asking, setAsking] = useState('')
    const load = async () => {
        setFailed('')
        const resp = await ask('inventory/adjustmentRequests')
        if (!resp || resp.err || !resp.ok) { setFailed(resp?.mess || 'The requests could not be loaded.'); return }
        setData(resp)
    }
    useEffect(() => { load() }, []) // eslint-disable-line react-hooks/exhaustive-deps
    const rank = data?.rank || null
    const lower = (value) => String(value || '').trim().toLowerCase()
    const all = useMemo(() => data?.requests || [], [data])
    const forMe = all.filter((r) => canDecide(r, me, rank)).length
    useEffect(() => { if (data && filter === 'forme' && !forMe) setFilter('') }, [data]) // eslint-disable-line react-hooks/exhaustive-deps
    const rows = useMemo(() => all
        .filter((r) => !filter || (filter === 'forme' ? canDecide(r, me, rank) : r.status === filter))
        .filter((r) => matches({ search: `${r.adjustmentNo} ${r.location} ${r.reason} ${r.requestedBy} ${(r.lines || []).map((l) => `${l.name} ${l.productId}`).join(' ')}` }, query)), [all, filter, query, me, rank])
    const open = openId ? all.find((r) => r._id === openId) : null
    const mine = (r) => lower(r?.createdBy) === lower(me) || may.admin
    const after = () => { setAsking(''); load(); if (onCounted) onCounted() }

    if (failed && !data) return <LoadFailed onRetry={load}>{failed}</LoadFailed>
    if (!data) return <Loading label='Loading count requests' rows={4} />
    return (
        <>
            {forMe && filter !== 'forme' ? (
                <div className='ux-message'>
                    <Notice tone='warn' title={`${countOf(forMe, 'count waits', 'counts wait')} for your approval`} action={<Button small onClick={() => setFilter('forme')}>Show them</Button>}>
                        Open each one to see the figures before you approve it or turn it down.
                    </Notice>
                </div>
            ) : null}
            <div className='ux-toolbar'>
                <SearchBox label='Search count requests' placeholder='Search by number, place, product or person' value={query} onChange={(event) => setQuery(event.target.value)} />
                <select className='ux-input' aria-label='Show' value={filter} onChange={(event) => setFilter(event.target.value)}>
                    {FILTERS.map(([value, label]) => <option key={value} value={value}>{label}{value === 'forme' ? ` (${forMe})` : value ? ` (${all.filter((r) => r.status === value).length})` : ''}</option>)}
                </select>
                <span className='ux-muted ux-push'>{rows.length} of {countOf(all.length, 'request', 'requests')}</span>
            </div>
            {rows.length ? (
                <Card flush>
                    <Paged rows={rows} label='requests' keepAs='adjreq' resetKey={`${query}|${filter}`}>{(page) => (
                        <table className='ux-table'>
                            <thead><tr><th>Number</th><th>Date</th><th>Place</th><th>Kind</th><th className='is-number'>Products</th><th>Where it is</th><th>Asked by</th></tr></thead>
                            <tbody>{page.map((r) => (
                                <tr key={r._id}>
                                    <td><button type='button' className='ux-row-button' onClick={() => { setProblem(''); setOpenId(r._id) }}>{r.adjustmentNo}</button></td>
                                    <td><span className='ux-date'>{showDate(r.postingDate)}</span></td>
                                    <td>{r.location}</td>
                                    <td>{r.mode === 'count' ? 'Count' : 'Change'}<small className='inv-sub'>{r.reason}</small></td>
                                    <td className='is-number'>{(r.lines || []).length}</td>
                                    <td><StatusTag status={r.status} />{canDecide(r, me, rank) ? <Tag tone='warn'>Needs you</Tag> : null}</td>
                                    <td>{who(r.requestedBy)}<small className='inv-sub'>{showWhen(r.requestedAt)}</small></td>
                                </tr>
                            ))}</tbody>
                        </table>
                    )}</Paged>
                </Card>
            ) : <Empty title={filter || query ? 'Nothing matches' : 'No count requests yet'}>{filter || query ? 'Clear the search or choose Every request.' : 'Counts and adjustments sent for approval show here until they are decided.'}</Empty>}

            {open ? (
                <SlideOver wide title={open.adjustmentNo} subtitle={`${open.mode === 'count' ? 'Count' : 'Adjustment'} at ${open.location}, ${showDate(open.postingDate)}`} onClose={() => setOpenId(null)}
                    footer={(
                        <>
                            {['requested', 'rejected'].includes(open.status) && mine(open) ? <Button variant='danger' disabled={busy} onClick={() => act('inventory/withdrawAdjustment', { requestId: open._id }, 'The request could not be withdrawn.', after)}>Withdraw it</Button> : null}
                            {open.status === 'posted' && open.changed ? <Button onClick={() => onMovements(open.adjustmentNo)}>See the stock lines</Button> : null}
                            <span className='ux-push' />
                            {canDecide(open, me, rank) ? <Button disabled={busy} onClick={() => setAsking('reject')}>Turn it down</Button> : null}
                            {canDecide(open, me, rank) ? <Button variant='primary' disabled={busy} onClick={() => setAsking('approve')}>{isFinalRank(rank) ? 'Approve and post' : `Approve at rank ${rank.level}`}</Button> : null}
                        </>
                    )}>
                    {problem && !asking ? <div className='ux-message'><Notice tone='warn' title='Not done'>{problem}</Notice></div> : null}
                    <ApprovalNotices record={open} me={me} rank={rank} who={who} mine={mine(open)} />
                    <dl className='ux-facts inv-facts'>
                        <div><dt>Where it is</dt><dd><StatusTag status={open.status} /></dd></div>
                        <div><dt>Reason</dt><dd>{open.reason}</dd></div>
                        {open.notes ? <div><dt>Notes</dt><dd>{open.notes}</dd></div> : null}
                        {open.costLines?.length ? <div><dt>Cost lines</dt><dd><CostLineWords ids={open.costLines} /></dd></div> : null}
                        {open.status === 'posted' ? <div><dt>Changed</dt><dd>{open.changed ? `${countOf(open.changed, 'product', 'products')}, ${money(Math.abs(open.value || 0))} ${open.value >= 0 ? 'added' : 'taken off'}` : 'Nothing: the count matched the records'}</dd></div> : null}
                        <ApprovalFacts record={open} who={who} />
                    </dl>
                    <TableRoom>
                        <table className='ux-table'>
                            <thead><tr><th>Product</th><th className='is-number'>{open.mode === 'count' ? 'Counted' : 'Add or take away'}</th></tr></thead>
                            <tbody>{(open.lines || []).map((l) => <tr key={l.productId}><td>{nameOf(l.name, l.productId)}</td><td className='is-number'>{open.mode === 'change' && l.value > 0 ? '+' : ''}{qty(l.value, l.unit)}</td></tr>)}</tbody>
                        </table>
                    </TableRoom>
                    {open.mode === 'count' && open.status === 'requested' ? <p className='ux-note'>When it is approved, each count is compared with the records at the end of {showDate(open.postingDate)} and only the differences are posted.</p> : null}
                    <StockTrail body={{ kind: 'adjustment', id: open._id }} version={`${open.status}-${(open.history || []).length}`} names={new Map((open.lines || []).map((l) => [l.productId, l.name]))} status={open.status} />
                </SlideOver>
            ) : null}
            {(asking === 'approve' || asking === 'reject') && open ? (
                <DecideDialog name={open.adjustmentNo} rank={rank} approve={asking === 'approve'} busy={busy} problem={problem}
                    describe={asking === 'approve' ? `${countOf((open.lines || []).length, 'product', 'products')} at ${open.location}, dated ${showDate(open.postingDate)}.` : ''}
                    onClose={() => setAsking('')}
                    onSubmit={(note) => act('inventory/decideAdjustment', { requestId: open._id, approve: asking === 'approve', note }, 'The request could not be decided.', after)} />
            ) : null}
        </>
    )
}

export default AdjustmentRequests
