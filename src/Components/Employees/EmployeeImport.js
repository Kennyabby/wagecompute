import { useEffect, useMemo, useState } from 'react'
import { IoDownloadOutline } from 'react-icons/io5'
import { Button, Empty, Field, LoadFailed, Loading, Notice, Paged, SlideOver, Tabs, Tag } from '../Shared/ui/kit'
import { downloadTemplate, readEmployeeFile } from './employeeSheets'

const GROUPS = [
    ['problem', 'To correct', 'bad'],
    ['add', 'New', 'good'],
    ['update', 'Changes', ''],
    ['same', 'No change', ''],
]
const people = (count) => `${count.toLocaleString()} ${count === 1 ? 'person' : 'people'}`

const ResultTable = ({ rows, resetKey }) => (
    <Paged rows={rows} label='rows' resetKey={resetKey}>{(shown) => (
        <table className='ux-table'>
            <thead><tr><th>Row</th><th>ID</th><th>Name</th><th>What happens</th></tr></thead>
            <tbody>
                {shown.map((row, index) => (
                    <tr key={`${row.line}-${index}`}>
                        <td data-label='Row'>{row.line}</td>
                        <td data-label='ID'>{row.id || '-'}</td>
                        <td data-label='Name'>{row.name || '-'}</td>
                        <td data-label='What happens' className='is-stack emp-import-what'>
                            {row.problems?.length ? row.problems.map((problem) => <div key={problem}>{problem}.</div>)
                                : row.action === 'add' ? 'Added to the list'
                                    : row.action === 'update' ? `Changes ${row.changes.join(', ')}`
                                        : 'Already the same'}
                        </td>
                    </tr>
                ))}
            </tbody>
        </table>
    )}</Paged>
)

/**
 * Import from Excel. Nothing is saved until the rows have been checked and
 * shown here, and Import is pressed.
 */
const EmployeeImport = ({ ask, onDone, onClose }) => {
    const [spec, setSpec] = useState(null)
    const [specFailed, setSpecFailed] = useState('')
    const [busy, setBusy] = useState('')
    const [problem, setProblem] = useState('')
    const [file, setFile] = useState(null) // { name, rows, ignored }
    const [plan, setPlan] = useState(null)
    const [group, setGroup] = useState('problem')
    const [changing, setChanging] = useState(false)
    const [done, setDone] = useState(null)
    const [round, setRound] = useState(0)

    const loadSpec = async () => {
        setSpecFailed('')
        const resp = await ask('employees/template', {})
        if (resp.err || !resp.columns) setSpecFailed(resp.mess || 'The import could not be opened. Check the connection and try again.')
        else setSpec(resp)
    }
    // Asked once, when the window opens.
    useEffect(() => { loadSpec() }, []) // eslint-disable-line react-hooks/exhaustive-deps

    const count = useMemo(() => Object.fromEntries(GROUPS.map(([key]) => [key, (plan || []).filter((row) => row.action === key).length])), [plan])
    const willSave = plan ? count.add + (changing ? count.update : 0) : 0

    const template = async () => {
        setProblem('')
        try { await downloadTemplate(spec) } catch (error) { setProblem('The template could not be made. Reload the page and try again.') }
    }

    const choose = async (event) => {
        const chosen = event.target.files?.[0]
        if (!chosen) return
        setProblem('')
        setPlan(null)
        setFile(null)
        setChanging(false)
        setBusy('Reading the file...')
        try {
            const read = await readEmployeeFile(chosen, spec)
            setBusy(`Checking ${people(read.rows.length)}...`)
            const resp = await ask('employees/import/check', { rows: read.rows })
            if (resp.err || !resp.rows) { setProblem(resp.mess || 'The rows could not be checked. Please try again.'); return }
            setFile({ ...read, name: chosen.name })
            setPlan(resp.rows)
            setGroup(GROUPS.find(([key]) => resp.rows.some((row) => row.action === key))?.[0] || 'problem')
        } catch (error) {
            setProblem(error.message || 'This file could not be read.')
        } finally {
            setBusy('')
            setRound((n) => n + 1) // an empty picker, so the corrected file can be chosen again
        }
    }

    const run = async () => {
        setProblem('')
        setBusy(`Importing ${people(willSave)}...`)
        const resp = await ask('employees/import', { rows: file.rows, updateExisting: changing })
        setBusy('')
        if (resp.err || resp.added === undefined) {
            setProblem(`${resp.mess || 'The import did not finish.'} Choose the file again to see what was saved. Nobody is added twice.`)
            onDone()
            return
        }
        setDone(resp)
        onDone()
    }

    const restart = () => { setDone(null); setPlan(null); setFile(null); setProblem('') }

    return (
        <SlideOver
            wide
            className='emp-import'
            title='Import employees'
            subtitle='Add people from Excel, or change many records at once. Nothing is saved until you press Import.'
            onClose={() => { if (!busy) onClose() }}
            footer={done ? (
                <><Button onClick={restart}>Import another file</Button><Button variant='primary' onClick={onClose}>Done</Button></>
            ) : (
                <>
                    <Button disabled={!!busy} onClick={onClose}>Cancel</Button>
                    <Button variant='primary' disabled={!!busy || !willSave} onClick={run}>{willSave ? `Import ${people(willSave)}` : 'Import'}</Button>
                </>
            )}
        >
            {specFailed ? <LoadFailed onRetry={loadSpec}>{specFailed}</LoadFailed>
                : !spec ? <Loading label='Opening the import' rows={4} />
                    : done ? (
                        <>
                            <Notice tone={done.notSaved?.length ? 'warn' : 'good'} title={`${people(done.added)} added${done.updated ? `, ${people(done.updated)} changed` : ''}`}>
                                <span role='status'>{done.notSaved?.length ? `${people(done.notSaved.length)} could not be saved. They are listed below.` : 'Photos can be added on each person\'s record.'}</span>
                            </Notice>
                            {done.notSaved?.length ? <div className='ux-card emp-import-rows'><ResultTable rows={done.notSaved} resetKey='done' /></div> : null}
                        </>
                    ) : (
                        <>
                            <section className='emp-import-step'>
                                <h3 className='ux-section'>1. Fill in the template</h3>
                                <p className='ux-note'>It has a guide and your own departments and positions. A file from Export also works. Photos are added on each record afterwards.</p>
                                <Button onClick={template}><IoDownloadOutline /> Download template</Button>
                            </section>
                            <section className='emp-import-step'>
                                <h3 className='ux-section'>2. Choose the filled file</h3>
                                <Field label='Excel or CSV file' hint={`Up to ${people(spec.maxRows)} and 2 MB. Files with macros or passwords are refused.`}>
                                    <input key={round} type='file' accept='.xlsx,.csv' disabled={!!busy} onChange={choose} />
                                </Field>
                            </section>
                            {problem ? <div className='emp-message'><Notice tone='warn' title='This needs your attention'><span role='alert'>{problem}</span></Notice></div> : null}
                            {busy ? <p role='status' className='ux-note'>{busy}</p> : null}
                            {plan ? (
                                <section className='emp-import-step'>
                                    <h3 className='ux-section'>3. Check what will happen</h3>
                                    <p className='ux-note'>{file.name}, {people(plan.length)}.{file.ignored.length ? ` Columns left out because they are not employee details you can import: ${file.ignored.slice(0, 8).join(', ')}${file.ignored.length > 8 ? ` and ${file.ignored.length - 8} more` : ''}.` : ''}</p>
                                    {count.problem ? <div className='emp-message'><Notice tone='warn' title={`${people(count.problem)} will be left out`}>Correct these rows in the file and choose it again, or import the others now.</Notice></div> : null}
                                    {count.update ? (
                                        <label className='ux-check'>
                                            <input type='checkbox' checked={changing} disabled={!!busy} onChange={(event) => setChanging(event.target.checked)} />
                                            <span>Also change {people(count.update)} already on the list<small>Only filled cells that differ are changed. Blank cells remove nothing.</small></span>
                                        </label>
                                    ) : null}
                                    <Tabs
                                        label='Rows in the file'
                                        items={GROUPS.filter(([key]) => count[key]).map(([key, label]) => ({ key, label: `${label} (${count[key]})` }))}
                                        value={group}
                                        onChange={setGroup}
                                    />
                                    {group === 'update' && !changing ? <p className='ux-note'><Tag>Not included</Tag> Tick the box above to save these changes.</p> : null}
                                    <div className='ux-card emp-import-rows'>
                                        {count[group] ? <ResultTable rows={plan.filter((row) => row.action === group)} resetKey={`${round}|${group}`} /> : <Empty title='Nothing here' />}
                                    </div>
                                </section>
                            ) : null}
                        </>
                    )}
        </SlideOver>
    )
}

export default EmployeeImport
