import { useEffect, useMemo, useRef, useState } from 'react'
import { IoAdd, IoTrashOutline } from 'react-icons/io5'
import { Button, Card, Dialog, Empty, Field, LoadFailed, Loading, Notice, Paged, SearchBox, Stat, Switch, Tag } from '../Shared/ui/kit'
import useWho from '../Inventory/useWho'
import { money, nameOf } from './partnerFields'

/**
 * Credit limits for corporate customers (server: BusinessPartners/customerCredit.js).
 *
 * While the funds check is on, a sales order, shipment or invoice goes
 * through only when the customer has paid in enough, or the shortfall fits
 * inside a credit limit an approver gave them. Limits change only by request,
 * approved up the ranks set on Settings, Approval Rules, Customers & Vendors.
 * The server decides who may ask, approve or switch; this screen only shows
 * the buttons the answer allows.
 */
const STATES = {
    requested: { label: 'Waiting', tone: 'warn' },
    applying: { label: 'Being applied', tone: 'warn' },
    approved: { label: 'Approved', tone: 'good' },
    rejected: { label: 'Turned down', tone: 'bad' },
    withdrawn: { label: 'Withdrawn', tone: '' },
}
const blankLine = () => ({ customerId: '', enabled: true, limit: '' })
const when = (ms) => (ms ? new Date(ms).toLocaleString(undefined, { day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' }) : '')
const lineWords = (line) => `${nameOf(line.customerName, line.customerNo)}: ${line.enabled ? money(line.limit) : 'credit off'}${line.wasEnabled ? `, was ${money(line.wasLimit)}` : ', had none'}`

const CreditLimits = ({ ask, say, onChanged }) => {
    const who = useWho()
    const [data, setData] = useState(null)
    const [failed, setFailed] = useState('')
    const [query, setQuery] = useState('')
    const [asking, setAsking] = useState(null) // { lines, reason }
    const [deciding, setDeciding] = useState(null) // { request, approve, note }
    const [busy, setBusy] = useState(false)
    const [problem, setProblem] = useState('')
    const turn = useRef(0)

    const load = async () => {
        const mine = turn.current + 1
        turn.current = mine
        const resp = await ask('customer-credit/overview')
        if (turn.current !== mine) return
        if (resp?.err || !resp?.ok) { setFailed(resp?.mess || 'Customer credit could not be loaded. Check the connection and try again.'); return }
        setFailed('')
        setData(resp)
    }
    useEffect(() => { load() }, []) // eslint-disable-line react-hooks/exhaustive-deps

    const act = async (path, body, after) => {
        setBusy(true)
        setProblem('')
        const resp = await ask(path, body)
        setBusy(false)
        if (resp?.err || !resp?.ok) { setProblem(resp?.mess || 'That did not go through. Check the connection and try again.'); return false }
        say(resp.mess || 'Done.')
        if (after) after(resp)
        await load()
        if (onChanged) onChanged()
        return true
    }

    const customers = useMemo(() => data?.customers || [], [data])
    const shown = useMemo(() => {
        const words = query.trim().toLowerCase()
        return words ? customers.filter((c) => `${c.name} ${c.customerNo}`.toLowerCase().includes(words)) : customers
    }, [customers, query])
    const requests = data?.requests || []
    const waiting = requests.filter((r) => r.status === 'requested' || r.status === 'applying')
    const earlier = requests.filter((r) => !waiting.includes(r))
    const withCredit = customers.filter((c) => c.creditOn)
    const short = customers.filter((c) => c.available < 0 && !c.creditOn)

    const openAsk = (customerId = '') => { setProblem(''); setAsking({ lines: [{ ...blankLine(), customerId }], reason: '' }) }
    const setLine = (at, field, value) => setAsking((was) => ({ ...was, lines: was.lines.map((line, i) => (i === at ? { ...line, [field]: value } : line)) }))
    const sendAsk = () => {
        const lines = asking.lines.filter((line) => line.customerId)
        if (!lines.length) { setProblem('Choose at least one customer.'); return }
        if (!asking.reason.trim()) { setProblem('Say why the credit is needed, so the approver can decide.'); return }
        act('customer-credit/request', { reason: asking.reason, lines: lines.map((line) => ({ customerId: line.customerId, enabled: line.enabled, limit: line.enabled ? Number(line.limit) : 0 })) }, () => setAsking(null))
    }
    const sendDecision = () => {
        if (!deciding.approve && !deciding.note.trim()) { setProblem('Say why it is turned down, so the person who asked can see.'); return }
        act('customer-credit/decide', { requestId: deciding.request._id, approve: deciding.approve, note: deciding.note }, () => setDeciding(null))
    }

    if (!data && failed) return <Card><LoadFailed onRetry={load}>{failed}</LoadFailed></Card>
    if (!data) return <Card><Loading label='Loading customer credit' rows={5} /></Card>

    const requestRows = (list, label) => (
        <Paged rows={list} label={label} size={10}>{(page) => (
            <table className='ux-table'>
                <thead><tr><th>Request</th><th>Customers and limits asked for</th><th>Why</th><th>Asked by</th><th>Approvals</th><th>State</th><th><span className='hrm-sr'>Actions</span></th></tr></thead>
                <tbody>
                    {page.map((request) => (
                        <tr key={request._id}>
                            <td className='ux-id'>{request.requestNo}<small className='bpx-sub'>{when(request.requestedAt)}</small></td>
                            <td>{request.lines.map((line) => <div key={line.customerId}>{lineWords(line)}</div>)}</td>
                            <td>{request.reason}{request.decisionNote ? <small className='bpx-sub'>{`Decision: ${request.decisionNote}`}</small> : null}</td>
                            <td>{who(request.requestedBy)}</td>
                            <td>{request.approvals.length ? request.approvals.map((a) => <div key={`${a.by}-${a.level}`}>{`Rank ${a.level}: ${who(a.by)}, ${when(a.at)}`}</div>) : 'None yet'}</td>
                            <td><Tag tone={STATES[request.status]?.tone}>{STATES[request.status]?.label || request.status}</Tag>{request.decidedBy && request.status !== 'requested' ? <small className='bpx-sub'>{`By ${who(request.decidedBy)}, ${when(request.decidedAt)}`}</small> : null}</td>
                            <td className='is-end'>
                                <span className='bpx-actions'>
                                    {request.canDecide ? <Button small variant='primary' disabled={busy} onClick={() => { setProblem(''); setDeciding({ request, approve: true, note: '' }) }}>Approve</Button> : null}
                                    {request.canDecide ? <Button small disabled={busy} onClick={() => { setProblem(''); setDeciding({ request, approve: false, note: '' }) }}>Turn down</Button> : null}
                                    {request.canWithdraw ? <Button small variant='quiet' disabled={busy} onClick={() => act('customer-credit/withdraw', { requestId: request._id })}>Withdraw</Button> : null}
                                </span>
                            </td>
                        </tr>
                    ))}
                </tbody>
            </table>
        )}</Paged>
    )

    return (
        <div className='bpx-credit'>
            {problem && !asking && !deciding ? <div className='ux-message'><Notice tone='warn' title='That did not go through' action={<Button small onClick={() => setProblem('')}>Dismiss</Button>}><span role='alert'>{problem}</span></Notice></div> : null}

            <Card
                title='Customer funds check'
                description='While this is on, a sales order, a shipment or an invoice is refused when the customer has not paid in enough to cover it, unless the shortfall fits within their approved credit limit. Open sales orders count against what they have paid. Quotes are not checked.'
            >
                {data.maySwitch ? (
                    <Switch
                        label={data.fundsCheck ? 'On: sales documents are checked' : 'Off: sales documents are not checked'}
                        hint='Only a workspace admin can change this. Turning it on applies to the next document saved, shipped or posted.'
                        checked={!!data.fundsCheck}
                        disabled={busy}
                        onChange={(event) => act('customer-credit/setFundsCheck', { on: event.target.checked })}
                    />
                ) : (
                    <p className='ux-note'>{data.fundsCheck ? <Tag tone='good'>On</Tag> : <Tag>Off</Tag>} {data.fundsCheck ? 'Sales documents are checked against what each customer has paid.' : 'A workspace admin can turn this on.'}</p>
                )}
            </Card>

            <div className='ux-stats'>
                <Stat label='Customers with credit' value={String(withCredit.length)} note={withCredit.length ? `${money(withCredit.reduce((sum, c) => sum + c.creditLimit, 0))} in limits` : 'None yet'} />
                <Stat label='Requests waiting' value={String(waiting.length)} tone={waiting.some((r) => r.canDecide) ? 'warn' : ''} note={waiting.some((r) => r.canDecide) ? `${waiting.filter((r) => r.canDecide).length} for you to decide` : 'Nothing for you to decide'} />
                <Stat label='Owe more than they paid, no credit' value={String(short.length)} tone={short.length && data.fundsCheck ? 'warn' : ''} note={data.fundsCheck ? 'Their next order is refused' : 'Refused once the check is on'} />
            </div>

            <Card
                flush
                title='Requests'
                description={data.rank ? `You approve at rank ${data.rank.level} of ${data.rank.final}. A request changes limits only once someone at rank ${data.rank.final} approves it.` : 'Each request goes up the ranks set on Settings, Approval Rules, Customers & Vendors. Limits change only at the final approval.'}
                actions={data.mayAsk ? <Button variant='primary' onClick={() => openAsk()}><IoAdd /> Ask for credit limits</Button> : null}
            >
                {waiting.length ? requestRows(waiting, 'waiting requests') : <Empty title='No requests waiting'>{data.mayAsk ? 'Press Ask for credit limits to ask for one customer or several.' : 'Requests to decide show here.'}</Empty>}
            </Card>

            <Card flush title='Customers' description='What each customer has paid in, what is promised to their open orders, and their credit.'>
                <div className='ux-toolbar'>
                    <SearchBox label='Search by name or number' value={query} onChange={(event) => setQuery(event.target.value)} />
                    <span className='ux-count' role='status'>{`${shown.length} of ${customers.length}`}</span>
                </div>
                {!shown.length ? <Empty title={query ? 'Nothing matches' : 'No customers yet'}>{query ? 'Try another word.' : 'Customers added under Customers show here.'}</Empty> : (
                    <Paged rows={shown} label='customers' size={25} keepAs='credit-customers'>{(page) => (
                        <table className='ux-table'>
                            <thead><tr><th>Customer</th><th className='is-number'>Paid in, less invoices</th><th className='is-number'>Open orders</th><th className='is-number'>Available</th><th>Credit</th><th>Approved by</th><th><span className='hrm-sr'>Actions</span></th></tr></thead>
                            <tbody>
                                {page.map((c) => (
                                    <tr key={c.customerId}>
                                        <td>{nameOf(c.name, c.customerNo)}{c.status === 'inactive' ? <small className='bpx-sub'>No longer used</small> : null}</td>
                                        <td className='is-number'>{money(c.onAccount)}</td>
                                        <td className='is-number'>{money(c.committed)}</td>
                                        <td className='is-number'>{c.available < 0 ? <Tag tone='bad'>{money(c.available)}</Tag> : money(c.available)}</td>
                                        <td>{c.creditOn ? <Tag tone='good'>{money(c.creditLimit)}</Tag> : <Tag>None</Tag>}{c.waiting ? <small className='bpx-sub'>{`${c.waiting} waiting`}</small> : null}</td>
                                        <td>{c.approvedBy ? <>{who(c.approvedBy)}<small className='bpx-sub'>{`${when(c.approvedAt)}, ${c.requestNo}`}</small></> : '-'}</td>
                                        <td className='is-end'>{data.mayAsk && !c.waiting ? <Button small onClick={() => openAsk(c.customerId)}>Ask for a limit</Button> : null}</td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    )}</Paged>
                )}
            </Card>

            {earlier.length ? (
                <Card flush title='Earlier requests' description='Approved, turned down and withdrawn requests, newest first.'>
                    {requestRows(earlier, 'earlier requests')}
                </Card>
            ) : null}

            {asking ? (
                <Dialog
                    wide
                    title='Ask for credit limits'
                    onClose={() => { if (!busy) setAsking(null) }}
                    onSubmit={sendAsk}
                    footer={<><Button disabled={busy} onClick={() => setAsking(null)}>Cancel</Button><Button variant='primary' type='submit' disabled={busy}>{busy ? 'Sending...' : 'Send for approval'}</Button></>}
                >
                    <p className='ux-note'>A limit is how far beyond what they have paid a customer may buy. What they already owe uses it up. Nothing changes until the request is fully approved.</p>
                    {problem ? <Notice tone='bad' title='Not sent yet'>{problem}</Notice> : null}
                    {asking.lines.map((line, at) => {
                        const current = customers.find((c) => c.customerId === line.customerId)
                        const taken = asking.lines.filter((other, i) => i !== at).map((other) => other.customerId)
                        return (
                            <div key={at} className='bpx-credit-line'>
                                <Field label='Customer'>
                                    <select value={line.customerId} onChange={(event) => setLine(at, 'customerId', event.target.value)}>
                                        <option value=''>Choose a customer</option>
                                        {customers.filter((c) => !taken.includes(c.customerId) && (!c.waiting || c.customerId === line.customerId)).map((c) => <option key={c.customerId} value={c.customerId}>{nameOf(c.name, c.customerNo)}</option>)}
                                    </select>
                                </Field>
                                <Field label='Credit'>
                                    <select value={line.enabled ? 'on' : 'off'} onChange={(event) => setLine(at, 'enabled', event.target.value === 'on')}>
                                        <option value='on'>Give a limit</option>
                                        <option value='off'>Turn credit off</option>
                                    </select>
                                </Field>
                                {line.enabled ? (
                                    <Field label='Limit (NGN)'>
                                        <input type='number' inputMode='decimal' min='0' step='0.01' value={line.limit} onChange={(event) => setLine(at, 'limit', event.target.value)} placeholder='0.00' />
                                    </Field>
                                ) : null}
                                {asking.lines.length > 1 ? <Button small variant='quiet' aria-label='Remove this customer' onClick={() => setAsking((was) => ({ ...was, lines: was.lines.filter((_, i) => i !== at) }))}><IoTrashOutline /> Remove</Button> : null}
                                {current ? <p className='ux-note bpx-credit-now'>{`Now: ${current.creditOn ? `limit ${money(current.creditLimit)}` : 'no credit'}. Available ${money(current.available)}.`}</p> : null}
                            </div>
                        )
                    })}
                    {asking.lines.length < 50 ? <Button small onClick={() => setAsking((was) => ({ ...was, lines: [...was.lines, blankLine()] }))}><IoAdd /> Add another customer</Button> : null}
                    <Field label='Why it is needed'>
                        <textarea rows={3} maxLength={500} value={asking.reason} onChange={(event) => setAsking((was) => ({ ...was, reason: event.target.value }))} />
                    </Field>
                </Dialog>
            ) : null}

            {deciding ? (
                <Dialog
                    title={`${deciding.approve ? 'Approve' : 'Turn down'} ${deciding.request.requestNo}?`}
                    onClose={() => { if (!busy) setDeciding(null) }}
                    onSubmit={sendDecision}
                    footer={<><Button disabled={busy} onClick={() => setDeciding(null)}>Cancel</Button><Button variant={deciding.approve ? 'primary' : 'danger'} type='submit' disabled={busy}>{busy ? 'Saving...' : deciding.approve ? 'Approve' : 'Turn down'}</Button></>}
                >
                    <ul className='bpx-credit-list'>{deciding.request.lines.map((line) => <li key={line.customerId}>{lineWords(line)}</li>)}</ul>
                    <p className='ux-note'>{deciding.approve
                        ? (data.rank && data.rank.level >= data.rank.final ? 'Yours is the final approval, so these limits apply at once.' : `Your approval is recorded at rank ${data.rank?.level}. The limits apply once someone at rank ${data.rank?.final} approves.`)
                        : 'No limit changes. The person who asked sees your reason.'}</p>
                    {problem ? <Notice tone='bad' title='Not saved yet'>{problem}</Notice> : null}
                    <Field label={deciding.approve ? 'Note (optional)' : 'Why it is turned down'}>
                        <textarea rows={3} maxLength={500} value={deciding.note} onChange={(event) => setDeciding((was) => ({ ...was, note: event.target.value }))} />
                    </Field>
                </Dialog>
            ) : null}
        </div>
    )
}

export default CreditLimits
