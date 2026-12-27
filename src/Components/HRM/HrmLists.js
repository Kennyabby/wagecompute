import { useEffect, useMemo, useState } from 'react'
import { IoAdd, IoArchiveOutline } from 'react-icons/io5'
import { Button, Card, Check, Dialog, Empty, Field, LoadFailed, Loading, Notice, Paged, SearchBox, SlideOver, Tabs, TableRoom, Tag } from '../Shared/ui/kit'
import { useKept } from '../Shared/ui/place'
import { askedView, countOf, holds, naira, showDay, todayInLagos } from './hrmShared'

// The organisation lists (plan appendix O). The server sends each list's
// fields, so this page draws whatever form a list has.
export const LIST_TABS = [
    { key: 'departments', label: 'Departments' },
    { key: 'designations', label: 'Positions' },
    { key: 'locations', label: 'Work locations' },
    { key: 'levels', label: 'Levels' },
    { key: 'housingLevels', label: 'Housing cost levels' },
    { key: 'banks', label: 'Banks' },
    { key: 'docTypes', label: 'Document types' },
    { key: 'leaveTypes', label: 'Leave types' },
    { key: 'holidays', label: 'Public holidays' },
]
const KEY_OF = {
    departments: 'department_management', designations: 'designation_management', locations: 'department_management', levels: 'level_management',
    housingLevels: 'housing_cost_level_management', banks: 'bank_management', docTypes: 'document_type_management', leaveTypes: 'leave_type_management', holidays: 'holiday_management',
}
// Lists finance and HR managers may read even without the key (server READERS).
const mayRead = (me, list) => holds(me, KEY_OF[list]) || (me?.roles || []).some((role) => ['super_admin', 'hr_admin', 'finance_manager'].includes(role))

const shown = (field, value, names) => {
    if (value === null || value === undefined || value === '') return '-'
    if (field.type === 'money') return naira(value)
    if (field.type === 'percent') return `${value}%`
    if (field.type === 'date') return showDay(value)
    if (field.type === 'ref') return names[field.list]?.get(String(value)) || 'Not on the list'
    if (field.type === 'choice') return (field.options || []).find(([key]) => key === value)?.[1] || String(value)
    return String(value)
}

const inputFor = (field, value, onChange, options) => {
    const common = { name: field.name, value: value ?? '', onChange }
    if (field.type === 'ref') {
        return (
            <select {...common}>
                <option value=''>{field.list === 'locations' && field.name === 'location' ? 'Every location' : 'None'}</option>
                {(options[field.list] || []).map((entry) => <option key={entry.id} value={entry.id}>{entry.name}</option>)}
            </select>
        )
    }
    if (field.type === 'choice') return <select {...common}>{(field.options || []).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select>
    if (field.type === 'date') return <input type='date' {...common} />
    if (['money', 'percent', 'order', 'whole'].includes(field.type)) return <input type='number' inputMode='decimal' min='0' step={field.type === 'whole' || field.type === 'order' ? '1' : '0.01'} {...common} />
    if (field.type === 'digits') return <input inputMode='numeric' maxLength={field.most || 20} {...common} />
    return field.max > 120 ? <textarea rows={3} maxLength={field.max} {...common} /> : <input maxLength={field.max || 120} autoComplete='off' {...common} />
}

const HrmLists = ({ me, ask, say }) => {
    const readable = LIST_TABS.filter((tab) => mayRead(me, tab.key))
    const [list, setList] = useKept('list', askedView('lists', readable, readable[0]?.key || ''))
    const [query, setQuery] = useKept('listQuery', '')
    const [showArchived, setShowArchived] = useKept('listArchived', false)
    // Public holidays are read a year at a time, this year to begin with.
    const [year, setYear] = useKept('listYear', Number(todayInLagos().slice(0, 4)))
    const [filling, setFilling] = useState(false)
    const [data, setData] = useState(null)
    const [load, setLoad] = useState('loading')
    const [options, setOptions] = useState({})
    const [picked, setPicked] = useState([])
    const [open, setOpen] = useState(null) // { entry } or { entry: null } for a new one
    const [values, setValues] = useState({})
    const [problem, setProblem] = useState('')
    const [busy, setBusy] = useState(false)
    const [verdict, setVerdict] = useState(null)

    const refresh = async () => {
        if (!list) return
        setLoad('loading')
        const [resp, opts] = await Promise.all([ask('hrm/lists/list', list === 'holidays' ? { list, year } : { list }), ask('hrm/lists/options', { lists: ['departments', 'locations'] })])
        if (resp.err || !resp.entries) { setLoad('failed'); setProblem(resp.mess || ''); return }
        setData(resp)
        setOptions(opts.lists || {})
        setLoad('ready')
    }
    useEffect(() => { setData(null); setPicked([]); refresh() }, [list, year]) // eslint-disable-line react-hooks/exhaustive-deps

    const names = useMemo(() => Object.fromEntries(Object.entries(options).map(([key, entries]) => [key, new Map(entries.map((entry) => [entry.id, entry.name]))])), [options])
    const fields = data?.fields || []
    const rows = useMemo(() => {
        const words = query.trim().toLowerCase()
        return (data?.entries || [])
            .filter((entry) => showArchived || !entry.archived)
            .filter((entry) => !words || Object.values(entry).some((value) => String(value ?? '').toLowerCase().includes(words)))
    }, [data, query, showArchived])
    const canChange = !!data?.canChange
    const tableFields = fields.filter((field) => field.type !== 'order' && !(field.type === 'text' && field.max > 120))

    if (!readable.length) return <Card><Empty title='No lists for you here'>An HR super admin can give you a list's permission on the Access tab.</Empty></Card>

    const begin = (entry) => {
        setOpen({ entry })
        setProblem('')
        setValues(Object.fromEntries(fields.map((field) => [field.name, entry ? (entry[field.name] ?? '') : ''])))
    }
    const onField = (event) => setValues((current) => ({ ...current, [event.target.name]: event.target.value }))
    const save = async () => {
        if (busy) return
        setBusy(true)
        setProblem('')
        const clean = Object.fromEntries(Object.entries(values).map(([key, value]) => [key, value === '' ? null : value]))
        const resp = await ask('hrm/lists/save', { list, id: open.entry?.id, values: clean })
        setBusy(false)
        if (resp.err || !resp.entry) { setProblem(resp.mess || 'It could not be saved. Please try again.'); return }
        setOpen(null)
        say(`${open.entry ? 'Saved' : 'Added'}.${resp.moved ? ` ${countOf(resp.moved, 'person', 'people')} moved to the new name.` : ''}`)
        refresh()
    }
    const archive = async (ids, archived) => {
        const resp = await ask('hrm/lists/archive', { list, ids, archived })
        if (resp.err) { say(resp.mess || 'They could not be changed.', 'error'); return }
        setPicked([])
        say(archived ? `${countOf(resp.changed, 'entry', 'entries')} archived. They stay on old records and are no longer offered.` : 'Brought back.')
        refresh()
    }
    const askDelete = async (entry) => {
        setVerdict({ entry, checking: true })
        const resp = await ask('hrm/lists/deleteCheck', { list, id: entry.id })
        setVerdict({ entry, ...(resp.err ? { allowed: false, reason: resp.mess || 'It could not be checked. Please try again.' } : resp) })
    }
    const remove = async () => {
        const resp = await ask('hrm/lists/delete', { list, id: verdict.entry.id })
        if (resp.err) { setVerdict({ ...verdict, allowed: false, reason: resp.mess }); return }
        setVerdict(null)
        setOpen(null)
        say('Deleted.')
        refresh()
    }
    const title = LIST_TABS.find((tab) => tab.key === list)?.label || ''
    const holidays = list === 'holidays'
    const years = data?.years || [year]
    // An earlier year is filled only when HR asks, with the same calendar.
    const fillYear = async () => {
        if (filling) return
        setFilling(true)
        const resp = await ask('hrm/attendance/holidays/fillYear', { year, location: '' })
        setFilling(false)
        if (resp.err) { say(resp.mess || 'The holidays could not be added.', 'error'); return }
        say(`${countOf(resp.added, 'holiday', 'holidays')} added for ${year}.`)
        refresh()
    }

    return (
        <>
            <Tabs label='Which list' items={readable} value={list} onChange={(key) => { setList(key); setQuery('') }} />
            <div className={holidays ? 'ux-toolbar hrm-filter-bar' : 'ux-toolbar'}>
                {holidays ? (
                    <Field label='Year'>
                        <select value={year} onChange={(event) => { setYear(Number(event.target.value)); setPicked([]) }}>
                            {years.map((item) => <option key={item} value={item}>{item}</option>)}
                        </select>
                    </Field>
                ) : null}
                <SearchBox label={`Search ${title.toLowerCase()}`} value={query} onChange={(event) => setQuery(event.target.value)} />
                <Check label='Show archived' checked={showArchived} onChange={(event) => setShowArchived(event.target.checked)} />
                {canChange && picked.length ? <Button onClick={() => archive(picked, true)}><IoArchiveOutline /> Archive {picked.length}</Button> : null}
                {canChange ? <Button variant='primary' onClick={() => begin(null)}><IoAdd /> Add</Button> : null}
                <span className='ux-count' role='status'>{countOf(rows.length, 'entry', 'entries')}</span>
            </div>
            {holidays ? (
                <div className='hrm-gap-below'>
                    <Notice tone='plain' title={`Nigeria's public holidays for ${year}`}
                        action={data?.fillable && canChange ? <Button disabled={filling} onClick={fillYear}>{filling ? 'Adding...' : `Add ${year}'s holidays (${data.fillable})`}</Button> : null}>
                        <p className='hrm-note'>This year and the next two fill in by themselves the first time you open them: fixed dates, Easter, and the Islamic holidays, with a weekday added when a holiday falls on a weekend. Eid-el-Fitr, Eid-el-Kabir and Eid-el-Maulud follow the published Islamic calendar and can move by a day once the Federal Government announces them, so change the date on the entry when that happens. Archive any your workplace does not keep.</p>
                    </Notice>
                </div>
            ) : null}
            <Card flush>
                {load === 'loading' && !data ? <Loading label={`Loading ${title.toLowerCase()}`} rows={5} />
                    : load === 'failed' ? <LoadFailed onRetry={refresh}>{problem || 'The list could not be loaded. Check the connection and try again.'}</LoadFailed>
                        : !rows.length ? <Empty title={query ? 'Nothing matches' : `No ${title.toLowerCase()} yet`}>{canChange && !query ? 'Add the first one with Add.' : null}</Empty>
                            : (
                                <Paged rows={rows} label={title.toLowerCase()} keepAs={`list ${list}`} resetKey={`${list}|${query}|${showArchived}`}>{(page) => (
                                    <TableRoom>
                                        <table className='ux-table'>
                                            <thead>
                                                <tr>
                                                    {canChange ? <th className='hrm-tick' aria-label='Choose' /> : null}
                                                    {tableFields.map((field) => <th key={field.name}>{field.label}</th>)}
                                                    <th>State</th>
                                                </tr>
                                            </thead>
                                            <tbody>
                                                {page.map((entry) => (
                                                    <tr key={entry.id} className='is-link' onClick={() => begin(entry)}>
                                                        {canChange ? (
                                                            <td className='hrm-tick' onClick={(event) => event.stopPropagation()}>
                                                                <input type='checkbox' aria-label={`Choose ${entry.name || entry.code || entry.date}`} checked={picked.includes(entry.id)} onChange={(event) => setPicked((now) => (event.target.checked ? [...now, entry.id] : now.filter((id) => id !== entry.id)))} />
                                                            </td>
                                                        ) : null}
                                                        {tableFields.map((field) => <td key={field.name} data-label={field.label}>{shown(field, entry[field.name], names)}</td>)}
                                                        <td data-label='State'>{entry.archived ? <Tag>Archived</Tag> : <Tag tone='good'>In use</Tag>}</td>
                                                    </tr>
                                                ))}
                                            </tbody>
                                        </table>
                                    </TableRoom>
                                )}</Paged>
                            )}
            </Card>
            {open ? (
                <SlideOver className='hrm-overlay'
                    title={open.entry ? (open.entry.name || open.entry.code || showDay(open.entry.date)) : `Add to ${title.toLowerCase()}`}
                    subtitle={open.entry?.archived ? 'Archived: kept on old records, no longer offered.' : undefined}
                    onClose={() => { if (!busy) setOpen(null) }}
                    footer={canChange ? (
                        <>
                            {open.entry ? <Button variant='danger' className='ux-push' disabled={busy} onClick={() => askDelete(open.entry)}>Delete</Button> : null}
                            {open.entry ? <Button disabled={busy} onClick={() => archive([open.entry.id], !open.entry.archived).then(() => setOpen(null))}>{open.entry.archived ? 'Bring back' : 'Archive'}</Button> : null}
                            <Button disabled={busy} onClick={() => setOpen(null)}>Cancel</Button>
                            <Button variant='primary' disabled={busy} onClick={save}>{busy ? 'Saving...' : 'Save'}</Button>
                        </>
                    ) : <Button onClick={() => setOpen(null)}>Close</Button>}
                >
                    {problem ? <div className='ux-message'><Notice tone='warn' title='This needs your attention'><span role='status'>{problem}</span></Notice></div> : null}
                    <fieldset className='ux-form' disabled={busy || !canChange}>
                        <div className='ux-grid'>
                            {fields.map((field) => (
                                <Field key={field.name} wide={field.max > 120} label={`${field.label}${field.required ? '' : ' (optional)'}`} hint={field.hint}>
                                    {inputFor(field, values[field.name], onField, options)}
                                </Field>
                            ))}
                        </div>
                    </fieldset>
                </SlideOver>
            ) : null}
            {verdict ? (
                <Dialog
                    title='Delete this entry?'
                    onClose={() => setVerdict(null)}
                    footer={verdict.checking ? <Button onClick={() => setVerdict(null)}>Cancel</Button> : verdict.allowed ? (
                        <><Button onClick={() => setVerdict(null)}>Keep it</Button><Button variant='danger' onClick={remove}>Delete for good</Button></>
                    ) : (
                        <><Button onClick={() => setVerdict(null)}>Close</Button><Button variant='primary' onClick={() => { archive([verdict.entry.id], true); setVerdict(null); setOpen(null) }}>Archive it instead</Button></>
                    )}
                >
                    {verdict.checking ? <Loading label='Checking where it is used' rows={2} />
                        : verdict.allowed ? <p>Nothing uses it, so it can be deleted. This cannot be undone.</p>
                            : <p>{verdict.reason}</p>}
                </Dialog>
            ) : null}
        </>
    )
}

export default HrmLists
