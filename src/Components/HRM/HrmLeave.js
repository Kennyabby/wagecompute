import { useEffect, useState } from 'react'
import { IoAdd, IoDownloadOutline } from 'react-icons/io5'
import { Button, Card, Dialog, Empty, Field, Loading, Notice, Paged, SlideOver, Tabs, TableRoom, Tag } from '../Shared/ui/kit'
import { useKept } from '../Shared/ui/place'
import SheetExport from '../Shared/lists/SheetExport'
import { asSheet } from './HrmAttendance'
import { Person, countOf, hasRole, holds, showDay, todayInLagos } from './hrmShared'

// HRM leave (plan 7.5, appendix L). The server counts the days, checks the
// balance and decides who may act at each stage (UserModule/HRM/hrmLeave.js);
// this page shows what it answers and never sends a day count of its own.

// Own requests live under My HR, so the Leave tab is only for people who file
// for others or decide requests. Otherwise staff saw the same list twice.
export const seesLeaveTab = (me) => holds(me, 'leave_request_management') || holds(me, 'leave_approval')

const Problem = ({ text }) => (text ? <div className='ux-message'><Notice tone='warn' title='This needs your attention'><span role='alert'>{text}</span></Notice></div> : null)
const statusTag = (request) => {
    if (request.status === 'approved') return <Tag tone='good'>Approved</Tag>
    if (request.status === 'rejected') return <Tag tone='bad'>Turned down</Tag>
    if (request.status === 'cancelled') return <Tag>Cancelled</Tag>
    return <Tag tone='warn'>Waiting: {request.stageLabel}</Tag>
}
const dates = (request) => (request.from === request.to ? showDay(request.from) : `${showDay(request.from)} to ${showDay(request.to)}`)

/**
 * The form for a new request, for oneself or, for HR, anyone. The server's own
 * count is shown as the dates change. With `editing` it changes a request that
 * is still waiting; the person stays the same and the request starts its
 * approvals again from the first stage.
 */
const RequestForm = ({ ask, say, me, people, types, forOthers, onDone, onClose, editing = null }) => {
    const [form, setForm] = useState(editing
        ? { employeeId: editing.employeeId, leaveTypeId: editing.leaveTypeId, from: editing.from, to: editing.to, reason: editing.reason || '' }
        : { employeeId: '', leaveTypeId: '', from: todayInLagos(), to: todayInLagos(), reason: '' })
    const [count, setCount] = useState(null)
    const [problem, setProblem] = useState('')
    const [busy, setBusy] = useState(false)
    const ready = form.leaveTypeId && form.from && form.to && (!forOthers || form.employeeId)
    useEffect(() => {
        if (!ready) { setCount(null); return undefined }
        let live = true
        const timer = setTimeout(async () => {
            const resp = await ask('hrm/leave/days', editing ? { ...form, except: editing.id } : form)
            if (live) setCount(resp.err ? { days: 0, problem: resp.mess || 'The days could not be counted.' } : resp)
        }, 350)
        return () => { live = false; clearTimeout(timer) }
    }, [form.employeeId, form.leaveTypeId, form.from, form.to]) // eslint-disable-line react-hooks/exhaustive-deps
    const send = async () => {
        setBusy(true)
        const resp = editing
            ? await ask('hrm/leave/edit', { id: editing.id, leaveTypeId: form.leaveTypeId, from: form.from, to: form.to, reason: form.reason })
            : await ask('hrm/leave/request', form)
        setBusy(false)
        if (resp.err || !resp.request) { setProblem(resp.mess || (editing ? 'The request could not be changed.' : 'The request could not be sent.')); return }
        say(editing ? `Leave request ${resp.request.no} changed. It is waiting for the ${resp.request.stageLabel.toLowerCase()}.` : `Leave request ${resp.request.no} sent. It is waiting for the ${resp.request.stageLabel.toLowerCase()}.`)
        onDone()
    }
    return (
        <Dialog title={editing ? `Change leave request ${editing.no}` : forOthers ? 'File leave for an employee' : 'Ask for leave'} onClose={onClose} onSubmit={send}
            footer={<><Button onClick={onClose}>Cancel</Button><Button variant='primary' type='submit' disabled={!ready || busy || !count?.days || !!count?.problem}>{busy ? 'Saving' : editing ? 'Save the change' : 'Send the request'}</Button></>}>
            <Problem text={problem} />
            <div className='ux-grid'>
                {editing ? <p className='is-wide'><strong>{editing.name} ({editing.employeeId})</strong></p> : forOthers ? (
                    <Field label='Employee'>
                        <select value={form.employeeId} onChange={(event) => setForm({ ...form, employeeId: event.target.value })}>
                            <option value=''>Choose</option>
                            {me.employee ? <option value={me.employee.id}>Myself, {me.employee.name} ({me.employee.id})</option> : null}
                            {people.filter((person) => person.i_d !== me.employee?.id).map((person) => <option key={person.i_d} value={person.i_d}>{person.name} ({person.i_d})</option>)}
                        </select>
                    </Field>
                ) : null}
                <Field label='Leave type'>
                    <select value={form.leaveTypeId} onChange={(event) => setForm({ ...form, leaveTypeId: event.target.value })}>
                        <option value=''>Choose</option>
                        {types.map((type) => <option key={type.id} value={type.id}>{type.name}</option>)}
                    </select>
                </Field>
                <Field label='First day'><input type='date' value={form.from} onChange={(event) => setForm({ ...form, from: event.target.value, to: event.target.value > form.to ? event.target.value : form.to })} /></Field>
                <Field label='Last day'><input type='date' min={form.from} value={form.to} onChange={(event) => setForm({ ...form, to: event.target.value })} /></Field>
                <Field label='Reason (optional)' wide><input maxLength={500} value={form.reason} onChange={(event) => setForm({ ...form, reason: event.target.value })} /></Field>
            </div>
            {!ready ? <p className='hrm-note'>Choose the leave type and dates to see how many working days they take.</p>
                : !count ? <Loading label='Counting the working days' rows={1} />
                    : count.problem ? <Problem text={count.problem} />
                        : (
                            <Notice title={`${countOf(count.days, 'working day', 'working days')}`}>
                                {count.skipped?.length ? `Not counted: ${count.skipped.map((day) => `${showDay(day.date)} (${day.why})`).join(', ')}.` : 'Every day in those dates is a working day.'}
                            </Notice>
                        )}
        </Dialog>
    )
}

/** Approve, pass on or turn down one request. */
const Decide = ({ ask, say, request, onDone, onClose, superAdmin }) => {
    const [mode, setMode] = useState('approve')
    const [text, setText] = useState('')
    const [problem, setProblem] = useState('')
    const [busy, setBusy] = useState(false)
    const final = request.stage === 'hr'
    const go = async (finalOverride = false) => {
        setBusy(true)
        const resp = mode === 'approve'
            ? await ask('hrm/leave/approve', { id: request.id, note: text, final: finalOverride })
            : await ask('hrm/leave/reject', { id: request.id, reason: text })
        setBusy(false)
        if (resp.err || !resp.request) { setProblem(resp.mess || 'That could not be done.'); return }
        say(resp.request.status === 'approved' ? 'Approved. The days are now leave in attendance.' : resp.request.status === 'rejected' ? 'Turned down.' : `Passed on to the ${resp.request.stageLabel.toLowerCase()}.`)
        onDone()
    }
    return (
        <Dialog title={`Leave request ${request.no}`} onClose={onClose} onSubmit={() => go(false)}
            footer={(
                <>
                    <Button onClick={onClose}>Cancel</Button>
                    {mode === 'approve' && superAdmin && !final ? <Button disabled={busy} onClick={() => go(true)}>Approve it fully now</Button> : null}
                    <Button variant='primary' type='submit' disabled={busy || (mode === 'reject' && text.trim().length < 3)}>
                        {busy ? 'Saving' : mode === 'reject' ? 'Turn it down' : final ? 'Approve' : 'Approve and pass on'}
                    </Button>
                </>
            )}>
            <Problem text={problem} />
            <p><strong>{request.name} ({request.employeeId})</strong>: {request.leaveType}, {dates(request)}, {countOf(request.days, 'working day', 'working days')}.</p>
            {request.reason ? <p>Reason given: {request.reason}</p> : null}
            <Tabs label='Decision' items={[{ key: 'approve', label: final ? 'Approve' : 'Approve and pass on' }, { key: 'reject', label: 'Turn down' }]} value={mode} onChange={setMode} />
            <Field label={mode === 'reject' ? 'Why it is turned down' : 'Note (optional)'} wide>
                <input maxLength={300} value={text} onChange={(event) => setText(event.target.value)} />
            </Field>
        </Dialog>
    )
}

const Steps = ({ request }) => (
    <ol className='hrm-steps'>
        {request.steps.map((step, index) => (
            // eslint-disable-next-line react/no-array-index-key
            <li key={index}><strong>{step.action[0].toUpperCase() + step.action.slice(1)}</strong> by {step.by}, {showDay(step.at)}{step.note ? `: ${step.note}` : ''}</li>
        ))}
    </ol>
)

const RequestPanel = ({ request, onClose, actions }) => (
    <SlideOver className='hrm-overlay' title={`Leave request ${request.no}`} subtitle={`${request.name} (${request.employeeId})`} onClose={onClose} footer={actions}>
        <dl className='hrm-facts'>
            <dt>Leave type</dt><dd>{request.leaveType}</dd>
            <dt>Dates</dt><dd>{dates(request)}</dd>
            <dt>Working days</dt><dd>{request.days}</dd>
            <dt>Status</dt><dd>{statusTag(request)}</dd>
            {request.reason ? <><dt>Reason</dt><dd>{request.reason}</dd></> : null}
        </dl>
        <h3 className='hrm-subhead'>What happened</h3>
        <Steps request={request} />
    </SlideOver>
)

const RequestTable = ({ rows, label, onOpen, showName = true }) => (
    <Paged rows={rows} label={label} size={20} sizes={[50, 100]}>
        {(page) => (
            <TableRoom>
                <table className='ux-table'>
                    <thead><tr><th>No.</th>{showName ? <th>Employee</th> : null}<th>Leave type</th><th>Dates</th><th>Days</th><th>Status</th><th>Asked</th></tr></thead>
                    <tbody>{page.map((row) => (
                        <tr key={row.id}>
                            <td><button type='button' className='ux-row-button' onClick={() => onOpen(row)}>{row.no}</button></td>{showName ? <td><Person id={row.employeeId} name={row.name} /></td> : null}<td>{row.leaveType}</td><td>{dates(row)}</td><td>{row.days}</td><td>{statusTag(row)}</td><td>{showDay(row.at)}</td>
                        </tr>
                    ))}</tbody>
                </table>
            </TableRoom>
        )}
    </Paged>
)

const Balances = ({ data }) => (
    !data ? <Loading label='Loading balances' rows={2} /> : !data.balances.length ? <Empty title='No leave types yet'>HR adds leave types on the Lists tab.</Empty> : (
        <TableRoom>
            <table className='ux-table'>
                <thead><tr><th>Leave type</th><th>A year</th><th>Taken</th><th>Waiting</th><th>Left</th><th>Service needed</th></tr></thead>
                <tbody>{data.balances.map((row) => (
                    <tr key={row.leaveTypeId}>
                        <td>{row.name}</td><td>{row.most === null ? 'No limit' : row.most}</td><td>{row.used}</td><td>{row.waiting}</td><td>{row.left === null ? '-' : row.left}</td>
                        <td>{row.monthsRequired ? `${row.monthsRequired} months${row.eligible ? '' : ', not yet'}` : 'None'}</td>
                    </tr>
                ))}</tbody>
            </table>
        </TableRoom>
    )
)

const HrmLeave = ({ me, ask, say, only = '' }) => {
    const manages = holds(me, 'leave_request_management')
    const approves = holds(me, 'leave_approval')
    const views = [
        ...(me.employee ? [{ key: 'mine', label: 'My leave' }] : []),
        ...(approves ? [{ key: 'queue', label: 'Waiting for me' }] : []),
        ...(manages || approves ? [{ key: 'all', label: 'All requests' }] : []),
    ].filter((item) => !only || item.key === only)
    const [view, setView] = useKept('leave.view', views.some((item) => item.key === 'queue') ? 'queue' : views[0]?.key)
    const current = views.some((item) => item.key === view) ? view : views[0]?.key
    const [types, setTypes] = useState([])
    const [people, setPeople] = useState([])
    const [mine, setMine] = useState(null)
    const [balances, setBalances] = useState(null)
    const [queue, setQueue] = useState(null)
    const [all, setAll] = useState(null)
    const [status, setStatus] = useKept('leave.status', '')
    const [open, setOpen] = useState(null)
    const [dialog, setDialog] = useState(null)
    const [problem, setProblem] = useState('')

    useEffect(() => {
        ask('hrm/lists/options', { lists: ['leaveTypes'] }).then((resp) => setTypes(resp.lists?.leaveTypes || []))
        if (manages) ask('hrm/employees/picker', {}).then((resp) => setPeople(resp.rows || []))
    }, [ask, manages])

    const fetchIt = async () => {
        setProblem('')
        if (current === 'mine') {
            const [list, held] = await Promise.all([ask('hrm/leave/mine', {}), ask('hrm/leave/balances', {})])
            if (list.err) setProblem(list.mess || 'Your leave could not be loaded.')
            setMine(list.requests || [])
            setBalances(held.err ? { balances: [] } : held)
        } else if (current === 'queue') {
            const resp = await ask('hrm/leave/queue', {})
            if (resp.err) setProblem(resp.mess || 'The requests could not be loaded.')
            setQueue(resp.requests || [])
        } else if (current === 'all') {
            const resp = await ask('hrm/leave/list', { status })
            if (resp.err) setProblem(resp.mess || 'The requests could not be loaded.')
            setAll(resp.requests || [])
        }
    }
    useEffect(() => { fetchIt() }, [current, status]) // eslint-disable-line react-hooks/exhaustive-deps
    const done = () => { setDialog(null); setOpen(null); fetchIt() }

    const cancel = async () => {
        const resp = await ask('hrm/leave/cancel', { id: dialog.request.id, reason: dialog.reason })
        if (resp.err) { setProblem(resp.mess || 'It could not be cancelled.'); return }
        say(dialog.request.status === 'approved' ? 'Cancelled. The days are no longer leave in attendance.' : 'Request cancelled.')
        done()
    }

    const remove = async () => {
        const resp = await ask('hrm/leave/delete', { ids: [dialog.request.id] })
        if (resp.err) { setProblem(resp.mess || 'It could not be deleted.'); return }
        const result = (resp.results || [])[0]
        if (!result?.ok) { setProblem(result?.reason || 'It could not be deleted.'); return }
        say(`Leave request ${dialog.request.no} deleted.`)
        done()
    }

    const ownId = me.employee?.id
    const actionsFor = (request) => {
        const buttons = []
        if (request.status === 'pending' && current === 'queue') buttons.push(<Button key='decide' variant='primary' onClick={() => setDialog({ kind: 'decide', request })}>Decide</Button>)
        const mayCancel = (request.status === 'pending' && request.employeeId === ownId) || (manages && hasRole(me, 'super_admin', 'hr_admin') && ['pending', 'approved'].includes(request.status))
        if (manages && request.status === 'pending') buttons.push(<Button key='change' onClick={() => setDialog({ kind: 'change', request })}>Change</Button>)
        if (mayCancel) buttons.push(<Button key='cancel' onClick={() => setDialog({ kind: 'cancel', request, reason: '' })}>Cancel this leave</Button>)
        if (me.superAdmin && request.deletable) buttons.push(<Button key='delete' variant='danger' onClick={() => setDialog({ kind: 'delete', request })}>Delete</Button>)
        return buttons.length ? <>{buttons}</> : null
    }

    if (!current) return <Card><Empty title='Nothing here for you'>Leave is for staff with an employee record, and for people who approve or manage leave.</Empty></Card>
    const asking = me.employee || manages
    return (
        <Card
            title='Leave'
            description='The server counts working days without off days and public holidays. Approved days count as leave in attendance and payroll.'
            actions={(
                <>
                    {asking ? <Button variant='primary' onClick={() => setDialog({ kind: 'new' })}><IoAdd aria-hidden='true' /> {manages ? 'File leave' : 'Ask for leave'}</Button> : null}
                    {manages || approves ? <Button onClick={() => setDialog({ kind: 'export' })}><IoDownloadOutline aria-hidden='true' /> Export</Button> : null}
                </>
            )}>
            {views.length > 1 ? <Tabs label='Leave views' items={views} value={current} onChange={setView} /> : null}
            <Problem text={dialog ? '' : problem} />
            {current === 'mine' ? (
                <>
                    <h3 className='hrm-subhead'>Balances this year</h3>
                    <Balances data={balances} />
                    <h3 className='hrm-subhead'>My requests</h3>
                    {!mine ? <Loading rows={3} /> : !mine.length ? <Empty title='No leave requests yet' /> : <RequestTable rows={mine} label='leave requests' onOpen={setOpen} showName={false} />}
                </>
            ) : current === 'queue' ? (
                !queue ? <Loading rows={3} /> : !queue.length ? <Empty title='Nothing is waiting for you' /> : <RequestTable rows={queue} label='requests waiting' onOpen={setOpen} />
            ) : (
                <>
                    <Field label='Show'>
                        <select value={status} onChange={(event) => setStatus(event.target.value)}>
                            <option value=''>Every request</option><option value='pending'>Waiting</option><option value='approved'>Approved</option><option value='rejected'>Turned down</option><option value='cancelled'>Cancelled</option>
                        </select>
                    </Field>
                    {!all ? <Loading rows={4} /> : !all.length ? <Empty title='No requests' /> : <RequestTable rows={all} label='leave requests' onOpen={setOpen} />}
                </>
            )}
            {open && !dialog ? <RequestPanel request={open} onClose={() => setOpen(null)} actions={actionsFor(open)} /> : null}
            {dialog?.kind === 'new' ? <RequestForm ask={ask} say={say} me={me} people={people} types={types} forOthers={manages} onDone={done} onClose={() => setDialog(null)} /> : null}
            {dialog?.kind === 'change' ? <RequestForm ask={ask} say={say} me={me} people={people} types={types} forOthers={manages} editing={dialog.request} onDone={done} onClose={() => setDialog(null)} /> : null}
            {dialog?.kind === 'delete' ? (
                <Dialog title={`Delete leave request ${dialog.request.no}`} onClose={() => setDialog(null)} onSubmit={remove}
                    footer={<><Button onClick={() => setDialog(null)}>Keep it</Button><Button variant='danger' type='submit'>Delete it</Button></>}>
                    <Problem text={problem} />
                    <p>{dialog.request.name} ({dialog.request.employeeId}), {dialog.request.leaveType}, {dates(dialog.request)}. It was never approved, so nothing in attendance or payroll used it. The deletion is kept in the HRM audit log.</p>
                </Dialog>
            ) : null}
            {dialog?.kind === 'decide' ? <Decide ask={ask} say={say} request={dialog.request} superAdmin={me.superAdmin} onDone={done} onClose={() => setDialog(null)} /> : null}
            {dialog?.kind === 'cancel' ? (
                <Dialog title={`Cancel leave request ${dialog.request.no}`} onClose={() => setDialog(null)} onSubmit={cancel}
                    footer={<><Button onClick={() => setDialog(null)}>Keep it</Button><Button variant='primary' type='submit' disabled={dialog.request.status === 'approved' && dialog.reason.trim().length < 3}>Cancel the leave</Button></>}>
                    <Problem text={problem} />
                    <p>{dialog.request.status === 'approved' ? 'The days stop counting as leave in attendance. A payroll run that has counted them already stops this.' : 'The request is closed and kept on record.'}</p>
                    <Field label={dialog.request.status === 'approved' ? 'Why' : 'Why (optional)'} wide><input maxLength={300} value={dialog.reason} onChange={(event) => setDialog({ ...dialog, reason: event.target.value })} /></Field>
                </Dialog>
            ) : null}
            {dialog?.kind === 'export' ? (
                <SheetExport title='Export leave requests' file='leave requests' onClose={() => setDialog(null)} choices={[
                    { key: 'all', label: 'Every request you can see', note: 'One row per request.', sheet: 'Leave', make: async () => { const resp = await ask('hrm/leave/export', {}); if (resp.err || !resp.columns) throw new Error(resp.mess || 'The export could not be made.'); return asSheet(resp) } },
                ]} />
            ) : null}
        </Card>
    )
}

export default HrmLeave
