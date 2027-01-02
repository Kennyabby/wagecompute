import { useMemo, useState } from 'react'
import { Button, Card, Dialog, Empty, Notice, Paged, SlideOver } from '../Shared/ui/kit'
import { showDate } from '../Employees/employeeFields'
import { ApprovalFacts, ApprovalNotices, DecideDialog, StatusTag, canDecide, topRankOf } from '../Inventory/approvalBits'
import { countOf, money, nameOf } from './assetFields'

// Bookings, depreciation and disposals no longer post straight away: each is
// sent as a request (ASR number) and posts when the final rank on the
// approval rules approves it. The server decides who may approve
// (wageserver UserModule/Assets/assets.js); this only shows what it allows.

export const KIND = {
    post: { label: 'Booking', rank: 'post' },
    depreciate: { label: 'Depreciation', rank: 'depreciate' },
    run: { label: 'Depreciation run', rank: 'depreciate' },
    dispose: { label: 'Disposal', rank: 'dispose' },
    order: { label: 'Purchase', rank: 'post' },
}

export const rankOfKind = (ranks, kind) => (ranks || {})[KIND[kind]?.rank] || null

export const decidableBy = (requests, me, ranks) => (requests || []).filter((request) => canDecide(request, me, rankOfKind(ranks, request.kind)))

const lower = (value) => String(value || '').trim().toLowerCase()

export const describeRequest = (request) => {
    const body = request.body || {}
    const asset = nameOf(request.assetName, request.assetNo)
    if (request.kind === 'post') return `Put ${asset} in the books.`
    if (request.kind === 'order') return `Buy ${request.assetName || 'assets'}, on order ${request.assetNo}. Approving it posts nothing. It can then be ordered.`
    if (request.kind === 'run') return `Post every month of depreciation due up to ${showDate(body.toDate)}, for every asset in use.`
    if (request.kind === 'depreciate') return `Post depreciation of ${body.amount ? money(body.amount) : 'the worked-out amount'} on ${asset} for ${showDate(body.postingDate)}.`
    const sold = Number(body.saleProceeds) > 0
    return `Dispose of ${asset} on ${showDate(body.postingDate)}, ${sold ? `sold for ${money(body.saleProceeds)}${body.buyer ? ` to ${body.buyer}` : ''} into ${body.paymentMethod}` : 'retired with nothing received'}.`
}

const FILTERS = [
    { key: 'forme', label: 'For you to approve' },
    { key: 'requested', label: 'Waiting for approval' },
    { key: 'rejected', label: 'Turned down' },
    { key: 'posted', label: 'Posted' },
    { key: 'withdrawn', label: 'Withdrawn' },
    { key: 'all', label: 'All requests' },
]

const AssetRequests = ({ requests, ranks, me, admin, who, filter, onFilter, openId, onOpen, busy, problem, onRun, onOpenAsset, onOpenOrder }) => {
    const [deciding, setDeciding] = useState(null) // { approve }
    const [withdrawing, setWithdrawing] = useState(false)
    const mineToDecide = useMemo(() => decidableBy(requests, me, ranks), [requests, me, ranks])
    const shown = useMemo(() => (filter === 'forme' ? mineToDecide
        : filter === 'all' ? requests
            : requests.filter((request) => (filter === 'requested' ? ['requested', 'posting'].includes(request.status) : request.status === filter))), [requests, filter, mineToDecide])
    const open = openId ? requests.find((request) => String(request._id) === String(openId)) : null
    const rank = open ? rankOfKind(ranks, open.kind) : null
    const mine = open && lower(open.requestedBy) === lower(me)
    const decides = open ? canDecide(open, me, rank) : false
    const withdraws = open && ['requested', 'rejected'].includes(open.status) && (mine || admin)

    const decide = async (approve, note) => {
        const ok = await onRun('assets/decideRequest', { requestId: open._id, approve, note }, 'The request could not be decided.')
        if (ok) setDeciding(null)
    }
    const withdraw = async () => {
        const ok = await onRun('assets/withdrawRequest', { requestId: open._id }, 'The request could not be withdrawn.')
        if (ok) setWithdrawing(false)
    }

    return (
        <>
            <div className='ux-toolbar'>
                <label className='ux-muted' htmlFor='ast-req-filter'>Show</label>
                <select id='ast-req-filter' className='ast-select' value={filter} onChange={(event) => onFilter(event.target.value)}>
                    {FILTERS.map((item) => <option key={item.key} value={item.key}>{item.key === 'forme' ? `${item.label} (${mineToDecide.length})` : item.label}</option>)}
                </select>
                <span className='ux-muted ux-push'>{countOf(shown.length, 'request', 'requests')}</span>
            </div>
            {shown.length ? (
                <Card flush>
                    <Paged rows={shown} label='requests' keepAs='reqs' resetKey={filter}>{(page) => (
                        <table className='ux-table'>
                            <thead><tr><th>ID</th><th>What</th><th>Asset</th><th>Date</th><th className='is-number'>Amount</th><th>Asked by</th><th>Approvals</th><th>State</th></tr></thead>
                            <tbody>{page.map((request) => {
                                const body = request.body || {}
                                const amount = request.kind === 'dispose' ? Number(body.saleProceeds) || 0 : request.kind === 'depreciate' ? Number(body.amount) || 0 : Number(request.result?.total) || 0
                                const forMe = mineToDecide.includes(request)
                                return (
                                    <tr key={request._id} className={String(openId) === String(request._id) ? 'is-selected' : undefined}>
                                        <td><button type='button' className='ux-row-button' onClick={() => onOpen(String(request._id))}><span className='ux-id'>{request.requestNo}</span></button></td>
                                        <td>{KIND[request.kind]?.label || request.kind}{forMe ? <small className='ast-sub is-due'>Waiting for you</small> : null}</td>
                                        <td>{request.assetId || request.kind === 'order' ? nameOf(request.assetName, request.assetNo) : 'Every asset due'}</td>
                                        <td><span className='ux-date'>{showDate(body.postingDate || body.toDate) || '-'}</span></td>
                                        <td className='is-number'>{amount ? money(amount) : '-'}</td>
                                        <td>{who(request.requestedBy)}<small className='ast-sub'>{showDate(new Date(request.requestedAt || request.createdAt).toISOString().slice(0, 10))}</small></td>
                                        <td>{(request.approvals || []).length ? `Up to rank ${topRankOf(request)}` : 'None yet'}</td>
                                        <td><StatusTag status={request.status} /></td>
                                    </tr>
                                )
                            })}</tbody>
                        </table>
                    )}</Paged>
                </Card>
            ) : (
                <Empty title={filter === 'forme' ? 'Nothing waits for you' : 'No requests here'}>
                    {filter !== 'all' ? <Button small onClick={() => onFilter('all')}>Show all requests</Button> : 'Purchases, bookings, depreciation and disposals are sent here for approval.'}
                </Empty>
            )}

            {open ? (
                <SlideOver
                    wide
                    title={`${KIND[open.kind]?.label || 'Request'} ${open.requestNo}`}
                    subtitle={open.assetId || open.kind === 'order' ? nameOf(open.assetName, open.assetNo) : 'Every asset due'}
                    onClose={() => { if (!busy) onOpen(null) }}
                    footer={(
                        <>
                            {open.assetId && onOpenAsset ? <Button onClick={() => onOpenAsset(open.assetId)}>Open the asset</Button> : null}
                            {open.kind === 'order' && onOpenOrder ? <Button onClick={() => onOpenOrder(open.body?.orderId)}>Open the order</Button> : null}
                            <span className='ux-push' />
                            {withdraws ? <Button disabled={busy} onClick={() => setWithdrawing(true)}>Withdraw it</Button> : null}
                            {decides ? <Button variant='danger' disabled={busy} onClick={() => setDeciding({ approve: false })}>Turn down</Button> : null}
                            {decides ? <Button variant='primary' disabled={busy} onClick={() => setDeciding({ approve: true })}>{rank.level >= rank.final ? (open.kind === 'order' ? 'Approve' : 'Approve and post') : `Approve at rank ${rank.level}`}</Button> : null}
                        </>
                    )}
                >
                    {problem && !deciding && !withdrawing ? <div className='ux-message'><Notice tone='warn' title='This needs your attention'><span role='alert'>{problem}</span></Notice></div> : null}
                    <ApprovalNotices record={open} me={me} rank={rank} who={who} mine={mine} />
                    {open.status === 'posted' && open.result?.mess ? <div className='ux-message'><Notice tone='good' title={open.kind === 'order' ? 'Approved' : 'Posted'}>{open.result.mess}</Notice></div> : null}
                    <p>{describeRequest(open)}</p>
                    <dl className='ux-facts ast-facts'>
                        <div><dt>ID</dt><dd>{open.requestNo}</dd></div>
                        <div><dt>State</dt><dd><StatusTag status={open.status} /></dd></div>
                        {open.body?.notes ? <div><dt>Notes</dt><dd>{open.body.notes}</dd></div> : null}
                        <ApprovalFacts record={open} who={who} />
                        {open.withdrawnBy ? <div><dt>Withdrawn by</dt><dd>{who(open.withdrawnBy)}</dd></div> : null}
                    </dl>
                </SlideOver>
            ) : null}
            {deciding && open ? (
                <DecideDialog
                    name={open.requestNo}
                    describe={describeRequest(open)}
                    rank={rank}
                    approve={deciding.approve}
                    busy={busy}
                    problem={problem}
                    onSubmit={(note) => decide(deciding.approve, note)}
                    onClose={() => setDeciding(null)}
                />
            ) : null}
            {withdrawing && open ? (
                <DecideWithdraw name={open.requestNo} busy={busy} problem={problem} onSubmit={withdraw} onClose={() => setWithdrawing(false)} />
            ) : null}
        </>
    )
}

const DecideWithdraw = ({ name, busy, problem, onSubmit, onClose }) => (
    <Dialog title={`Withdraw ${name}?`} onClose={onClose} onSubmit={onSubmit} footer={<><Button onClick={onClose}>Keep it</Button><Button variant='danger' type='submit' disabled={busy}>{busy ? 'Saving...' : 'Withdraw it'}</Button></>}>
        {problem ? <div className='ux-message'><Notice tone='warn' title='Not withdrawn'>{problem}</Notice></div> : null}
        <p>Nothing has been posted from it. Approvals already given are dropped, and a draft asset can be changed again.</p>
    </Dialog>
)

export default AssetRequests
