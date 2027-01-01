import { Fragment, useEffect, useState } from 'react'
import { IoAdd, IoArrowBack, IoCloudUploadOutline, IoDocumentTextOutline, IoDownloadOutline, IoRefreshOutline } from 'react-icons/io5'
import { Button, Card, Check, Dialog, Empty, Field, Loading, Notice, Paged, Stat, Tabs, TableRoom, Tag } from '../Shared/ui/kit'
import { useKept } from '../Shared/ui/place'
import SheetExport from '../Shared/lists/SheetExport'
import { downloadTemplate, readListFile } from '../Shared/lists/listSheets'
import { asSheet } from './HrmAttendance'
import { AllPayslips, BasicHistory, PensionReport, RunPayslips, readsPension } from './HrmPayslips'
import { Person, askedView, countOf, hasRole, holds, naira, showDay } from './hrmShared'
import { useStaffDebt } from '../Shared/staffDebt'

// HRM payroll (plan 7.6, appendix R and W). Every figure on a line is worked
// out by the server (UserModule/HRM/hrmPayroll.js); this page sends only what
// HR types and shows what comes back. An approved run is locked there too.

export const readsPayroll = (me) => holds(me, 'payroll_read') || holds(me, 'payroll_preparation') || hasRole(me, 'super_admin', 'hr_admin', 'finance_manager')

const Problem = ({ text }) => (text ? <div className='ux-message'><Notice tone='warn' title='This needs your attention'><span role='alert'>{text}</span></Notice></div> : null)
const thisMonth = () => new Date(Date.now() + 3600e3).toISOString().slice(0, 7)
const monthText = (month) => {
    const [year, m] = String(month || '').split('-').map(Number)
    return year && m ? new Date(Date.UTC(year, m - 1, 15)).toLocaleDateString('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' }) : month
}
const stageTag = (run) => (run.stage === 'approved' ? <Tag tone='good'>Approved</Tag> : run.stage === 'finance' ? <Tag tone='info'>With finance</Tag> : run.status === 'returned' ? <Tag tone='bad'>Sent back to HR</Tag> : <Tag tone='warn'>Being prepared</Tag>)
const days = (value) => Number(value || 0).toLocaleString(undefined, { maximumFractionDigits: 2 })
const fromServer = async (promise) => {
    const resp = await promise
    if (resp.err || !resp.columns) throw new Error(resp.mess || 'The export could not be made.')
    return asSheet(resp)
}

// ---------- one line ----------

const LineEditor = ({ ask, say, line, inputs, rules, locked, onDone, onClose }) => {
    const { on: staffDebt } = useStaffDebt()
    const [values, setValues] = useState(() => Object.fromEntries(inputs.map((input) => [input.name, line[input.name] ?? (input.type === 'money' || input.type === 'number' ? 0 : '')])))
    const [manual, setManual] = useState(line.manualAllowances || {})
    const [notPaid, setNotPaid] = useState(!!line.notPaid)
    const [takeStock, setTakeStock] = useState(Number(line.stockTaken || 0) > 0)
    const [problem, setProblem] = useState('')
    const [busy, setBusy] = useState(false)
    const handRules = rules.filter((rule) => rule.frequency === 'manual' && !rule.archived)
    const save = async () => {
        setBusy(true)
        const resp = await ask('hrm/payroll/lines/save', { id: line.id, version: line.version, values, manualAllowances: manual, notPaid, takeStock: line.stockOutstanding > 0 ? takeStock : undefined })
        setBusy(false)
        if (resp.err || !resp.line) { setProblem(resp.mess || 'The line could not be saved.'); return }
        say(`Saved. Net pay for ${line.name} is now ${naira(resp.line.netPay)}.`)
        onDone()
    }
    const figure = (label, value, minus = false) => <><dt>{label}</dt><dd>{minus && Number(value) ? `- ${naira(value)}` : naira(value)}</dd></>
    return (
        <Dialog wide title={`${line.name} (${line.employeeId})`} onClose={onClose} onSubmit={locked ? onClose : save}
            footer={locked ? <Button onClick={onClose}>Close</Button> : <><Button onClick={onClose}>Cancel</Button><Button variant='primary' type='submit' disabled={busy}>{busy ? 'Saving' : 'Save the line'}</Button></>}>
            <Problem text={problem} />
            {line.flags?.length ? <Notice tone='warn' title='Needs a look'>{line.flags.join('. ')}.</Notice> : null}
            <div className='hrm-pay-split'>
                <dl className='hrm-facts'>
                    <dt>Days</dt><dd>{days(line.presentDays)} present, {days(line.paidLeaveDays)} paid leave, {days(line.absentDays)} absent of {days(line.expectedDays)}</dd>
                    {figure('Salary', line.componentsTotal)}
                    {line.extraPay ? figure('Holiday and off-day pay', line.extraPay) : null}
                    {(line.allowances || []).map((entry) => <Fragment key={entry.ruleId}>{figure(entry.name, entry.amount)}</Fragment>)}
                    {figure('Gross pay', line.grossPay)}
                    {figure('Absence deduction', line.absenceDeduction, true)}
                    {line.attendancePenalty ? figure('Attendance penalty', line.attendancePenalty, true) : null}
                    {line.paye ? figure('PAYE', line.paye, true) : null}
                    {line.pension ? figure('Pension', line.pension, true) : null}
                    {(line.loans || []).map((loan) => <Fragment key={loan.loanId}>{figure(`Loan ${loan.no}`, loan.amount, true)}</Fragment>)}
                    {line.prevDebt ? figure(staffDebt ? 'Previous debt' : 'Carried from last month', line.prevDebt, true) : null}
                    {line.debtDue ? figure('Debt due', line.debtDue, true) : null}
                    {line.shortages ? figure('Shortages', line.shortages, true) : null}
                    {figure('Total deductions', line.totalDeductions)}
                    <dt><strong>Net pay</strong></dt><dd><strong>{naira(line.netPay)}</strong>{line.carried ? ` (${naira(line.carried)} carried to next month)` : ''}</dd>
                </dl>
                <div>
                    {locked ? <p className='hrm-note'>This run is approved, so the line cannot change.</p> : null}
                    <div className='ux-grid'>
                        {inputs.map((input) => (
                            <Field key={input.name} label={input.label}>
                                <input
                                    type={input.type === 'date' ? 'date' : input.type === 'text' ? 'text' : 'number'}
                                    step={input.type === 'money' ? '0.01' : input.type === 'number' ? '0.5' : undefined}
                                    min={input.type === 'money' && input.name !== 'adjustment' ? 0 : undefined}
                                    maxLength={input.type === 'text' ? 300 : undefined}
                                    disabled={locked}
                                    value={values[input.name] ?? ''}
                                    onChange={(event) => setValues({ ...values, [input.name]: event.target.value })}
                                />
                            </Field>
                        ))}
                        {handRules.map((rule) => (
                            <Field key={rule.id} label={`${rule.name} (added by hand)`}>
                                <input type='number' min={0} step='0.01' disabled={locked} value={manual[rule.id] ?? ''} onChange={(event) => setManual({ ...manual, [rule.id]: event.target.value })} />
                            </Field>
                        ))}
                    </div>
                    {line.stockOutstanding > 0 ? <Check label={`Take the stock shortage of ${naira(line.stockOutstanding)} on this line`} disabled={locked} checked={takeStock} onChange={(event) => setTakeStock(event.target.checked)} /> : null}
                    <Check label='Not paid this month' note='Net pay shows as 0; the line stays on the run.' disabled={locked} checked={notPaid} onChange={(event) => setNotPaid(event.target.checked)} />
                </div>
            </div>
        </Dialog>
    )
}

// ---------- uploading typed figures ----------

const UPLOAD_WORDS = { sheet: 'Payroll lines', one: 'line', many: 'lines' }

const LinesUpload = ({ ask, say, run, onDone, onClose }) => {
    const [columns, setColumns] = useState(null)
    const [rows, setRows] = useState(null)
    const [results, setResults] = useState(null)
    const [problem, setProblem] = useState('')
    const [busy, setBusy] = useState(false)
    useEffect(() => {
        ask('hrm/payroll/lines/template', {}).then((resp) => {
            if (resp.err || !resp.columns) setProblem(resp.mess || 'The template could not be loaded.')
            else setColumns(resp.columns.map((column) => ({ name: column.key, heading: column.heading, note: column.note })))
        })
    }, [ask])
    const choose = async (file) => {
        if (!file) return
        setProblem('')
        setResults(null)
        try { setRows((await readListFile(file, { columns, maxRows: 5000 }, UPLOAD_WORDS)).rows) } catch (error) { setProblem(error.message || 'The file could not be opened.') }
    }
    const send = async () => {
        setBusy(true)
        const resp = await ask('hrm/payroll/lines/upload', { id: run.id, rows })
        setBusy(false)
        if (resp.err || !resp.results) { setProblem(resp.mess || 'The file could not be applied.'); return }
        setResults(resp.results)
        if (resp.changed) say(`${countOf(resp.changed, 'line', 'lines')} changed.`)
    }
    return (
        <Dialog wide title={`Upload figures for run ${run.no}`} onClose={() => { if (!busy) (results ? onDone : onClose)() }} onSubmit={results ? onDone : send}
            footer={results ? <Button variant='primary' type='submit'>Done</Button> : <><Button onClick={onClose}>Cancel</Button><Button variant='primary' type='submit' disabled={busy || !rows?.length}>{busy ? 'Applying' : `Apply ${countOf(rows?.length || 0, 'row', 'rows')}`}</Button></>}>
            <Problem text={problem} />
            <p className='ux-note'>One row per person by staff number. Only the columns you fill in change; every other figure is worked out again by the server.</p>
            <div className='ux-grid'>
                <Field label='File' wide hint='Fill in the template, then choose it here.'>
                    <input type='file' accept='.xlsx,.csv' disabled={!columns || busy || !!results} onChange={(event) => choose(event.target.files?.[0])} />
                </Field>
            </div>
            <Button small disabled={!columns} onClick={() => downloadTemplate({ columns, maxRows: 5000 }, UPLOAD_WORDS)}><IoDownloadOutline aria-hidden='true' /> Download the template</Button>
            {results ? (
                <TableRoom>
                    <table className='ux-table'>
                        <thead><tr><th>Row</th><th>Staff number</th><th>Result</th></tr></thead>
                        <tbody>{results.map((row) => <tr key={row.line}><td>{row.line}</td><td>{row.employeeId}</td><td>{row.ok ? <Tag tone='good'>Changed</Tag> : <Tag tone='bad'>{row.reason}</Tag>}</td></tr>)}</tbody>
                    </table>
                </TableRoom>
            ) : null}
        </Dialog>
    )
}

// ---------- one run ----------

const RunPage = ({ me, ask, say, runId, rules, onBack }) => {
    const [data, setData] = useState(null)
    const [problem, setProblem] = useState('')
    const [busy, setBusy] = useState('')
    const [dialog, setDialog] = useState(null)
    const [find, setFind] = useState('')
    const fetchIt = async () => {
        const resp = await ask('hrm/payroll/runs/get', { id: runId })
        if (resp.err || !resp.run) { setProblem(resp.mess || 'The run could not be loaded.'); return }
        setData(resp)
    }
    useEffect(() => { fetchIt() }, [runId]) // eslint-disable-line react-hooks/exhaustive-deps
    const act = async (path, body, message) => {
        setBusy(path)
        setProblem('')
        const resp = await ask(`hrm/payroll/${path}`, { id: runId, ...body })
        setBusy('')
        if (resp.err) { setProblem(resp.mess || 'That could not be done.'); return false }
        say(message(resp))
        setDialog(null)
        fetchIt()
        return true
    }
    if (!data) return problem ? <Problem text={problem} /> : <Loading label='Loading the run' rows={6} />
    const { run, lines, inputs } = data
    const prepares = holds(me, 'payroll_preparation')
    const reviews = me.superAdmin || hasRole(me, 'finance_manager')
    const approves = me.superAdmin && holds(me, 'payroll_approval')
    const sendsBack = me.superAdmin || hasRole(me, 'hr_admin', 'finance_manager')
    const locked = run.stage === 'approved'
    const atHr = run.stage === 'hr'
    const shown = find ? lines.filter((line) => `${line.name} ${line.employeeId}`.toLowerCase().includes(find.toLowerCase())) : lines
    const waiting = lines.filter((line) => line.attendancePending).length
    const totals = run.totals || {}
    return (
        <>
            <div className='hrm-run-head'>
                <Button onClick={onBack}><IoArrowBack aria-hidden='true' /> All runs</Button>
                <div>
                    <h3 className='hrm-subhead'>Run {run.no}: {monthText(run.month)}, {run.locationName}</h3>
                    <span className='hrm-run-tags'>{stageTag(run)} <span className='ux-note'>{run.payRule === 'days_worked' ? 'Pay for days worked' : 'Full salary less absent days'}</span></span>
                </div>
            </div>
            <Problem text={problem} />
            {waiting ? <Notice tone='warn' title={`Attendance for ${countOf(waiting, 'person', 'people')} is still waiting for approval`}>Approve it in Attendance and recalculate, or the run cannot get final approval.</Notice> : null}
            {totals ? (
                <div className='ux-stats'>
                    <Stat label='People' value={run.people} note={`${lines.filter((line) => line.flags?.length).length} need a look`} />
                    <Stat label='Gross pay' value={naira(totals.grossPay)} note={`Cost to the company ${naira(totals.costToCompany)}`} />
                    <Stat label='Deductions' value={naira(totals.totalDeductions)} note={`PAYE ${naira(totals.paye)}, pension ${naira(totals.pension)}`} />
                    <Stat label='Net pay' value={naira(totals.payable)} note={totals.carried ? `${naira(totals.carried)} carried to next month` : 'To the banks'} />
                </div>
            ) : null}
            <div className='hrm-run-actions'>
                {prepares && atHr ? <Button variant={run.people ? 'secondary' : 'primary'} disabled={!!busy} onClick={() => act('runs/generate', { recalculate: !!run.people }, (resp) => `${run.people ? 'Recalculated' : 'Generated'}: ${countOf(resp.run.people, 'line', 'lines')}.${resp.skipped?.length ? ` ${countOf(resp.skipped.length, 'person is', 'people are')} on another run this month.` : ''}`)}><IoRefreshOutline aria-hidden='true' /> {busy === 'runs/generate' ? 'Working it out' : run.people ? 'Recalculate' : 'Generate the lines'}</Button> : null}
                {prepares && atHr && run.people ? <Button disabled={!!busy} onClick={() => setDialog({ kind: 'upload' })}><IoCloudUploadOutline aria-hidden='true' /> Upload figures</Button> : null}
                {reviews && atHr && run.people ? <Button variant='primary' disabled={!!busy} onClick={() => setDialog({ kind: 'confirm', path: 'runs/review', title: 'Send for final approval', text: 'Finance has checked the run. It goes to the HR super admin for final approval and HR can no longer change it unless it is sent back.', button: 'Send for approval', message: () => 'Sent for final approval.' })}>Send for approval</Button> : null}
                {sendsBack && run.stage === 'finance' ? <Button disabled={!!busy} onClick={() => setDialog({ kind: 'confirm', path: 'runs/reject', reason: true, title: 'Send back to HR', text: 'HR can change and recalculate the run again.', button: 'Send it back', message: () => 'Sent back to HR.' })}>Send back to HR</Button> : null}
                {approves && run.stage === 'finance' ? <Button variant='primary' disabled={!!busy || !!waiting} onClick={() => setDialog({ kind: 'confirm', path: 'runs/approve', title: 'Give final approval', text: 'The run is locked and goes into the accounts. Loan instalments, yearly allowances and stock shortages taken on it are recorded as settled. This cannot be undone.', button: 'Approve the run', message: () => 'Approved. The run is locked and in the accounts.' })}>Give final approval</Button> : null}
                {prepares && !locked ? <Button disabled={!!busy} onClick={() => setDialog({ kind: 'confirm', path: 'runs/archive', reason: true, title: 'Archive this run', text: 'The run and its lines are kept on record but no longer count. Its people can go on a new run for the month.', button: 'Archive the run', message: () => 'Archived.', after: onBack })}>Archive</Button> : null}
                {locked && run.people ? <Button variant='primary' onClick={() => setDialog({ kind: 'payslips' })}><IoDocumentTextOutline aria-hidden='true' /> Payslips{run.payslipsSentAt ? ', sent' : ''}</Button> : null}
                {run.people ? <Button onClick={() => setDialog({ kind: 'export' })}><IoDownloadOutline aria-hidden='true' /> Export</Button> : null}
            </div>
            {!lines.length ? <Empty title='No lines yet'>{prepares ? "Generate the lines to work out everyone's pay for the month." : 'HR has not generated this run yet.'}</Empty> : (
                <>
                    <Field label='Find a person'><input type='search' value={find} onChange={(event) => setFind(event.target.value)} placeholder='Name or staff number' /></Field>
                    <Paged rows={shown} label='lines' size={25} sizes={[50, 100]}>
                        {(page) => (
                            <TableRoom>
                                <table className='ux-table'>
                                    <thead><tr><th>Employee</th><th className='is-number'>Present</th><th className='is-number'>Absent</th><th className='is-number'>Gross</th><th className='is-number'>Deductions</th><th className='is-number'>Net pay</th><th>Needs a look</th></tr></thead>
                                    <tbody>{page.map((line) => (
                                        <tr key={line.id}>
                                            <td><button type='button' className='ux-row-button' onClick={() => setDialog({ kind: 'line', line })}>{line.name} ({line.employeeId})</button></td>
                                            <td className='is-number'>{days(line.presentDays)}</td><td className='is-number'>{days(line.absentDays)}</td>
                                            <td className='is-number'>{naira(line.grossPay)}</td><td className='is-number'>{naira(line.totalDeductions)}</td>
                                            <td className='is-number'>{line.notPaid ? <Tag>Not paid</Tag> : naira(line.netPay)}</td>
                                            <td>{line.flags?.length ? line.flags.map((flag) => <Tag key={flag} tone='warn'>{flag}</Tag>) : null}</td>
                                        </tr>
                                    ))}</tbody>
                                </table>
                            </TableRoom>
                        )}
                    </Paged>
                </>
            )}
            <h3 className='hrm-subhead'>What happened</h3>
            <ol className='hrm-steps'>
                {/* eslint-disable-next-line react/no-array-index-key */}
                {run.steps.map((step, index) => <li key={index}><strong>{step.action[0].toUpperCase() + step.action.slice(1)}</strong> by {step.by}, {showDay(step.at)}{step.note ? `: ${step.note}` : ''}</li>)}
            </ol>
            {dialog?.kind === 'line' ? <LineEditor ask={ask} say={say} line={dialog.line} inputs={inputs} rules={rules} locked={!prepares || !atHr} onDone={() => { setDialog(null); fetchIt() }} onClose={() => setDialog(null)} /> : null}
            {dialog?.kind === 'payslips' ? <RunPayslips me={me} ask={ask} say={say} run={{ ...run, id: runId }} onClose={() => { setDialog(null); fetchIt() }} /> : null}
            {dialog?.kind === 'upload' ? <LinesUpload ask={ask} say={say} run={run} onDone={() => { setDialog(null); fetchIt() }} onClose={() => setDialog(null)} /> : null}
            {dialog?.kind === 'confirm' ? (
                <Dialog title={dialog.title} onClose={() => setDialog(null)} onSubmit={async () => { if (await act(dialog.path, { reason: dialog.text2, note: dialog.text2 }, dialog.message) && dialog.after) dialog.after() }}
                    footer={<><Button onClick={() => setDialog(null)}>Cancel</Button><Button variant='primary' type='submit' disabled={!!busy || (dialog.reason && (dialog.text2 || '').trim().length < 3)}>{busy ? 'Working' : dialog.button}</Button></>}>
                    <Problem text={problem} />
                    <p>{dialog.text}</p>
                    <Field label={dialog.reason ? 'Why' : 'Note (optional)'} wide><input maxLength={300} value={dialog.text2 || ''} onChange={(event) => setDialog({ ...dialog, text2: event.target.value })} /></Field>
                </Dialog>
            ) : null}
            {dialog?.kind === 'export' ? (
                <SheetExport title={`Export run ${run.no}`} file={`payroll ${run.month} run ${run.no}`} onClose={() => setDialog(null)} choices={[
                    { key: 'full', label: 'Every figure on every line', note: 'One row per person.', sheet: 'Payroll', make: () => fromServer(ask('hrm/payroll/runs/export', { id: runId, what: 'full' })) },
                    { key: 'bank', label: 'Bank schedule', note: 'Account details and net pay for everyone being paid.', sheet: 'Bank', make: () => fromServer(ask('hrm/payroll/runs/export', { id: runId, what: 'bank' })) },
                    { key: 'paye', label: 'PAYE schedule', note: 'Everyone with PAYE this month.', sheet: 'PAYE', make: () => fromServer(ask('hrm/payroll/runs/export', { id: runId, what: 'paye' })) },
                    { key: 'pension', label: 'Pension schedule', note: 'Employee and company pension.', sheet: 'Pension', make: () => fromServer(ask('hrm/payroll/runs/export', { id: runId, what: 'pension' })) },
                ]} />
            ) : null}
        </>
    )
}

// ---------- allowance rules ----------

const FREQUENCY_NOTE = { monthly: 'Every month', yearly: 'Once a year in its month', on_leave: 'With annual leave, once a year', manual: 'Only when added to a line by hand' }

const AllowanceForm = ({ ask, say, rule, figures, onDone, onClose }) => {
    const [form, setForm] = useState(() => ({ name: '', kind: 'fixed', frequency: 'monthly', eligibility: 'all', amount: '', percent: '', of: 'basic', formula: '', departments: '', levels: '', monthsRequired: 0, prorate: false, paymentMonth: 12, ...(rule ? { ...rule, departments: (rule.departments || []).join(', '), levels: (rule.levels || []).join(', ') } : {}) }))
    const [problem, setProblem] = useState('')
    const [busy, setBusy] = useState(false)
    const set = (key) => (event) => setForm({ ...form, [key]: event.target.type === 'checkbox' ? event.target.checked : event.target.value })
    const save = async () => {
        setBusy(true)
        const split = (value) => String(value || '').split(',').map((part) => part.trim()).filter(Boolean)
        const resp = await ask('hrm/payroll/allowances/save', { id: rule?.id, rule: { ...form, amount: Number(form.amount), percent: Number(form.percent), monthsRequired: Number(form.monthsRequired || 0), paymentMonth: Number(form.paymentMonth), departments: split(form.departments), levels: split(form.levels) } })
        setBusy(false)
        if (resp.err) { setProblem(resp.mess || 'The allowance could not be saved.'); return }
        say(`${form.name} saved. It counts from the next time a run is generated.`)
        onDone()
    }
    return (
        <Dialog wide title={rule ? `Change ${rule.name}` : 'New allowance'} onClose={onClose} onSubmit={save}
            footer={<><Button onClick={onClose}>Cancel</Button><Button variant='primary' type='submit' disabled={busy || !form.name.trim()}>{busy ? 'Saving' : 'Save the allowance'}</Button></>}>
            <Problem text={problem} />
            <div className='ux-grid'>
                <Field label='Name'><input maxLength={80} value={form.name} onChange={set('name')} /></Field>
                <Field label='How it is worked out'>
                    <select value={form.kind} onChange={set('kind')}><option value='fixed'>A fixed amount</option><option value='percent'>A percentage of pay</option><option value='formula'>A formula</option></select>
                </Field>
                {form.kind === 'fixed' ? <Field label='Amount'><input type='number' min={0} step='0.01' value={form.amount} onChange={set('amount')} /></Field> : null}
                {form.kind === 'percent' ? <><Field label='Percentage'><input type='number' min={0} step='0.01' value={form.percent} onChange={set('percent')} /></Field><Field label='Of'><select value={form.of} onChange={set('of')}><option value='basic'>Basic</option><option value='gross'>Gross</option></select></Field></> : null}
                {form.kind === 'formula' ? <Field label='Formula' wide hint={`Figures you can use: ${figures.join(', ')}.`}><input maxLength={300} value={form.formula} onChange={set('formula')} /></Field> : null}
                <Field label='When it is paid'><select value={form.frequency} onChange={set('frequency')}>{Object.entries(FREQUENCY_NOTE).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select></Field>
                {form.frequency === 'yearly' ? <Field label='Paid in'><select value={form.paymentMonth} onChange={set('paymentMonth')}>{Array.from({ length: 12 }, (unused, index) => <option key={index} value={index + 1}>{monthText(`2027-${String(index + 1).padStart(2, '0')}`).split(' ')[0]}</option>)}</select></Field> : null}
                <Field label='Who gets it'><select value={form.eligibility} onChange={set('eligibility')}><option value='all'>Everyone</option><option value='departments'>Some departments</option><option value='levels'>Some levels</option></select></Field>
                {form.eligibility === 'departments' ? <Field label='Departments' hint='Separate with commas.'><input value={form.departments} onChange={set('departments')} /></Field> : null}
                {form.eligibility === 'levels' ? <Field label='Levels' hint='Separate with commas.'><input value={form.levels} onChange={set('levels')} /></Field> : null}
                <Field label='Months of service needed'><input type='number' min={0} max={600} value={form.monthsRequired} onChange={set('monthsRequired')} /></Field>
            </div>
            {form.frequency === 'monthly' ? <Check label='Pay part of it in the month someone joins' checked={!!form.prorate} onChange={set('prorate')} /> : null}
        </Dialog>
    )
}

/**
 * Yearly and leave allowances each person has had this year (reference
 * W2). A payment made by an approved run is fixed. HR can record one paid
 * outside payroll, so no run pays it again, or take that record back.
 */
const YearlyPaid = ({ me, ask, say }) => {
    const thisYear = String(new Date().getFullYear())
    const [year, setYear] = useKept('allowances.year', thisYear)
    const [data, setData] = useState(null)
    const [problem, setProblem] = useState('')
    const [people, setPeople] = useState([])
    const [dialog, setDialog] = useState(null)
    const [busy, setBusy] = useState(false)
    const changes = holds(me, 'allowance_management')
    const load = async () => {
        setData(null)
        setProblem('')
        const resp = await ask('hrm/payroll/allowances/paid', { year })
        if (resp.err) { setProblem(resp.mess || 'The payments could not be loaded.'); setData({ rows: [], rules: [] }); return }
        setData(resp)
    }
    useEffect(() => { load() }, [year]) // eslint-disable-line react-hooks/exhaustive-deps
    useEffect(() => { if (changes) ask('hrm/employees/picker', {}).then((resp) => setPeople(resp.rows || [])) }, [ask, changes])
    const save = async () => {
        setBusy(true)
        const resp = await ask('hrm/payroll/allowances/record', { year, employeeId: dialog.employeeId, ruleId: dialog.ruleId, amount: Number(dialog.amount) || 0, paid: dialog.paid, reason: dialog.reason })
        setBusy(false)
        if (resp.err) { setDialog({ ...dialog, problem: resp.mess || 'It could not be saved.' }); return }
        say(dialog.paid ? 'Recorded. No payroll run will pay it again this year.' : 'Taken back. A later run can pay it.')
        setDialog(null)
        load()
    }
    const years = [Number(thisYear) + 1, Number(thisYear), Number(thisYear) - 1, Number(thisYear) - 2].map(String)
    return (
        <>
            <h3 className='hrm-subhead'>Paid once a year</h3>
            <div className='hrm-filters'>
                <Field label='Year'><select value={year} onChange={(event) => setYear(event.target.value)}>{years.map((entry) => <option key={entry} value={entry}>{entry}</option>)}</select></Field>
                {changes ? <div className='ux-actions'><Button onClick={() => setDialog({ paid: true, employeeId: '', ruleId: '', amount: '', reason: '' })}><IoAdd aria-hidden='true' /> Record one paid outside payroll</Button></div> : null}
            </div>
            {problem ? <Notice tone='warn'>{problem}</Notice> : null}
            {!data ? <Loading rows={3} /> : !data.rows.length ? <Empty title={`Nothing paid once a year in ${year}`}>Leave allowance and 13th month show here once a run that pays them is approved.</Empty> : (
                <Paged rows={data.rows} label='payments' size={20} sizes={[50, 100]}>{(page) => (
                    <TableRoom>
                        <table className='ux-table'>
                            <thead><tr><th>Employee</th><th>Allowance</th><th className='is-number'>Amount</th><th>Paid by</th><th>On</th><th>Status</th>{changes ? <th><span className='hrm-sr'>Actions</span></th> : null}</tr></thead>
                            <tbody>{page.map((row) => (
                                <tr key={row.id}>
                                    <td><Person id={row.employeeId} name={row.name} /></td><td>{row.allowance}</td><td className='is-number'>{naira(row.amount)}</td>
                                    <td>{row.runNo ? `Payroll run ${row.runNo} (${row.runMonth})` : `Outside payroll${row.reason ? `: ${row.reason}` : ''}`}</td>
                                    <td>{row.paidAt ? showDay(row.paidAt) : '-'}</td>
                                    <td>{row.paid ? <Tag tone='good'>Paid</Tag> : <Tag>Taken back</Tag>}</td>
                                    {changes ? <td className='is-end'>{row.outside && row.paid ? <Button small onClick={() => setDialog({ paid: false, employeeId: row.employeeId, ruleId: row.ruleId, amount: row.amount, reason: '', row })}>Take back</Button> : null}</td> : null}
                                </tr>
                            ))}</tbody>
                        </table>
                    </TableRoom>
                )}</Paged>
            )}
            {dialog ? (
                <Dialog title={dialog.paid ? 'Record an allowance paid outside payroll' : `Take back ${dialog.row.allowance} for ${dialog.row.name}`} onClose={() => setDialog(null)} onSubmit={save}
                    footer={<><Button onClick={() => setDialog(null)}>Cancel</Button><Button variant='primary' type='submit' disabled={busy || dialog.reason.trim().length < 3 || (dialog.paid && (!dialog.employeeId || !dialog.ruleId || !(Number(dialog.amount) > 0)))}>{busy ? 'Saving' : dialog.paid ? 'Record it' : 'Take it back'}</Button></>}>
                    {dialog.problem ? <Notice tone='warn'>{dialog.problem}</Notice> : null}
                    <p>{dialog.paid ? `For ${year}. A payroll run will not pay this allowance to the person again this year.` : 'A later payroll run this year can pay it again. The record stays, marked taken back.'}</p>
                    <div className='ux-grid'>
                        {dialog.paid ? <>
                            <Field label='Employee'><select value={dialog.employeeId} onChange={(event) => setDialog({ ...dialog, employeeId: event.target.value })}><option value=''>Choose</option>{people.map((person) => <option key={person.i_d} value={person.i_d}>{person.name} ({person.i_d})</option>)}</select></Field>
                            <Field label='Allowance'><select value={dialog.ruleId} onChange={(event) => setDialog({ ...dialog, ruleId: event.target.value })}><option value=''>Choose</option>{(data?.rules || []).filter((rule) => !rule.archived).map((rule) => <option key={rule.id} value={rule.id}>{rule.name}</option>)}</select></Field>
                            <Field label='Amount paid (NGN)'><input type='number' min='0' step='0.01' value={dialog.amount} onChange={(event) => setDialog({ ...dialog, amount: event.target.value })} /></Field>
                        </> : null}
                        <Field label='Why' wide><input maxLength={300} value={dialog.reason} onChange={(event) => setDialog({ ...dialog, reason: event.target.value })} /></Field>
                    </div>
                </Dialog>
            ) : null}
        </>
    )
}

const Allowances = ({ me, ask, say, rules, figures, reload }) => {
    const [dialog, setDialog] = useState(null)
    const changes = holds(me, 'allowance_management')
    const act = async (path, body, message) => {
        const resp = await ask(`hrm/payroll/allowances/${path}`, body)
        if (resp.err) { say(resp.mess || 'That could not be done.', 'error'); return }
        say(message)
        reload()
    }
    const describe = (rule) => (rule.kind === 'fixed' ? naira(rule.amount) : rule.kind === 'percent' ? `${rule.percent}% of ${rule.of}` : rule.formula)
    return (
        <>
            {changes ? <div className='hrm-run-actions'><Button variant='primary' onClick={() => setDialog({ rule: null })}><IoAdd aria-hidden='true' /> New allowance</Button></div> : null}
            {!rules.length ? <Empty title='No allowances yet'>Allowances are added to everyone they apply to each time a run is generated.</Empty> : (
                <TableRoom>
                    <table className='ux-table'>
                        <thead><tr><th>Allowance</th><th>Amount</th><th>When</th><th>Who</th><th>Status</th>{changes ? <th><span className='hrm-sr'>Actions</span></th> : null}</tr></thead>
                        <tbody>{rules.map((rule) => (
                            <tr key={rule.id}>
                                <td>{changes ? <button type='button' className='ux-row-button' onClick={() => setDialog({ rule })}>{rule.name}</button> : rule.name}</td>
                                <td>{describe(rule)}</td><td>{FREQUENCY_NOTE[rule.frequency]}</td>
                                <td>{rule.eligibility === 'all' ? 'Everyone' : (rule.eligibility === 'departments' ? rule.departments : rule.levels).join(', ')}{rule.monthsRequired ? `, after ${rule.monthsRequired} months` : ''}</td>
                                <td>{rule.archived ? <Tag>Archived</Tag> : <Tag tone='good'>In use</Tag>}</td>
                                {changes ? <td className='hrm-row-actions'>
                                    <Button small onClick={() => act('archive', { id: rule.id, archived: !rule.archived }, rule.archived ? 'Back in use.' : 'Archived. It stops from the next run.')}>{rule.archived ? 'Use again' : 'Archive'}</Button>
                                    <Button small onClick={() => act('delete', { id: rule.id }, 'Deleted.')}>Delete</Button>
                                </td> : null}
                            </tr>
                        ))}</tbody>
                    </table>
                </TableRoom>
            )}
            {dialog ? <AllowanceForm ask={ask} say={say} rule={dialog.rule} figures={figures} onDone={() => { setDialog(null); reload() }} onClose={() => setDialog(null)} /> : null}
            <YearlyPaid me={me} ask={ask} say={say} />
        </>
    )
}

// ---------- settings ----------

const Settings = ({ ask, say }) => {
    const [data, setData] = useState(null)
    const [form, setForm] = useState(null)
    const [busy, setBusy] = useState(false)
    useEffect(() => {
        ask('hrm/payroll/settings/get', {}).then((resp) => { if (!resp.err) { setData(resp); setForm(resp.settings) } })
    }, [ask])
    if (!form) return <Loading rows={3} />
    const save = async () => {
        setBusy(true)
        const resp = await ask('hrm/payroll/settings/save', form)
        setBusy(false)
        if (resp.err) { say(resp.mess || 'The settings could not be saved.', 'error'); return }
        setForm(resp.settings)
        say('Saved. They count from the next time a run is generated.')
    }
    const can = data.canChange
    return (
        <form onSubmit={(event) => { event.preventDefault(); save() }}>
            <div className='ux-grid'>
                <Field label='How pay is worked out' hint='Runs already approved keep the rule they were worked out with.'>
                    <select disabled={!can} value={form.payRule} onChange={(event) => setForm({ ...form, payRule: event.target.value })}>
                        {Object.entries(data.payRules).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
                    </select>
                </Field>
                <Field label='Payslip note' wide hint='Printed at the foot of every payslip.'><input maxLength={1000} disabled={!can} value={form.footer} onChange={(event) => setForm({ ...form, footer: event.target.value })} /></Field>
            </div>
            <Check label='Take PAYE' note="From each salary row, once the person's PAYE start date has come." disabled={!can} checked={form.takePaye} onChange={(event) => setForm({ ...form, takePaye: event.target.checked })} />
            <Check label='Take pension' note='Employee and company pension, once each start date has come.' disabled={!can} checked={form.takePension} onChange={(event) => setForm({ ...form, takePension: event.target.checked })} />
            <Check label='Email payslips after final approval' disabled={!can} checked={form.emailPayslips} onChange={(event) => setForm({ ...form, emailPayslips: event.target.checked })} />
            {can ? <div className='hrm-run-actions'><Button variant='primary' type='submit' disabled={busy}>{busy ? 'Saving' : 'Save the settings'}</Button></div> : <p className='hrm-note'>Changing these needs the payroll formula permission.</p>}
        </form>
    )
}

// ---------- the tab ----------

const HrmPayroll = ({ me, ask, say }) => {
    const views = [
        { key: 'runs', label: 'Runs' },
        ...(readsPayroll(me) ? [{ key: 'payslips', label: 'Payslips' }] : []),
        ...(holds(me, 'allowance_management') || hasRole(me, 'super_admin', 'hr_admin', 'finance_manager') ? [{ key: 'allowances', label: 'Allowances' }] : []),
        ...(readsPension(me) ? [{ key: 'pension', label: 'Pension' }] : []),
        { key: 'basic', label: 'Before HRM' },
        { key: 'settings', label: 'Settings' },
    ]
    const [view, setView] = useKept('payroll.view', askedView('payroll', views, 'runs'))
    const current = views.some((item) => item.key === view) ? view : 'runs'
    const [runId, setRunId] = useKept('payroll.run', '')
    const [runs, setRuns] = useState(null)
    const [can, setCan] = useState({})
    const [rules, setRules] = useState([])
    const [figures, setFigures] = useState([])
    const [locations, setLocations] = useState([])
    const [making, setMaking] = useState(null)
    const [problem, setProblem] = useState('')

    const loadRuns = async () => {
        const resp = await ask('hrm/payroll/runs/list', {})
        if (resp.err) { setProblem(resp.mess || 'The runs could not be loaded.'); setRuns([]); return }
        setRuns(resp.runs || [])
        setCan(resp.can || {})
    }
    const loadRules = async () => {
        const resp = await ask('hrm/payroll/allowances/list', {})
        if (!resp.err) { setRules(resp.rules || []); setFigures(resp.figures || []) }
    }
    useEffect(() => {
        loadRuns()
        loadRules()
        ask('hrm/lists/options', { lists: ['locations'] }).then((resp) => setLocations(resp.lists?.locations || []))
    }, []) // eslint-disable-line react-hooks/exhaustive-deps

    const create = async () => {
        const resp = await ask('hrm/payroll/runs/create', making)
        if (resp.err || !resp.run) { setProblem(resp.mess || 'The run could not be made.'); return }
        say(`Run ${resp.run.no} made. Generate it to work out the lines.`)
        setMaking(null)
        setRunId(resp.run.id)
        loadRuns()
    }

    return (
        // The page title above already says Payroll, so the card carries only the note.
        <Card>
            <p className='hrm-note'>Runs move from HR to finance to final approval. An approved run is locked and goes into the accounts.</p>
            <Tabs label='Payroll views' items={views} value={current} onChange={(key) => { setView(key); if (key !== 'runs') setRunId('') }} />
            <Problem text={making ? '' : problem} />
            {current === 'runs' ? (
                runId ? <RunPage me={me} ask={ask} say={say} runId={runId} rules={rules} onBack={() => { setRunId(''); loadRuns() }} /> : (
                    <>
                        {can.prepare ? <div className='hrm-run-actions'><Button variant='primary' onClick={() => setMaking({ month: thisMonth(), location: '' })}><IoAdd aria-hidden='true' /> New run</Button></div> : null}
                        {!runs ? <Loading rows={4} /> : !runs.length ? <Empty title='No payroll runs yet'>{can.prepare ? 'Make a run for a month, then generate it.' : 'HR has not made a run yet.'}</Empty> : (
                            <Paged rows={runs} label='runs' size={20}>
                                {(page) => (
                                    <TableRoom>
                                        <table className='ux-table'>
                                            <thead><tr><th>Run</th><th>Month</th><th>Location</th><th className='is-number'>People</th><th className='is-number'>Net pay</th><th>Status</th></tr></thead>
                                            <tbody>{page.map((run) => (
                                                <tr key={run.id}>
                                                    <td><button type='button' className='ux-row-button' onClick={() => setRunId(run.id)}>{run.no}</button></td>
                                                    <td>{monthText(run.month)}</td><td>{run.locationName}</td><td className='is-number'>{run.people}</td>
                                                    <td className='is-number'>{run.totals ? naira(run.totals.payable) : '-'}</td><td>{stageTag(run)}</td>
                                                </tr>
                                            ))}</tbody>
                                        </table>
                                    </TableRoom>
                                )}
                            </Paged>
                        )}
                    </>
                )
            ) : current === 'allowances' ? <Allowances me={me} ask={ask} say={say} rules={rules} figures={figures} reload={loadRules} />
                : current === 'payslips' ? <AllPayslips ask={ask} />
                : current === 'pension' ? <PensionReport ask={ask} />
                : current === 'basic' ? <BasicHistory ask={ask} />
                : <Settings ask={ask} say={say} />}
            {making ? (
                <Dialog title='New payroll run' onClose={() => setMaking(null)} onSubmit={create}
                    footer={<><Button onClick={() => setMaking(null)}>Cancel</Button><Button variant='primary' type='submit' disabled={!making.month}>Make the run</Button></>}>
                    <Problem text={problem} />
                    <div className='ux-grid'>
                        <Field label='Month'><input type='month' value={making.month} onChange={(event) => setMaking({ ...making, month: event.target.value })} /></Field>
                        <Field label='Location' hint='Each person is on one run a month.'>
                            <select value={making.location} onChange={(event) => setMaking({ ...making, location: event.target.value })}>
                                <option value=''>Every location</option>
                                {locations.map((place) => <option key={place.id} value={place.id}>{place.name}</option>)}
                            </select>
                        </Field>
                    </div>
                </Dialog>
            ) : null}
        </Card>
    )
}

export default HrmPayroll
