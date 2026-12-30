import { useEffect, useState } from 'react'
import { IoAdd, IoDownloadOutline } from 'react-icons/io5'
import { Button, Card, Dialog, Empty, Field, Loading, Notice, Paged, SlideOver, Tabs, TableRoom, Tag } from '../Shared/ui/kit'
import { useKept } from '../Shared/ui/place'
import SheetExport from '../Shared/lists/SheetExport'
import { asSheet } from './HrmAttendance'
import { Person, hasRole, holds, naira, showDay, todayInLagos } from './hrmShared'

// HRM loans and salary advances (plan 7.7, appendix N). The server works out
// the total and the monthly amount and decides who may act at each stage
// (UserModule/HRM/hrmLoans.js); this page never sends figures of its own.

// Own loans live under My HR; this tab is for the people who set up or decide loans.
export const seesLoansTab = (me) => holds(me, 'loan_management') || hasRole(me, 'super_admin', 'finance_manager', 'store_manager')

const Problem = ({ text }) => (text ? <div className='ux-message'><Notice tone='warn' title='This needs your attention'><span role='alert'>{text}</span></Notice></div> : null)
const nextMonth = () => {
    const now = new Date(Date.now() + 3600e3)
    return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1)).toISOString().slice(0, 7)
}
const statusTag = (loan) => {
    if (loan.status === 'approved') return <Tag tone='good'>{loan.payout ? 'Being repaid' : 'Approved, not paid out'}</Tag>
    if (loan.status === 'closed') return <Tag tone='good'>Repaid</Tag>
    if (loan.status === 'rejected') return <Tag tone='bad'>Turned down</Tag>
    if (loan.status === 'cancelled') return <Tag>Cancelled</Tag>
    return <Tag tone='warn'>Waiting: {loan.stageLabel}</Tag>
}

// With `editing` it changes a loan still waiting for approval: the person
// stays the same and the loan starts its approvals again from the first stage.
const LoanForm = ({ ask, say, me, people, forOthers, onDone, onClose, editing = null }) => {
    const [form, setForm] = useState(editing
        ? { employeeId: editing.employeeId, type: editing.type, amount: editing.amount, interestPercent: editing.interestPercent || 0, months: editing.months, startMonth: editing.startMonth, reason: editing.reason || '' }
        : { employeeId: '', type: 'loan', amount: '', interestPercent: 0, months: 3, startMonth: nextMonth(), reason: '' })
    const [problem, setProblem] = useState('')
    const [busy, setBusy] = useState(false)
    const set = (key) => (event) => setForm({ ...form, [key]: event.target.value })
    const amount = Number(form.amount) || 0
    const months = Math.max(1, Number(form.months) || 1)
    const total = amount * (1 + (Number(form.interestPercent) || 0) / 100)
    const send = async () => {
        setBusy(true)
        const body = { ...form, amount, interestPercent: Number(form.interestPercent) || 0, months: Number(form.months) }
        const resp = editing ? await ask('hrm/loans/edit', { ...body, id: editing.id }) : await ask('hrm/loans/create', body)
        setBusy(false)
        if (resp.err || !resp.loan) { setProblem(resp.mess || (editing ? 'The loan could not be changed.' : 'The loan could not be asked for.')); return }
        say(editing ? `Loan ${resp.loan.no} changed. It is waiting for ${resp.loan.stageLabel.toLowerCase()}.` : `Loan ${resp.loan.no} asked for. It is waiting for ${resp.loan.stageLabel.toLowerCase()}.`)
        onDone()
    }
    return (
        <Dialog title={editing ? `Change loan ${editing.no}` : forOthers ? 'File a loan or advance' : 'Ask for a loan or advance'} onClose={onClose} onSubmit={send}
            footer={<><Button onClick={onClose}>Cancel</Button><Button variant='primary' type='submit' disabled={busy || !(amount > 0) || (forOthers && !form.employeeId)}>{busy ? 'Saving' : editing ? 'Save the change' : 'Send for approval'}</Button></>}>
            <Problem text={problem} />
            <div className='ux-grid'>
                {editing ? <p className='is-wide'><strong>{editing.name} ({editing.employeeId})</strong></p> : forOthers ? (
                    <Field label='Employee'>
                        <select value={form.employeeId} onChange={set('employeeId')}>
                            <option value=''>Choose</option>
                            {me.employee ? <option value={me.employee.id}>Myself, {me.employee.name} ({me.employee.id})</option> : null}
                            {people.filter((person) => person.i_d !== me.employee?.id).map((person) => <option key={person.i_d} value={person.i_d}>{person.name} ({person.i_d})</option>)}
                        </select>
                    </Field>
                ) : null}
                <Field label='Kind'><select value={form.type} onChange={set('type')}><option value='loan'>Loan</option><option value='advance'>Salary advance</option></select></Field>
                <Field label='Amount'><input type='number' min={0} step='0.01' value={form.amount} onChange={set('amount')} /></Field>
                <Field label='Interest (percent)'><input type='number' min={0} max={100} step='0.01' value={form.interestPercent} onChange={set('interestPercent')} /></Field>
                <Field label='Repaid over (months)'><input type='number' min={1} max={120} value={form.months} onChange={set('months')} /></Field>
                <Field label='First month taken from pay'><input type='month' value={form.startMonth} onChange={set('startMonth')} /></Field>
                <Field label='Reason (optional)' wide><input maxLength={500} value={form.reason} onChange={set('reason')} /></Field>
            </div>
            {amount > 0 ? <p className='hrm-note'>About {naira(total)} to repay, {naira(total / months)} a month. The server works out the exact figures when it is saved.</p> : null}
        </Dialog>
    )
}

const Decide = ({ ask, say, loan, superAdmin, onDone, onClose }) => {
    const [mode, setMode] = useState('approve')
    const [text, setText] = useState('')
    const [problem, setProblem] = useState('')
    const [busy, setBusy] = useState(false)
    const final = loan.stage === 'super'
    const go = async (fully = false) => {
        setBusy(true)
        const resp = mode === 'approve' ? await ask('hrm/loans/approve', { id: loan.id, note: text, final: fully }) : await ask('hrm/loans/reject', { id: loan.id, reason: text })
        setBusy(false)
        if (resp.err || !resp.loan) { setProblem(resp.mess || 'That could not be done.'); return }
        say(resp.loan.status === 'approved' ? 'Approved. Record the payout once the money is paid.' : resp.loan.status === 'rejected' ? 'Turned down.' : `Passed on to ${resp.loan.stageLabel.toLowerCase()}.`)
        onDone()
    }
    return (
        <Dialog title={`Loan ${loan.no}`} onClose={onClose} onSubmit={() => go(false)}
            footer={<>
                <Button onClick={onClose}>Cancel</Button>
                {mode === 'approve' && superAdmin && !final ? <Button disabled={busy} onClick={() => go(true)}>Approve it fully now</Button> : null}
                <Button variant='primary' type='submit' disabled={busy || (mode === 'reject' && text.trim().length < 3)}>{busy ? 'Saving' : mode === 'reject' ? 'Turn it down' : final ? 'Approve' : 'Approve and pass on'}</Button>
            </>}>
            <Problem text={problem} />
            <p><strong>{loan.name} ({loan.employeeId})</strong>: {loan.typeLabel} of {naira(loan.amount)}, {naira(loan.total)} to repay at {naira(loan.instalment)} a month from {loan.startMonth}.</p>
            {loan.reason ? <p>Reason given: {loan.reason}</p> : null}
            <Tabs label='Decision' items={[{ key: 'approve', label: final ? 'Approve' : 'Approve and pass on' }, { key: 'reject', label: 'Turn down' }]} value={mode} onChange={setMode} />
            <Field label={mode === 'reject' ? 'Why it is turned down' : 'Note (optional)'} wide><input maxLength={300} value={text} onChange={(event) => setText(event.target.value)} /></Field>
        </Dialog>
    )
}

const Payout = ({ ask, say, loan, methods, onDone, onClose }) => {
    const [form, setForm] = useState({ date: todayInLagos(), payPoint: methods[0] || '' })
    const [problem, setProblem] = useState('')
    const [busy, setBusy] = useState(false)
    const save = async () => {
        setBusy(true)
        const resp = await ask('hrm/loans/payout', { id: loan.id, ...form })
        setBusy(false)
        if (resp.err) { setProblem(resp.mess || 'The payout could not be recorded.'); return }
        say(`Payout recorded. ${naira(loan.amount)} is now owed by ${loan.name} in the accounts.`)
        onDone()
    }
    return (
        <Dialog title={`Record the payout of loan ${loan.no}`} onClose={onClose} onSubmit={save}
            footer={<><Button onClick={onClose}>Cancel</Button><Button variant='primary' type='submit' disabled={busy || !form.payPoint}>{busy ? 'Saving' : 'Record the payout'}</Button></>}>
            <Problem text={problem} />
            <p>{naira(loan.amount)} to {loan.name}. In the accounts it leaves the payment method and becomes money the employee owes; payroll instalments clear it.</p>
            <div className='ux-grid'>
                <Field label='Paid on'><input type='date' max={todayInLagos()} value={form.date} onChange={(event) => setForm({ ...form, date: event.target.value })} /></Field>
                <Field label='Paid from'>
                    <select value={form.payPoint} onChange={(event) => setForm({ ...form, payPoint: event.target.value })}>
                        <option value=''>Choose</option>
                        {methods.map((name) => <option key={name} value={name}>{name}</option>)}
                    </select>
                </Field>
            </div>
        </Dialog>
    )
}

const LoanPanel = ({ loan, actions, onClose }) => (
    <SlideOver className='hrm-overlay' title={`${loan.typeLabel} ${loan.no}`} subtitle={`${loan.name} (${loan.employeeId})`} onClose={onClose} footer={actions}>
        <dl className='hrm-facts'>
            <dt>Amount</dt><dd>{naira(loan.amount)}{loan.interestPercent ? `, ${loan.interestPercent}% interest` : ''}</dd>
            <dt>To repay</dt><dd>{naira(loan.total)} at {naira(loan.instalment)} a month over {loan.months} months from {loan.startMonth}</dd>
            <dt>Repaid</dt><dd>{naira(loan.paid)}, {naira(loan.left)} left</dd>
            <dt>Status</dt><dd>{statusTag(loan)}</dd>
            <dt>Paid out</dt><dd>{loan.payout ? `${showDay(loan.payout.date)} from ${loan.payout.payPoint}` : 'Not yet'}</dd>
            {loan.reason ? <><dt>Reason</dt><dd>{loan.reason}</dd></> : null}
        </dl>
        {loan.deductions.length ? (
            <>
                <h3 className='hrm-subhead'>Taken from pay</h3>
                <TableRoom>
                    <table className='ux-table'>
                        <thead><tr><th>Month</th><th>Payroll run</th><th className='is-number'>Amount</th></tr></thead>
                        <tbody>{loan.deductions.map((entry) => <tr key={`${entry.runNo}-${entry.month}`}><td>{entry.month}</td><td>{entry.runNo}</td><td className='is-number'>{naira(entry.amount)}</td></tr>)}</tbody>
                    </table>
                </TableRoom>
            </>
        ) : null}
        <h3 className='hrm-subhead'>What happened</h3>
        <ol className='hrm-steps'>
            {/* eslint-disable-next-line react/no-array-index-key */}
            {loan.steps.map((step, index) => <li key={index}><strong>{step.action[0].toUpperCase() + step.action.slice(1)}</strong> by {step.by}, {showDay(step.at)}{step.note ? `: ${step.note}` : ''}</li>)}
        </ol>
    </SlideOver>
)

const LoanTable = ({ rows, label, onOpen, showName = true }) => (
    <Paged rows={rows} label={label} size={20} sizes={[50, 100]}>
        {(page) => (
            <TableRoom>
                <table className='ux-table'>
                    <thead><tr><th>No.</th>{showName ? <th>Employee</th> : null}<th>Kind</th><th className='is-number'>Amount</th><th className='is-number'>Monthly</th><th className='is-number'>Left</th><th>Status</th><th>Asked</th></tr></thead>
                    <tbody>{page.map((loan) => (
                        <tr key={loan.id}>
                            <td><button type='button' className='ux-row-button' onClick={() => onOpen(loan)}>{loan.no}</button></td>
                            {showName ? <td><Person id={loan.employeeId} name={loan.name} /></td> : null}
                            <td>{loan.typeLabel}</td><td className='is-number'>{naira(loan.amount)}</td><td className='is-number'>{naira(loan.instalment)}</td><td className='is-number'>{naira(loan.left)}</td>
                            <td>{statusTag(loan)}</td><td>{showDay(loan.createdAt)}</td>
                        </tr>
                    ))}</tbody>
                </table>
            </TableRoom>
        )}
    </Paged>
)

const HrmLoans = ({ me, ask, say, paymentMethods = [], only = '' }) => {
    const manages = holds(me, 'loan_management')
    const decides = me.superAdmin || hasRole(me, 'store_manager', 'finance_manager')
    const sees = manages || decides
    const views = [
        ...(me.employee ? [{ key: 'mine', label: 'My loans' }] : []),
        ...(decides ? [{ key: 'queue', label: 'Waiting for me' }] : []),
        ...(sees ? [{ key: 'all', label: 'All loans' }] : []),
    ].filter((item) => !only || item.key === only)
    const [view, setView] = useKept('loans.view', views.some((item) => item.key === 'queue') ? 'queue' : views[0]?.key)
    const current = views.some((item) => item.key === view) ? view : views[0]?.key
    const [rows, setRows] = useState(null)
    const [status, setStatus] = useKept('loans.status', '')
    const [people, setPeople] = useState([])
    const [open, setOpen] = useState(null)
    const [dialog, setDialog] = useState(null)
    const [problem, setProblem] = useState('')
    const methods = paymentMethods.map((method) => (typeof method === 'string' ? method : method?.name)).filter(Boolean)

    useEffect(() => { if (manages) ask('hrm/employees/picker', {}).then((resp) => setPeople(resp.rows || [])) }, [ask, manages])
    const fetchIt = async () => {
        setProblem('')
        setRows(null)
        const resp = current === 'mine' ? await ask('hrm/loans/mine', {}) : current === 'queue' ? await ask('hrm/loans/queue', {}) : await ask('hrm/loans/list', { status })
        if (resp.err) setProblem(resp.mess || 'The loans could not be loaded.')
        setRows(resp.loans || [])
    }
    useEffect(() => { if (current) fetchIt() }, [current, status]) // eslint-disable-line react-hooks/exhaustive-deps
    const done = () => { setDialog(null); setOpen(null); fetchIt() }
    const act = async (path, body, message) => {
        const resp = await ask(`hrm/loans/${path}`, body)
        if (resp.err) { setProblem(resp.mess || 'That could not be done.'); return }
        say(message(resp))
        done()
    }

    const actionsFor = (loan) => {
        const buttons = []
        if (loan.status === 'pending' && current === 'queue') buttons.push(<Button key='decide' variant='primary' onClick={() => setDialog({ kind: 'decide', loan })}>Decide</Button>)
        if (manages && loan.status === 'pending') buttons.push(<Button key='change' onClick={() => setDialog({ kind: 'change', loan })}>Change</Button>)
        if (manages && loan.status === 'approved' && !loan.payout) buttons.push(<Button key='pay' variant='primary' onClick={() => setDialog({ kind: 'payout', loan })}>Record the payout</Button>)
        if (manages && ['pending', 'approved'].includes(loan.status) && !loan.payout && !loan.deductions.length) buttons.push(<Button key='cancel' onClick={() => setDialog({ kind: 'cancel', loan, reason: '' })}>Cancel</Button>)
        if (manages && ['pending', 'rejected'].includes(loan.status)) buttons.push(<Button key='delete' onClick={() => act('delete', { ids: [loan.id] }, (resp) => (resp.deleted ? 'Deleted.' : resp.results?.[0]?.reason || 'Not deleted.'))}>Delete</Button>)
        return buttons.length ? <>{buttons}</> : null
    }

    if (!current) return <Card><Empty title='Nothing here for you'>Loans are for staff with an employee record and for the people who manage or approve them.</Empty></Card>
    return (
        <Card
            title='Loans and advances'
            description='Approved by the store manager, finance and the HR super admin in turn. Payroll takes the monthly amount until the loan is repaid.'
            actions={<>
                {me.employee || manages ? <Button variant='primary' onClick={() => setDialog({ kind: 'new' })}><IoAdd aria-hidden='true' /> {manages ? 'File a loan' : 'Ask for a loan'}</Button> : null}
                {sees ? <Button onClick={() => setDialog({ kind: 'export' })}><IoDownloadOutline aria-hidden='true' /> Export</Button> : null}
            </>}>
            {views.length > 1 ? <Tabs label='Loan views' items={views} value={current} onChange={setView} /> : null}
            <Problem text={dialog ? '' : problem} />
            {current === 'all' ? (
                <Field label='Show'>
                    <select value={status} onChange={(event) => setStatus(event.target.value)}>
                        <option value=''>Every loan</option><option value='pending'>Waiting</option><option value='approved'>Approved</option><option value='closed'>Repaid</option><option value='rejected'>Turned down</option><option value='cancelled'>Cancelled</option>
                    </select>
                </Field>
            ) : null}
            {!rows ? <Loading rows={4} /> : !rows.length ? <Empty title={current === 'queue' ? 'Nothing is waiting for you' : 'No loans'} /> : <LoanTable rows={rows} label='loans' onOpen={setOpen} showName={current !== 'mine'} />}
            {open && !dialog ? <LoanPanel loan={open} actions={actionsFor(open)} onClose={() => setOpen(null)} /> : null}
            {dialog?.kind === 'change' ? <LoanForm ask={ask} say={say} me={me} people={people} forOthers={manages} editing={dialog.loan} onDone={done} onClose={() => setDialog(null)} /> : null}
            {dialog?.kind === 'new' ? <LoanForm ask={ask} say={say} me={me} people={people} forOthers={manages} onDone={done} onClose={() => setDialog(null)} /> : null}
            {dialog?.kind === 'decide' ? <Decide ask={ask} say={say} loan={dialog.loan} superAdmin={me.superAdmin} onDone={done} onClose={() => setDialog(null)} /> : null}
            {dialog?.kind === 'payout' ? <Payout ask={ask} say={say} loan={dialog.loan} methods={methods} onDone={done} onClose={() => setDialog(null)} /> : null}
            {dialog?.kind === 'cancel' ? (
                <Dialog title={`Cancel loan ${dialog.loan.no}`} onClose={() => setDialog(null)} onSubmit={() => act('cancel', { id: dialog.loan.id, reason: dialog.reason }, () => 'Cancelled.')}
                    footer={<><Button onClick={() => setDialog(null)}>Keep it</Button><Button variant='primary' type='submit' disabled={dialog.reason.trim().length < 3}>Cancel the loan</Button></>}>
                    <Problem text={problem} />
                    <p>Nothing has been paid out or taken from pay, so it can be stopped. It stays on record.</p>
                    <Field label='Why' wide><input maxLength={300} value={dialog.reason} onChange={(event) => setDialog({ ...dialog, reason: event.target.value })} /></Field>
                </Dialog>
            ) : null}
            {dialog?.kind === 'export' ? (
                <SheetExport title='Export loans' file='loans' onClose={() => setDialog(null)} choices={[
                    { key: 'all', label: 'Every loan you can see', note: 'One row per loan.', sheet: 'Loans', make: async () => { const resp = await ask('hrm/loans/export', {}); if (resp.err || !resp.columns) throw new Error(resp.mess || 'The export could not be made.'); return asSheet(resp) } },
                ]} />
            ) : null}
        </Card>
    )
}

export default HrmLoans
