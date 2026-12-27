import { useEffect, useMemo, useState } from 'react'
import { IoDocumentTextOutline, IoDownloadOutline } from 'react-icons/io5'
import { Button, Card, Check, Empty, Field, LoadFailed, Loading, Notice, Paged, SearchBox, Stat, TableRoom, Tag } from '../Shared/ui/kit'
import { useKept } from '../Shared/ui/place'
import SheetExport from '../Shared/lists/SheetExport'
import { asSheet } from './HrmAttendance'
import { RATINGS, countOf, openDocument, showDay, todayInLagos } from './hrmShared'

// Company-wide lists of employee documents and appraisals (plan 7.2). Each
// person's own tab in the employee panel shows the same rows; these exist so
// HR can find expired papers or overdue appraisals without opening everyone.
// The server (UserModule/HRM/hrmEmployees.js, documents/all and
// appraisals/all) limits both to the caller's locations.

const Problem = ({ text }) => (text ? <div className='ux-message'><Notice tone='warn' title='This needs your attention'><span role='alert'>{text}</span></Notice></div> : null)
const soon = () => new Date(Date.now() + 3600e3 + 30 * 86400e3).toISOString().slice(0, 10)
const matches = (words, values) => !words || values.some((value) => String(value || '').toLowerCase().includes(words))

const useRows = (ask, path) => {
    const [rows, setRows] = useState(null)
    const [failed, setFailed] = useState('')
    const load = async () => {
        setFailed('')
        const resp = await ask(path, {})
        if (resp.err || !resp.rows) { setFailed(resp.mess || 'The list could not be loaded. Check the connection and try again.'); return }
        setRows(resp.rows)
    }
    useEffect(() => { load() }, []) // eslint-disable-line react-hooks/exhaustive-deps
    return { rows, failed, load }
}

/** Every document on file, with expired and soon-to-expire ones easy to pick out. */
export const EveryDocument = ({ ask, lists, onOpenPerson }) => {
    const { rows, failed, load } = useRows(ask, 'hrm/documents/all')
    const [query, setQuery] = useKept('docs.query', '')
    const [type, setType] = useKept('docs.type', '')
    const [expiry, setExpiry] = useKept('docs.expiry', '')
    const [opening, setOpening] = useState('')
    const [problem, setProblem] = useState('')
    const [exporting, setExporting] = useState(false)
    const today = todayInLagos()
    const shown = useMemo(() => {
        const words = query.trim().toLowerCase()
        return (rows || []).filter((row) => (!type || row.docType === type)
            && (!expiry || (expiry === 'expired' ? row.expiresOn && row.expiresOn < today : expiry === 'soon' ? row.expiresOn && row.expiresOn >= today && row.expiresOn <= soon() : !row.expiresOn))
            && matches(words, [row.name, row.employeeId, row.docTypeName, row.department, row.location, row.note]))
    }, [rows, query, type, expiry, today])
    const expired = (rows || []).filter((row) => row.expiresOn && row.expiresOn < today).length
    const expiring = (rows || []).filter((row) => row.expiresOn && row.expiresOn >= today && row.expiresOn <= soon()).length
    const open = async (row) => {
        setOpening(row.id)
        setProblem('')
        const resp = await ask('hrm/documents/open', { id: row.id })
        setOpening('')
        if (resp.err || !resp.data) { setProblem(resp.mess || 'The document could not be opened.'); return }
        openDocument(resp)
    }
    if (failed && !rows) return <Card flush><LoadFailed onRetry={load}>{failed}</LoadFailed></Card>
    if (!rows) return <Card flush><Loading label='Loading the documents' rows={6} /></Card>
    return (
        <>
            <div className='ux-stats'>
                <Stat label='Documents on file' value={countOf(rows.length, 'document', 'documents')} />
                <Stat label='Expired' value={expired} note={expired ? 'Ask for a new copy.' : 'None'} />
                <Stat label='Expire within 30 days' value={expiring} />
            </div>
            <div className='ux-toolbar hrm-filter-bar'>
                <SearchBox label='Search people, types or notes' value={query} onChange={(event) => setQuery(event.target.value)} />
                <Field label='Type'>
                    <select value={type} onChange={(event) => setType(event.target.value)}>
                        <option value=''>Every type</option>
                        {(lists.docTypes || []).map((entry) => <option key={entry.id} value={entry.id}>{entry.name}</option>)}
                    </select>
                </Field>
                <Field label='Expiry'>
                    <select value={expiry} onChange={(event) => setExpiry(event.target.value)}>
                        <option value=''>Any</option>
                        <option value='expired'>Expired</option>
                        <option value='soon'>Expires within 30 days</option>
                        <option value='none'>No expiry date</option>
                    </select>
                </Field>
                <Button disabled={!shown.length} onClick={() => setExporting(true)}><IoDownloadOutline aria-hidden='true' /> Export</Button>
                <span className='ux-count' role='status'>{countOf(shown.length, 'document', 'documents')}</span>
            </div>
            <Problem text={problem} />
            <Card flush>
                {!shown.length ? (
                    <Empty title={rows.length ? 'Nothing matches' : 'No documents yet'}>
                        {rows.length ? 'Try another word or clear the filters.' : 'Documents are added on each person\'s Documents tab.'}
                    </Empty>
                ) : (
                    <Paged rows={shown} label='documents' keepAs='every document' resetKey={`${query}|${type}|${expiry}`}>{(page) => (
                        <TableRoom>
                            <table className='ux-table'>
                                <thead><tr><th>Employee</th><th>Type</th><th>File</th><th>Note</th><th>Expires</th><th>Department</th><th>Location</th><th>Added</th><th><span className='hrm-sr'>Open</span></th></tr></thead>
                                <tbody>{page.map((row) => (
                                    <tr key={row.id}>
                                        <td className='hrm-keep'>{onOpenPerson ? <button type='button' className='ux-row-button' onClick={() => onOpenPerson(row.employeeId)}>{row.name} ({row.employeeId})</button> : `${row.name} (${row.employeeId})`}{row.left ? <> <Tag>Left</Tag></> : null}</td>
                                        <td>{row.docTypeName || '-'}</td>
                                        <td>{row.fileName || '-'}</td>
                                        <td>{row.note || '-'}</td>
                                        <td className='ux-date'>{row.expiresOn ? (row.expiresOn < today ? <Tag tone='bad'>Expired {showDay(row.expiresOn)}</Tag> : row.expiresOn <= soon() ? <Tag tone='warn'>{showDay(row.expiresOn)}</Tag> : showDay(row.expiresOn)) : '-'}</td>
                                        <td>{row.department || '-'}</td>
                                        <td className='hrm-keep'>{row.location || '-'}</td>
                                        <td className='ux-date'>{showDay(row.uploadedAt)}</td>
                                        <td className='is-end'><Button small disabled={opening === row.id} onClick={() => open(row)}><IoDocumentTextOutline aria-hidden='true' /> {opening === row.id ? 'Opening' : 'Open'}</Button></td>
                                    </tr>
                                ))}</tbody>
                            </table>
                        </TableRoom>
                    )}</Paged>
                )}
            </Card>
            {exporting ? (
                <SheetExport title='Export the documents list' file='employee documents' onClose={() => setExporting(false)} choices={[
                    {
                        key: 'shown', label: 'The documents shown', note: 'Who, type, file name, note, expiry and who added it. The files stay in HRM.', sheet: 'Documents',
                        make: async () => asSheet({ columns: ['Staff number', 'Name', 'Department', 'Location', 'Type', 'File', 'Note', 'Expires', 'Added on', 'Added by'], rows: shown.map((row) => [row.employeeId, row.name, row.department, row.location, row.docTypeName || '', row.fileName || '', row.note || '', row.expiresOn || '', String(row.uploadedAt || '').slice(0, 10), row.uploadedBy || '']) }),
                    },
                ]} />
            ) : null}
        </>
    )
}

/** Everyone's current appraisal, with the ones due or overdue easy to pick out. */
export const EveryAppraisal = ({ ask, onOpenPerson }) => {
    const { rows, failed, load } = useRows(ask, 'hrm/appraisals/all')
    const [query, setQuery] = useKept('appraisals.query', '')
    const [rating, setRating] = useKept('appraisals.rating', '')
    const [due, setDue] = useKept('appraisals.due', '')
    const [history, setHistory] = useKept('appraisals.history', false)
    const [exporting, setExporting] = useState(false)
    const today = todayInLagos()
    // The server sends newest first, so the first row met for a person is their current one.
    const current = useMemo(() => {
        const seen = new Set()
        return (rows || []).map((row) => {
            const first = !seen.has(row.employeeId)
            seen.add(row.employeeId)
            return { ...row, current: first }
        })
    }, [rows])
    const shown = useMemo(() => {
        const words = query.trim().toLowerCase()
        return current.filter((row) => (history || row.current)
            && (!rating || row.rating === rating)
            && (!due || (due === 'overdue' ? row.current && row.nextDate && row.nextDate < today : due === 'soon' ? row.current && row.nextDate && row.nextDate >= today && row.nextDate <= soon() : row.current && !row.nextDate))
            && matches(words, [row.name, row.employeeId, row.department, row.location, row.createdBy]))
    }, [current, query, rating, due, history, today])
    const people = current.filter((row) => row.current)
    const overdue = people.filter((row) => row.nextDate && row.nextDate < today).length
    if (failed && !rows) return <Card flush><LoadFailed onRetry={load}>{failed}</LoadFailed></Card>
    if (!rows) return <Card flush><Loading label='Loading the appraisals' rows={6} /></Card>
    return (
        <>
            <div className='ux-stats'>
                <Stat label='People appraised' value={people.length} note={countOf(rows.length, 'appraisal', 'appraisals') + ' in all'} />
                <Stat label='Next appraisal overdue' value={overdue} />
                <Stat label='Due within 30 days' value={people.filter((row) => row.nextDate && row.nextDate >= today && row.nextDate <= soon()).length} />
            </div>
            <div className='ux-toolbar hrm-filter-bar'>
                <SearchBox label='Search people or appraisers' value={query} onChange={(event) => setQuery(event.target.value)} />
                <Field label='Rating'>
                    <select value={rating} onChange={(event) => setRating(event.target.value)}>
                        <option value=''>Any rating</option>
                        {RATINGS.map((option) => <option key={option} value={option}>{option}</option>)}
                    </select>
                </Field>
                <Field label='Next appraisal'>
                    <select value={due} onChange={(event) => setDue(event.target.value)}>
                        <option value=''>Any</option>
                        <option value='overdue'>Overdue</option>
                        <option value='soon'>Due within 30 days</option>
                        <option value='none'>No date set</option>
                    </select>
                </Field>
                <Check label='Show earlier appraisals too' checked={history} onChange={(event) => setHistory(event.target.checked)} />
                <Button disabled={!shown.length} onClick={() => setExporting(true)}><IoDownloadOutline aria-hidden='true' /> Export</Button>
                <span className='ux-count' role='status'>{countOf(shown.length, 'appraisal', 'appraisals')}</span>
            </div>
            <Card flush>
                {!shown.length ? (
                    <Empty title={rows.length ? 'Nothing matches' : 'No appraisals yet'}>
                        {rows.length ? 'Try another word or clear the filters.' : 'Appraisals are added on each person\'s Appraisals tab.'}
                    </Empty>
                ) : (
                    <Paged rows={shown} label='appraisals' keepAs='every appraisal' resetKey={`${query}|${rating}|${due}|${history}`}>{(page) => (
                        <TableRoom>
                            <table className='ux-table'>
                                <thead><tr><th>Employee</th><th>Rating</th><th>Appraised on</th><th>Next appraisal</th><th>Department</th><th>Location</th><th>By</th><th className='hrm-why'>Comments</th></tr></thead>
                                <tbody>{page.map((row) => (
                                    <tr key={row.id}>
                                        <td className='hrm-keep'>{onOpenPerson ? <button type='button' className='ux-row-button' onClick={() => onOpenPerson(row.employeeId)}>{row.name} ({row.employeeId})</button> : `${row.name} (${row.employeeId})`}{row.left ? <> <Tag>Left</Tag></> : null}</td>
                                        <td>{row.rating}{row.current ? null : <> <Tag>Earlier</Tag></>}</td>
                                        <td className='ux-date'>{showDay(row.lastDate)}</td>
                                        <td className='ux-date'>{!row.nextDate ? '-' : row.current && row.nextDate < today ? <Tag tone='bad'>Overdue {showDay(row.nextDate)}</Tag> : showDay(row.nextDate)}</td>
                                        <td>{row.department || '-'}</td>
                                        <td className='hrm-keep'>{row.location || '-'}</td>
                                        <td>{row.createdBy || '-'}</td>
                                        <td className='hrm-why'>{[row.strengths && `Strengths: ${row.strengths}`, row.improve && `To improve: ${row.improve}`, row.comments].filter(Boolean).join('. ') || '-'}</td>
                                    </tr>
                                ))}</tbody>
                            </table>
                        </TableRoom>
                    )}</Paged>
                )}
            </Card>
            {exporting ? (
                <SheetExport title='Export the appraisals' file='appraisals' onClose={() => setExporting(false)} choices={[
                    {
                        key: 'shown', label: 'The appraisals shown', note: 'One row per appraisal.', sheet: 'Appraisals',
                        make: async () => asSheet({ columns: ['Staff number', 'Name', 'Department', 'Location', 'Rating', 'Appraised on', 'Next appraisal', 'Strengths', 'To improve', 'Comments', 'By', 'Current'], rows: shown.map((row) => [row.employeeId, row.name, row.department, row.location, row.rating, row.lastDate, row.nextDate || '', row.strengths || '', row.improve || '', row.comments || '', row.createdBy || '', row.current ? 'Yes' : 'No']) }),
                    },
                ]} />
            ) : null}
        </>
    )
}
