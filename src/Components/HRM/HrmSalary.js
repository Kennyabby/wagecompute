import { useEffect, useMemo, useState } from 'react'
import { IoAdd, IoRefreshOutline } from 'react-icons/io5'
import { Button, Card, Dialog, Empty, Field, LoadFailed, Loading, Notice, Paged, Tabs, TableRoom } from '../Shared/ui/kit'
import { useKept } from '../Shared/ui/place'
import { askedView, countOf, hasRole, holds, naira, showDay, todayInLagos } from './hrmShared'

// Salary and tax (plan 7.3, appendix Y): how a gross is split, the pension
// formulas, the PAYE bands, structures by level, exceptions for one person,
// and a preview of PAYE anyone in HRM can use.
const VIEWERS = ['super_admin', 'hr_admin', 'finance_manager']

const Preview = ({ ask, housing }) => {
    const [gross, setGross] = useState('')
    const [level, setLevel] = useState('')
    const [result, setResult] = useState(null)
    const [problem, setProblem] = useState('')
    const run = async () => {
        setProblem('')
        const resp = await ask('hrm/salary/preview', { gross, housingLevel: level })
        if (resp.err) { setProblem(resp.mess || 'It could not be worked out.'); setResult(null); return }
        setResult(resp)
    }
    return (
        <Card title='Work out PAYE' description='Any monthly gross, step by step, with the rules in force now.'>
            <form className='ux-grid' onSubmit={(event) => { event.preventDefault(); run() }}>
                <Field label='Monthly gross (NGN)'><input type='number' min='0' step='0.01' value={gross} onChange={(event) => setGross(event.target.value)} /></Field>
                <Field label='Housing cost level'>
                    <select value={level} onChange={(event) => setLevel(event.target.value)}>
                        <option value=''>None (no rent relief)</option>
                        {housing.map((entry) => <option key={entry.id} value={entry.id}>{entry.name}</option>)}
                    </select>
                </Field>
                <div className='hrm-form-end'><Button variant='primary' type='submit' disabled={gross === ''}>Work it out</Button></div>
            </form>
            {problem ? <Notice tone='warn'>{problem}</Notice> : null}
            {result ? (
                <div className='hrm-preview'>
                    <ol className='hrm-steps'>{result.steps.map((step) => <li key={step}>{step}</li>)}</ol>
                    <p><strong>Net salary: {naira(result.tax.netSalary)} a month.</strong> Company pension, recorded only: {naira(result.tax.companyPensionMonthly)} a month.</p>
                </div>
            ) : null}
        </Card>
    )
}

const Rules = ({ ask, say, setup, onSaved }) => {
    const [parts, setParts] = useState(setup.components.filter((part) => part.key !== 'basic'))
    const [formulas, setFormulas] = useState(setup.formulas)
    const [bands, setBands] = useState(setup.bands.map((band) => ({ upTo: band.upTo ?? '', rate: band.rate })))
    const [cap, setCap] = useState(setup.reliefCap)
    const [problem, setProblem] = useState('')
    const [busy, setBusy] = useState('')
    const can = setup.canChange

    const send = async (path, body, done) => {
        setBusy(done)
        setProblem('')
        const resp = await ask(path, body)
        setBusy('')
        if (resp.err) { setProblem(resp.mess || 'It could not be saved.'); return false }
        say(`${done} Run Recompute so saved salaries follow it.`)
        onSaved()
        return true
    }
    const recompute = async () => {
        setBusy('Recomputing...')
        const resp = await ask('hrm/salary/recompute', {})
        setBusy('')
        if (resp.err) { setProblem(resp.mess || 'It could not be recomputed.'); return }
        say(`${countOf(resp.changed, 'salary row', 'salary rows')} worked out again.${resp.problems?.length ? ` ${resp.problems.length} could not be: ${resp.problems.slice(0, 3).join('; ')}` : ''}`)
    }
    const setPart = (key, change) => setParts((now) => now.map((part) => (part.key === key ? { ...part, ...change } : part)))
    const setBand = (index, change) => setBands((now) => now.map((band, at) => (at === index ? { ...band, ...change } : band)))

    return (
        <>
            {problem ? <div className='ux-message'><Notice tone='warn' title='This needs your attention'><span role='status'>{problem}</span></Notice></div> : null}
            <Card
                title='How a gross is split'
                description='Each part is a percentage of the gross or a formula using gross. Basic is whatever is left.'
                footer={can ? <Button variant='primary' disabled={!!busy} onClick={() => send('hrm/salary/components/save', { components: parts }, 'Salary components saved.')}>Save the components</Button> : null}
            >
                <fieldset className='ux-form' disabled={!can || !!busy}>
                    <TableRoom>
                        <table className='ux-table'>
                            <thead><tr><th>Part</th><th>Worked out as</th><th>Value</th></tr></thead>
                            <tbody>
                                {parts.map((part) => (
                                    <tr key={part.key}>
                                        <td>{part.label}</td>
                                        <td>
                                            <select className='ux-input' aria-label={`${part.label}: worked out as`} value={part.kind} onChange={(event) => setPart(part.key, { kind: event.target.value })}>
                                                <option value='percent'>Percentage of gross</option>
                                                <option value='formula'>Formula</option>
                                            </select>
                                        </td>
                                        <td>
                                            {part.kind === 'percent'
                                                ? <input className='ux-input' aria-label={`${part.label} percentage`} type='number' min='0' max='100' step='0.01' value={part.value} onChange={(event) => setPart(part.key, { value: event.target.value })} />
                                                : <input className='ux-input' aria-label={`${part.label} formula`} maxLength={1000} placeholder='MIN(0.1 * gross, 60000)' value={part.formula} onChange={(event) => setPart(part.key, { formula: event.target.value })} />}
                                        </td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </TableRoom>
                    <p className='ux-note'>Formulas can use + - * / and brackets, comparisons, and {setup.functions.join(', ')}.</p>
                </fieldset>
            </Card>
            <Card
                title='Pension formulas'
                description={`They can use ${setup.figures.pay.join(', ')}. Company pension is recorded and never taken from pay.`}
                footer={can ? (
                    <Button variant='primary' disabled={!!busy} onClick={async () => {
                        const first = await send('hrm/salary/formulas/save', { type: 'pension', formula: formulas.pension }, 'Pension formula saved.')
                        if (first) await send('hrm/salary/formulas/save', { type: 'company_pension', formula: formulas.company_pension }, 'Pension formulas saved.')
                    }}>Save the formulas</Button>
                ) : null}
            >
                <fieldset className='ux-form' disabled={!can || !!busy}>
                    <div className='ux-grid'>
                        {Object.keys(setup.formulaLabels).map((type) => (
                            <Field key={type} wide label={setup.formulaLabels[type]} hint={`Default: ${setup.defaults.formulas[type]}`}>
                                <input maxLength={1000} value={formulas[type] || ''} onChange={(event) => setFormulas({ ...formulas, [type]: event.target.value })} />
                            </Field>
                        ))}
                    </div>
                </fieldset>
            </Card>
            <Card
                title='PAYE bands'
                description='Yearly taxable income is taxed tier by tier. The last band covers everything above the one before.'
                footer={can ? <Button variant='primary' disabled={!!busy} onClick={() => send('hrm/salary/bands/save', { bands: bands.map((band, index) => ({ upTo: index === bands.length - 1 ? null : band.upTo, rate: band.rate })), reliefCap: cap }, 'PAYE bands saved.')}>Save the bands</Button> : null}
            >
                <fieldset className='ux-form' disabled={!can || !!busy}>
                    <TableRoom>
                        <table className='ux-table'>
                            <thead><tr><th>Band</th><th>Up to a yearly (NGN)</th><th>Rate (%)</th><th aria-label='Remove' /></tr></thead>
                            <tbody>
                                {bands.map((band, index) => (
                                    <tr key={index}>
                                        <td>{index + 1}</td>
                                        <td>{index === bands.length - 1 ? 'Everything above' : <input className='ux-input' aria-label={`Band ${index + 1} top`} type='number' min='0' value={band.upTo} onChange={(event) => setBand(index, { upTo: event.target.value })} />}</td>
                                        <td><input className='ux-input' aria-label={`Band ${index + 1} rate`} type='number' min='0' max='100' step='0.01' value={band.rate} onChange={(event) => setBand(index, { rate: event.target.value })} /></td>
                                        <td className='is-end'>{can && bands.length > 1 ? <Button small variant='quiet' onClick={() => setBands(bands.filter((_, at) => at !== index))}>Remove</Button> : null}</td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </TableRoom>
                    {can ? <Button small onClick={() => setBands([...bands.slice(0, -1), { upTo: '', rate: '' }, bands[bands.length - 1]])}><IoAdd /> Add a band</Button> : null}
                    <div className='ux-grid'>
                        <Field label='Most rent relief in a year (NGN)' hint='Rent relief comes from the housing cost level and never goes above this.'>
                            <input type='number' min='0' value={cap} onChange={(event) => setCap(event.target.value)} />
                        </Field>
                    </div>
                </fieldset>
            </Card>
            {can ? (
                <Card title='Recompute saved salaries' description='Works every saved salary row and exception out again with the rules above. A breakdown entered by hand keeps its parts.'>
                    <Button disabled={!!busy} onClick={recompute}><IoRefreshOutline /> {busy === 'Recomputing...' ? busy : 'Recompute now'}</Button>
                </Card>
            ) : null}
        </>
    )
}

const Structures = ({ me, ask, say, levels }) => {
    const [rows, setRows] = useState(null)
    const [problem, setProblem] = useState('')
    const [editing, setEditing] = useState(null)
    const can = holds(me, 'salary_config_management')
    const names = useMemo(() => new Map(levels.map((entry) => [entry.id, entry.name])), [levels])
    const refresh = async () => {
        const resp = await ask('hrm/salary/structures/list', {})
        if (resp.err) { setProblem(resp.mess || 'They could not be loaded.'); return }
        setRows(resp.rows)
    }
    useEffect(() => { refresh() }, []) // eslint-disable-line react-hooks/exhaustive-deps
    const save = async () => {
        const resp = await ask('hrm/salary/structures/save', editing)
        if (resp.err) { setEditing({ ...editing, problem: resp.mess || 'It could not be saved.' }); return }
        setEditing(null)
        say('Salary structure saved.')
        setRows(resp.rows)
    }
    const remove = async (row) => {
        const resp = await ask('hrm/salary/structures/remove', { id: row.id })
        if (resp.err) { say(resp.mess || 'It could not be removed.', 'error'); return }
        say('Removed. Months that used it keep their figures.')
        refresh()
    }
    return (
        <Card
            title='Salary structures by level'
            description='The gross for everyone on a level who has no salary row or exception of their own.'
            actions={can ? <Button small onClick={() => setEditing({ levelId: levels[0]?.id || '', effectiveDate: todayInLagos(), gross: '' })}><IoAdd /> Add a structure</Button> : null}
            flush
        >
            {problem ? <LoadFailed onRetry={refresh}>{problem}</LoadFailed> : !rows ? <Loading label='Loading the structures' rows={3} /> : !rows.length ? <Empty title='No structures yet'>{can ? 'Add one for each level that has a standard pay.' : null}</Empty> : (
                <TableRoom>
                    <table className='ux-table'>
                        <thead><tr><th>Level</th><th>From</th><th>Monthly gross</th><th>Basic</th><th>Housing</th><th>Transport</th><th aria-label='Actions' /></tr></thead>
                        <tbody>
                            {rows.map((row) => (
                                <tr key={row.id}>
                                    <td>{names.get(row.levelId) || 'Archived level'}</td>
                                    <td className='ux-date'>{showDay(row.effectiveDate)}</td>
                                    <td>{naira(row.gross)}</td>
                                    <td>{naira(row.components?.basic)}</td>
                                    <td>{naira(row.components?.housing)}</td>
                                    <td>{naira(row.components?.transport)}</td>
                                    <td className='is-end'>{can ? <><Button small onClick={() => setEditing({ id: row.id, levelId: row.levelId, effectiveDate: row.effectiveDate, gross: row.gross })}>Edit</Button><Button small variant='quiet' onClick={() => remove(row)}>Remove</Button></> : null}</td>
                                </tr>
                            ))}
                        </tbody>
                    </table>
                </TableRoom>
            )}
            {editing ? (
                <Dialog
                    title={editing.id ? 'Change the structure' : 'Add a salary structure'}
                    onClose={() => setEditing(null)}
                    onSubmit={save}
                    footer={<><Button onClick={() => setEditing(null)}>Cancel</Button><Button variant='primary' type='submit'>Save</Button></>}
                >
                    {editing.problem ? <Notice tone='warn'>{editing.problem}</Notice> : null}
                    <div className='ux-grid'>
                        <Field label='Level'><select value={editing.levelId} onChange={(event) => setEditing({ ...editing, levelId: event.target.value })}>{levels.map((entry) => <option key={entry.id} value={entry.id}>{entry.name}</option>)}</select></Field>
                        <Field label='From'><input type='date' value={editing.effectiveDate} onChange={(event) => setEditing({ ...editing, effectiveDate: event.target.value })} /></Field>
                        <Field label='Monthly gross (NGN)' hint='Inside the range the level allows.'><input type='number' min='0' step='0.01' value={editing.gross} onChange={(event) => setEditing({ ...editing, gross: event.target.value })} /></Field>
                    </div>
                </Dialog>
            ) : null}
        </Card>
    )
}

const Exceptions = ({ me, ask, say }) => {
    const [rows, setRows] = useState(null)
    const [people, setPeople] = useState([])
    const [picked, setPicked] = useState([])
    const [problem, setProblem] = useState('')
    const [adding, setAdding] = useState(null)
    const can = holds(me, 'employee_salary_override_management')
    const refresh = async () => {
        const [resp, list] = await Promise.all([ask('hrm/salary/exceptions/list', {}), ask('hrm/employees/picker', {})])
        if (resp.err) { setProblem(resp.mess || 'They could not be loaded.'); return }
        setRows(resp.rows)
        setPeople(list.rows || [])
    }
    useEffect(() => { refresh() }, []) // eslint-disable-line react-hooks/exhaustive-deps
    const names = useMemo(() => new Map(people.map((person) => [person.i_d, person.name])), [people])
    const save = async () => {
        const resp = await ask('hrm/salary/exceptions/save', adding)
        if (resp.err) { setAdding({ ...adding, problem: resp.mess || 'It could not be saved.' }); return }
        setAdding(null)
        say('Exception saved. It replaces any earlier one for this person.')
        refresh()
    }
    const remove = async () => {
        const resp = await ask('hrm/salary/exceptions/remove', { ids: picked })
        if (resp.err) { say(resp.mess || 'They could not be removed.', 'error'); return }
        setPicked([])
        say(`${countOf(resp.removed, 'exception', 'exceptions')} removed. They stay on record.`)
        refresh()
    }
    return (
        <Card
            title='Salary exceptions'
            description='A gross for one person in place of their level structure, until a salary row starts.'
            actions={can ? <>{picked.length ? <Button small onClick={remove}>Remove {picked.length}</Button> : null}<Button small onClick={() => setAdding({ employeeId: '', gross: '', note: '' })}><IoAdd /> Add an exception</Button></> : null}
            flush
        >
            {problem ? <LoadFailed onRetry={refresh}>{problem}</LoadFailed> : !rows ? <Loading label='Loading the exceptions' rows={3} /> : !rows.length ? <Empty title='No exceptions' /> : (
                <Paged rows={rows} label='exceptions' keepAs='exceptions'>{(page) => (
                    <TableRoom>
                        <table className='ux-table'>
                            <thead><tr>{can ? <th aria-label='Choose' /> : null}<th>Employee</th><th>Monthly gross</th><th>PAYE</th><th>Net</th><th>Note</th><th>Added</th></tr></thead>
                            <tbody>
                                {page.map((row) => (
                                    <tr key={row.id}>
                                        {can ? <td><input type='checkbox' aria-label={`Choose the exception for ${names.get(row.employeeId) || row.employeeId}`} checked={picked.includes(row.id)} onChange={(event) => setPicked((now) => (event.target.checked ? [...now, row.id] : now.filter((id) => id !== row.id)))} /></td> : null}
                                        <td>{names.get(row.employeeId) ? `${names.get(row.employeeId)} (${row.employeeId})` : row.employeeId}</td>
                                        <td>{naira(row.gross)}</td>
                                        <td>{naira(row.payeMonthly)}</td>
                                        <td>{naira(row.netSalary)}</td>
                                        <td>{row.note || '-'}</td>
                                        <td className='ux-date'>{showDay(row.createdAt)}</td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </TableRoom>
                )}</Paged>
            )}
            {adding ? (
                <Dialog
                    title='Add a salary exception'
                    onClose={() => setAdding(null)}
                    onSubmit={save}
                    footer={<><Button onClick={() => setAdding(null)}>Cancel</Button><Button variant='primary' type='submit' disabled={!adding.employeeId}>Save</Button></>}
                >
                    {adding.problem ? <Notice tone='warn'>{adding.problem}</Notice> : null}
                    <div className='ux-grid'>
                        <Field wide label='Employee'>
                            <select value={adding.employeeId} onChange={(event) => setAdding({ ...adding, employeeId: event.target.value })}>
                                <option value=''>Choose someone</option>
                                {people.map((person) => <option key={person.i_d} value={person.i_d}>{person.name} ({person.i_d})</option>)}
                            </select>
                        </Field>
                        <Field label='Monthly gross (NGN)'><input type='number' min='0' step='0.01' value={adding.gross} onChange={(event) => setAdding({ ...adding, gross: event.target.value })} /></Field>
                        <Field wide label='Note (optional)'><input maxLength={200} value={adding.note} onChange={(event) => setAdding({ ...adding, note: event.target.value })} /></Field>
                    </div>
                </Dialog>
            ) : null}
        </Card>
    )
}

const HrmSalary = ({ me, ask, say }) => {
    const readsRules = holds(me, 'payroll_formula_management') || hasRole(me, ...VIEWERS)
    const readsStructures = holds(me, 'salary_config_management') || hasRole(me, ...VIEWERS)
    const readsExceptions = holds(me, 'employee_salary_override_management') || hasRole(me, ...VIEWERS)
    const parts = [
        { key: 'preview', label: 'Work out PAYE' },
        ...(readsRules ? [{ key: 'rules', label: 'Components, pension and bands' }] : []),
        ...(readsStructures ? [{ key: 'structures', label: 'Structures by level' }] : []),
        ...(readsExceptions ? [{ key: 'exceptions', label: 'Exceptions' }] : []),
    ]
    const [part, setPart] = useKept('salaryPart', askedView('salary', parts, parts[1]?.key || 'preview'))
    const [setup, setSetup] = useState(null)
    const [lists, setLists] = useState({ levels: [], housingLevels: [] })
    const [load, setLoad] = useState('loading')
    const [problem, setProblem] = useState('')
    const refresh = async () => {
        const [rules, options] = await Promise.all([readsRules ? ask('hrm/salary/setup', {}) : null, ask('hrm/lists/options', { lists: ['levels', 'housingLevels'] })])
        if (rules?.err) { setProblem(rules.mess || ''); setLoad('failed'); return }
        setSetup(rules)
        setLists(options.lists || { levels: [], housingLevels: [] })
        setLoad('ready')
    }
    useEffect(() => { refresh() }, []) // eslint-disable-line react-hooks/exhaustive-deps
    const current = parts.some((item) => item.key === part) ? part : 'preview'

    return (
        <>
            {parts.length > 1 ? <Tabs label='Salary and tax' items={parts} value={current} onChange={setPart} /> : null}
            {load === 'loading' ? <Card><Loading label='Loading the salary rules' rows={5} /></Card>
                : load === 'failed' ? <Card><LoadFailed onRetry={() => { setLoad('loading'); refresh() }}>{problem || 'The salary rules could not be loaded.'}</LoadFailed></Card>
                    : current === 'preview' ? <Preview ask={ask} housing={lists.housingLevels || []} />
                        : current === 'rules' ? <Rules key={JSON.stringify(setup)} ask={ask} say={say} setup={setup} onSaved={refresh} />
                            : current === 'structures' ? <Structures me={me} ask={ask} say={say} levels={lists.levels || []} />
                                : <Exceptions me={me} ask={ask} say={say} />}
        </>
    )
}

export default HrmSalary
