import { useEffect, useMemo, useState } from 'react'
import { IoPrintOutline } from 'react-icons/io5'
import { Button, Dialog, Empty, Field, LoadFailed, Loading, Notice, Paged, SlideOver, Tabs, Tag } from '../Shared/ui/kit'
import Avatar from '../Shared/lists/Avatar'
import { showDate } from '../Employees/employeeFields'
import PayrollFixes from './PayrollFixes'
import { exact, fieldsOf, figure, money, monthText, numberOf, totalsOf } from './payrollFields'
import { twoDp } from '../../Resources/twoDp'
import { useStaffDebt } from '../Shared/staffDebt'

const newKey = () => Array.from(window.crypto.getRandomValues(new Uint8Array(16)), (byte) => byte.toString(16).padStart(2, '0')).join('')
// charges: what this slip is to take of reconciliation charges, or null when
// left as it was.
const NOTHING_PENDING = { useSalary: false, refreshDebts: false, stock: 0, charges: null }
const cents = (value) => Math.round(value * 100) / 100

const PastMonths = ({ ask, line, onOpen }) => {
    const [lines, setLines] = useState(null)
    const [failed, setFailed] = useState('')
    const load = async () => {
        setFailed('')
        const resp = await ask('payroll/person', { id: line.id })
        if (resp.err || !resp.lines) setFailed(resp.mess || 'The months could not be loaded. Check the connection and try again.')
        else setLines(resp.lines)
    }
    useEffect(() => { load() }, [line.id, line.version]) // eslint-disable-line react-hooks/exhaustive-deps
    if (failed) return <LoadFailed onRetry={load}>{failed}</LoadFailed>
    if (!lines) return <Loading label='Loading the months' rows={5} />
    if (!lines.length) return <Empty title='No attendance yet' />
    return (
        <div className='ux-card'>
            <Paged rows={lines} size={10} label='months' keepAs={`past ${line.id}`}>{(shown) => (
                <table className='ux-table'>
                    <thead><tr><th>Month</th><th>Days worked</th><th>Pay for days</th><th>Additions</th><th>Deductions</th><th>Net pay</th><th>Pay slip</th></tr></thead>
                    <tbody>
                        {shown.map((entry) => (
                            <tr key={entry.key} className={`is-link${entry.key === line.key ? ' is-selected' : ''}`} onClick={() => onOpen(entry)}>
                                <td><button type='button' className='ux-row-button'>{monthText(entry)}</button></td>
                                <td data-label='Days worked'>{figure(entry.days)} of {figure(entry.expected)}</td>
                                <td data-label='Pay for days'>{money(entry.pay)}</td>
                                <td data-label='Additions'>{money(entry.additions)}</td>
                                <td data-label='Deductions'>{money(entry.deductions)}</td>
                                <td data-label='Net pay'>{money(entry.net)}</td>
                                <td data-label='Pay slip'>{entry.saved ? <Tag tone='good'>Saved</Tag> : <Tag>Not saved</Tag>}</td>
                            </tr>
                        ))}
                    </tbody>
                </table>
            )}</Paged>
        </div>
    )
}

/**
 * One person's pay for the month. `line` is the slip as the server has it now;
 * the figures being changed are held against the one that was opened, so a
 * change made by someone else in between is refused, not overwritten.
 * side: 'slip' or 'past', held by the page because opening another month
 * draws this panel afresh. onSave(body) answers { line } or { problem }.
 */
const PayrollPanel = ({ ask, line, side, onSide, locked, maySetPay, photoOf, openPerson, openAttendance, next, candidates, onWorkOut, onFix, onSave, onView, onNext, onOpenMonth, onClose }) => {
    const { on: staffDebt } = useStaffDebt()
    const [base, setBase] = useState(line)
    const [fields, setFields] = useState(() => fieldsOf(line))
    const [pending, setPending] = useState(NOTHING_PENDING)
    const [settleKey, setSettleKey] = useState(newKey)
    const [saving, setSaving] = useState(false)
    const [problem, setProblem] = useState('')
    const [asking, setAsking] = useState(null)

    const start = (from) => { setBase(from); setFields(fieldsOf(from)); setPending(NOTHING_PENDING); setSettleKey(newKey()) }
    const changed = Object.entries(fieldsOf(base)).some(([key, value]) => numberOf(value) !== numberOf(fields[key])) || Object.values(pending).some(Boolean)
    // Someone else's save shows up while nothing is being changed here.
    useEffect(() => { if (!changed && !saving && line.version !== base.version) start(line) }) // eslint-disable-line react-hooks/exhaustive-deps

    const debts = base.saved && !pending.refreshDebts ? base : base.now
    const pay = pending.useSalary ? base.fromSalary : base.pay
    const totals = useMemo(() => totalsOf({ ...fields, pay, prevDebt: debts.prevDebt, debtDue: debts.debtDue }), [fields, pay, debts])
    const salaryMoved = base.saved && base.fromSalary !== null && base.fromSalary > 0 && Math.abs(base.fromSalary - base.pay) >= 0.01
    const debtsMoved = base.saved && (Math.abs(base.now.prevDebt - base.prevDebt) >= 0.01 || Math.abs(base.now.debtDue - base.debtDue) >= 0.01)
    // The server refuses this too. A bonus or an adjustment is a cost, so with
    // one there is something for the accounts.
    const nothingToPost = line.listed && base.noSalary && !(totals.additions > 0)
    const unfit = !!locked || nothingToPost
    const name = line.name || 'Unnamed'
    const open = line.listed ? openPerson(line) : undefined

    const onField = (event) => { const { name: key, value } = event.target; setFields((current) => ({ ...current, [key]: value })) }
    const addStock = () => {
        const add = pending.stock ? -pending.stock : base.stock
        setFields((current) => ({ ...current, shortages: String(Math.round((numberOf(current.shortages) + add) * 100) / 100 || '') }))
        setPending((current) => ({ ...current, stock: current.stock ? 0 : base.stock }))
    }
    // Reconciliation charges from Business Central (bcCharges): only there
    // for someone who has been charged.
    const charges = base.bcCharges
    const onSlip = pending.charges ?? (charges?.taken || 0)
    const canAdd = charges ? Math.max(cents(charges.due - onSlip), 0) : 0
    const moveCharges = (by) => {
        setFields((current) => ({ ...current, penalties: String(cents(numberOf(current.penalties) + by) || '') }))
        setPending((current) => ({ ...current, charges: cents(onSlip + by) }))
    }
    const leave = (then) => { if (changed) setAsking({ then }); else then() }
    const save = async (then) => {
        if (saving) return
        setSaving(true)
        setProblem('')
        const answer = await onSave({
            no: base.no, id: base.id, version: base.version, ...Object.fromEntries(Object.entries(fields).map(([key, value]) => [key, String(value).trim()])),
            useSalary: pending.useSalary, refreshDebts: pending.refreshDebts, ...(pending.stock ? { settleStock: pending.stock, settleKey } : {}),
            ...(pending.charges !== null ? { takeCharges: pending.charges } : {}),
        })
        setSaving(false)
        if (answer.problem) { setProblem(answer.problem); return }
        start(answer.line)
        if (then) then(answer.line)
    }
    const input = (key, label, hint, least) => (
        <Field label={label} hint={hint}>
            <input type='number' inputMode='decimal' step='any' min={least} name={key} placeholder='0' value={twoDp(fields[key])} onChange={onField} onWheel={(event) => event.target.blur()} />
        </Field>
    )
    const sum = (label, value, strong) => <div className={strong ? 'is-total' : undefined}><dt>{label}</dt><dd>{money(value)}</dd></div>

    return (
        <>
            <SlideOver
                wide
                className='pay-panel'
                title={name}
                subtitle={`Pay for ${monthText(line)}, employee ${line.id}`}
                onClose={() => { if (!saving) leave(onClose) }}
                footer={side === 'slip' ? (
                    <>
                        <Button className='ux-push' disabled={saving} onClick={() => (!unfit && (changed || !base.saved) ? save(onView) : onView(base))}><IoPrintOutline /> {!unfit && (changed || !base.saved) ? 'Save and print pay slip' : 'Print pay slip'}</Button>
                        {next ? <Button disabled={saving} onClick={() => (!changed && (unfit || base.saved) ? onNext() : save(onNext))}>{!changed && (unfit || base.saved) ? 'Open next person' : 'Save and open next person'}</Button> : null}
                        <Button variant='primary' disabled={saving || unfit || (!changed && base.saved)} onClick={() => save()}>{saving ? 'Saving...' : nothingToPost && !locked ? 'No salary to save' : !changed && base.saved ? 'Pay is saved' : 'Save pay'}</Button>
                    </>
                ) : <Button onClick={() => leave(onClose)}>Close</Button>}
            >
                {problem ? <div className='ux-message'><Notice tone='warn' title='This was not saved'><span role='alert'>{problem}</span></Notice></div> : null}
                <div className='pay-who'>
                    <Avatar large name={name} photo={photoOf(line)} />
                    <div>
                        <strong>{name}</strong>
                        <span>{[line.position, line.department].filter(Boolean).join(', ') || 'No position or department'}</span>
                    </div>
                    <div className='ux-actions'>
                        {open ? <Button small onClick={() => leave(open)}>Employee record</Button> : null}
                        {openAttendance ? <Button small onClick={() => leave(openAttendance)}>Attendance</Button> : null}
                    </div>
                </div>
                <Tabs label='This month or the others' items={[{ key: 'slip', label: 'This month' }, { key: 'past', label: 'All months' }]} value={side} onChange={onSide} />
                {side === 'past' ? <PastMonths ask={ask} line={line} onOpen={(entry) => leave(() => onOpenMonth(entry))} /> : (
                    <>
                        {locked ? <div className='ux-message'><Notice title='This month is closed in the accounts'>{locked}</Notice></div> : null}
                        {locked ? null : (
                            <PayrollFixes
                                line={base} candidates={candidates} disabled={saving} changed={changed} maySetPay={maySetPay}
                                openPerson={open ? () => leave(open) : undefined}
                                onWorkOut={onWorkOut} onCarry={() => save()} onFix={async (path, body) => { const failed = await onFix(path, { no: base.no, id: base.id, version: base.version, ...body }); if (failed) setProblem(failed); return failed }}
                            />
                        )}
                        {base.notPaid ? (
                            <div className='ux-message'><Notice title='Marked as not paid this month' action={locked ? null : <Button small disabled={saving || changed} onClick={async () => { const failed = await onFix('payroll/notPaid', { no: base.no, id: base.id, version: base.version, notPaid: false }); if (failed) setProblem(failed) }}>Pay them after all</Button>}>
                                Their {figure(base.days)} days cost nothing in the accounts.
                            </Notice></div>
                        ) : null}
                        {salaryMoved && !locked ? (
                            <div className='ux-message'><Notice title={pending.useSalary ? 'Paid at today\'s salary' : 'The salary has changed since this was posted'} action={<Button small disabled={saving} onClick={() => setPending((current) => ({ ...current, useSalary: !current.useSalary }))}>{pending.useSalary ? 'Keep the old pay' : 'Use it'}</Button>}>
                                {figure(base.days)} days come to {money(base.fromSalary)} at today's salary, and {money(base.pay)} on this slip.
                            </Notice></div>
                        ) : null}
                        {debtsMoved && !locked ? (
                            <div className='ux-message'><Notice title={pending.refreshDebts ? (staffDebt ? 'Debts as they stand today' : 'Deductions as they stand today') : 'What they owe has changed since this was saved'} action={<Button small disabled={saving} onClick={() => setPending((current) => ({ ...current, refreshDebts: !current.refreshDebts }))}>{pending.refreshDebts ? 'Keep the saved ones' : 'Update'}</Button>}>
                                {staffDebt ? `Previous debt is ${money(base.now.prevDebt)} and debt due ${money(base.now.debtDue)} now.` : `${money(base.now.prevDebt)} is carried from last month now.`}
                            </Notice></div>
                        ) : null}
                        {base.stock > 0 && !locked ? (
                            <div className='ux-message'><Notice tone='warn' title={pending.stock ? `${money(pending.stock)} added to Shortages` : `${money(base.stock)} of stock shortages to recover`} action={<Button small disabled={saving} onClick={addStock}>{pending.stock ? 'Take it off' : 'Add to this slip'}</Button>}>
                                {pending.stock ? 'It is marked as recovered when you save.' : 'Charged to them when stock was counted, and not yet taken from their pay.'}
                            </Notice></div>
                        ) : null}
                        {charges && !locked ? (
                            <div className='ux-message'><Notice tone='warn' title={onSlip > 0 ? `${money(onSlip)} of reconciliation charges in Penalties` : `${money(charges.due)} of reconciliation charges due this month`} action={(
                                <>
                                    {canAdd > 0 ? <Button small disabled={saving} onClick={() => moveCharges(canAdd)}>Add {money(canAdd)} to Penalties</Button> : null}
                                    {onSlip > 0 ? <Button small disabled={saving} onClick={() => moveCharges(-onSlip)}>Take it off</Button> : null}
                                </>
                            )}>
                                {onSlip > 0 ? 'Recorded against the charges when you save.' : 'Shortfalls found by Business Central reconciliation that could not be corrected, charged to them.'} Still owed after this slip: {money(Math.max(cents(charges.owing - onSlip), 0))}.
                                <ul className='pay-charges'>{charges.items.slice(0, 6).map((item) => <li key={`${item.caseId}-${item.allocation}`}>{item.reportTitle}: {item.lineText}, {money(item.owing)} owed{item.mode === 'percent' ? `, ${item.percent}% a month` : ''}</li>)}</ul>
                            </Notice></div>
                        ) : null}
                        <dl className='ux-facts pay-facts'>
                            <div><dt>Days worked</dt><dd>{figure(base.days)} of {figure(base.expected)}, {figure(base.absent)} absent</dd></div>
                            <div><dt>Hours</dt><dd>{figure(base.hours)}</dd></div>
                            <div><dt>Monthly salary</dt><dd>{base.salary ? money(base.salary) : 'None on record'}</dd></div>
                            <div><dt>Bank</dt><dd>{[line.bankName, line.accountNo].filter(Boolean).join(', ') || 'No account'}</dd></div>
                            <div><dt>Attendance</dt><dd>{line.documentNo || `No. ${line.no}`}</dd></div>
                            <div><dt>Pay slip</dt><dd>{base.saved ? `Saved${base.savedAt ? ` ${showDate(base.savedAt)}` : ''}${base.savedBy ? ` by ${base.savedBy}` : ''}` : 'Not saved yet'}</dd></div>
                        </dl>
                        <fieldset className='ux-form' disabled={saving || !!locked}>
                            <h3 className='ux-section'>Additions</h3>
                            <div className='ux-grid'>
                                {input('adjustment', 'Salary adjustment', 'Put a minus in front to take it off.')}
                                {input('bonus', 'Bonus', undefined, 0)}
                            </div>
                            <h3 className='ux-section'>Deductions</h3>
                            <div className='ux-grid'>
                                <Field label={staffDebt ? 'Previous debt' : 'Carried from last month'} hint='What the last pay slip could not cover.'><input readOnly tabIndex={-1} value={exact(debts.prevDebt)} /></Field>
                                {staffDebt || numberOf(debts.debtDue) ? <Field label='Debt due' hint='Unpaid debts from this month, on sales and the employee record.'><input readOnly tabIndex={-1} value={exact(debts.debtDue)} /></Field> : null}
                                {!staffDebt && !numberOf(base.shortages) ? null : input('shortages', 'Shortages', base.saved && Math.abs(base.now.shortages - numberOf(base.shortages)) >= 0.01 ? `Sales this month now show ${money(base.now.shortages)}.` : 'Filled in from sales. It can be changed.')}
                                {input('penalties', 'Penalties', undefined, 0)}
                            </div>
                        </fieldset>
                        <dl className='pay-sums' aria-live='polite'>
                            {sum('Pay for the days worked', pay)}
                            {sum('Additions', totals.additions)}
                            {sum('Deductions', -totals.deductions)}
                            {sum('Net pay', totals.net, true)}
                        </dl>
                        {totals.net < 0 ? <p className='ux-note'>They owe more than this month's pay. {money(-totals.net)} goes to next month{staffDebt ? ' as previous debt' : ''}.</p> : null}
                    </>
                )}
            </SlideOver>
            {asking ? (
                <Dialog title='Leave without saving?' onClose={() => setAsking(null)} onSubmit={() => { const { then } = asking; setAsking(null); start(line); then() }} footer={<><Button onClick={() => setAsking(null)}>Keep editing</Button><Button variant='danger' type='submit'>Discard changes</Button></>}>
                    <p>The changes to this pay slip are not saved.</p>
                </Dialog>
            ) : null}
        </>
    )
}

export default PayrollPanel
