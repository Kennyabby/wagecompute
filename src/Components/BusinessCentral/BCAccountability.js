import { useCallback, useEffect, useMemo, useState } from 'react'
import { Button, Card, Field, LoadFailed, Loading, Notice, SlideOver, TableRoom, Tabs } from '../Shared/ui/kit'
import BCDataTable from './BCDataTable'
import { StatCard, StatCardGrid } from './bcUi'
import { formatValue } from './bcFormat'
import { useBCAccess } from './bcAccess'
import { Finding } from './BCReconcile'
import { confirmAction } from '../../Resources/confirmAction'
import { AskEpsilonButton } from '../Epsilon/askEpsilon'
import { useStaffDebt } from '../Shared/staffDebt'

// What happens to each reconciliation difference: reviewed, logged as in
// correction, or charged to the staff responsible and taken through payroll.
// The server keeps every case and checks every action
// (wageserver/UserModule/BusinessCentral/bcAccountability.js); this page
// shows the breakdown and sends what the reviewer decided.

export const STATUS = {
    toReview: { label: 'To review', tone: 'warn' },
    inCorrection: { label: 'In correction', tone: 'info' },
    corrected: { label: 'Corrected', tone: 'ok' },
    charged: { label: 'Charged', tone: 'error' },
    cancelled: { label: 'Charge cancelled', tone: 'muted' },
}
const ACTION_WORDS = { inCorrection: 'Logged as in correction', corrected: 'Corrected by a later reconciliation', charged: 'Charged', payroll: 'Payroll', reduced: 'Share lowered', cancelled: 'Cancelled what was still owed' }
const HOW_READ = { template: 'The template, filled in', savedMapping: 'A saved column mapping', mapped: 'Columns mapped by hand' }

const money = (value) => (value === null || value === undefined ? '' : formatValue(value, 'money'))
const figure = (value, measure) => (value === null || value === undefined ? '' : formatValue(value, measure === 'money' ? 'money' : 'qty'))
const dateText = (value) => (value ? new Date(value).toLocaleString() : '')
const pad = (value) => String(value).padStart(2, '0')
const dayOf = (date) => `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`
const startPeriod = () => {
    const now = new Date()
    return { from: dayOf(new Date(now.getFullYear(), now.getMonth() - 2, 1)), to: dayOf(now) }
}
const thisMonth = () => dayOf(new Date()).slice(0, 7)
const StatusChip = ({ status }) => {
    const shown = STATUS[status] || STATUS.toReview
    return <span className={`bc-status bc-status-${shown.tone}`}>{shown.label}</span>
}

const DIFFERENCE_COLUMNS = [
    { key: 'statusText', label: 'Status', type: 'text' },
    { key: 'ranOn', label: 'Reconciled on', type: 'text' },
    { key: 'reportTitle', label: 'Report', type: 'text' },
    { key: 'periodText', label: 'Period', type: 'text' },
    { key: 'line', label: 'Line', type: 'text' },
    { key: 'typeWords', label: 'Found', type: 'text' },
    { key: 'yours', label: 'Records', type: 'number' },
    { key: 'bc', label: 'Business Central', type: 'number' },
    { key: 'difference', label: 'Difference', type: 'number', drill: true },
    { key: 'worth', label: 'Worth', type: 'money' },
    { key: 'charged', label: 'Charged', type: 'money' },
    { key: 'ranBy', label: 'Records of', type: 'text' },
]

const EMPLOYEE_COLUMNS = [
    { key: 'name', label: 'Employee', type: 'text' },
    { key: 'employeeId', label: 'ID', type: 'text' },
    { key: 'department', label: 'Department', type: 'text' },
    { key: 'charges', label: 'Charges', type: 'number' },
    { key: 'original', label: 'Charged at first', type: 'money' },
    { key: 'charged', label: 'Charged now', type: 'money' },
    { key: 'recovered', label: 'Taken through payroll', type: 'money' },
    { key: 'owing', label: 'Still owed', type: 'money' },
]
const DEPARTMENT_COLUMNS = EMPLOYEE_COLUMNS.filter((column) => !['name', 'employeeId'].includes(column.key))
const RECORD_COLUMNS = [
    { key: 'name', label: 'Person', type: 'text' },
    { key: 'department', label: 'Department', type: 'text' },
    { key: 'runs', label: 'Reconciliations', type: 'number' },
    { key: 'agreed', label: 'All agreed', type: 'number' },
    { key: 'differed', label: 'With differences', type: 'number' },
    { key: 'linesAgree', label: 'Lines agreeing', type: 'number' },
    { key: 'linesDiffer', label: 'Lines differing', type: 'number' },
]
const RECORD_DEPARTMENT_COLUMNS = [{ key: 'department', label: 'Department', type: 'text' }, { key: 'people', label: 'People', type: 'number' }, ...RECORD_COLUMNS.slice(2)]
const totalsOf = (rows, keys) => Object.fromEntries(keys.map((key) => [key, Math.round(rows.reduce((sum, row) => sum + (Number(row[key]) || 0), 0) * 100) / 100]))

/** Who corrects a difference and what has to be posted. */
const CorrectionForm = ({ api, difference, onDone, notify }) => {
    const [who, setWho] = useState('')
    const [what, setWhat] = useState(difference.finding?.resolution?.headline || '')
    const [note, setNote] = useState('')
    const [busy, setBusy] = useState(false)
    const [problem, setProblem] = useState('')
    const send = async (event) => {
        event.preventDefault()
        setBusy(true)
        setProblem('')
        try {
            const answer = await api.accCorrect({ runId: difference.runId, findingId: difference.findingId, who, what, note })
            notify('success', 'Logged as in correction. It closes by itself when the report, reconciled again to the same date, agrees.')
            onDone(answer.case)
        } catch (failure) { setProblem(failure.message) }
        setBusy(false)
    }
    return (
        <form className='ux-form bc-acc-form' onSubmit={send}>
            <h3 className='ux-section'>It can be corrected</h3>
            {problem && <Notice tone='warn' title='Not logged'><span role='alert'>{problem}</span></Notice>}
            <div className='ux-grid'>
                <Field label='Who will correct it'><input value={who} maxLength={200} onChange={(event) => setWho(event.target.value)} placeholder='Name or role' /></Field>
                <Field label='Note' hint='Optional'><input value={note} maxLength={1000} onChange={(event) => setNote(event.target.value)} /></Field>
            </div>
            <Field label='What has to be posted or corrected' wide><textarea rows={3} value={what} maxLength={1000} onChange={(event) => setWhat(event.target.value)} /></Field>
            <div className='bc-actions'><Button type='submit' disabled={busy || !who.trim() || !what.trim()}>{busy ? 'Logging...' : 'Log as in correction'}</Button></div>
        </form>
    )
}

/** Charging a shortfall that cannot be corrected to the people responsible. */
const ChargeForm = ({ api, difference, onDone, notify }) => {
    const [staff, setStaff] = useState(null)
    const [failed, setFailed] = useState('')
    const [search, setSearch] = useState('')
    const [chosen, setChosen] = useState([])
    const [shares, setShares] = useState({})
    const [split, setSplit] = useState('equal')
    const [unitCost, setUnitCost] = useState('')
    const [amount, setAmount] = useState(difference.worth ? String(difference.worth) : '')
    const [mode, setMode] = useState('full')
    const [percent, setPercent] = useState('25')
    const [fromPeriod, setFromPeriod] = useState(thisMonth)
    const [reason, setReason] = useState('')
    const [busy, setBusy] = useState(false)
    const [problem, setProblem] = useState('')
    const needsCost = difference.worth === null || difference.worth === undefined
    const worth = needsCost ? Math.round(Math.abs(difference.finding.effect) * (Number(unitCost) || 0) * 100) / 100 : difference.worth

    const load = useCallback(async () => {
        setFailed('')
        try { setStaff((await api.accEmployees()).employees || []) } catch (failure) { setFailed(failure.message) }
    }, [api])
    useEffect(() => { load() }, [load])
    useEffect(() => { if (needsCost) setAmount(worth ? String(worth) : '') }, [needsCost, worth])

    const toggle = (id) => setChosen((current) => (current.includes(id) ? current.filter((entry) => entry !== id) : [...current, id]))
    const shown = (staff || []).filter((person) => !search.trim() || `${person.name} ${person.id} ${person.department}`.toLowerCase().includes(search.trim().toLowerCase()))
    const sharesTotal = Math.round(chosen.reduce((sum, id) => sum + (Number(shares[id]) || 0), 0) * 100) / 100
    const each = chosen.length ? Math.floor(((Number(amount) || 0) / chosen.length) * 100) / 100 : 0
    const byName = new Map((staff || []).map((person) => [person.id, person]))

    const send = async (event) => {
        event.preventDefault()
        const names = chosen.map((id) => byName.get(id)?.name || id).join(', ')
        const how = mode === 'full' ? 'in full from the next pay' : `at ${percent}% of each share a month`
        if (!await confirmAction({ title: 'Charge this shortfall?', message: `${money(Number(amount))} goes to ${names}, ${how}, from ${fromPeriod}. It can be lowered or cancelled later with a reason, and is never deleted.`, confirm: 'Charge it' })) return
        setBusy(true)
        setProblem('')
        try {
            const answer = await api.accCharge({
                runId: difference.runId,
                findingId: difference.findingId,
                reason,
                amount,
                unitCost: needsCost ? unitCost : undefined,
                split,
                people: chosen.map((id) => ({ id, amount: split === 'custom' ? shares[id] : undefined })),
                recovery: { mode, percent: mode === 'percent' ? percent : undefined },
                fromPeriod,
            })
            notify('success', 'Charged. Payroll offers it on each person\'s pay slip from the month chosen.')
            onDone(answer.case)
        } catch (failure) { setProblem(failure.message) }
        setBusy(false)
    }

    if (failed) return <LoadFailed onRetry={load}>{failed}</LoadFailed>
    if (!staff) return <Loading label='Loading employees' rows={3} />
    const ready = reason.trim() && Number(amount) > 0 && chosen.length && (split === 'equal' || Math.abs(sharesTotal - Number(amount)) < 0.01) && (!needsCost || Number(unitCost) > 0)
    return (
        <form className='ux-form bc-acc-form' onSubmit={send}>
            <h3 className='ux-section'>It cannot be corrected: charge it</h3>
            {problem && <Notice tone='warn' title='Not charged'><span role='alert'>{problem}</span></Notice>}
            <Field label='Why it cannot be corrected' wide><textarea rows={2} value={reason} maxLength={1000} onChange={(event) => setReason(event.target.value)} /></Field>
            <div className='ux-grid'>
                {needsCost && <Field label='Cost of one unit' hint='Business Central gave no cost for this item, so value the shortfall here.'><input type='number' min='0' step='any' value={unitCost} onChange={(event) => setUnitCost(event.target.value)} /></Field>}
                <Field label='Amount to charge' hint={worth ? `Up to ${money(worth)}, what the shortfall is worth.` : 'What the shortfall is worth, or less.'}><input type='number' min='0' step='any' value={amount} onChange={(event) => setAmount(event.target.value)} /></Field>
                <Field label='How it is split'>
                    <select value={split} onChange={(event) => setSplit(event.target.value)}>
                        <option value='equal'>Equally between the people chosen</option>
                        <option value='custom'>In amounts I give</option>
                    </select>
                </Field>
                <Field label='Taken from pay'>
                    <select value={mode} onChange={(event) => setMode(event.target.value)}>
                        <option value='full'>In full</option>
                        <option value='percent'>A percentage of each share each month</option>
                    </select>
                </Field>
                {mode === 'percent' && <Field label='Percentage a month'><input type='number' min='1' max='100' step='any' value={percent} onChange={(event) => setPercent(event.target.value)} /></Field>}
                <Field label='From the payroll of'><input type='month' value={fromPeriod} onChange={(event) => setFromPeriod(event.target.value)} /></Field>
            </div>
            <Field label='The people responsible' wide hint={chosen.length ? `${chosen.length} chosen${split === 'equal' && chosen.length ? `, ${money(each)} each` : `, shares come to ${money(sharesTotal)}`}` : 'Choose one or more.'}>
                <input type='search' placeholder='Search by name, ID or department' value={search} onChange={(event) => setSearch(event.target.value)} />
            </Field>
            <TableRoom>
                <table className='ux-table bc-acc-people'>
                    <thead><tr><th /><th>Employee</th><th>ID</th><th>Department</th><th>Position</th>{split === 'custom' && <th>Share</th>}</tr></thead>
                    <tbody>
                        {shown.slice(0, 200).map((person) => (
                            <tr key={person.id}>
                                <td><input type='checkbox' aria-label={`Charge ${person.name}`} checked={chosen.includes(person.id)} onChange={() => toggle(person.id)} /></td>
                                <td>{person.name}{person.left ? <span className='bc-muted'> (left {person.left})</span> : null}</td>
                                <td>{person.id}</td>
                                <td>{person.department}</td>
                                <td>{person.position}</td>
                                {split === 'custom' && <td>{chosen.includes(person.id) ? <input type='number' min='0' step='any' aria-label={`Share of ${person.name}`} value={shares[person.id] || ''} onChange={(event) => setShares((current) => ({ ...current, [person.id]: event.target.value }))} /> : null}</td>}
                            </tr>
                        ))}
                    </tbody>
                </table>
            </TableRoom>
            <div className='bc-actions'><Button variant='danger' type='submit' disabled={busy || !ready}>{busy ? 'Charging...' : 'Charge to these people'}</Button></div>
        </form>
    )
}

/** Lowering one share, or cancelling what is still owed, with a reason. */
const ChargeChanges = ({ api, kept, onDone, notify }) => {
    const [which, setWhich] = useState('')
    const [to, setTo] = useState('')
    const [reason, setReason] = useState('')
    const [busy, setBusy] = useState(false)
    const [problem, setProblem] = useState('')
    const owing = kept.charge.allocations.reduce((sum, entry) => sum + entry.owing, 0)
    const send = async (cancel) => {
        if (cancel && !await confirmAction({ title: 'Cancel what is still owed?', message: `Every share comes down to what payroll has already taken, and ${money(owing)} is no longer owed. The charge and its history stay on record.`, confirm: 'Cancel the rest', danger: true })) return
        setBusy(true)
        setProblem('')
        try {
            const answer = await api.accChange(cancel ? { caseId: kept.id, cancel: true, reason } : { caseId: kept.id, allocation: which, amount: to, reason })
            notify('success', cancel ? 'What was still owed is cancelled.' : 'The share is lowered.')
            setWhich('')
            setTo('')
            setReason('')
            onDone(answer.case)
        } catch (failure) { setProblem(failure.message) }
        setBusy(false)
    }
    if (owing <= 0) return null
    return (
        <div className='ux-form bc-acc-form'>
            <h3 className='ux-section'>Change the charge</h3>
            {problem && <Notice tone='warn' title='Not changed'><span role='alert'>{problem}</span></Notice>}
            <div className='ux-grid'>
                <Field label='Whose share'>
                    <select value={which} onChange={(event) => setWhich(event.target.value)}>
                        <option value=''>Choose</option>
                        {kept.charge.allocations.filter((entry) => entry.owing > 0).map((entry) => <option key={entry.key} value={entry.key}>{entry.name}, {money(entry.amount)}</option>)}
                    </select>
                </Field>
                <Field label='Lower it to' hint='Not below what payroll has already taken.'><input type='number' min='0' step='any' value={to} onChange={(event) => setTo(event.target.value)} /></Field>
            </div>
            <Field label='Reason' wide><input value={reason} maxLength={1000} onChange={(event) => setReason(event.target.value)} /></Field>
            <div className='bc-actions'>
                <Button disabled={busy || !which || to === '' || !reason.trim()} onClick={() => send(false)}>Lower the share</Button>
                <Button variant='danger' disabled={busy || !reason.trim()} onClick={() => send(true)}>Cancel what is still owed</Button>
            </div>
        </div>
    )
}

/** One difference: the breakdown, the case, and what may be done next. */
export const Review = ({ api, target, onClose, onChanged, notify }) => {
    const access = useBCAccess()
    const { on: staffDebt } = useStaffDebt()
    const [difference, setDifference] = useState(null)
    const [failed, setFailed] = useState('')
    const load = useCallback(async () => {
        setFailed('')
        try { setDifference((await api.accDifference(target)).difference) } catch (failure) { setFailed(failure.message) }
    }, [api, target])
    useEffect(() => { load() }, [load])
    const done = () => { load(); onChanged() }

    const kept = difference?.case
    const status = kept?.status || 'toReview'
    const ids = { runId: target.runId || kept?.runId, findingId: target.findingId || kept?.findingId }
    const measure = difference?.finding?.measure || difference?.result?.measure
    const comparison = difference?.comparison || {}
    return (
        <SlideOver wide title={difference ? difference.lineText : 'Difference'} subtitle={difference ? `${comparison.report}, ${comparison.period?.from} to ${comparison.period?.to}` : ''} onClose={onClose} footer={<Button onClick={onClose}>Close</Button>}>
            {failed && <LoadFailed onRetry={load}>{failed}</LoadFailed>}
            {!failed && !difference && <Loading label='Loading the difference' rows={6} />}
            {difference && (
                <div className='bc-acc-review'>
                    <div className='bc-acc-status'><StatusChip status={status} /> <strong>{difference.typeWords}</strong></div>

                    <h3 className='ux-section'>What was entered and what Business Central holds</h3>
                    <TableRoom>
                        <table className='ux-table'>
                            <thead><tr><th>Figure</th><th>Records</th><th>Business Central</th><th>Difference</th><th>Worth</th></tr></thead>
                            <tbody>
                                <tr>
                                    <td>{difference.sides.label}</td>
                                    <td>{figure(difference.sides.yours, measure)}</td>
                                    <td>{figure(difference.sides.bc, measure)}</td>
                                    <td className={difference.finding.effect < 0 ? 'bc-recon-minus' : 'bc-recon-plus'}>{figure(difference.finding.effect, measure)}</td>
                                    <td>{difference.worth !== null && difference.worth !== undefined ? money(difference.worth) : 'No cost on record'}{difference.unitCost ? <span className='bc-muted'> at {money(difference.unitCost)} a unit</span> : null}</td>
                                </tr>
                            </tbody>
                        </table>
                    </TableRoom>
                    {(difference.line?.figures || []).length > 1 && (
                        <TableRoom>
                            <table className='ux-table'>
                                <thead><tr><th>Every figure on this line</th><th>Records</th><th>Business Central</th><th>Difference</th></tr></thead>
                                <tbody>{difference.line.figures.map((entry) => <tr key={entry.key}><td>{entry.label}</td><td>{figure(entry.sheet, entry.measure)}</td><td>{figure(entry.erp, entry.measure)}</td><td>{figure(entry.difference, entry.measure)}</td></tr>)}</tbody>
                            </table>
                        </TableRoom>
                    )}

                    <h3 className='ux-section'>How they were compared</h3>
                    <dl className='ux-facts bc-acc-facts'>
                        <div><dt>Report</dt><dd>{comparison.report}{comparison.kind ? `, ${comparison.kind.toLowerCase()}` : ''}</dd></div>
                        <div><dt>Period</dt><dd>{comparison.period?.from} to {comparison.period?.to}</dd></div>
                        <div><dt>Filters</dt><dd>{comparison.filters?.length ? comparison.filters.map((entry) => `${entry.label}: ${entry.value}`).join('; ') : 'None, everything in the period'}</dd></div>
                        <div><dt>Business Central read from</dt><dd>{comparison.source}</dd></div>
                        <div><dt>Allowed difference</dt><dd>{comparison.tolerance !== null && comparison.tolerance !== undefined ? figure(comparison.tolerance, measure) : 'Rounding only'}</dd></div>
                        <div><dt>Dates matched within</dt><dd>{comparison.matchDays !== null && comparison.matchDays !== undefined ? `${comparison.matchDays} days` : 'The usual window'}</dd></div>
                        {comparison.pairStatus && <div><dt>Transactions paired</dt><dd>{comparison.pairStatus}{comparison.pairRule ? `, by ${comparison.pairRule}` : ''}</dd></div>}
                        <div><dt>Line came out as</dt><dd>{comparison.lineStatus}</dd></div>
                        <div><dt>File</dt><dd>{comparison.file?.name || 'Not named'}{comparison.file?.read ? `, ${(HOW_READ[comparison.file.read] || comparison.file.read).toLowerCase()}` : ''}{comparison.file?.mappingName ? ` (${comparison.file.mappingName})` : ''}</dd></div>
                        <div><dt>Records of</dt><dd>{comparison.ranBy}{comparison.ranAt ? `, reconciled ${dateText(comparison.ranAt)}` : ''}</dd></div>
                        <div><dt>Adjustments</dt><dd>{comparison.allowAdjustments ? 'Offered as a last resort' : 'Switched off for this report'}</dd></div>
                    </dl>
                    {comparison.notes?.length > 0 && <ul className='bc-muted'>{comparison.notes.map((note) => <li key={note}>{note}</li>)}</ul>}

                    <h3 className='ux-section'>What the reconciliation found and how to settle it</h3>
                    <Finding finding={difference.finding} measure={measure} />

                    {kept?.correction && (
                        <Card title={status === 'corrected' ? 'Corrected' : 'In correction'}>
                            <dl className='ux-facts'>
                                <div><dt>Who corrects it</dt><dd>{kept.correction.who}</dd></div>
                                <div><dt>What to post</dt><dd>{kept.correction.what}</dd></div>
                                {kept.correction.note && <div><dt>Note</dt><dd>{kept.correction.note}</dd></div>}
                                <div><dt>Logged</dt><dd>{dateText(kept.correction.loggedAt)} by {kept.correction.loggedBy}</dd></div>
                                {kept.correction.closedAt && <div><dt>Closed</dt><dd>{dateText(kept.correction.closedAt)}, when a reconciliation to the same date agreed</dd></div>}
                            </dl>
                            {status === 'inCorrection' && <p className='bc-muted'>This closes by itself when the report, reconciled again to {comparison.period?.to}, shows the line agrees with Business Central.</p>}
                        </Card>
                    )}

                    {kept?.charge && (
                        <Card title={`Charged ${money(kept.charge.amount)}`} description={`${kept.charge.recovery.mode === 'full' ? 'In full' : `${kept.charge.recovery.percent}% of each share a month`}, from the payroll of ${kept.charge.fromPeriod}. ${kept.charge.reason}`}>
                            <TableRoom>
                                <table className='ux-table'>
                                    <thead><tr><th>Employee</th><th>Department</th><th>Charged at first</th><th>Charged now</th><th>Taken through payroll</th><th>Still owed</th></tr></thead>
                                    <tbody>{kept.charge.allocations.map((entry) => <tr key={entry.key}><td>{entry.name} ({entry.employeeId})</td><td>{entry.department}</td><td>{money(entry.original ?? entry.amount)}</td><td>{money(entry.amount)}</td><td>{money(entry.recovered)}</td><td>{money(entry.owing)}</td></tr>)}</tbody>
                                </table>
                            </TableRoom>
                            {staffDebt && access.can('accountability.charge') && <ChargeChanges api={api} kept={kept} onDone={done} notify={notify} />}
                        </Card>
                    )}

                    {['toReview', 'cancelled'].includes(status) && access.can('accountability.correct') && <CorrectionForm api={api} difference={{ ...difference, ...ids }} onDone={done} notify={notify} />}
                    {['toReview', 'inCorrection'].includes(status) && difference.shortfall && staffDebt && access.can('accountability.charge') && <ChargeForm api={api} difference={{ ...difference, ...ids }} onDone={done} notify={notify} />}
                    {['toReview', 'inCorrection'].includes(status) && !difference.shortfall && <Notice title='Not a shortfall'>The records hold more than Business Central here, so there is nothing to charge. Log it as in correction once you know what to post.</Notice>}

                    {kept?.history?.length > 0 && (
                        <>
                            <h3 className='ux-section'>History</h3>
                            <ol className='bc-acc-history'>
                                {kept.history.map((entry, index) => <li key={`${entry.at}-${index}`}><strong>{ACTION_WORDS[entry.action] || entry.action}</strong> {dateText(entry.at)} by {entry.by}{entry.details?.words ? `: ${entry.details.words}` : ''}{entry.note ? <span className='bc-muted'> {entry.note}</span> : null}</li>)}
                            </ol>
                        </>
                    )}
                </div>
            )}
        </SlideOver>
    )
}

const BCAccountability = ({ api, notify }) => {
    const { on: staffDebt } = useStaffDebt()
    const [section, setSection] = useState('differences')
    const [period, setPeriod] = useState(startPeriod)
    const [rows, setRows] = useState(null)
    const [summary, setSummary] = useState(null)
    const [failed, setFailed] = useState('')
    const [open, setOpen] = useState(null)

    const load = useCallback(async () => {
        setFailed('')
        try {
            const [listed, summed] = await Promise.all([api.accDifferences(period), api.accSummary(period)])
            setRows(listed.rows || [])
            setSummary(summed.summary || null)
        } catch (failure) { setFailed(failure.message) }
    }, [api, period])
    useEffect(() => { load() }, [load])

    const tableRows = useMemo(() => (rows || []).map((row) => ({
        ...row,
        statusText: (STATUS[row.status] || STATUS.toReview).label,
        ranOn: row.ranAt ? new Date(row.ranAt).toLocaleDateString() : '',
        periodText: `${row.period.from} to ${row.period.to}`,
        worth: row.worth ?? '',
    })), [rows])
    const counts = useMemo(() => {
        const held = { toReview: 0, inCorrection: 0, corrected: 0, charged: 0 }
        ;(rows || []).forEach((row) => { held[row.status] = (held[row.status] || 0) + 1 })
        return held
    }, [rows])
    const owing = summary ? summary.employees.reduce((sum, entry) => sum + entry.owing, 0) : 0

    return (
        <div className='bc-acc'>
            <Card
                title='Accountability'
                description={`Every difference your reconciliations found, what is being corrected, ${staffDebt ? 'and what has been charged to staff and taken through payroll.' : 'and what has been put right.'}`}
                actions={(
                    <div className='bc-acc-period'>
                        <Field label='From'><input type='date' value={period.from} onChange={(event) => setPeriod((current) => ({ ...current, from: event.target.value }))} /></Field>
                        <Field label='To'><input type='date' value={period.to} onChange={(event) => setPeriod((current) => ({ ...current, to: event.target.value }))} /></Field>
                        <AskEpsilonButton question={`Summarise Business Central accountability from ${period.from} to ${period.to}: the differences to review, what is in correction${staffDebt ? ', what was charged and what staff still owe' : ' and what was corrected'}.`}>Ask Epsilon about this period</AskEpsilonButton>
                    </div>
                )}
            >
                <StatCardGrid min={160}>
                    <StatCard label='To review' value={counts.toReview.toLocaleString()} />
                    <StatCard label='In correction' value={counts.inCorrection.toLocaleString()} />
                    <StatCard label='Corrected' value={counts.corrected.toLocaleString()} />
                    {staffDebt ? <StatCard label='Charged' value={counts.charged.toLocaleString()} /> : null}
                    {staffDebt ? <StatCard label='Still owed by staff' value={money(owing)} /> : null}
                </StatCardGrid>
            </Card>
            <Tabs label='Accountability sections' items={[{ key: 'differences', label: 'Differences' }, ...(staffDebt ? [{ key: 'charges', label: 'Charges' }] : []), { key: 'records', label: 'Records checked' }]} value={section} onChange={setSection} />
            {failed && <LoadFailed onRetry={load}>{failed}</LoadFailed>}
            {!failed && !rows && <Loading label='Loading differences' rows={6} />}
            {!failed && rows && section === 'differences' && (
                <Card title='Differences' description={`Click a difference to see how it was worked out, then log it as in correction${staffDebt ? ' or, if it cannot be corrected, charge it.' : '.'}`} flush>
                    {tableRows.length
                        ? <BCDataTable columns={staffDebt ? DIFFERENCE_COLUMNS : DIFFERENCE_COLUMNS.filter(({ key }) => key !== 'charged')} rows={tableRows} totals={totalsOf(tableRows, ['worth', 'charged'])} filterable onDrill={(row) => setOpen({ runId: row.runId, findingId: row.findingId, caseId: row.caseId || '' })} />
                        : <p className='ux-empty'>No reconciliation in this period found a difference.</p>}
                </Card>
            )}
            {!failed && staffDebt && summary && section === 'charges' && (
                <>
                    <Card title='By employee' flush>
                        {summary.employees.length ? <BCDataTable columns={EMPLOYEE_COLUMNS} rows={summary.employees} totals={totalsOf(summary.employees, ['charges', 'original', 'charged', 'recovered', 'owing'])} filterable /> : <p className='ux-empty'>Nobody has been charged.</p>}
                    </Card>
                    <Card title='By department' flush>
                        {summary.departments.length ? <BCDataTable columns={DEPARTMENT_COLUMNS} rows={summary.departments} totals={totalsOf(summary.departments, ['charges', 'original', 'charged', 'recovered', 'owing'])} filterable /> : <p className='ux-empty'>Nobody has been charged.</p>}
                    </Card>
                </>
            )}
            {!failed && summary && section === 'records' && (
                <>
                    <Card title='By person' description={'How each person\'s own records compared with Business Central, in the reconciliations they ran in this period.'} flush>
                        {summary.records.length ? <BCDataTable columns={RECORD_COLUMNS} rows={summary.records} totals={totalsOf(summary.records, ['runs', 'agreed', 'differed', 'linesAgree', 'linesDiffer'])} filterable /> : <p className='ux-empty'>No reconciliations in this period.</p>}
                    </Card>
                    <Card title='By department' flush>
                        {summary.recordDepartments.length ? <BCDataTable columns={RECORD_DEPARTMENT_COLUMNS} rows={summary.recordDepartments} totals={totalsOf(summary.recordDepartments, ['people', 'runs', 'agreed', 'differed', 'linesAgree', 'linesDiffer'])} filterable /> : <p className='ux-empty'>No reconciliations in this period.</p>}
                    </Card>
                </>
            )}
            {open && <Review api={api} target={open} notify={notify} onClose={() => setOpen(null)} onChanged={load} />}
        </div>
    )
}

export default BCAccountability
