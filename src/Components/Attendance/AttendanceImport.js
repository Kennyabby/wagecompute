import { useEffect, useMemo, useRef, useState } from 'react'
import { IoDownloadOutline } from 'react-icons/io5'
import { Button, Dialog, Empty, Field, Loading, Notice, Paged, SearchBox, SlideOver, Tabs, Tag } from '../Shared/ui/kit'
import { downloadTemplate } from '../Shared/lists/listSheets'
import { FORMATS, MONTHS, TEMPLATE, TEMPLATE_WORDS, countOf, figure, canCount, guessColumns, guessFormat, guessHow, guessPeriod, keyOf, money, monthText, peopleText, proper, readClockFile, rowsToCount } from './attendanceFields'

const COUNTING = 'Counting the days...'
const NO_COLUMNS = { id: '', duration: '', in: '', out: '', name: '', date: '' }

const People = ({ people, pay, resetKey }) => (
    <Paged rows={people} label='people' resetKey={resetKey}>{(shown) => (
        <table className='ux-table'>
            <thead><tr><th>ID</th><th>Name</th><th>Department</th><th>Days worked</th><th>Hours</th><th>Expected days</th>{pay ? <th>Pay</th> : null}</tr></thead>
            <tbody>
                {shown.map((person) => (
                    <tr key={person.id}>
                        <td data-label='ID' className='ux-id'>{person.id}</td>
                        <td data-label='Name'>{person.name || '-'} {person.listed ? null : <Tag tone='bad'>Not on the employee list</Tag>}{person.noSalary ? <Tag tone='bad'>No salary</Tag> : null}</td>
                        <td data-label='Department'>{person.department || '-'}</td>
                        <td data-label='Days worked'>{figure(person.days)}</td>
                        <td data-label='Hours'>{figure(person.hours)}</td>
                        <td data-label='Expected days'>{figure(person.expected)}</td>
                        {pay ? <td data-label='Pay'>{money(person.pay)}</td> : null}
                    </tr>
                ))}
            </tbody>
        </table>
    )}</Paged>
)

/**
 * Posts a month from the clock's file. The file is read here, the server
 * counts it, and nothing is stored until the figures have been seen.
 *
 * labels: the headings set in Settings, Payroll Labels. last: the columns and
 * format of the latest post, so a clock's file is mapped once.
 * onPost(body) and onRequest(body, check) return a sentence when they fail.
 */
const AttendanceImport = ({ ask, labels, last, approver, pay, maxRows, years, onPost, onRequest, onClose }) => {
    const [file, setFile] = useState(null)
    const [columns, setColumns] = useState(NO_COLUMNS)
    const [format, setFormat] = useState('fmt2')
    const [period, setPeriod] = useState({ month: '', year: '' })
    const [check, setCheck] = useState(null)
    const [busy, setBusy] = useState('')
    const [problem, setProblem] = useState('')
    const [tab, setTab] = useState('people')
    const [query, setQuery] = useState('')
    const [asking, setAsking] = useState(false)
    const [round, setRound] = useState(0)
    const asked = useRef(0)
    // Counting again can be interrupted by another choice. Reading and sending cannot.
    const working = !!busy && busy !== COUNTING

    const choose = async (event) => {
        const chosen = event.target.files?.[0]
        if (!chosen) return
        setProblem('')
        setFile(null)
        setCheck(null)
        setBusy('Reading the file...')
        try {
            const read = await readClockFile(chosen, { labels, maxRows })
            const guessed = guessColumns(read.headings, { labels, last: last?.columns })
            setColumns(guessed)
            setFormat(guessHow(read.rows, guessed))
            setPeriod(guessPeriod(read.rows.map((row) => row[guessed.date])))
            setFile(read)
        } catch (error) {
            setProblem(error.message || 'This file could not be read.')
        } finally {
            setBusy('')
            setRound((n) => n + 1) // an empty picker, so the corrected file can be chosen again
        }
    }

    const counting = useMemo(() => (file && canCount(columns, format) && period.month && period.year
        ? { ...period, format, columns, compare: format === 'times' && columns.duration ? guessFormat(file.rows.map((row) => row[columns.duration])) : undefined, rows: rowsToCount(file.rows, columns) } : null), [file, columns, format, period])
    // Counted again whenever a choice changes. Only the latest answer is kept.
    useEffect(() => {
        const turn = asked.current + 1
        asked.current = turn
        if (!counting) { setCheck(null); return undefined }
        setBusy(COUNTING)
        const timer = setTimeout(async () => {
            const resp = await ask('attendance/check', counting)
            if (asked.current !== turn) return
            setBusy('')
            if (resp.err || !resp.people) { setCheck(null); setProblem(resp.mess || 'The file could not be counted. Check the connection and try again.'); return }
            setProblem('')
            setCheck(resp)
        }, 200)
        return () => clearTimeout(timer)
        // ask is remade on every render of the page.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [counting])

    const send = async () => {
        setAsking(false)
        setProblem('')
        setBusy(approver ? 'Posting...' : 'Sending for approval...')
        const failed = approver ? await onPost({ ...counting, compare: undefined, record: file.rows }) : await onRequest({ ...counting, compare: undefined, record: file.rows }, check)
        setBusy('')
        if (failed) setProblem(failed)
    }

    const months = monthText(period)
    const notes = check?.notes
    const total = (field) => (check?.people || []).reduce((sum, person) => sum + Number(person[field] || 0), 0)
    const unlisted = (check?.people || []).filter((person) => !person.listed)
    const noSalary = (check?.people || []).filter((person) => person.noSalary)
    const words = keyOf(query).split(/\s+/).filter(Boolean)
    const found = (list) => list.filter((person) => { const text = keyOf(`${person.id} ${person.name} ${person.department}`); return words.every((word) => text.includes(word)) })
    const column = (key, label, hint, optional = false) => (
        <Field label={label} hint={hint}>
            <select value={columns[key]} disabled={working} onChange={(event) => setColumns((current) => ({ ...current, [key]: event.target.value }))}>
                <option value=''>{optional ? 'Not in the file' : 'Choose a column'}</option>
                {file.headings.map((heading) => <option key={heading} value={heading}>{heading}</option>)}
            </select>
        </Field>
    )
    const sample = (key) => { const values = columns[key] ? [...new Set(file.rows.map((row) => row[columns[key]]).filter(Boolean))].slice(0, 3) : []; return values.length ? `For example ${values.join(', ')}` : undefined }
    const ready = check && !busy && !check.same

    return (
        <>
            <SlideOver
                wide
                className='ux-import att-import'
                title='Post attendance'
                subtitle={approver ? 'From your clock\'s Excel file. Nothing is saved until you press Post.' : 'From your clock\'s Excel file. It is sent to be approved, then posted.'}
                onClose={() => { if (!working) onClose() }}
                footer={(
                    <>
                        <Button disabled={working} onClick={onClose}>Cancel</Button>
                        <Button variant='primary' disabled={!ready} onClick={() => (check.posts.length ? setAsking(true) : send())}>{approver ? `Post ${months || 'attendance'}` : 'Send for approval'}</Button>
                    </>
                )}
            >
                <section className='ux-import-step'>
                    <h3 className='ux-section'>1. Choose the file from your clock</h3>
                    <p className='ux-note'>It needs a row of headings, with the employee ID and the hours worked each day. No clock? Fill in the template.</p>
                    <div className='att-choose'>
                        <Field label='Excel or CSV file' hint={`Up to ${maxRows.toLocaleString()} rows and 5 MB. Files with macros or passwords are refused.`}>
                            <input key={round} type='file' accept='.xlsx,.xls,.csv' disabled={working} onChange={choose} />
                        </Field>
                        <Button onClick={() => downloadTemplate(TEMPLATE, TEMPLATE_WORDS).catch(() => setProblem('The template could not be made. Reload the page and try again.'))}><IoDownloadOutline /> Download template</Button>
                    </div>
                </section>
                {problem ? <div className='ux-message'><Notice tone='warn' title='This needs your attention'><span role='alert'>{problem}</span></Notice></div> : null}
                {file ? (
                    <section className='ux-import-step'>
                        <h3 className='ux-section'>2. Say what is in it</h3>
                        <p className='ux-note'>{file.name}, {countOf(file.rows.length, 'row', 'rows')}. These were worked out from the headings. Change any that is wrong.</p>
                        <div className='ux-grid att-map'>
                            <Field label='Month'>
                                <select value={period.month} onChange={(event) => setPeriod((current) => ({ ...current, month: event.target.value }))}>
                                    {MONTHS.map((name) => <option key={name} value={name}>{proper(name)}</option>)}
                                </select>
                            </Field>
                            <Field label='Year'>
                                <select value={period.year} onChange={(event) => setPeriod((current) => ({ ...current, year: event.target.value }))}>
                                    {[...new Set([period.year, ...years])].sort().reverse().map((year) => <option key={year} value={year}>{year}</option>)}
                                </select>
                            </Field>
                            {column('id', 'Employee ID column', sample('id'))}
                            <Field label='How the hours are worked out'>
                                <select value={format} onChange={(event) => setFormat(event.target.value)}>{FORMATS.map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select>
                            </Field>
                            {format === 'times' ? <>{column('in', 'Check-in column', sample('in'))}{column('out', 'Check-out column', sample('out'))}</> : column('duration', 'Hours worked column', sample('duration'))}
                            {column('date', 'Date column', 'Used to find repeated days and other months.', true)}
                            {column('name', 'Name column', 'Shown for anyone not on the employee list.', true)}
                        </div>
                    </section>
                ) : null}
                {busy ? <Loading label={busy.replace(/\.+$/, '')} rows={check ? 1 : 4} /> : null}
                {check ? (
                    <section className='ux-import-step' aria-busy={!!busy}>
                        <h3 className='ux-section'>3. Check the figures</h3>
                        <p className='ux-note' role='status'>{peopleText(check.people.length)}, {figure(total('days'))} days and {figure(total('hours'))} hours{pay ? `, ${money(total('pay'))} in pay` : ''}. 5 hours or more counts as a day, and 1 to 5 hours as half a day.</p>
                        {check.same ? <div className='ux-message'><Notice tone='warn' title='This is already posted'>{check.same} has the same people with the same days for {months}.</Notice></div> : null}
                        {!check.same && check.posts.length ? <div className='ux-message'><Notice tone='warn' title={`${months} already has attendance`}>{check.posts.map((post) => `${post.documentNo || `No. ${post.no}`} with ${peopleText(post.people)}`).join(', ')}. Posting this adds to it, and Payroll counts both.</Notice></div> : null}
                        {format === 'minutes' ? <div className='ux-message'><Notice title='Counted as minutes'>Most of the figures are above 24, so they cannot be hours in a day. If they are, choose Hours above.</Notice></div> : null}
                        {check.other && Math.abs(check.other.hours - total('hours')) > total('hours') * 0.05 ? <div className='ux-message'><Notice title={`The ${columns.duration} column says something else`}>It comes to {figure(check.other.hours)} hours and {figure(check.other.days)} days. The time between checking in and checking out is used, because that column changes meaning with the clock's settings.</Notice></div> : null}
                        {notes.oneTime ? <div className='ux-message'><Notice tone='warn' title={`${countOf(notes.oneTime, 'row has', 'rows have')} only a check-in or only a check-out`}>They count as no time worked. If the person was there, put the missing time in the file and choose it again.</Notice></div> : null}
                        {notes.over24 ? <div className='ux-message'><Notice tone='warn' title={`${countOf(notes.over24, 'row has', 'rows have')} more than 24 hours in a day`}>Check how the hours are written{format === 'minutes' ? '' : '. They may be minutes'}.</Notice></div> : null}
                        {notes.unreadable ? <div className='ux-message'><Notice tone='warn' title={`${countOf(notes.unreadable, 'row', 'rows')} could not be read as hours`}>They count as no time worked. Check the hours column and how it is written.</Notice></div> : null}
                        {notes.otherMonth ? <div className='ux-message'><Notice tone='warn' title={`${countOf(notes.otherMonth, 'row is', 'rows are')} dated outside ${months}`}>They are counted all the same. Check the month, or take them out of the file.</Notice></div> : null}
                        {notes.repeated ? <div className='ux-message'><Notice tone='warn' title={`${countOf(notes.repeated, 'row repeats', 'rows repeat')} a person and a date`}>Each one counts as another day. That is right for two shifts, and wrong if the file has the day twice.</Notice></div> : null}
                        {unlisted.length ? <div className='ux-message'><Notice tone='warn' title={`${countOf(unlisted.length, 'ID is', 'IDs are')} not on the employee list`}>{unlisted.slice(0, 6).map((person) => `${person.id}${person.name ? ` ${person.name}` : ''}`).join(', ')}{unlisted.length > 6 ? ` and ${unlisted.length - 6} more` : ''}. They are kept on the record without pay.</Notice></div> : null}
                        {noSalary.length ? <div className='ux-message'><Notice tone='warn' title={`${peopleText(noSalary.length)} ${noSalary.length === 1 ? 'has' : 'have'} no salary on record`}>{noSalary.slice(0, 6).map((person) => person.name || person.id).join(', ')}{noSalary.length > 6 ? ` and ${noSalary.length - 6} more` : ''}. The accounts show nothing for their days until a salary is added on the Employees page, and the month cannot be closed before that. Their pay is filled in as soon as it is added.</Notice></div> : null}
                        {!pay && check.withoutSalary ? <div className='ux-message'><Notice tone='warn' title={`${peopleText(check.withoutSalary)} ${check.withoutSalary === 1 ? 'has' : 'have'} no salary on record`}>Tell whoever runs payroll. The accounts show nothing for their days until a salary is added.</Notice></div> : null}
                        {notes.withoutId ? <p className='ux-note'>{countOf(notes.withoutId, 'row has', 'rows have')} no employee ID and {notes.withoutId === 1 ? 'is' : 'are'} left out. Clocks often end with one for the totals.</p> : null}
                        <Tabs label='People in the file' items={[{ key: 'people', label: `In the file (${check.people.length})` }, { key: 'missing', label: `Staff not in it (${check.missing.length})` }]} value={tab} onChange={setTab} />
                        <div className='ux-toolbar'><SearchBox label='Search by name, ID or department' value={query} onChange={(event) => setQuery(event.target.value)} /></div>
                        <div className='ux-card ux-import-rows'>
                            {tab === 'people' ? (found(check.people).length ? <People people={found(check.people)} pay={pay} resetKey={query} /> : <Empty title='Nothing matches' />)
                                : found(check.missing).length ? (
                                    <Paged rows={found(check.missing)} label='people' resetKey={query}>{(shown) => (
                                        <table className='ux-table'>
                                            <thead><tr><th>ID</th><th>Name</th><th>Department</th></tr></thead>
                                            <tbody>{shown.map((person) => <tr key={person.id}><td data-label='ID' className='ux-id'>{person.id}</td><td data-label='Name'>{person.name || '-'}</td><td data-label='Department'>{person.department || '-'}</td></tr>)}</tbody>
                                        </table>
                                    )}</Paged>
                                ) : <Empty title={query ? 'Nothing matches' : 'Everyone working that month is in the file'} />}
                        </div>
                    </section>
                ) : null}
            </SlideOver>
            {asking ? (
                <Dialog
                    title={`Post ${months} again?`}
                    onClose={() => setAsking(false)}
                    onSubmit={send}
                    footer={<><Button onClick={() => setAsking(false)}>Go back</Button><Button variant='primary' type='submit'>{approver ? 'Post it as well' : 'Send it as well'}</Button></>}
                >
                    <p>It already has attendance for {peopleText(check.posts.reduce((sum, post) => sum + post.people, 0))}. This one adds to it, which is right for a late sheet or another branch. Anyone on both is paid for both.</p>
                </Dialog>
            ) : null}
        </>
    )
}

export default AttendanceImport
