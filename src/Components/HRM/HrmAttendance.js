import { useEffect, useState } from 'react'
import { IoAdd, IoCloudUploadOutline, IoDownloadOutline, IoRefreshOutline } from 'react-icons/io5'
import { Button, Check, Card, Dialog, Empty, Field, LoadFailed, Loading, Notice, Paged, SlideOver, Tabs, TableRoom, Tag } from '../Shared/ui/kit'
import { useKept } from '../Shared/ui/place'
import SheetExport from '../Shared/lists/SheetExport'
import { downloadTemplate, readListFile } from '../Shared/lists/listSheets'
import { guessColumns, readClockFile } from '../Attendance/attendanceFields'
import { askedView, countOf, hasRole, holds, showDay, todayInLagos } from './hrmShared'
import { monthLabel, saveLedgerPdf } from './hrmAttendancePdf'

// HRM attendance (plan 7.4, appendix T). The server scores every day
// (wageserver UserModule/HRM/hrmScoring.js) and checks every right again;
// this page only opens files, sends the chosen columns and shows answers.

const READ_KEYS = ['attendance_upload', 'payroll_preparation', 'payroll_read']
const READ_ROLES = ['super_admin', 'hr_admin', 'finance_manager', 'department_manager', 'store_manager']
export const readsAttendance = (me) => READ_KEYS.some((key) => holds(me, key)) || hasRole(me, ...READ_ROLES)
export const seesAttendanceTab = (me) => readsAttendance(me) || holds(me, 'offsite_adjustment') || holds(me, 'attendance_settings_management') || holds(me, 'holiday_management')

const MAX_ROWS = 20000
const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']
const SHIFTS = [['general', 'General'], ['morning', 'Morning'], ['afternoon', 'Afternoon'], ['night', 'Night']]
const CASES = [['singlePunch', 'Single punch beyond the allowance'], ['full', 'Full day grace used up'], ['threeQuarter', 'Three-quarter day grace used up'], ['half', 'Half day grace used up'], ['belowHalf', 'Below half beyond its allowance'], ['late', 'Late beyond the monthly limit'], ['early', 'Early beyond the monthly limit']]
const ACTIONS = [['absent', 'Mark absent'], ['demote', 'Demote one tier'], ['hours', 'Take hours off'], ['amount', 'Flat money deduction'], ['none', 'Nothing, record only']]
const TIERS = [['full', 'Full day'], ['threeQuarter', 'Three-quarter day'], ['half', 'Half day']]
const SHAPES = [['punches', 'Punch times, in one or more columns'], ['inout', 'A clock-in and a clock-out column'], ['duration', 'Hours worked']]
const FORMATS = [['fmt2', 'Hours, such as 8 or 8 Hour(s)'], ['fmt1', 'Hours and minutes, such as 08:30'], ['minutes', 'Minutes, such as 510']]
const thisMonth = () => todayInLagos().slice(0, 7)
const two = (value) => Number(value || 0).toLocaleString('en-GB', { maximumFractionDigits: 2 })

/** The server's { columns: [heading], rows: [[...]] } in the shape SheetExport takes. */
export const asSheet = (answer) => {
    const columns = answer.columns.map((heading, index) => ({
        name: `c${index}`,
        heading,
        type: answer.rows.length && answer.rows.every((row) => row[index] === '' || typeof row[index] === 'number') ? 'number' : undefined,
    }))
    return { columns, rows: answer.rows.map((row) => Object.fromEntries(row.map((value, index) => [`c${index}`, value]))) }
}
const fromServer = async (promise) => {
    const resp = await promise
    if (resp.err || !resp.columns) throw new Error(resp.mess || 'The rows could not be loaded. Please try again.')
    return asSheet(resp)
}

const Problem = ({ text }) => (text ? <div className='ux-message'><Notice tone='warn' title='This needs your attention'><span role='alert'>{text}</span></Notice></div> : null)
const statusTag = (upload) => (upload.archived ? <Tag>Archived</Tag> : upload.status === 'waiting' ? <Tag tone='warn'>Waiting for approval</Tag> : <Tag tone='good'>Approved</Tag>)
const dayNotes = (day) => [
    day.singlePunch ? 'Single punch' : '', day.graceUsed ? 'Grace used' : '', day.belowHalfGrace ? 'Below-half grace' : '',
    day.late ? 'Late' : '', day.early ? 'Early' : '', day.offDay ? (day.worked ? 'Off day worked' : 'Off day') : '', day.holiday ? `Holiday: ${day.holiday}` : '',
    ...(day.penalties || []).map((penalty) => `Penalty: ${penalty.name}`), day.fixes?.length ? 'Fixed' : '',
].filter(Boolean).join(', ')

const LocationSelect = ({ locations, value, onChange, blank, label = 'Location' }) => (
    <Field label={label}>
        <select value={value} onChange={(event) => onChange(event.target.value)}>
            {blank ? <option value=''>{blank}</option> : <option value='' disabled>Choose a location</option>}
            {locations.map((entry) => <option key={entry.id} value={entry.id}>{entry.name}</option>)}
        </select>
    </Field>
)

// ---------- importing a clock file ----------

const ClockImport = ({ ask, say, locations, onDone, onClose }) => {
    const [month, setMonth] = useState(thisMonth())
    const [location, setLocation] = useState(locations.length === 1 ? locations[0].id : '')
    const [file, setFile] = useState(null)
    const [mapping, setMapping] = useState(null)
    const [preview, setPreview] = useState(null)
    const [busy, setBusy] = useState('')
    const [problem, setProblem] = useState('')

    const fit = (saved, headings) => {
        if (saved?.id && headings.includes(saved.id)) return { ...saved, punches: (saved.punches || []).filter((heading) => headings.includes(heading)) }
        const guess = guessColumns(headings)
        const shape = guess.in && guess.out ? 'inout' : guess.duration && !guess.in ? 'duration' : 'punches'
        return { shape, format: 'fmt2', id: guess.id, name: guess.name, date: guess.date, punches: [guess.in, guess.out].filter(Boolean), in: guess.in, out: guess.out, duration: guess.duration }
    }
    const choose = async (chosen) => {
        if (!chosen) return
        setProblem('')
        setPreview(null)
        setBusy('Opening the file...')
        try {
            const read = await readClockFile(chosen, { maxRows: MAX_ROWS })
            const saved = location ? (await ask('hrm/attendance/settings/get', { location }))?.settings?.mapping : null
            setFile(read)
            setMapping(fit(saved, read.headings))
        } catch (error) {
            setProblem(error.message || 'The file could not be opened.')
        }
        setBusy('')
    }
    const change = (next) => { setMapping({ ...mapping, ...next }); setPreview(null) }
    const rows = () => file.rows.map((row) => ({
        id: row[mapping.id] ?? '',
        name: mapping.name ? row[mapping.name] ?? '' : '',
        date: mapping.date ? row[mapping.date] ?? '' : '',
        punches: mapping.shape === 'punches' ? mapping.punches.map((heading) => row[heading] ?? '') : [],
        in: mapping.shape === 'inout' ? row[mapping.in] ?? '' : '',
        out: mapping.shape === 'inout' ? row[mapping.out] ?? '' : '',
        duration: mapping.shape === 'duration' ? row[mapping.duration] ?? '' : '',
    }))
    const ready = file && mapping?.id && location && /^\d{4}-\d{2}$/.test(month)
        && (mapping.shape === 'punches' ? mapping.punches.length : mapping.shape === 'inout' ? mapping.in && mapping.out : mapping.duration)
    const send = async (path) => {
        setBusy(path.endsWith('preview') ? 'Checking the file...' : 'Importing...')
        setProblem('')
        const resp = await ask(path, { month, location, rows: rows(), mapping, sourceName: file.name })
        setBusy('')
        if (resp.err) { setProblem(resp.mess || 'The file could not be read.'); return null }
        return resp
    }
    const check = async () => { const resp = await send('hrm/attendance/import/preview'); if (resp) setPreview(resp) }
    const save = async () => {
        const resp = await send('hrm/attendance/import')
        if (!resp) return
        say(`Upload ${resp.upload.no} added for ${countOf(resp.upload.people, 'person', 'people')}.${resp.upload.status === 'waiting' ? ' It counts once someone at the final rank in Approval Rules approves it.' : ''}`)
        onDone(resp.upload.id)
    }
    const column = (key, label, optional) => (
        <Field label={label}>
            <select value={mapping[key] || ''} onChange={(event) => change({ [key]: event.target.value })}>
                <option value=''>{optional ? 'Not in the file' : 'Choose the column'}</option>
                {file.headings.map((heading) => <option key={heading} value={heading}>{heading}</option>)}
            </select>
        </Field>
    )
    const notes = preview?.notes || {}
    const noteLines = [
        notes.withoutId ? `${countOf(notes.withoutId, 'row has', 'rows have')} no ID` : '',
        notes.noDate ? `${countOf(notes.noDate, 'row has', 'rows have')} no date that could be read` : '',
        notes.noTime ? `${countOf(notes.noTime, 'row has', 'rows have')} no time that could be read` : '',
        notes.otherPeriod ? `${countOf(notes.otherPeriod, 'day falls', 'days fall')} outside ${monthLabel(month)} (${showDay(preview.range.from)} to ${showDay(preview.range.to)}) and will be left out` : '',
        notes.already ? `${countOf(notes.already, 'day is', 'days are')} already in and will be left out` : '',
        notes.notYours ? `${countOf(notes.notYours, 'person works', 'people work')} at a location you do not cover and will be left out` : '',
        notes.summaryMonth ? `${countOf(notes.summaryMonth, 'person has', 'people have')} a summary for this month and will be left out` : '',
    ].filter(Boolean)

    return (
        <Dialog
            wide
            title='Import a clock file'
            onClose={() => { if (!busy) onClose() }}
            onSubmit={preview ? save : check}
            footer={<>
                <Button disabled={!!busy} onClick={onClose}>Cancel</Button>
                {preview ? <Button variant='primary' type='submit' disabled={!!busy || !preview.people.length}>{busy || `Import ${countOf(preview.people.length, 'person', 'people')}`}</Button>
                    : <Button variant='primary' type='submit' disabled={!!busy || !ready}>{busy || 'Check the file'}</Button>}
            </>}
        >
            <Problem text={problem} />
            <div className='ux-grid'>
                <Field label='Month'><input type='month' value={month} onChange={(event) => { setMonth(event.target.value); setPreview(null) }} /></Field>
                <LocationSelect locations={locations} value={location} onChange={(value) => { setLocation(value); setPreview(null) }} />
                <Field label='Clock file' hint='Excel or CSV from the clock, up to 5 MB.' wide>
                    <input type='file' accept='.xlsx,.xls,.csv' disabled={!!busy} onChange={(event) => choose(event.target.files?.[0])} />
                </Field>
            </div>
            {file && mapping ? (
                <fieldset className='ux-form' disabled={!!busy}>
                    <legend>Which columns hold what ({countOf(file.rows.length, 'row', 'rows')} in {file.name})</legend>
                    <div className='ux-grid'>
                        <Field label='The file gives'>
                            <select value={mapping.shape} onChange={(event) => change({ shape: event.target.value })}>
                                {SHAPES.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
                            </select>
                        </Field>
                        {column('id', 'Clock ID or staff number')}
                        {column('name', 'Name', true)}
                        {column('date', 'Date', true)}
                        {mapping.shape === 'inout' ? <>{column('in', 'Clock-in')}{column('out', 'Clock-out')}</> : null}
                        {mapping.shape === 'duration' ? <>
                            {column('duration', 'Hours worked')}
                            <Field label='How the hours are written'>
                                <select value={mapping.format} onChange={(event) => change({ format: event.target.value })}>
                                    {FORMATS.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
                                </select>
                            </Field>
                        </> : null}
                    </div>
                    {mapping.shape === 'punches' ? (
                        <div className='hrm-keys'>
                            <span className='ux-note'>Columns with punch times. The earliest and latest each day count.</span>
                            {file.headings.map((heading) => (
                                <Check key={heading} label={heading} checked={mapping.punches.includes(heading)}
                                    onChange={(event) => change({ punches: event.target.checked ? [...mapping.punches, heading] : mapping.punches.filter((item) => item !== heading) })} />
                            ))}
                        </div>
                    ) : null}
                </fieldset>
            ) : null}
            {preview ? (
                <>
                    <Notice tone={preview.people.length ? 'good' : 'warn'} title={`${countOf(preview.people.length, 'person', 'people')} matched, ${countOf(preview.unmatchedCount, 'ID', 'IDs')} not on the employee list`}>
                        {preview.from ? `New days from ${showDay(preview.from)} to ${showDay(preview.to)}. ` : ''}Nothing is saved until you import.{preview.countsNow ? '' : ' After importing it waits for approval.'}
                    </Notice>
                    {noteLines.length ? <ul className='hrm-steps'>{noteLines.map((line) => <li key={line}>{line}</li>)}</ul> : null}
                    {preview.unmatched.length ? <p className='ux-note'>Not matched: {preview.unmatched.slice(0, 30).map((row) => `${row.clockId}${row.name ? ` (${row.name})` : ''}`).join(', ')}{preview.unmatchedCount > 30 ? ' and more' : ''}. Add their biometric ID on their employee record.</p> : null}
                    <TableRoom>
                        <table className='ux-table'>
                            <thead><tr><th>Employee</th><th>New days</th><th>Full</th><th>3/4</th><th>Half</th><th>Single punch</th><th>Month credit</th></tr></thead>
                            <tbody>{preview.people.map((person) => (
                                <tr key={person.employeeId}><td>{person.name} ({person.employeeId})</td><td>{person.newDays}</td><td>{person.fullDays}</td><td>{person.threeQuarterDays}</td><td>{person.halfDays}</td><td>{person.singlePunchDays}</td><td><strong>{two(person.totalCredit)}</strong></td></tr>
                            ))}</tbody>
                        </table>
                    </TableRoom>
                </>
            ) : null}
        </Dialog>
    )
}

// ---------- importing a summary ----------

const SUMMARY_WORDS = { sheet: 'Attendance summary', one: 'person', many: 'people' }

const SummaryImport = ({ ask, say, locations, onDone, onClose }) => {
    const [month, setMonth] = useState(thisMonth())
    const [location, setLocation] = useState(locations.length === 1 ? locations[0].id : '')
    const [columns, setColumns] = useState(null)
    const [rows, setRows] = useState(null)
    const [checked, setChecked] = useState(null)
    const [busy, setBusy] = useState('')
    const [problem, setProblem] = useState('')
    useEffect(() => {
        ask('hrm/attendance/summary/template', {}).then((resp) => {
            if (resp.err) { setProblem(resp.mess || 'The template could not be loaded.'); return }
            setColumns(resp.columns.map((column) => ({ name: column.key, heading: column.heading, note: column.note, type: ['staffId', 'name', 'comment'].includes(column.key) ? undefined : 'number' })))
        })
    }, [ask])
    const choose = async (file) => {
        if (!file) return
        setProblem('')
        setChecked(null)
        try { setRows((await readListFile(file, { columns, maxRows: 2000 }, SUMMARY_WORDS)).rows) } catch (error) { setProblem(error.message || 'The file could not be opened.') }
    }
    const send = async (path) => {
        setBusy(path.endsWith('check') ? 'Checking...' : 'Importing...')
        setProblem('')
        const resp = await ask(path, { month, location, rows, sourceName: 'Summary' })
        setBusy('')
        if (resp.err) { setProblem(resp.mess || 'The file could not be read.'); return null }
        return resp
    }
    const check = async () => { const resp = await send('hrm/attendance/summary/check'); if (resp) setChecked(resp.rows) }
    const save = async () => {
        const resp = await send('hrm/attendance/summary/import')
        if (!resp) return
        say(`${countOf(resp.added, 'person', 'people')} added.${resp.notSaved ? ` ${resp.notSaved} not saved.` : ''}${resp.upload.status === 'waiting' ? ' It counts once approved.' : ''}`)
        onDone(resp.upload.id)
    }
    const good = (checked || []).filter((row) => row.action === 'add').length
    return (
        <Dialog
            wide
            title='Import a summary'
            onClose={() => { if (!busy) onClose() }}
            onSubmit={checked ? save : check}
            footer={<>
                <Button disabled={!!busy} onClick={onClose}>Cancel</Button>
                {checked ? <Button variant='primary' type='submit' disabled={!!busy || !good}>{busy || `Import ${countOf(good, 'person', 'people')}`}</Button>
                    : <Button variant='primary' type='submit' disabled={!!busy || !rows || !location}>{busy || 'Check the file'}</Button>}
            </>}
        >
            <Problem text={problem} />
            <p className='ux-note'>For a location without a clock: one row per person with the month already counted.</p>
            <div className='ux-grid'>
                <Field label='Month'><input type='month' value={month} onChange={(event) => { setMonth(event.target.value); setChecked(null) }} /></Field>
                <LocationSelect locations={locations} value={location} onChange={(value) => { setLocation(value); setChecked(null) }} />
                <Field label='Summary file' wide hint='Fill in the template, then choose it here.'>
                    <input type='file' accept='.xlsx,.csv' disabled={!columns || !!busy} onChange={(event) => choose(event.target.files?.[0])} />
                </Field>
            </div>
            <Button small disabled={!columns} onClick={() => downloadTemplate({ columns, maxRows: 2000 }, SUMMARY_WORDS)}><IoDownloadOutline aria-hidden='true' /> Download the template</Button>
            {checked ? (
                <TableRoom>
                    <table className='ux-table'>
                        <thead><tr><th>Line</th><th>Employee</th><th>Total credit</th><th>Result</th></tr></thead>
                        <tbody>{checked.map((row) => (
                            <tr key={row.line}><td>{row.line}</td><td>{row.name || row.id}</td><td>{two(row.changes?.totalCredit)}</td><td>{row.action === 'add' ? <Tag tone='good'>Ready</Tag> : row.problems.join('. ')}</td></tr>
                        ))}</tbody>
                    </table>
                </TableRoom>
            ) : null}
        </Dialog>
    )
}

// ---------- one upload ----------

const FixDay = ({ ask, day, onDone, onClose }) => {
    const [form, setForm] = useState({ in: (day.firstText || '').slice(0, 5), out: (day.lastText || '').slice(0, 5), outNextDay: /next day/.test(day.lastText || ''), reason: '' })
    const [problem, setProblem] = useState('')
    const [busy, setBusy] = useState(false)
    const save = async () => {
        setBusy(true)
        const resp = await ask('hrm/attendance/days/fix', { id: day.id, ...form })
        setBusy(false)
        if (resp.err) { setProblem(resp.mess || 'The day could not be changed.'); return }
        onDone()
    }
    return (
        <Dialog title={`Fix ${showDay(day.date)}`} onClose={onClose} onSubmit={save}
            footer={<><Button onClick={onClose} disabled={busy}>Cancel</Button><Button variant='primary' type='submit' disabled={busy || form.reason.trim().length < 3 || !form.in}>Save and recount the month</Button></>}>
            <Problem text={problem} />
            <p className='ux-note'>From the clock: {(day.filePunches || day.punches).join(', ') || 'no punches'}. The month is counted again with the settings it was imported under.</p>
            <div className='ux-grid'>
                <Field label='Clock-in'><input type='time' value={form.in} onChange={(event) => setForm({ ...form, in: event.target.value })} /></Field>
                <Field label='Clock-out' hint='Blank for a single punch.'><input type='time' value={form.out} onChange={(event) => setForm({ ...form, out: event.target.value })} /></Field>
            </div>
            <Check label='Clock-out was the next day' checked={form.outNextDay} onChange={(event) => setForm({ ...form, outNextDay: event.target.checked })} />
            <Field label='Why' wide><input maxLength={300} value={form.reason} onChange={(event) => setForm({ ...form, reason: event.target.value })} /></Field>
        </Dialog>
    )
}

const SummaryRow = ({ ask, row, uploadId, onDone, onClose }) => {
    const fields = [['fullDays', 'Full days'], ['threeQuarterDays', 'Three-quarter days'], ['halfDays', 'Half days'], ['singlePunchDays', 'Clock-in issues'], ['graceDays', 'Grace days'], ['sickLeave', 'Sick leave'], ['casualLeave', 'Casual leave'], ['annualLeave', 'Annual leave']]
    const [values, setValues] = useState(Object.fromEntries([...fields.map(([key]) => [key, row ? row[key] : '']), ['comment', row?.comment || ''], ['staffId', '']]))
    const [reason, setReason] = useState('')
    const [problem, setProblem] = useState('')
    const save = async () => {
        const resp = row
            ? await ask('hrm/attendance/rows/edit', { id: row.id, values, reason })
            : await ask('hrm/attendance/rows/add', { uploadId, row: values })
        if (resp.err) { setProblem(resp.mess || 'The row could not be saved.'); return }
        onDone()
    }
    return (
        <Dialog title={row ? `Change ${row.name || row.employeeId}` : 'Add a person'} onClose={onClose} onSubmit={save}
            footer={<><Button onClick={onClose}>Cancel</Button><Button variant='primary' type='submit' disabled={row ? reason.trim().length < 3 : !values.staffId}>Save</Button></>}>
            <Problem text={problem} />
            <div className='ux-grid'>
                {row ? null : <Field label='Staff number'><input value={values.staffId} onChange={(event) => setValues({ ...values, staffId: event.target.value })} /></Field>}
                {fields.map(([key, label]) => <Field key={key} label={label}><input type='number' min='0' max='31' step='0.25' value={values[key]} onChange={(event) => setValues({ ...values, [key]: event.target.value })} /></Field>)}
                <Field label='Manager&apos;s comment' wide><input maxLength={300} value={values.comment} onChange={(event) => setValues({ ...values, comment: event.target.value })} /></Field>
                {row ? <Field label='Why it is changing' wide><input maxLength={300} value={reason} onChange={(event) => setReason(event.target.value)} /></Field> : null}
            </div>
        </Dialog>
    )
}

const Review = ({ ask, say, id, canImport, approver, onChanged, onClose }) => {
    const [data, setData] = useState(null)
    const [load, setLoad] = useState('loading')
    const [person, setPerson] = useState('')
    const [dialog, setDialog] = useState(null)
    const [reason, setReason] = useState('')
    const [problem, setProblem] = useState('')
    const [busy, setBusy] = useState('')
    const fetchIt = async () => {
        const resp = await ask('hrm/attendance/uploads/review', { id })
        if (resp.err) { setProblem(resp.mess || ''); setLoad('failed'); return }
        setData(resp)
        setLoad('ready')
    }
    useEffect(() => { fetchIt() }, [id]) // eslint-disable-line react-hooks/exhaustive-deps
    const act = async (path, body, done) => {
        setBusy(done)
        setProblem('')
        const resp = await ask(path, { id, ...body })
        setBusy('')
        if (resp.err) { setProblem(resp.mess || 'That could not be done.'); return false }
        say(done)
        onChanged()
        fetchIt()
        return true
    }
    const upload = data?.upload
    const open = upload && !upload.archived && !upload.usedByRun
    const chosen = data?.people.find((entry) => entry.employeeId === person)
    return (
        <SlideOver className='hrm-overlay' wide title={upload ? `Upload ${upload.no}: ${monthLabel(upload.month)}` : 'Upload'} subtitle={upload ? `${upload.locationName}, ${upload.kind === 'clock' ? 'clock file' : 'summary'}${upload.sourceName ? `, ${upload.sourceName}` : ''}` : ''} onClose={onClose}
            footer={upload ? <>
                <Button onClick={() => setDialog({ kind: 'export' })}><IoDownloadOutline aria-hidden='true' /> Export</Button>
                {open && upload.status === 'waiting' && upload.kind === 'clock' && canImport ? <Button disabled={!!busy} onClick={() => act('hrm/attendance/uploads/rescore', {}, 'Counted again with the settings in force now.')}><IoRefreshOutline aria-hidden='true' /> Recount with today&apos;s settings</Button> : null}
                {open && canImport ? <Button disabled={!!busy} onClick={() => setDialog({ kind: 'archive' })}>Archive this upload</Button> : null}
                {open && upload.status === 'waiting' && approver ? <Button variant='primary' disabled={!!busy} onClick={() => act('hrm/attendance/uploads/approve', {}, 'Approved. It now counts for payroll.')}>Approve</Button> : null}
            </> : null}>
            {load === 'loading' ? <Loading label='Opening the upload' rows={6} />
                : load === 'failed' ? <LoadFailed onRetry={() => { setLoad('loading'); fetchIt() }}>{problem || 'The upload could not be opened.'}</LoadFailed>
                    : (
                        <>
                            <Problem text={problem} />
                            <p>{statusTag(upload)} Imported by {upload.by} on {showDay(upload.at)}.{upload.approvedBy && upload.status === 'approved' ? ` Approved by ${upload.approvedBy}.` : ''}{upload.archived ? ` Archived by ${upload.archivedBy}: ${upload.archiveReason}` : ''}{upload.usedByRun ? ' Payroll has used it, so it cannot change.' : ''}</p>
                            {upload.kind === 'summary' && open && canImport ? <Button small onClick={() => setDialog({ kind: 'row' })}><IoAdd aria-hidden='true' /> Add a person</Button> : null}
                            <TableRoom>
                                <table className='ux-table'>
                                    <thead><tr><th>Employee</th><th>Full</th><th>3/4</th><th>Half</th><th>Single punch</th><th>Grace</th><th>Late</th><th>Early</th><th>Leave</th><th>Penalty amount</th><th>Credit</th><th aria-label='Actions' /></tr></thead>
                                    <tbody>{data.people.map((entry) => {
                                        const month = entry.month || {}
                                        return (
                                            <tr key={entry.employeeId} className={person === entry.employeeId ? 'is-picked' : ''}>
                                                <td>{entry.name} ({entry.employeeId}){month.pending ? <> <Tag tone='warn'>Waiting</Tag></> : null}</td>
                                                <td>{month.fullDays ?? 0}</td><td>{month.threeQuarterDays ?? 0}</td><td>{month.halfDays ?? 0}</td><td>{month.singlePunchDays ?? 0}</td><td>{month.graceDays ?? 0}</td>
                                                <td>{month.lateDays ?? 0}</td><td>{month.earlyDays ?? 0}</td><td>{(month.sickLeave || 0) + (month.casualLeave || 0) + (month.annualLeave || 0)}</td><td>{two(month.penaltyAmount)}</td>
                                                <td><strong>{two(month.totalCredit)}</strong></td>
                                                <td>
                                                    {upload.kind === 'clock' ? <Button small onClick={() => setPerson(person === entry.employeeId ? '' : entry.employeeId)}>{person === entry.employeeId ? 'Hide days' : 'Show days'}</Button>
                                                        : open && canImport && entry.month ? <Button small onClick={() => setDialog({ kind: 'row', row: { ...entry.month, name: entry.name } })}>Change</Button> : null}
                                                </td>
                                            </tr>
                                        )
                                    })}</tbody>
                                </table>
                            </TableRoom>
                            {chosen ? (
                                <Card title={`${chosen.name}: the days in this upload`} description='The month counts every day this person has, from any upload.'>
                                    <TableRoom>
                                        <table className='ux-table'>
                                            <thead><tr><th>Date</th><th>Punches</th><th>Counted out</th><th>Hours</th><th>Credit</th><th>Notes</th><th aria-label='Fix' /></tr></thead>
                                            <tbody>{chosen.days.map((day) => (
                                                <tr key={day.id}>
                                                    <td>{showDay(day.date)}, {String(day.weekday || '').slice(0, 3)}</td><td>{day.punches.join(', ')}</td><td>{day.offsiteText ? `${day.offsiteText} (offsite)` : day.outText}</td>
                                                    <td>{two(day.hours)}</td><td><strong>{two(day.credit)}</strong></td><td>{dayNotes(day)}</td>
                                                    <td>{open && canImport && !day.archived ? <Button small onClick={() => setDialog({ kind: 'fix', day })}>Fix</Button> : null}</td>
                                                </tr>
                                            ))}</tbody>
                                        </table>
                                    </TableRoom>
                                </Card>
                            ) : null}
                        </>
                    )}
            {dialog?.kind === 'fix' ? <FixDay ask={ask} day={dialog.day} onClose={() => setDialog(null)} onDone={() => { setDialog(null); say('Day changed and the month counted again.'); onChanged(); fetchIt() }} /> : null}
            {dialog?.kind === 'row' ? <SummaryRow ask={ask} row={dialog.row || null} uploadId={id} onClose={() => setDialog(null)} onDone={() => { setDialog(null); say('Saved.'); onChanged(); fetchIt() }} /> : null}
            {dialog?.kind === 'archive' ? (
                <Dialog title='Archive this upload' onClose={() => setDialog(null)} onSubmit={async () => { if (await act('hrm/attendance/uploads/archive', { reason }, 'Archived. Its days no longer count.')) setDialog(null) }}
                    footer={<><Button onClick={() => setDialog(null)}>Cancel</Button><Button variant='primary' type='submit' disabled={reason.trim().length < 3 || !!busy}>Archive</Button></>}>
                    <p>The upload and its days are kept, marked archived, and stop counting. Each person&apos;s month is counted again without them.</p>
                    <Field label='Why' wide><input maxLength={300} value={reason} onChange={(event) => setReason(event.target.value)} /></Field>
                </Dialog>
            ) : null}
            {dialog?.kind === 'export' ? (
                <SheetExport title='Export this upload' file={`upload ${upload.no}`} onClose={() => setDialog(null)} choices={[
                    { key: 'summary', label: 'Summary', note: 'One row per person with the month\'s totals.', sheet: 'Summary', make: () => fromServer(ask('hrm/attendance/uploads/export', { id, what: 'summary' })) },
                    ...(upload.kind === 'clock' ? [{ key: 'ledger', label: 'Ledger', note: 'One row per person and day.', sheet: 'Ledger', make: () => fromServer(ask('hrm/attendance/uploads/export', { id, what: 'ledger' })) }] : []),
                ]} />
            ) : null}
        </SlideOver>
    )
}

const Uploads = ({ ask, say, me, locations }) => {
    const [month, setMonth] = useKept('att.month', '')
    const [data, setData] = useState(null)
    const [load, setLoad] = useState('loading')
    const [archived, setArchived] = useState(false)
    const [dialog, setDialog] = useState('')
    const [openId, setOpenId] = useKept('att.open', '')
    const fetchIt = async () => {
        const resp = await ask('hrm/attendance/uploads/list', { month, archived })
        if (resp.err) { setLoad('failed'); return }
        setData(resp)
        setLoad('ready')
    }
    useEffect(() => { fetchIt() }, [month, archived]) // eslint-disable-line react-hooks/exhaustive-deps
    const mine = me.locations ? locations.filter((entry) => me.locations.includes(entry.id)) : locations
    const done = (id) => { setDialog(''); fetchIt(); setOpenId(id) }
    return (
        <Card title='Uploads' description='Each clock file or summary imported, with what it counted.'
            actions={data?.canImport ? <>
                <Button variant='primary' onClick={() => setDialog('clock')}><IoCloudUploadOutline aria-hidden='true' /> Import a clock file</Button>
                <Button onClick={() => setDialog('summary')}>Import a summary</Button>
            </> : null}>
            <div className='ux-grid hrm-filters'>
                <Field label='Month'><input type='month' value={month} onChange={(event) => setMonth(event.target.value)} /></Field>
                <Check label='Show archived uploads' checked={archived} onChange={(event) => setArchived(event.target.checked)} />
            </div>
            {load === 'loading' ? <Loading label='Loading uploads' rows={5} />
                : load === 'failed' ? <LoadFailed onRetry={() => { setLoad('loading'); fetchIt() }}>The uploads could not be loaded.</LoadFailed>
                    : !data.uploads.length ? <Empty title='No attendance yet'>{data.canImport ? 'Import a clock file to start.' : 'Nothing has been imported for the locations you cover.'}</Empty>
                        : (
                            <Paged rows={data.uploads} label='uploads' keepAs='att uploads' resetKey={`${month}|${archived}`}>{(page) => (
                                <TableRoom>
                                    <table className='ux-table'>
                                        <thead><tr><th>No.</th><th>Month</th><th>Location</th><th>From</th><th>People</th><th>Days</th><th>Imported</th><th>Status</th><th aria-label='Open' /></tr></thead>
                                        <tbody>{page.map((upload) => (
                                            <tr key={upload.id}>
                                                <td>{upload.no}</td><td>{monthLabel(upload.month)}</td><td>{upload.locationName}</td><td>{upload.kind === 'clock' ? 'Clock file' : 'Summary'}</td>
                                                <td>{upload.people}</td><td>{upload.kind === 'clock' ? upload.days : '-'}</td><td>{showDay(upload.at)}, {upload.by}</td><td>{statusTag(upload)}</td>
                                                <td><Button small onClick={() => setOpenId(upload.id)}>Open</Button></td>
                                            </tr>
                                        ))}</tbody>
                                    </table>
                                </TableRoom>
                            )}</Paged>
                        )}
            {dialog === 'clock' ? <ClockImport ask={ask} say={say} locations={mine} onClose={() => setDialog('')} onDone={done} /> : null}
            {dialog === 'summary' ? <SummaryImport ask={ask} say={say} locations={mine} onClose={() => setDialog('')} onDone={done} /> : null}
            {openId ? <Review key={openId} ask={ask} say={say} id={openId} canImport={!!data?.canImport} approver={!!data?.approver} onChanged={fetchIt} onClose={() => setOpenId('')} /> : null}
        </Card>
    )
}

// ---------- months: what payroll reads ----------

const Ledger = ({ ask, employeeId, month, company, logoUrl, onClose }) => {
    const [data, setData] = useState(null)
    const [problem, setProblem] = useState('')
    const [exporting, setExporting] = useState(false)
    useEffect(() => {
        ask('hrm/attendance/ledger', { employeeId, month }).then((resp) => { if (resp.err) setProblem(resp.mess || 'The ledger could not be loaded.'); else setData(resp) })
    }, [ask, employeeId, month])
    const sheet = () => ({
        columns: ['Date', 'Day', 'First', 'Last', 'Offsite out', 'Hours', 'Credit', 'Notes'].map((heading, index) => ({ name: `c${index}`, heading, type: index === 5 || index === 6 ? 'number' : undefined })),
        rows: data.days.map((day) => ({ c0: day.date, c1: day.weekday, c2: day.firstText, c3: day.lastText, c4: day.offsiteText, c5: day.hours, c6: day.credit, c7: dayNotes(day) })),
    })
    return (
        <SlideOver className='hrm-overlay' wide title={data ? `${data.name} (${data.employeeId})` : 'Ledger'} subtitle={monthLabel(month)} onClose={onClose}
            footer={data ? <>
                <Button onClick={() => setExporting(true)}><IoDownloadOutline aria-hidden='true' /> Excel</Button>
                <Button onClick={() => saveLedgerPdf({ ledger: data, company, logoUrl })}>PDF</Button>
            </> : null}>
            {problem ? <Problem text={problem} /> : !data ? <Loading label='Loading the days' rows={6} /> : (
                <>
                    {data.totals ? <p>Total credit <strong>{two(data.totals.totalCredit)}</strong>: {data.totals.fullDays} full, {data.totals.threeQuarterDays} three-quarter and {data.totals.halfDays} half days.{data.totals.pending ? ' Part of it is waiting for approval.' : ''}</p> : <p>No month counted yet.</p>}
                    {/* A month imported as a summary has totals but no days. */}
                    {!data.days.length ? <Empty title='No days recorded'>This month came in as a summary, or nothing was imported for it yet.</Empty> : (
                        <TableRoom>
                            <table className='ux-table'>
                                <thead><tr><th>Date</th><th>First</th><th>Last</th><th>Offsite out</th><th>Hours</th><th>Credit</th><th>Notes</th></tr></thead>
                                <tbody>{data.days.map((day) => (
                                    <tr key={day.id}><td>{showDay(day.date)}, {String(day.weekday).slice(0, 3)}</td><td>{day.firstText}</td><td>{day.lastText}</td><td>{day.offsiteText}</td><td>{two(day.hours)}</td><td><strong>{two(day.credit)}</strong></td><td>{dayNotes(day)}</td></tr>
                                ))}</tbody>
                            </table>
                        </TableRoom>
                    )}
                </>
            )}
            {exporting ? <SheetExport title='Export the ledger' file={`${data.name} ${month}`} onClose={() => setExporting(false)} choices={[
                { key: 'month', label: 'This month', note: 'Each day of this month.', sheet: 'Ledger', make: async () => sheet() },
                { key: 'all', label: 'Every month', note: 'One row per month this person has attendance for.', sheet: 'Months', make: () => fromServer(ask('hrm/attendance/employee/export', { employeeId })) },
            ]} /> : null}
        </SlideOver>
    )
}

/** The signed-in person's own days for a month (My HR). The server reads who they are from the login. */
export const MyAttendance = ({ ask, company, logoUrl }) => {
    const [month, setMonth] = useKept('my.att.month', thisMonth())
    const [data, setData] = useState(null)
    const [problem, setProblem] = useState('')
    useEffect(() => {
        setData(null)
        setProblem('')
        ask('hrm/attendance/mine', { month }).then((resp) => { if (resp.err || !resp.days) setProblem(resp.mess || 'Your attendance could not be loaded.'); else setData(resp) })
    }, [ask, month])
    return (
        <Card title='My attendance' description='Each day the clock or HR recorded for you, and the credit it counts for in pay.'
            actions={data?.days?.length ? <Button small onClick={() => saveLedgerPdf({ ledger: data, company, logoUrl })}><IoDownloadOutline aria-hidden='true' /> PDF</Button> : null}>
            <div className='ux-grid hrm-filters'><Field label='Month'><input type='month' value={month} max={thisMonth()} onChange={(event) => setMonth(event.target.value || thisMonth())} /></Field></div>
            {problem ? <Problem text={problem} /> : !data ? <Loading label='Loading your days' rows={5} /> : (
                <>
                    {data.totals ? <p>Total credit <strong>{two(data.totals.totalCredit)}</strong>: {data.totals.fullDays} full, {data.totals.threeQuarterDays} three-quarter and {data.totals.halfDays} half days.{data.totals.pending ? ' Part of it is waiting for approval.' : ''}</p> : null}
                    {!data.days.length ? <Empty title={`Nothing recorded for ${monthLabel(month)}`}>Days show here once HR uploads the month's clock file or summary.</Empty> : (
                        <TableRoom>
                            <table className='ux-table'>
                                <thead><tr><th>Date</th><th>First</th><th>Last</th><th>Offsite out</th><th>Hours</th><th>Credit</th><th>Notes</th></tr></thead>
                                <tbody>{data.days.map((day) => (
                                    <tr key={day.id}><td>{showDay(day.date)}, {String(day.weekday).slice(0, 3)}</td><td>{day.firstText}</td><td>{day.lastText}</td><td>{day.offsiteText}</td><td>{two(day.hours)}</td><td><strong>{two(day.credit)}</strong></td><td>{dayNotes(day)}</td></tr>
                                ))}</tbody>
                            </table>
                        </TableRoom>
                    )}
                </>
            )}
        </Card>
    )
}

const Months = ({ ask, me, locations, company, logoUrl }) => {
    const [month, setMonth] = useKept('att.months.month', thisMonth())
    const [location, setLocation] = useKept('att.months.location', '')
    const [rows, setRows] = useState(null)
    const [problem, setProblem] = useState('')
    const [open, setOpen] = useState('')
    const [exporting, setExporting] = useState(false)
    useEffect(() => {
        if (!/^\d{4}-\d{2}$/.test(month)) return
        setRows(null)
        ask('hrm/attendance/months/list', { month, location }).then((resp) => { if (resp.err) setProblem(resp.mess || 'The months could not be loaded.'); else { setProblem(''); setRows(resp.rows) } })
    }, [ask, month, location])
    const mine = me.locations ? locations.filter((entry) => me.locations.includes(entry.id)) : locations
    const sheet = () => ({
        columns: ['Staff number', 'Name', 'Full days', 'Three-quarter days', 'Half days', 'Clock-in issues', 'Grace days', 'Late days', 'Early days', 'Sick leave', 'Casual leave', 'Annual leave', 'Penalty amount', 'Total credit', 'Waiting']
            .map((heading, index) => ({ name: `c${index}`, heading, type: index > 1 && index < 14 ? 'number' : undefined })),
        rows: rows.map((row) => ({ c0: row.employeeId, c1: row.name, c2: row.fullDays, c3: row.threeQuarterDays, c4: row.halfDays, c5: row.singlePunchDays, c6: row.graceDays, c7: row.lateDays, c8: row.earlyDays, c9: row.sickLeave, c10: row.casualLeave, c11: row.annualLeave, c12: row.penaltyAmount, c13: row.totalCredit, c14: row.pending ? 'Yes' : '' })),
    })
    return (
        <Card title='Months' description='Each person&apos;s month, as payroll will read it. Open a person for their days.'
            actions={rows?.length ? <Button onClick={() => setExporting(true)}><IoDownloadOutline aria-hidden='true' /> Export</Button> : null}>
            <div className='ux-grid hrm-filters'>
                <Field label='Month'><input type='month' value={month} onChange={(event) => setMonth(event.target.value)} /></Field>
                <LocationSelect locations={mine} value={location} onChange={setLocation} blank={me.locations ? 'All my locations' : 'All locations'} />
            </div>
            <Problem text={problem} />
            {!rows ? (problem ? null : <Loading label='Loading the month' rows={5} />) : !rows.length ? <Empty title='Nothing for this month'>Import a clock file or a summary on Uploads.</Empty> : (
                <Paged rows={rows} label='people' keepAs='att months' resetKey={`${month}|${location}`}>{(page) => (
                    <TableRoom>
                        <table className='ux-table'>
                            <thead><tr><th>Employee</th><th>From</th><th>Full</th><th>3/4</th><th>Half</th><th>Single punch</th><th>Late</th><th>Early</th><th>Leave</th><th>Penalty amount</th><th>Credit</th><th aria-label='Open' /></tr></thead>
                            <tbody>{page.map((row) => (
                                <tr key={row.id}>
                                    <td>{row.name} ({row.employeeId}){row.pending ? <> <Tag tone='warn'>Waiting</Tag></> : null}</td><td>{row.source === 'clock' ? 'Clock' : 'Summary'}</td>
                                    <td>{row.fullDays}</td><td>{row.threeQuarterDays}</td><td>{row.halfDays}</td><td>{row.singlePunchDays}</td><td>{row.lateDays}</td><td>{row.earlyDays}</td>
                                    <td>{row.sickLeave + row.casualLeave + row.annualLeave}</td><td>{two(row.penaltyAmount)}</td><td><strong>{two(row.totalCredit)}</strong></td>
                                    <td><Button small onClick={() => setOpen(row.employeeId)}>Days</Button></td>
                                </tr>
                            ))}</tbody>
                        </table>
                    </TableRoom>
                )}</Paged>
            )}
            {open ? <Ledger key={`${open}|${month}`} ask={ask} employeeId={open} month={month} company={company} logoUrl={logoUrl} onClose={() => setOpen('')} /> : null}
            {exporting ? <SheetExport title='Export the month' file={month} onClose={() => setExporting(false)} choices={[{ key: 'month', label: 'This month', note: `Everyone shown for ${monthLabel(month)}.`, sheet: 'Attendance', make: async () => sheet() }]} /> : null}
        </Card>
    )
}

// ---------- offsite adjustments ----------

export const Offsite = ({ ask, say, me }) => {
    const [month, setMonth] = useKept('att.offsite.month', thisMonth())
    const [rows, setRows] = useState(null)
    const [people, setPeople] = useState([])
    const [form, setForm] = useState(null)
    const [removing, setRemoving] = useState(null)
    const [problem, setProblem] = useState('')
    const can = holds(me, 'offsite_adjustment')
    const fetchIt = async () => {
        const resp = await ask('hrm/attendance/offsite/list', { month })
        if (resp.err) { setProblem(resp.mess || 'The adjustments could not be loaded.'); return }
        setRows(resp.rows)
    }
    useEffect(() => { fetchIt() }, [month]) // eslint-disable-line react-hooks/exhaustive-deps
    useEffect(() => { if (can) ask('hrm/employees/picker', {}).then((resp) => setPeople(resp.rows || [])) }, [ask, can])
    const save = async () => {
        const resp = await ask('hrm/attendance/offsite/add', form)
        if (resp.err) { setProblem(resp.mess || 'It could not be saved.'); return }
        setForm(null)
        setProblem('')
        say('Offsite clock-out recorded. The day is counted again.')
        fetchIt()
    }
    const remove = async () => {
        const resp = await ask('hrm/attendance/offsite/remove', { id: removing.id, reason: removing.reason })
        if (resp.err) { setProblem(resp.mess || 'It could not be removed.'); return }
        setRemoving(null)
        say('Removed. The day is counted again from the clock.')
        fetchIt()
    }
    return (
        <Card title='Offsite adjustments' description='A later clock-out for someone working away from the clock. It replaces their last punch that day.'
            actions={can ? <Button variant='primary' onClick={() => setForm({ employeeId: '', date: todayInLagos(), out: '', nextDay: false, place: '', note: '' })}><IoAdd aria-hidden='true' /> Record one</Button> : null}>
            <Field label='Month'><input type='month' value={month} onChange={(event) => setMonth(event.target.value)} /></Field>
            <Problem text={form || removing ? '' : problem} />
            {!rows ? <Loading label='Loading' rows={3} /> : !rows.length ? <Empty title='None this month' /> : (
                <TableRoom>
                    <table className='ux-table'>
                        <thead><tr><th>Employee</th><th>Date</th><th>Clock-out</th><th>Where</th><th>Note</th><th>Recorded</th><th aria-label='Remove' /></tr></thead>
                        <tbody>{rows.map((row) => (
                            <tr key={row.id}><td>{row.name} ({row.employeeId})</td><td>{showDay(row.date)}</td><td>{row.out}{row.nextDay ? ' (next day)' : ''}</td><td>{row.place}</td><td>{row.note}</td><td>{row.by}</td>
                                <td>{can ? <Button small onClick={() => setRemoving({ ...row, reason: '' })}>Remove</Button> : null}</td></tr>
                        ))}</tbody>
                    </table>
                </TableRoom>
            )}
            {form ? (
                <Dialog title='Record an offsite clock-out' onClose={() => setForm(null)} onSubmit={save}
                    footer={<><Button onClick={() => setForm(null)}>Cancel</Button><Button variant='primary' type='submit' disabled={!form.employeeId || !form.out || !form.place.trim()}>Save</Button></>}>
                    <Problem text={problem} />
                    <div className='ux-grid'>
                        <Field label='Employee'>
                            <select value={form.employeeId} onChange={(event) => setForm({ ...form, employeeId: event.target.value })}>
                                <option value=''>Choose</option>
                                {people.map((person) => <option key={person.i_d} value={person.i_d}>{person.name} ({person.i_d})</option>)}
                            </select>
                        </Field>
                        <Field label='Date'><input type='date' max={todayInLagos()} value={form.date} onChange={(event) => setForm({ ...form, date: event.target.value })} /></Field>
                        <Field label='Finished at'><input type='time' value={form.out} onChange={(event) => setForm({ ...form, out: event.target.value })} /></Field>
                        <Field label='Where'><input maxLength={120} value={form.place} onChange={(event) => setForm({ ...form, place: event.target.value })} /></Field>
                        <Field label='Note' wide><input maxLength={300} value={form.note} onChange={(event) => setForm({ ...form, note: event.target.value })} /></Field>
                    </div>
                    <Check label='They finished after midnight' checked={form.nextDay} onChange={(event) => setForm({ ...form, nextDay: event.target.checked })} />
                </Dialog>
            ) : null}
            {removing ? (
                <Dialog title='Remove this adjustment' onClose={() => setRemoving(null)} onSubmit={remove}
                    footer={<><Button onClick={() => setRemoving(null)}>Cancel</Button><Button variant='primary' type='submit' disabled={removing.reason.trim().length < 3}>Remove</Button></>}>
                    <Problem text={problem} />
                    <p>It is kept as removed, and the day is counted from the clock again.</p>
                    <Field label='Why' wide><input maxLength={300} value={removing.reason} onChange={(event) => setRemoving({ ...removing, reason: event.target.value })} /></Field>
                </Dialog>
            ) : null}
        </Card>
    )
}

// ---------- settings, penalty rules and holidays ----------

const number = (value) => (value === '' || value === null || value === undefined ? '' : value)

const SettingsForm = ({ ask, say, locations, me }) => {
    const [location, setLocation] = useKept('att.settings.location', '')
    const [data, setData] = useState(null)
    const [form, setForm] = useState(null)
    const [problem, setProblem] = useState('')
    const [busy, setBusy] = useState(false)
    const fetchIt = async () => {
        const resp = await ask('hrm/attendance/settings/get', { location })
        if (resp.err) { setProblem(resp.mess || 'The settings could not be loaded.'); return }
        setData(resp)
        setForm({ ...resp.settings, punchesText: (resp.settings.mapping.punches || []).join(', ') })
    }
    useEffect(() => { setData(null); fetchIt() }, [location]) // eslint-disable-line react-hooks/exhaustive-deps
    const set = (path, value) => setForm((now) => {
        const [first, second] = path.split('.')
        return second ? { ...now, [first]: { ...now[first], [second]: value } } : { ...now, [first]: value }
    })
    const setShift = (shift, end, value) => setForm((now) => ({ ...now, shifts: { ...now.shifts, [shift]: { ...now.shifts[shift], [end]: value } } }))
    const save = async (body, done) => {
        setBusy(true)
        setProblem('')
        const resp = await ask('hrm/attendance/settings/save', { location, ...body })
        setBusy(false)
        if (resp.err) { setProblem(resp.mess || 'The settings could not be saved.'); return }
        say(done)
        fetchIt()
    }
    const submit = () => {
        const { punchesText, ...rest } = form
        save({ settings: { ...rest, mapping: { ...rest.mapping, punches: punchesText.split(',').map((text) => text.trim()).filter(Boolean) } } }, 'Attendance settings saved. Uploads already approved keep the settings they were counted with.')
    }
    const can = !!data?.canChange
    const numberField = (path, label, extra = {}) => {
        const [first, second] = path.split('.')
        const value = second ? form[first]?.[second] : form[first]
        return <Field label={label} hint={extra.hint}><input type='number' min={extra.min ?? 0} max={extra.max} step={extra.step ?? 1} value={number(value)} onChange={(event) => set(path, event.target.value)} /></Field>
    }
    return (
        <Card title='Attendance settings' description='How each day is counted. A location without its own settings uses the default.'
            footer={can && form ? <>
                {location && data.own ? <Button disabled={busy} onClick={() => save({ useDefault: true }, 'This location now uses the default settings.')}>Use the default settings</Button> : null}
                <Button disabled={busy} onClick={() => setForm({ ...data.basic, mapping: form.mapping, punchesText: form.punchesText })}>Start from basic Attendance&apos;s rules</Button>
                <Button variant='primary' disabled={busy} onClick={submit}>Save the settings</Button>
            </> : null}>
            <LocationSelect locations={locations} value={location} onChange={setLocation} blank='Default, for every location' label='Settings for' />
            <Problem text={problem} />
            {!form ? <Loading label='Loading the settings' rows={6} /> : (
                <fieldset className='ux-form' disabled={!can || busy}>
                    {location && !data.own ? <Notice>This location uses the default settings. Saving here gives it its own.</Notice> : null}
                    <h3 className='hrm-subhead'>The month and the day</h3>
                    <div className='ux-grid'>
                        {numberField('periodStartDay', 'A month starts on day', { min: 1, max: 28, hint: '1 for the calendar month, or 20 for the 20th to the 19th.' })}
                        {numberField('fullHours', 'Hours for a full day', { step: 0.25 })}
                        {numberField('threeQuarterHours', 'Hours for a three-quarter day', { step: 0.25, hint: '0 leaves it out.' })}
                        {numberField('halfHours', 'Hours for a half day', { step: 0.25, hint: '0 leaves it out.' })}
                    </div>
                    <h3 className='hrm-subhead'>Grace</h3>
                    <p className='ux-note'>A day short of a tier by no more than its grace minutes counts as that tier, up to the days allowed each month. After that, the penalty chosen below applies.</p>
                    <div className='ux-grid'>
                        {TIERS.map(([key, label]) => <span key={key} className='hrm-pair'>{numberField(`graceMinutes.${key}`, `${label}: grace minutes`, { max: 180 })}{numberField(`graceLimit.${key}`, `${label}: days a month`, { max: 31 })}</span>)}
                        {numberField('belowHalfLimit', 'Below half: days a month spared the penalty', { max: 31 })}
                    </div>
                    <h3 className='hrm-subhead'>Single punch</h3>
                    <div className='ux-grid'>
                        {numberField('singlePunchMinutes', 'Under this many minutes is one punch', { max: 240 })}
                        {numberField('singlePunchLimit', 'Single punches allowed a month', { max: 31 })}
                        <Field label='An allowed single punch counts as'>
                            <select value={form.singlePunchCredit} onChange={(event) => set('singlePunchCredit', Number(event.target.value))}>
                                {[[1, 'A full day'], [0.75, 'A three-quarter day'], [0.5, 'A half day'], [0, 'Nothing']].map(([value, label]) => <option key={value} value={value}>{label}</option>)}
                            </select>
                        </Field>
                    </div>
                    <h3 className='hrm-subhead'>Off days and shifts</h3>
                    <div className='hrm-keys'>
                        {WEEKDAYS.map((day, index) => <Check key={day} label={day} checked={form.offDays.includes(index)} onChange={(event) => set('offDays', event.target.checked ? [...form.offDays, index] : form.offDays.filter((item) => item !== index))} />)}
                    </div>
                    <div className='ux-grid'>
                        {SHIFTS.map(([key, label]) => (
                            <span key={key} className='hrm-pair'>
                                <Field label={`${label}: latest clock-in`}><input type='time' value={form.shifts[key]?.in || ''} onChange={(event) => setShift(key, 'in', event.target.value)} /></Field>
                                <Field label={`${label}: earliest clock-out`}><input type='time' value={form.shifts[key]?.out || ''} onChange={(event) => setShift(key, 'out', event.target.value)} /></Field>
                            </span>
                        ))}
                        <Field label='Night shift cut-off' hint='Night shift punches before this join the day before.'><input type='time' value={form.nightCutoff} onChange={(event) => set('nightCutoff', event.target.value)} /></Field>
                        {numberField('lateLimit', 'Late days allowed a month', { max: 31 })}
                        {numberField('earlyLimit', 'Early days allowed a month', { max: 31 })}
                    </div>
                    <h3 className='hrm-subhead'>Penalties</h3>
                    <div className='ux-grid'>
                        {CASES.map(([key, label]) => (
                            <Field key={key} label={label}>
                                <select value={form.penalties[key] || ''} onChange={(event) => set(`penalties.${key}`, event.target.value)}>
                                    <option value=''>No penalty</option>
                                    {data.rules.map((rule) => <option key={rule.id} value={rule.id}>{rule.name}</option>)}
                                </select>
                            </Field>
                        ))}
                    </div>
                    <h3 className='hrm-subhead'>The clock&apos;s file</h3>
                    <p className='ux-note'>Column headings as the clock writes them. They are filled in on each import and can be changed there.</p>
                    <div className='ux-grid'>
                        <Field label='The file gives'><select value={form.mapping.shape} onChange={(event) => set('mapping.shape', event.target.value)}>{SHAPES.map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></Field>
                        {[['id', 'ID column'], ['name', 'Name column'], ['date', 'Date column'], ['in', 'Clock-in column'], ['out', 'Clock-out column'], ['duration', 'Hours column']].map(([key, label]) => (
                            <Field key={key} label={label}><input maxLength={80} value={form.mapping[key] || ''} onChange={(event) => set(`mapping.${key}`, event.target.value)} /></Field>
                        ))}
                        <Field label='Punch columns' hint='Separate them with commas.'><input maxLength={600} value={form.punchesText} onChange={(event) => set('punchesText', event.target.value)} /></Field>
                        <Field label='Hours are written as'><select value={form.mapping.format} onChange={(event) => set('mapping.format', event.target.value)}>{FORMATS.map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></Field>
                    </div>
                </fieldset>
            )}
            {data && !can ? <p className='ux-note'>You can read these settings. Changing them needs the attendance rules permission{location ? ' for this location' : ' for every location'}.</p> : null}
        </Card>
    )
}

const Rules = ({ ask, say, me, locations }) => {
    const [rows, setRows] = useState(null)
    const [archived, setArchived] = useState(false)
    const [form, setForm] = useState(null)
    const [problem, setProblem] = useState('')
    const can = holds(me, 'attendance_settings_management')
    const fetchIt = async () => {
        const resp = await ask('hrm/attendance/rules/list', { archived })
        if (resp.err) { setProblem(resp.mess || 'The rules could not be loaded.'); return }
        setRows(resp.rules)
    }
    useEffect(() => { fetchIt() }, [archived]) // eslint-disable-line react-hooks/exhaustive-deps
    const act = async (path, body, done) => {
        const resp = await ask(path, body)
        if (resp.err) { setProblem(resp.mess || 'That could not be done.'); return false }
        setProblem('')
        say(done)
        fetchIt()
        return true
    }
    const where = (id) => (id ? locations.find((entry) => entry.id === id)?.name || 'One location' : 'Every location')
    const figure = (rule) => (rule.action === 'hours' ? `${rule.hours} hours` : rule.action === 'amount' ? `NGN ${Number(rule.amount).toLocaleString('en-NG')}` : '')
    return (
        <Card title='Penalty rules' description='Named actions the settings choose for each case.'
            actions={can ? <Button onClick={() => setForm({ name: '', action: 'absent', hours: '', amount: '', location: '' })}><IoAdd aria-hidden='true' /> Add a rule</Button> : null}>
            <Check label='Show archived rules' checked={archived} onChange={(event) => setArchived(event.target.checked)} />
            <Problem text={form ? '' : problem} />
            {!rows ? <Loading label='Loading' rows={3} /> : !rows.length ? <Empty title='No penalty rules yet'>Without one, a case past its allowance is only counted by its hours.</Empty> : (
                <TableRoom>
                    <table className='ux-table'>
                        <thead><tr><th>Name</th><th>Does</th><th>For</th><th>Status</th><th aria-label='Actions' /></tr></thead>
                        <tbody>{rows.map((rule) => (
                            <tr key={rule.id}>
                                <td>{rule.name}</td><td>{ACTIONS.find(([key]) => key === rule.action)?.[1]} {figure(rule)}</td><td>{where(rule.location)}</td><td>{rule.archived ? <Tag>Archived</Tag> : <Tag tone='good'>In use</Tag>}</td>
                                <td>{can ? <>
                                    {!rule.archived ? <Button small onClick={() => setForm({ ...rule })}>Change</Button> : null}
                                    <Button small onClick={() => act('hrm/attendance/rules/archive', { id: rule.id, archived: !rule.archived }, rule.archived ? 'Restored.' : 'Archived.')}>{rule.archived ? 'Restore' : 'Archive'}</Button>
                                    <Button small onClick={() => act('hrm/attendance/rules/delete', { id: rule.id }, 'Deleted.')}>Delete</Button>
                                </> : null}</td>
                            </tr>
                        ))}</tbody>
                    </table>
                </TableRoom>
            )}
            {form ? (
                <Dialog title={form.id ? 'Change the rule' : 'Add a penalty rule'} onClose={() => setForm(null)} onSubmit={async () => { if (await act('hrm/attendance/rules/save', form, 'Rule saved.')) setForm(null) }}
                    footer={<><Button onClick={() => setForm(null)}>Cancel</Button><Button variant='primary' type='submit' disabled={!form.name.trim()}>Save</Button></>}>
                    <Problem text={problem} />
                    <div className='ux-grid'>
                        <Field label='Name'><input maxLength={80} value={form.name} onChange={(event) => setForm({ ...form, name: event.target.value })} /></Field>
                        <Field label='What it does'><select value={form.action} onChange={(event) => setForm({ ...form, action: event.target.value })}>{ACTIONS.map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></Field>
                        {form.action === 'hours' ? <Field label='Hours to take off'><input type='number' min='0.25' max='24' step='0.25' value={form.hours} onChange={(event) => setForm({ ...form, hours: event.target.value })} /></Field> : null}
                        {form.action === 'amount' ? <Field label='Amount (NGN)'><input type='number' min='0.01' step='0.01' value={form.amount} onChange={(event) => setForm({ ...form, amount: event.target.value })} /></Field> : null}
                        <LocationSelect locations={me.locations ? locations.filter((entry) => me.locations.includes(entry.id)) : locations} value={form.location} onChange={(value) => setForm({ ...form, location: value })} blank={me.locations ? undefined : 'Every location'} label='For' />
                    </div>
                </Dialog>
            ) : null}
        </Card>
    )
}

const HolidayFill = ({ ask, say, me, locations }) => {
    const year = Number(todayInLagos().slice(0, 4))
    const [form, setForm] = useState({ year, location: '' })
    const [busy, setBusy] = useState(false)
    const [problem, setProblem] = useState('')
    const run = async () => {
        setBusy(true)
        setProblem('')
        const resp = await ask('hrm/attendance/holidays/fillYear', form)
        setBusy(false)
        if (resp.err) { setProblem(resp.mess || 'The holidays could not be added.'); return }
        say(`${countOf(resp.added, 'holiday', 'holidays')} added${resp.already ? `, ${resp.already} already there` : ''}.${resp.source === 'fixed' ? ' The holiday service did not answer, so only the fixed-date holidays were added. Add moveable ones, such as Eid and Easter, on Lists.' : ''}`)
    }
    return (
        <Card title='Public holidays for a whole year' description='From a public holiday service, or Nigeria&apos;s fixed-date holidays when it does not answer. Each one can be changed or archived on Lists, Public holidays.'
            footer={<Button variant='primary' disabled={busy} onClick={run}>{busy ? 'Adding...' : 'Add the year\'s holidays'}</Button>}>
            <Problem text={problem} />
            <div className='ux-grid'>
                <Field label='Year'><select value={form.year} onChange={(event) => setForm({ ...form, year: Number(event.target.value) })}>{[year - 1, year, year + 1, year + 2].map((item) => <option key={item} value={item}>{item}</option>)}</select></Field>
                <LocationSelect locations={me.locations ? locations.filter((entry) => me.locations.includes(entry.id)) : locations} value={form.location} onChange={(value) => setForm({ ...form, location: value })} blank={me.locations ? undefined : 'Every location'} label='For' />
            </div>
        </Card>
    )
}

const HrmAttendance = ({ me, ask, say, company, logoUrl }) => {
    const [locations, setLocations] = useState(null)
    useEffect(() => { ask('hrm/lists/options', { lists: ['locations'] }).then((resp) => setLocations(resp.lists?.locations || [])) }, [ask])
    const views = [
        ...(readsAttendance(me) ? [{ key: 'uploads', label: 'Uploads' }, { key: 'months', label: 'Months' }] : []),
        ...(holds(me, 'offsite_adjustment') || hasRole(me, ...READ_ROLES) ? [{ key: 'offsite', label: 'Offsite' }] : []),
        ...(holds(me, 'attendance_settings_management') || holds(me, 'holiday_management') || hasRole(me, ...READ_ROLES) ? [{ key: 'settings', label: 'Settings' }] : []),
    ]
    const [view, setView] = useKept('att.view', askedView('attendance', views, 'uploads'))
    const current = views.some((item) => item.key === view) ? view : views[0]?.key
    if (!locations) return <Card><Loading label='Opening attendance' rows={4} /></Card>
    if (!current) return <Card><Empty title='Nothing here for you'>Attendance needs an attendance permission or a manager template.</Empty></Card>
    const props = { ask, say, me, locations }
    return (
        <>
            <Tabs label='Attendance' items={views} value={current} onChange={setView} />
            {current === 'uploads' ? <Uploads {...props} />
                : current === 'months' ? <Months {...props} company={company} logoUrl={logoUrl} />
                    : current === 'offsite' ? <Offsite {...props} />
                        : (
                            <>
                                {holds(me, 'attendance_settings_management') || hasRole(me, ...READ_ROLES) ? <><SettingsForm {...props} /><Rules {...props} /></> : null}
                                {holds(me, 'holiday_management') ? <HolidayFill {...props} /> : null}
                            </>
                        )}
        </>
    )
}

export default HrmAttendance
