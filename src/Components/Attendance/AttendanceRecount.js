import { useEffect, useMemo, useRef, useState } from 'react'
import { Button, Dialog, Field, LoadFailed, Loading, Notice, Paged, Tag } from '../Shared/ui/kit'
import { FORMATS, canCount, countOf, figure, guessColumns, guessFormat, guessHow, money, peopleText } from './attendanceFields'

const PLACES = [['id', 'Employee ID column'], ['in', 'Check-in column'], ['out', 'Check-out column'], ['duration', 'Hours worked column']]

/**
 * Counts a posted month again from the clock's own rows, for one that was read
 * the wrong way. The old and new figures are shown side by side, and nothing
 * changes until one of the two is chosen.
 */
const AttendanceRecount = ({ ask, post, pay, title, onDone, onClose }) => {
    const [sheet, setSheet] = useState(null)
    const [columns, setColumns] = useState({})
    const [format, setFormat] = useState('')
    const [scope, setScope] = useState('hours')
    const [result, setResult] = useState(null)
    const [failed, setFailed] = useState('')
    const [problem, setProblem] = useState('')
    const [busy, setBusy] = useState(false)
    const turn = useRef(0)

    const load = async () => {
        setFailed('')
        const resp = await ask('attendance/rows', { no: post.no })
        if (resp.err || !resp.rows) { setFailed(resp.mess || 'The clock\'s rows could not be loaded. Check the connection and try again.'); return }
        const rows = resp.rows.map((row) => Object.fromEntries(resp.headings.map((heading, index) => [heading, String(row[index] ?? '')])))
        const guessed = guessColumns(resp.headings, { last: resp.columns })
        setSheet({ headings: resp.headings, rows })
        setColumns(guessed)
        setFormat(guessHow(rows, guessed))
    }
    useEffect(() => { load() }, []) // eslint-disable-line react-hooks/exhaustive-deps

    const body = useMemo(() => (sheet && canCount(columns, format) ? { no: post.no, columns, format } : null), [sheet, columns, format, post.no])
    useEffect(() => {
        const mine = turn.current + 1
        turn.current = mine
        setResult(null)
        if (!body) return
        ask('attendance/recount', body).then((resp) => {
            if (turn.current !== mine) return
            if (resp.err || !resp.people) setProblem(resp.mess || 'It could not be counted. Please try again.')
            else { setProblem(''); setResult(resp) }
        })
        // ask is remade on every render of the page.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [body])

    const apply = async () => {
        if (busy || !result) return
        setBusy(true)
        setProblem('')
        const resp = await ask('attendance/recount', { ...body, apply: true, scope })
        setBusy(false)
        if (resp.err || !resp.applied) setProblem(resp.mess || 'It could not be saved. Please try again.')
        else onDone()
    }
    const sum = (field) => (result?.people || []).reduce((total, person) => total + Number(person[field] || 0), 0)
    const saved = (result?.people || []).filter((person) => person.saved).length
    const choice = (value, label, note, disabled = false) => (
        <label className={`ux-check${disabled ? ' is-disabled' : ''}`}>
            <input type='radio' name='scope' value={value} checked={scope === value} disabled={disabled || busy} onChange={() => setScope(value)} />
            <span>{label}<small>{note}</small></span>
        </label>
    )
    const shown = PLACES.filter(([key]) => key === 'id' || (format === 'times' ? key === 'in' || key === 'out' : key === 'duration'))

    return (
        <Dialog
            wide
            title={`Recount the hours of ${title}`}
            onClose={() => { if (!busy) onClose() }}
            onSubmit={apply}
            footer={<><Button disabled={busy} onClick={onClose}>Cancel</Button><Button variant='primary' type='submit' disabled={busy || !result?.mayApply || (scope === 'all' && !!result?.locked)}>{busy ? 'Saving...' : scope === 'all' ? 'Save hours, days and pay' : 'Save the hours'}</Button></>}
        >
            {failed ? <LoadFailed onRetry={load}>{failed}</LoadFailed> : !sheet ? <Loading label={'Loading the clock\'s rows'} rows={4} /> : (
                <>
                    {problem ? <div className='ux-message'><Notice tone='warn'><span role='alert'>{problem}</span></Notice></div> : null}
                    <div className='ux-grid'>
                        <Field wide label='How the hours are worked out'>
                            <select value={format} disabled={busy} onChange={(event) => setFormat(event.target.value)}>{FORMATS.map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select>
                        </Field>
                        {shown.map(([key, label]) => (
                            <Field key={key} label={label}>
                                <select value={columns[key] || ''} disabled={busy} onChange={(event) => { const { value } = event.target; const next = { ...columns, [key]: value }; setColumns(next); if (key === 'duration') setFormat(guessFormat(sheet.rows.map((row) => row[value]))) }}>
                                    <option value=''>Choose a column</option>
                                    {sheet.headings.map((heading) => <option key={heading} value={heading}>{heading}</option>)}
                                </select>
                            </Field>
                        ))}
                    </div>
                    {!body ? <p className='ux-note'>Choose the columns to see the new figures.</p> : !result ? (problem ? null : <Loading label='Counting' rows={3} />) : (
                        <>
                            <dl className='ux-facts att-facts'>
                                <div><dt>Hours</dt><dd>{figure(sum('hoursBefore'))} now, <b>{figure(sum('hours'))}</b> counted again</dd></div>
                                <div><dt>Days</dt><dd>{figure(sum('daysBefore'))} now, <b>{figure(sum('days'))}</b> counted again</dd></div>
                                {pay ? <div><dt>Pay for the days</dt><dd>{money(sum('payBefore'))} now, <b>{money(sum('pay'))}</b> counted again</dd></div> : null}
                                {result.notes.oneTime ? <div><dt>Only one time on the row</dt><dd>{countOf(result.notes.oneTime, 'row', 'rows')}, counted as no time</dd></div> : null}
                            </dl>
                            <div className='ux-card att-recount-rows'>
                                <Paged rows={result.people} size={10} label='people'>{(page) => (
                                    <table className='ux-table'>
                                        <thead><tr><th>Person</th><th>Hours now</th><th>Counted</th><th>Days now</th><th>Counted</th>{pay ? <><th>Pay now</th><th>Counted</th></> : null}</tr></thead>
                                        <tbody>
                                            {page.map((person) => (
                                                <tr key={person.id}>
                                                    <td>{person.name || person.id}{person.found ? null : <Tag tone='bad'>Not in the file</Tag>}</td>
                                                    <td data-label='Hours now'>{figure(person.hoursBefore)}</td>
                                                    <td data-label='Hours counted'><b>{figure(person.hours)}</b></td>
                                                    <td data-label='Days now'>{figure(person.daysBefore)}</td>
                                                    <td data-label='Days counted'>{person.days === person.daysBefore ? figure(person.days) : <b>{figure(person.days)}</b>}</td>
                                                    {pay ? <><td data-label='Pay now'>{person.payBefore === null ? '-' : money(person.payBefore)}</td><td data-label='Pay counted'>{money(person.pay)}</td></> : null}
                                                </tr>
                                            ))}
                                        </tbody>
                                    </table>
                                )}</Paged>
                            </div>
                            {result.mayApply ? (
                                <fieldset className='ux-choice'>
                                    <legend>What to change</legend>
                                    {choice('hours', 'The hours only', 'Days and pay stay as they are. For a month that is already paid.')}
                                    {choice('all', 'Hours, days and pay', result.locked ? 'The accounts are closed for this month, so its days and pay cannot change.' : `The accounts follow the new pay.${saved ? ` ${peopleText(saved)} with a saved pay slip get a new net pay.` : ''}`, !!result.locked)}
                                </fieldset>
                            ) : <p className='ux-note'>Someone who approves attendance can save this.</p>}
                        </>
                    )}
                </>
            )}
        </Dialog>
    )
}

export default AttendanceRecount
