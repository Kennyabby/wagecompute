import { useEffect, useRef, useState } from 'react'
import { IoAdd, IoCloudUploadOutline, IoDownloadOutline, IoExitOutline, IoOpenOutline } from 'react-icons/io5'
import { Button, Check, Dialog, Empty, Field, LoadFailed, Loading, Notice, Paged, Picture, SlideOver, Tabs, TableRoom, Tag } from '../Shared/ui/kit'
import { useKept } from '../Shared/ui/place'
import SheetExport from '../Shared/lists/SheetExport'
import { asSheet } from './HrmAttendance'
import { readsPayroll } from './HrmPayroll'
import { monthLabel } from './hrmAttendancePdf'
import { GROUPS, changesOf, formOf, nameOf } from './hrmEmployeeFields'
import { EXIT_TYPES, RATINGS, countOf, giveFile, hasRole, holds, naira, openDocument, seesPay, showDay, todayInLagos } from './hrmShared'

const PARTS = [['basic', 'Basic'], ['housing', 'Housing'], ['transport', 'Transport'], ['utility', 'Utility'], ['self_maintenance', 'Self maintenance'], ['medical', 'Medical'], ['other', 'Other']]
const SOURCES = { history: 'Salary history', exception: 'An exception for this person', level: 'The structure for their level' }

const listLabel = (field, value, lists) => {
    if (!value) return ''
    if (field.byName || !field.list) return value
    return (lists[field.list] || []).find((entry) => entry.id === value)?.name || 'Not on the list'
}

// Field hands its child the kit class, the id its label points at and the
// hint link. This wrapper has to pass them on to the real input, or the field
// shows in the browser's own style and its label is not tied to it.
const Input = ({ field, value, onChange, lists, id, className, 'aria-describedby': describedBy }) => {
    const common = { name: field.name, value: value ?? '', onChange, id, className, 'aria-describedby': describedBy }
    if (field.options) return <select {...common}><option value=''>Not set</option>{field.options.map((option) => <option key={option} value={option}>{option}</option>)}</select>
    if (field.list) {
        const entries = lists[field.list] || []
        return (
            <select {...common}>
                <option value=''>None</option>
                {entries.map((entry) => <option key={entry.id} value={field.byName ? entry.name : entry.id}>{entry.name}</option>)}
                {/* An archived entry the record still has stays selectable. */}
                {value && !entries.some((entry) => (field.byName ? entry.name : entry.id) === value) ? <option value={value}>{field.byName ? value : 'Archived entry'}</option> : null}
            </select>
        )
    }
    return <input type={field.type || 'text'} inputMode={field.inputMode} autoComplete='off' {...common} />
}

/** Basic is what is left of the gross; the rest are entered by hand. */
const Breakdown = ({ value, onChange }) => (
    <div className='ux-grid'>
        {PARTS.map(([key, label]) => (
            <Field key={key} label={label}>
                <input type='number' min='0' step='0.01' value={value[key] ?? ''} onChange={(event) => onChange({ ...value, [key]: event.target.value })} />
            </Field>
        ))}
    </div>
)

/** Every payroll month this person was on, newest first, with an export (reference: per-employee payroll history). */
const PayHistory = ({ ask, id, name }) => {
    const [data, setData] = useState(null)
    const [problem, setProblem] = useState('')
    const [sheet, setSheet] = useState(false)
    useEffect(() => {
        let live = true
        ask('hrm/payroll/employee/history', { employeeId: id }).then((resp) => {
            if (!live) return
            if (resp.err || !resp.columns) { setProblem(resp.mess || 'Their pay history could not be loaded.'); setData({ columns: [], rows: [] }); return }
            setData(resp)
        })
        return () => { live = false }
    }, [ask, id])
    if (!data) return <Loading label='Loading their pay history' rows={3} />
    const money = new Set([3, 4, 5, 6, 7, 8])
    return (
        <section className='hrm-group'>
            {problem ? <Notice tone='warn'>{problem}</Notice> : null}
            <div className='hrm-head'><span className='ux-note'>Every payroll month they were on, newest first. Months not yet approved can still change.</span>{data.rows.length ? <Button small onClick={() => setSheet(true)}><IoDownloadOutline /> Export</Button> : null}</div>
            {!data.rows.length ? <Empty title='No payroll months yet'>A month shows here once they are on a payroll run.</Empty> : (
                <Paged rows={data.rows} label='months' size={12} keepAs={`pay ${id}`}>{(page) => (
                    <TableRoom>
                        <table className='ux-table'>
                            <thead><tr>{data.columns.map((heading, index) => <th key={heading} className={money.has(index) ? 'is-number' : undefined}>{heading}</th>)}</tr></thead>
                            <tbody>{page.map((row) => (
                                <tr key={`${row[0]}-${row[1]}`}>
                                    <td>{monthLabel(row[0])}</td><td>{row[1]}</td><td>{row[2] === 'Approved' ? <Tag tone='good'>Approved</Tag> : <Tag tone='warn'>Not approved</Tag>}</td>
                                    {row.slice(3).map((value, index) => <td key={data.columns[index + 3]} className='is-number'>{naira(value)}</td>)}
                                </tr>
                            ))}</tbody>
                        </table>
                    </TableRoom>
                )}</Paged>
            )}
            {sheet ? <SheetExport title={`Export pay history for ${name}`} file={`pay history ${id}`} onClose={() => setSheet(false)} choices={[
                { key: 'all', label: 'Every month', note: 'One row per payroll month.', sheet: 'Pay history', make: async () => asSheet(data) },
            ]} /> : null}
        </section>
    )
}

const Figures = ({ salary }) => (
    <dl className='ux-facts'>
        <div><dt>Monthly gross</dt><dd>{naira(salary.gross)}</dd></div>
        <div><dt>From</dt><dd>{showDay(salary.effectiveDate) || '-'}</dd></div>
        {PARTS.map(([key, label]) => <div key={key}><dt>{label}</dt><dd>{naira(salary.components?.[key] || 0)}</dd></div>)}
        <div><dt>Employee pension</dt><dd>{naira(salary.pensionMonthly)} a month</dd></div>
        <div><dt>Rent relief</dt><dd>{naira(salary.rentRelief)} a year</dd></div>
        <div><dt>Taxable income</dt><dd>{naira(salary.taxableIncome)} a year</dd></div>
        <div><dt>PAYE</dt><dd>{naira(salary.payeMonthly)} a month</dd></div>
        <div><dt>Net salary</dt><dd>{naira(salary.netSalary)} a month</dd></div>
        <div><dt>Company pension</dt><dd>{naira(salary.companyPensionMonthly)} a month</dd></div>
    </dl>
)

const HrmEmployeePanel = ({ id, me, ask, say, lists, fileSrc, upload, onSaved, onClose }) => {
    const isNew = !id
    const [tab, setTab] = useKept(id ? `person ${id} tab` : '', 'details')
    const [data, setData] = useState(null)
    const [load, setLoad] = useState(isNew ? 'ready' : 'loading')
    const [editing, setEditing] = useState(isNew)
    const [form, setForm] = useState(formOf())
    const [extra, setExtra] = useState({ i_d: '', gross: '', grossFrom: todayInLagos() })
    const [problem, setProblem] = useState('')
    const [busy, setBusy] = useState('')
    const [docSheet, setDocSheet] = useState(false)
    const [asking, setAsking] = useState('') // which dialog is open
    const [history, setHistory] = useState(null)
    const [row, setRow] = useState(null) // the salary row being added or corrected
    const [appraisal, setAppraisal] = useState(null)
    const [exit, setExit] = useState({ type: 'Resigned', date: todayInLagos(), reason: '' })
    const [rejoinWhy, setRejoinWhy] = useState('')
    const [doc, setDoc] = useState({ docType: '', note: '', expiresOn: '' })
    const fileRef = useRef(null)
    const photoRef = useRef(null)

    const canEdit = holds(me, 'employee_management')
    const canSalary = holds(me, 'salary_history_management')
    const pay = seesPay(me)
    const byHand = !!me?.superAdmin

    const refresh = async () => {
        if (isNew) return
        const resp = await ask('hrm/employees/get', { id })
        if (resp.err || !resp.employee) { setLoad('failed'); setProblem(resp.mess || ''); return }
        setData(resp)
        if (!editing) setForm(formOf(resp.employee))
        setLoad('ready')
    }
    const loadHistory = async () => {
        const resp = await ask('hrm/salary/history/list', { employeeId: id })
        setHistory(resp.err ? { failed: resp.mess || 'The salary history could not be loaded.' } : resp)
    }
    useEffect(() => { refresh() }, []) // eslint-disable-line react-hooks/exhaustive-deps
    useEffect(() => { if (tab === 'salary' && !isNew && !history) loadHistory() }, [tab]) // eslint-disable-line react-hooks/exhaustive-deps

    const employee = data?.employee || {}
    const own = !!data?.own
    const name = isNew ? (nameOf(form) || 'New employee') : nameOf(employee)
    const onField = (event) => setForm((now) => ({ ...now, [event.target.name]: event.target.value }))

    const save = async () => {
        if (busy) return
        setBusy('Saving...')
        setProblem('')
        const before = isNew ? formOf() : formOf(employee)
        const changes = changesOf(before, form)
        const salary = canSalary && extra.gross ? { gross: extra.gross, grossFrom: extra.grossFrom } : {}
        const resp = await ask('hrm/employees/save', isNew
            ? { employee: { ...changes, ...salary, ...(extra.i_d.trim() ? { i_d: extra.i_d.trim() } : {}) } }
            : { id, employee: { ...changes, ...salary } })
        setBusy('')
        if (resp.err || !resp.employee) { setProblem(resp.mess || 'The employee could not be saved. Please try again.'); return }
        say(isNew ? `${nameOf(resp.employee)} added as ${resp.employee.i_d}.` : 'Saved.')
        setEditing(false)
        setExtra({ i_d: '', gross: '', grossFrom: todayInLagos() })
        setHistory(null)
        if (isNew) onSaved(resp.employee.i_d)
        else { setData({ ...data, employee: resp.employee }); setForm(formOf(resp.employee)); onSaved(id); refresh() }
    }

    const recordExit = async () => {
        setBusy('Recording the exit...')
        const resp = await ask('hrm/employees/exit', { id, ...exit })
        setBusy('')
        if (resp.err) { setProblem(resp.mess || 'The exit could not be recorded.'); setAsking(''); return }
        setAsking('')
        say(`Exit recorded. ${resp.accessRemoved ? 'Their sign-in and permissions were taken away.' : 'Their sign-in stops from that date.'}`)
        onSaved(id)
        refresh()
    }
    const rejoin = async () => {
        setBusy('Undoing the exit...')
        const resp = await ask('hrm/employees/rejoin', { id, reason: rejoinWhy })
        setBusy('')
        if (resp.err) { setProblem(resp.mess || 'The exit could not be undone.'); setAsking(''); return }
        setAsking('')
        setRejoinWhy('')
        say('Exit undone. They are active again; give them a sign-in if they need one.')
        onSaved(id)
        refresh()
    }
    const remove = async () => {
        const resp = await ask('hrm/employees/delete', { id })
        setAsking('')
        if (resp.err) { setProblem(resp.mess || 'They could not be deleted.'); return }
        say('Deleted.')
        onSaved(null)
        onClose()
    }
    const everything = async () => {
        setBusy('Gathering their records...')
        const resp = await ask('hrm/employees/everything', { id })
        setBusy('')
        if (resp.err) { setProblem(resp.mess || 'The records could not be gathered.'); return }
        giveFile(new Blob([JSON.stringify(resp, null, 2)], { type: 'application/json' }), `employee-${id}-records.json`)
    }
    const changePhoto = async (event) => {
        const file = event.target.files?.[0]
        event.target.value = ''
        if (!file) return
        setBusy('Uploading the photo...')
        const sent = await upload(file, 'HrmPhotos')
        const resp = sent?.imgId ? await ask('hrm/employees/photo', { id, fileId: sent.imgId }) : sent
        setBusy('')
        if (!sent?.imgId || resp.err) { setProblem(resp?.mess || 'The photo could not be uploaded.'); return }
        say('Photo changed.')
        refresh()
    }

    // ---------- salary ----------
    const saveRow = async () => {
        const body = { employeeId: id, gross: row.gross, effectiveDate: row.effectiveDate, reason: row.reason, ...(row.byHand ? { breakdown: row.breakdown } : {}) }
        const resp = await ask(row.id ? 'hrm/salary/history/edit' : 'hrm/salary/history/add', row.id ? { ...body, id: row.id } : body)
        if (resp.err) { setRow({ ...row, problem: resp.mess || 'It could not be saved.' }); return }
        setRow(null)
        say(row.id ? 'Salary row corrected. What it said before is kept on it.' : 'Salary row added.')
        loadHistory()
        refresh()
    }

    // ---------- documents ----------
    const addDocument = async (event) => {
        const file = event.target.files?.[0]
        event.target.value = ''
        if (!file) return
        if (!doc.docType) { setProblem('Choose the document type first.'); return }
        setBusy('Uploading the document...')
        const sent = await upload(file, 'HrmDocuments')
        const resp = sent?.imgId ? await ask('hrm/documents/add', { employeeId: id, fileId: sent.imgId, ...doc }) : sent
        setBusy('')
        if (!sent?.imgId || resp.err) { setProblem(resp?.mess || 'The document could not be uploaded.'); return }
        setDoc({ docType: doc.docType, note: '', expiresOn: '' })
        say('Document added.')
        refresh()
    }
    const open = async (document) => {
        setBusy('Opening the document...')
        const resp = await ask('hrm/documents/open', { id: document.id })
        setBusy('')
        if (resp.err || !resp.data) { setProblem(resp.mess || 'The document could not be opened.'); return }
        openDocument(resp)
    }
    const removeDocument = async (document) => {
        const resp = await ask('hrm/documents/remove', { ids: [document.id] })
        if (resp.err) { setProblem(resp.mess || 'It could not be removed.'); return }
        say('Document removed. It stays in their records export.')
        refresh()
    }

    // ---------- appraisals and access ----------
    const saveAppraisal = async () => {
        const resp = await ask('hrm/appraisals/add', { employeeId: id, ...appraisal })
        if (resp.err) { setAppraisal({ ...appraisal, problem: resp.mess || 'It could not be saved.' }); return }
        setAppraisal(null)
        say('Appraisal added.')
        refresh()
    }
    const giveLogin = async () => {
        setBusy('Making the sign-in...')
        const resp = await ask('hrm/logins/give', { ids: [id] })
        setBusy('')
        const result = resp.results?.[0]
        if (resp.err || !result?.ok) { setProblem(resp.mess || result?.problem || 'The sign-in could not be made.'); return }
        say(result.emailed ? `Sign-in made. The setup link went to ${result.to}.` : `Sign-in made, but ${result.emailProblem}`)
        refresh()
    }
    const resend = async () => {
        setBusy('Sending the link...')
        const resp = await ask('hrm/logins/resend', { id })
        setBusy('')
        if (resp.err) { setProblem(resp.mess || 'The link could not be sent.'); return }
        say(resp.emailed ? `A new link went to ${resp.to}.` : resp.emailProblem)
    }

    const tabs = [
        { key: 'details', label: 'Details' },
        ...(!isNew && (pay || own) ? [{ key: 'salary', label: 'Salary' }] : []),
        ...(!isNew && readsPayroll(me) ? [{ key: 'pay', label: 'Pay history' }] : []),
        ...(!isNew && data?.documents ? [{ key: 'documents', label: `Documents (${data.documents.length})` }] : []),
        ...(!isNew && data?.appraisals ? [{ key: 'appraisals', label: 'Appraisals' }] : []),
        ...(!isNew && data?.access ? [{ key: 'access', label: 'Sign-in' }] : []),
    ]
    const current = tabs.some((item) => item.key === tab) ? tab : 'details'
    const exited = !!employee.exited

    const footer = editing ? (
        <>
            <Button disabled={!!busy} onClick={() => { if (isNew) onClose(); else { setEditing(false); setForm(formOf(employee)); setProblem('') } }}>{isNew ? 'Cancel' : 'Discard'}</Button>
            <Button variant='primary' disabled={!!busy} onClick={save}>{busy || (isNew ? 'Add employee' : 'Save')}</Button>
        </>
    ) : (
        <>
            {me?.superAdmin && !own ? <Button variant='danger' className='ux-push' disabled={!!busy} onClick={() => setAsking('delete')}>Delete</Button> : null}
            {canEdit && !exited && !own ? <Button disabled={!!busy} onClick={() => setAsking('exit')}><IoExitOutline /> Record exit</Button> : null}
            {canEdit && exited && !own && !employee.archived ? <Button disabled={!!busy} onClick={() => setAsking('rejoin')}>Undo the exit</Button> : null}
            {canEdit || own ? <Button disabled={!!busy} onClick={everything}><IoDownloadOutline /> Export their records</Button> : null}
            {canEdit && !exited ? <Button variant='primary' disabled={!!busy} onClick={() => setEditing(true)}>Edit</Button> : <Button onClick={onClose}>Close</Button>}
        </>
    )

    return (
        <>
            <SlideOver className='hrm-overlay hrm-panel'
                wide
                title={name}
                subtitle={isNew ? 'The staff number is given when you save, unless you enter one.' : `Staff number ${id}${exited ? `. Left on ${showDay(employee.dismissalDate)} (${employee.exitType || 'exit'})` : ''}`}
                onClose={() => { if (!busy) onClose() }}
                footer={load === 'ready' ? footer : <Button onClick={onClose}>Close</Button>}
            >
                {problem || busy ? <div className='ux-message'><Notice tone={problem ? 'warn' : 'plain'} title={problem ? 'This needs your attention' : ''}><span role='status'>{problem || busy}</span></Notice></div> : null}
                {load === 'loading' ? <Loading label='Loading their record' rows={6} />
                    : load === 'failed' ? <LoadFailed onRetry={() => { setLoad('loading'); refresh() }}>{problem || 'The record could not be loaded.'}</LoadFailed>
                        : (
                            <>
                                {tabs.length > 1 ? <Tabs label='Parts of the record' items={tabs} value={current} onChange={setTab} /> : null}
                                {current === 'details' ? (
                                    editing ? (
                                        <fieldset className='ux-form' disabled={!!busy}>
                                            {isNew ? (
                                                <div className='ux-grid'>
                                                    <Field label='Staff number (optional)' hint='Also their sign-in ID. It cannot be changed later.'>
                                                        <input value={extra.i_d} maxLength={64} autoComplete='off' onChange={(event) => setExtra({ ...extra, i_d: event.target.value })} />
                                                    </Field>
                                                </div>
                                            ) : null}
                                            {GROUPS.filter(([, , payOnly]) => !payOnly || pay).map(([title, fields]) => (
                                                <section key={title} className='hrm-group'>
                                                    <h3 className='ux-section'>{title}</h3>
                                                    <div className='ux-grid'>
                                                        {fields.map((field) => <Field key={field.name} wide={field.wide} label={field.label} hint={field.hint}><Input field={field} value={form[field.name]} onChange={onField} lists={lists} /></Field>)}
                                                    </div>
                                                </section>
                                            ))}
                                            {canSalary ? (
                                                <section className='hrm-group'>
                                                    <h3 className='ux-section'>{isNew ? 'First salary' : 'New salary'}</h3>
                                                    <p className='ux-note'>{isNew ? 'Optional. It becomes the first row of their salary history.' : 'Optional. A new figure adds a row to their salary history; the old rows stay.'}</p>
                                                    <div className='ux-grid'>
                                                        <Field label='Monthly gross (NGN)'><input type='number' min='0' step='0.01' value={extra.gross} onChange={(event) => setExtra({ ...extra, gross: event.target.value })} /></Field>
                                                        <Field label='Starts on'><input type='date' value={extra.grossFrom} onChange={(event) => setExtra({ ...extra, grossFrom: event.target.value })} /></Field>
                                                    </div>
                                                </section>
                                            ) : null}
                                        </fieldset>
                                    ) : (
                                        <>
                                            <div className='hrm-photo'>
                                                <Picture src={employee.profilePhotoId ? fileSrc(employee.profilePhotoId) : ''} alt={name} empty='No photo yet' />
                                                {canEdit && !exited ? (
                                                    <>
                                                        <input ref={photoRef} type='file' accept='image/*' hidden onChange={changePhoto} />
                                                        <Button small onClick={() => photoRef.current?.click()}><IoCloudUploadOutline /> {employee.profilePhotoId ? 'Change photo' : 'Add a photo'}</Button>
                                                    </>
                                                ) : null}
                                            </div>
                                            {GROUPS.filter(([, , payOnly]) => !payOnly || pay || own).map(([title, fields]) => (
                                                <section key={title} className='hrm-group'>
                                                    <h3 className='ux-section'>{title}</h3>
                                                    <dl className='ux-facts'>
                                                        {fields.map((field) => {
                                                            const value = field.name === 'bank' ? employee.bankName : listLabel(field, employee[field.name], lists)
                                                            return <div key={field.name} className={field.wide ? 'is-wide' : undefined}><dt>{field.label}</dt><dd>{(field.type === 'date' ? showDay(value) : value) || <span className='ux-muted'>Not given</span>}</dd></div>
                                                        })}
                                                    </dl>
                                                </section>
                                            ))}
                                        </>
                                    )
                                ) : null}

                                {current === 'salary' ? (
                                    <section className='hrm-group'>
                                        <h3 className='ux-section'>Salary now</h3>
                                        {data.salary ? (
                                            <>
                                                <p className='ux-note'>From {SOURCES[data.salary.source] || 'their record'}.</p>
                                                <Figures salary={data.salary} />
                                            </>
                                        ) : <Empty title='No salary yet'>{canSalary ? 'Add a row below, or give their level a salary structure on the Salary and tax tab.' : null}</Empty>}
                                        <div className='hrm-head'>
                                            <h3 className='ux-section'>Salary history</h3>
                                            {canSalary && !exited ? <Button small onClick={() => setRow({ gross: '', effectiveDate: todayInLagos(), reason: '', byHand: false, breakdown: {} })}><IoAdd /> Add a row</Button> : null}
                                        </div>
                                        {!history ? <Loading label='Loading the salary history' rows={3} />
                                            : history.failed ? <LoadFailed onRetry={loadHistory}>{history.failed}</LoadFailed>
                                                : !history.rows.length ? <Empty title='No rows yet' />
                                                    : (
                                                        <Paged rows={history.rows} label='salary rows' size={10} keepAs={`salary ${id}`}>{(page) => (
                                                            <TableRoom>
                                                                <table className='ux-table'>
                                                                    <thead><tr><th>From</th><th className='is-number'>Gross</th><th className='is-number'>PAYE</th><th className='is-number'>Pension</th><th className='is-number'>Net</th><th>Why</th><th aria-label='Correct' /></tr></thead>
                                                                    <tbody>
                                                                        {page.map((item) => (
                                                                            <tr key={item.id}>
                                                                                <td data-label='From' className='ux-date'>{showDay(item.effectiveDate)}</td>
                                                                                <td data-label='Gross' className='is-number'>{naira(item.gross)}{item.byHand ? <> <Tag>By hand</Tag></> : null}</td>
                                                                                <td data-label='PAYE' className='is-number'>{naira(item.payeMonthly)}</td>
                                                                                <td data-label='Pension' className='is-number'>{naira(item.pensionMonthly)}</td>
                                                                                <td data-label='Net' className='is-number'>{naira(item.netSalary)}</td>
                                                                                <td data-label='Why' className='hrm-why'>{item.reason || '-'}{item.changes?.length ? <div className='ux-note'>Corrected {item.changes.length === 1 ? 'once' : `${item.changes.length} times`}</div> : null}</td>
                                                                                <td className='is-end'>{canSalary ? <Button small onClick={() => setRow({ id: item.id, gross: item.gross, effectiveDate: item.effectiveDate, reason: '', byHand: !!item.byHand, breakdown: item.byHand ? item.components : {} })}>Correct</Button> : null}</td>
                                                                            </tr>
                                                                        ))}
                                                                    </tbody>
                                                                </table>
                                                            </TableRoom>
                                                        )}</Paged>
                                                    )}
                                    </section>
                                ) : null}

                                {current === 'documents' ? (
                                    <section className='hrm-group'>
                                        {holds(me, 'document_upload') && !exited ? (
                                            <div className='ux-grid hrm-upload'>
                                                <Field label='Document type'>
                                                    <select value={doc.docType} onChange={(event) => setDoc({ ...doc, docType: event.target.value })}>
                                                        <option value=''>Choose one</option>
                                                        {(lists.docTypes || []).map((entry) => <option key={entry.id} value={entry.id}>{entry.name}</option>)}
                                                    </select>
                                                </Field>
                                                <Field label='Expires on (optional)'><input type='date' value={doc.expiresOn} onChange={(event) => setDoc({ ...doc, expiresOn: event.target.value })} /></Field>
                                                <Field wide label='Note (optional)'><input maxLength={300} value={doc.note} onChange={(event) => setDoc({ ...doc, note: event.target.value })} /></Field>
                                                <input ref={fileRef} type='file' hidden accept='image/*,.pdf,.docx,.xlsx,.csv,.txt' onChange={addDocument} />
                                                <Button disabled={!doc.docType || !!busy} onClick={() => fileRef.current?.click()}><IoCloudUploadOutline /> Choose the file and upload</Button>
                                                <p className='ux-note is-wide'>A photo, PDF, Word, Excel, CSV or text file. Files with scripts or macros are refused.</p>
                                            </div>
                                        ) : null}
                                        {data.documents.length ? <div className='hrm-head'><span className='ux-note'>{countOf(data.documents.length, 'document', 'documents')}</span><Button small onClick={() => setDocSheet(true)}><IoDownloadOutline /> Export the list</Button></div> : null}
                                        {docSheet ? <SheetExport title={`Export the documents of ${name}`} file={`documents ${id}`} onClose={() => setDocSheet(false)} choices={[
                                            { key: 'all', label: 'Every document', note: 'Type, file name, note, expiry and who added it. The files stay in HRM.', sheet: 'Documents', make: async () => asSheet({ columns: ['Type', 'File', 'Note', 'Expires', 'Added on', 'Added by'], rows: data.documents.map((item) => [item.docTypeName || '', item.name || '', item.note || '', item.expiresOn || '', String(item.uploadedAt || '').slice(0, 10), item.uploadedBy || '']) }) },
                                        ]} /> : null}
                                        {!data.documents.length ? <Empty title='No documents yet' /> : (
                                            <TableRoom>
                                                <table className='ux-table'>
                                                    <thead><tr><th>Type</th><th>File</th><th>Expires</th><th>Added</th><th aria-label='Actions' /></tr></thead>
                                                    <tbody>
                                                        {data.documents.map((item) => (
                                                            <tr key={item.id}>
                                                                <td data-label='Type'>{item.docTypeName}</td>
                                                                <td data-label='File'>{item.name}{item.note ? <div className='ux-note'>{item.note}</div> : null}</td>
                                                                <td data-label='Expires' className='ux-date'>{item.expiresOn ? (item.expiresOn < todayInLagos() ? <Tag tone='bad'>Expired {showDay(item.expiresOn)}</Tag> : showDay(item.expiresOn)) : '-'}</td>
                                                                <td data-label='Added' className='ux-date'>{showDay(item.uploadedAt)}<div className='ux-note'>{item.uploadedBy}</div></td>
                                                                <td className='is-end'>
                                                                    <Button small onClick={() => open(item)}><IoOpenOutline /> Open</Button>
                                                                    {holds(me, 'document_upload') ? <Button small variant='quiet' onClick={() => removeDocument(item)}>Remove</Button> : null}
                                                                </td>
                                                            </tr>
                                                        ))}
                                                    </tbody>
                                                </table>
                                            </TableRoom>
                                        )}
                                    </section>
                                ) : null}

                                {current === 'pay' ? <PayHistory ask={ask} id={id} name={name} /> : null}

                                {current === 'appraisals' ? (
                                    <section className='hrm-group'>
                                        {hasRole(me, 'super_admin', 'hr_admin') && !own ? (
                                            <div className='hrm-head'><span /><Button small onClick={() => setAppraisal({ rating: 'Meets', lastDate: todayInLagos(), nextDate: '', strengths: '', improve: '', comments: '' })}><IoAdd /> Add an appraisal</Button></div>
                                        ) : null}
                                        {!data.appraisals.length ? <Empty title='No appraisals yet' /> : data.appraisals.map((item, index) => (
                                            <article key={item.id} className='ux-card hrm-appraisal'>
                                                <div className='hrm-head'><strong>{item.rating}</strong>{index === 0 ? <Tag tone='good'>Current</Tag> : null}</div>
                                                <p className='ux-note'>{showDay(item.lastDate)}{item.nextDate ? `. Next on ${showDay(item.nextDate)}` : ''}. By {item.createdBy}.</p>
                                                {item.strengths ? <p><strong>Strengths:</strong> {item.strengths}</p> : null}
                                                {item.improve ? <p><strong>To improve:</strong> {item.improve}</p> : null}
                                                {item.comments ? <p>{item.comments}</p> : null}
                                            </article>
                                        ))}
                                    </section>
                                ) : null}

                                {current === 'access' ? (
                                    <section className='hrm-group'>
                                        <dl className='ux-facts'>
                                            <div><dt>Sign-in ID</dt><dd>{data.access.login || <span className='ux-muted'>No sign-in</span>}</dd></div>
                                            <div><dt>Sign-in allowed</dt><dd>{data.access.login ? (data.access.enabled && !exited ? 'Yes' : 'No') : '-'}</dd></div>
                                            <div><dt>Password</dt><dd>{!data.access.login ? '-' : data.access.setupWaiting ? 'Not chosen yet: the setup link is waiting' : 'Chosen'}</dd></div>
                                            <div><dt>Two-step sign-in</dt><dd>{data.access.twoStep ? 'Set up' : 'Not set up'}</dd></div>
                                            <div className='is-wide'><dt>HRM templates</dt><dd>{data.access.templates.length ? data.access.templates.join(', ') : <span className='ux-muted'>None</span>}</dd></div>
                                            {data.access.keys.length ? <div className='is-wide'><dt>Extra permissions</dt><dd>{data.access.keys.join(', ')}</dd></div> : null}
                                        </dl>
                                        {!exited ? (
                                            <div className='hrm-head'>
                                                <span className='ux-note'>Templates and permissions are changed on the Access tab.</span>
                                                {!data.access.login ? <Button variant='primary' disabled={!!busy} onClick={giveLogin}>Give a sign-in</Button>
                                                    : data.access.setupWaiting ? <Button disabled={!!busy} onClick={resend}>Send the setup link again</Button> : null}
                                            </div>
                                        ) : null}
                                    </section>
                                ) : null}
                            </>
                        )}
            </SlideOver>

            {asking === 'rejoin' ? (
                <Dialog
                    title={`Undo ${name}'s exit`}
                    onClose={() => setAsking('')}
                    onSubmit={rejoin}
                    footer={<><Button onClick={() => setAsking('')}>Cancel</Button><Button variant='primary' type='submit' disabled={rejoinWhy.trim().length < 3 || !!busy}>Undo the exit</Button></>}
                >
                    <p>They become active again and are on payroll runs from the next generate. The exit stays in their history. Their sign-in and permissions do not come back by themselves: give a sign-in from the Sign-in tab if they need one.</p>
                    <Field wide label='Why'><textarea rows={3} maxLength={300} value={rejoinWhy} onChange={(event) => setRejoinWhy(event.target.value)} /></Field>
                </Dialog>
            ) : null}

            {asking === 'exit' ? (
                <Dialog
                    title={`Record ${name}'s exit`}
                    onClose={() => setAsking('')}
                    onSubmit={recordExit}
                    footer={<><Button onClick={() => setAsking('')}>Cancel</Button><Button variant='danger' type='submit' disabled={!exit.reason.trim() || !!busy}>Record the exit</Button></>}
                >
                    <p>From this date they cannot sign in, lose their permissions and drop out of payroll runs. An open till session must be ended first.</p>
                    <div className='ux-grid'>
                        <Field label='How they left'><select value={exit.type} onChange={(event) => setExit({ ...exit, type: event.target.value })}>{EXIT_TYPES.map((type) => <option key={type} value={type}>{type}</option>)}</select></Field>
                        <Field label='Last day'><input type='date' value={exit.date} onChange={(event) => setExit({ ...exit, date: event.target.value })} /></Field>
                        <Field wide label='Why'><textarea rows={3} maxLength={300} value={exit.reason} onChange={(event) => setExit({ ...exit, reason: event.target.value })} /></Field>
                    </div>
                </Dialog>
            ) : null}
            {asking === 'delete' ? (
                <Dialog
                    title={`Delete ${name} for good?`}
                    onClose={() => setAsking('')}
                    footer={<><Button onClick={() => setAsking('')}>Keep them</Button><Button variant='danger' onClick={remove}>Delete for good</Button></>}
                >
                    <p>Only a record with nothing else pointing at it can be deleted, such as one added by mistake. Anyone with salary rows, documents, appraisals, a sign-in or other history is refused; record an exit for them instead.</p>
                </Dialog>
            ) : null}
            {row ? (
                <Dialog
                    wide={row.byHand}
                    title={row.id ? 'Correct a salary row' : 'Add a salary row'}
                    onClose={() => setRow(null)}
                    onSubmit={saveRow}
                    footer={<><Button onClick={() => setRow(null)}>Cancel</Button><Button variant='primary' type='submit'>{row.id ? 'Save the correction' : 'Add the row'}</Button></>}
                >
                    {row.problem ? <Notice tone='warn'>{row.problem}</Notice> : null}
                    <div className='ux-grid'>
                        <Field label='Monthly gross (NGN)'><input type='number' min='0' step='0.01' value={row.gross} onChange={(event) => setRow({ ...row, gross: event.target.value })} /></Field>
                        <Field label='Starts on'><input type='date' value={row.effectiveDate} onChange={(event) => setRow({ ...row, effectiveDate: event.target.value })} /></Field>
                        <Field wide label={row.id ? 'Why it is being corrected' : 'Why (optional)'}><input maxLength={200} value={row.reason} onChange={(event) => setRow({ ...row, reason: event.target.value })} /></Field>
                    </div>
                    {byHand ? <Check label='Enter the breakdown by hand' note='Only HR super admins can. Otherwise the salary components split the gross.' checked={row.byHand} onChange={(event) => setRow({ ...row, byHand: event.target.checked })} /> : null}
                    {row.byHand ? <Breakdown value={row.breakdown} onChange={(breakdown) => setRow({ ...row, breakdown })} /> : null}
                </Dialog>
            ) : null}
            {appraisal ? (
                <Dialog
                    wide
                    title={`Appraise ${name}`}
                    onClose={() => setAppraisal(null)}
                    onSubmit={saveAppraisal}
                    footer={<><Button onClick={() => setAppraisal(null)}>Cancel</Button><Button variant='primary' type='submit'>Add the appraisal</Button></>}
                >
                    {appraisal.problem ? <Notice tone='warn'>{appraisal.problem}</Notice> : null}
                    <p className='ux-note'>An appraisal cannot be changed once added. A later one becomes the current one.</p>
                    <div className='ux-grid'>
                        <Field label='Rating'><select value={appraisal.rating} onChange={(event) => setAppraisal({ ...appraisal, rating: event.target.value })}>{RATINGS.map((rating) => <option key={rating}>{rating}</option>)}</select></Field>
                        <Field label='Date of this appraisal'><input type='date' value={appraisal.lastDate} onChange={(event) => setAppraisal({ ...appraisal, lastDate: event.target.value })} /></Field>
                        <Field label='Next appraisal (optional)'><input type='date' min={appraisal.lastDate} value={appraisal.nextDate} onChange={(event) => setAppraisal({ ...appraisal, nextDate: event.target.value })} /></Field>
                        <Field wide label='Strengths'><textarea rows={3} maxLength={2000} value={appraisal.strengths} onChange={(event) => setAppraisal({ ...appraisal, strengths: event.target.value })} /></Field>
                        <Field wide label='Areas to improve'><textarea rows={3} maxLength={2000} value={appraisal.improve} onChange={(event) => setAppraisal({ ...appraisal, improve: event.target.value })} /></Field>
                        <Field wide label='Comments'><textarea rows={3} maxLength={2000} value={appraisal.comments} onChange={(event) => setAppraisal({ ...appraisal, comments: event.target.value })} /></Field>
                    </div>
                </Dialog>
            ) : null}
        </>
    )
}

export default HrmEmployeePanel
