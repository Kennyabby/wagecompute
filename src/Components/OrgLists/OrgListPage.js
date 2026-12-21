import { useContext, useEffect, useMemo, useState } from 'react'
import { IoAdd, IoCloudUploadOutline, IoDownloadOutline, IoFunnelOutline } from 'react-icons/io5'
import ContextProvider from '../../Resources/ContextProvider'
import { Button, Card, Empty, Field, LoadFailed, Loading, Notice, Paged, SearchBox, SectionHead, Tabs, Tag } from '../Shared/ui/kit'
import ListExport from '../Shared/lists/ListExport'
import ListImport from '../Shared/lists/ListImport'
import { SortHeading, SortSelect } from '../Shared/lists/sorting'
import { useKept, useModuleLink, withPlace } from '../Shared/ui/place'
import { isDismissed } from '../Employees/employeeFields'
import OrgListPanel from './OrgListPanel'
import { COLUMNS, DETAILS, FIRST_SORT, KINDS, NO_FILTERS, addedText, countOf, idOf, keyOf, listRows, missingNames, peopleText, withPeople } from './orgLists'
import './OrgLists.css'
import { ApplyFilters, useDraft } from '../Shared/ui/draft'

const BLANK = { name: '', description: '' }
const PDF_COLUMNS = [['documentNo', 'ID'], ['name', 'Name'], ['description', 'Description'], ['people', 'People now']].map(([key, label]) => ({ key, label, text: (entry) => entry[key] }))

const wordsFor = (kind) => {
    const file = { sheet: kind.Many, one: kind.one, many: kind.many }
    return {
        import: {
            ...file,
            title: `Import ${kind.many}`,
            subtitle: `Add ${kind.many} from Excel, or change many at once. Nothing is saved until you press Import.`,
            steps: 'It has a guide to each column. A file from Export also works.',
            details: `${kind.one} details`,
            added: (done) => (done.moved ? `${peopleText(done.moved)} moved to the new names.` : 'They can be chosen on the Employees page now.'),
            twice: 'Nothing is added twice.',
        },
        export: { ...file, title: `Export ${kind.many}`, legend: 'Which', all: `All ${kind.many}`, allNote: 'With or without people.', excelNote: 'It can be changed and imported again.' },
    }
}

/**
 * The Departments page and the Positions page. They are the same page about a
 * different field of the employee record, so `kind` is all that differs.
 */
const OrgListPage = ({ kind: kindName }) => {
    const kind = KINDS[kindName]
    const context = useContext(ContextProvider)
    const { storePath, fetchServer, server, intervalPeriod, company, companyRecord, employees, setEmployees, getEmployees, setAlert, setAlertState, setAlertTimeout, fileSrc } = context
    const entries = context[kind.many]
    const setEntries = context[`set${kind.Many}`]
    const getEntries = context[`get${kind.Many}`]
    const otherEntries = context[kind.others]

    const [tab, setTab] = useKept('tab', 'all')
    const [query, setQuery] = useKept('query', '')
    const [filters, setFilters] = useKept('filters', NO_FILTERS)
    const [filtersOpen, setFiltersOpen] = useKept('filtersOpen', false)
    const [sort, setSort] = useKept('sort', FIRST_SORT)
    const [moving, setMoving] = useState('') // 'import' or 'export' while that window is open
    const [load, setLoad] = useState('loading')
    const [peopleLoad, setPeopleLoad] = useState('loading')
    // The entry in the side panel. `null` is closed, 'new' a blank one.
    const [openId, setOpenId] = useKept('openId', null, (id) => id !== 'new')
    const [opened, setOpened] = useState(null)
    const [editing, setEditing] = useState(false)
    const [fields, setFields] = useState(BLANK)
    const [changed, setChanged] = useState(false)
    const [saving, setSaving] = useState(false)
    const [status, setStatus] = useState('')
    const [problem, setProblem] = useState('')

    useEffect(() => {
        storePath(kind.path)
        document.title = `${kind.Many} | Enterprise Compute Central`
    }, [storePath, kind])

    const refresh = (skipCache = false) => {
        const name = company || window.localStorage.getItem('sessn-cmp')
        if (!name) return
        const settle = (asked, set) => Promise.resolve(asked).then((ok) => set(ok === false ? 'failed' : 'ready'), () => set('failed'))
        settle(getEntries(name, skipCache), setLoad)
        settle(getEmployees(name, null, false, skipCache), setPeopleLoad)
    }
    useEffect(() => {
        refresh()
        const timer = setInterval(refresh, intervalPeriod)
        return () => clearInterval(timer)
        // refresh is remade on every render; these are what it depends on.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [company, intervalPeriod])

    const everything = useMemo(() => withPeople(kind, entries || [], employees), [kind, entries, employees])
    const rows = useMemo(() => listRows(kind, everything, { ...filters, tab, query, sort }), [kind, everything, filters, tab, query, sort])
    const unlisted = useMemo(() => (load === 'ready' ? missingNames(kind, entries || [], employees) : []), [kind, entries, employees, load])
    const otherNames = useMemo(() => {
        const names = new Map()
        const all = [...(otherEntries || []).map((entry) => entry.name), ...(employees || []).map((person) => person[kind.other])]
        all.forEach((name) => { const key = keyOf(name); if (key && !names.has(key)) names.set(key, String(name).trim()) })
        return [...names.values()].sort((a, b) => a.localeCompare(b))
    }, [kind, otherEntries, employees])
    const words = useMemo(() => wordsFor(kind), [kind])

    const linkTo = useModuleLink()

    const ask = (path, body) => fetchServer('POST', body, path, server)
    const say = (text) => { setAlertState('success'); setAlert(text); setAlertTimeout(3000) }
    const start = (next) => { setFields(next); setChanged(false); setStatus(''); setProblem('') }
    const valuesOf = (row) => ({ name: row.name, description: row.description })

    const openRow = (row, edit = false) => { setOpenId(row.id); setOpened(row); setEditing(edit); start(valuesOf(row)) }
    const openNew = (name = '') => { setOpenId('new'); setOpened(null); setEditing(true); start({ ...BLANK, name }) }
    const close = () => { setOpenId(null); setOpened(null); setEditing(false); start(BLANK) }
    const isNew = openId === 'new'
    // Someone else's change shows up while it is only being read. During an
    // edit it stays as it was when Edit was pressed.
    const row = editing ? opened : (everything.find((entry) => entry.id === openId) || opened)

    const onField = (event) => {
        const { name, value } = event.target
        setFields((current) => ({ ...current, [name]: value }))
        setChanged(true)
    }

    const save = async () => {
        if (saving) return
        if (!fields.name.trim()) { setProblem(`Enter the ${kind.one} name.`); return }
        setSaving(true)
        setProblem('')
        setStatus('Saving...')
        const resp = await ask(`${kind.path}/save`, { ...(isNew ? {} : { id: openId }), ...fields })
        setSaving(false)
        setStatus('')
        if (resp.err || !resp.record) { setProblem(resp.mess || `The ${kind.one} could not be saved. Please try again.`); return }
        const saved = withPeople(kind, [resp.record], employees)[0]
        setEntries([...(entries || []).filter((entry) => idOf(entry) !== saved.id), resp.record])
        // The server moved them too. Without this the count says nobody until
        // the employees are read again.
        if (resp.moved) setEmployees((employees || []).map((person) => (keyOf(person[kind.field]) === keyOf(opened.name) ? { ...person, [kind.field]: saved.name } : person)))
        setOpenId(saved.id)
        setOpened(saved)
        setEditing(false)
        start(valuesOf(saved))
        say(isNew ? `${kind.One} added.` : `${kind.One} saved.${resp.moved ? ` ${peopleText(resp.moved)} moved to the new name.` : ''}`)
        refresh(true)
    }

    const remove = async () => {
        setSaving(true)
        setProblem('')
        setStatus('Deleting...')
        const resp = await ask(`${kind.path}/delete`, { id: openId })
        setSaving(false)
        setStatus('')
        if (resp.err || !resp.deleted) { setProblem(resp.mess || `The ${kind.one} could not be deleted. Please try again.`); return }
        setEntries((entries || []).filter((entry) => idOf(entry) !== openId))
        close()
        say(`${kind.One} deleted.`)
        refresh(true)
    }

    // Dates and the filters panel wait for Apply filters; search stays instant.
    const filterDraft = useDraft(filters)
    const onFilter = (event) => { const { name, value } = event.target; filterDraft.set(name, value) }
    const applyFilters = () => {
        const picked = filterDraft.draft
        if (picked.from && picked.to && picked.from > picked.to) { setAlertState('error'); setAlert('The From date is after the To date. Pick a From date on or before the To date.'); setAlertTimeout(5000); return }
        setFilters(picked)
    }
    const narrowed = !!query.trim() || Object.values(filters).some(Boolean)
    const used = everything.filter((entry) => entry.here.length).length
    const peopleKnown = peopleLoad === 'ready' || !!employees?.length

    const summary = () => {
        const largest = everything.reduce((top, entry) => (entry.here.length > (top?.here.length || 0) ? entry : top), null)
        if (!largest) return `The ${kind.many} people can be given on the Employees page.`
        // A name that is on the list twice is one department.
        const filled = new Set(everything.filter((entry) => entry.here.length).map((entry) => keyOf(entry.name))).size
        const working = employees.filter((person) => !isDismissed(person))
        const none = working.filter((person) => !keyOf(person[kind.field])).length
        return `${peopleText(working.length - none)} in ${countOf(filled, kind.one, kind.many)}. The largest is ${largest.name}, with ${largest.here.length}.${none ? ` ${peopleText(none)} ${none === 1 ? 'has' : 'have'} none.` : ''}`
    }

    return (
        <main className='ux org'>
            <SectionHead
                title={kind.Many}
                description={summary()}
                actions={(
                    <>
                        <Button onClick={() => setMoving('import')}><IoCloudUploadOutline /> Import</Button>
                        <Button disabled={!everything.length} onClick={() => setMoving('export')}><IoDownloadOutline /> Export</Button>
                        <Button variant='primary' onClick={() => openNew()}><IoAdd /> Add {kind.One}</Button>
                    </>
                )}
            />
            {!peopleKnown && peopleLoad === 'failed' ? (
                <div className='ux-message'>
                    <Notice tone='warn' title='The employees could not be loaded' action={<Button small onClick={() => refresh(true)}>Try again</Button>}>So the number of people in each {kind.one} is missing.</Notice>
                </div>
            ) : null}
            {unlisted.length ? (
                <div className='ux-message'>
                    <Notice tone='warn' title={`${countOf(unlisted.length, `${kind.one} is`, `${kind.many} are`)} on employee records but not on this list`}>
                        Add {unlisted.length === 1 ? 'it' : 'them'} here, or change the people on the Employees page.
                        <div className='org-unlisted'>
                            {unlisted.slice(0, 8).map(({ name, count }) => <Button small key={name} aria-label={`Add ${name}, used by ${peopleText(count)}`} onClick={() => openNew(name)}><IoAdd /> {name} ({count})</Button>)}
                            {unlisted.length > 8 ? <span className='ux-note'>and {unlisted.length - 8} more</span> : null}
                        </div>
                    </Notice>
                </div>
            ) : null}
            <Tabs
                label='With or without people'
                items={peopleKnown ? [{ key: 'all', label: `All (${everything.length})` }, { key: 'used', label: `With people (${used})` }, { key: 'empty', label: `No one now (${everything.length - used})` }] : [{ key: 'all', label: `All (${everything.length})` }]}
                value={peopleKnown ? tab : 'all'}
                onChange={setTab}
            />
            <div className='ux-toolbar'>
                <SearchBox label='Search by name, ID, description or person' value={query} onChange={(event) => setQuery(event.target.value)} />
                <select className='ux-input' aria-label={kind.Other} name='other' value={filterDraft.draft.other} onChange={onFilter}>
                    <option value=''>Any {kind.other}</option>
                    {otherNames.map((name) => <option key={name} value={name}>{name}</option>)}
                </select>
                <Button aria-expanded={filtersOpen} onClick={() => setFiltersOpen((open) => !open)}><IoFunnelOutline /> More filters</Button>
                <SortSelect label={`Sort ${kind.many}`} columns={COLUMNS} sort={sort} onSort={setSort} />
                <ApplyFilters changed={filterDraft.changed} onApply={applyFilters} clearable={narrowed} onClear={() => { setFilters(NO_FILTERS); setQuery('') }} />
                <span className='ux-count' role='status'>{countOf(rows.length, kind.one, kind.many)}</span>
            </div>
            {filtersOpen ? (
                <div className='ux-filters'>
                    <Field label='Details'>
                        <select name='details' value={filterDraft.draft.details} onChange={onFilter}>
                            <option value=''>Show all</option>
                            {Object.entries(DETAILS).map(([key, [label]]) => <option key={key} value={key}>{label}</option>)}
                        </select>
                    </Field>
                    <Field label='Added from'><input type='date' name='from' max={filterDraft.draft.to || undefined} value={filterDraft.draft.from} onChange={onFilter} /></Field>
                    <Field label='Added to'><input type='date' name='to' min={filterDraft.draft.from || undefined} value={filterDraft.draft.to} onChange={onFilter} /></Field>
                </div>
            ) : null}
            <Card flush>
                {!everything.length && load === 'loading' ? <Loading label={`Loading ${kind.many}`} rows={6} />
                    : !everything.length && load === 'failed' ? <LoadFailed onRetry={() => { setLoad('loading'); refresh(true) }}>The {kind.many} could not be loaded. Check the connection and try again.</LoadFailed>
                        : !rows.length ? (
                            <Empty title={narrowed ? 'Nothing matches' : !everything.length ? `No ${kind.many} yet` : tab === 'empty' ? `Every ${kind.one} has someone in it` : `No ${kind.one} has anyone in it`}>
                                {narrowed ? 'Try another word or fewer filters, or look under another tab.' : !everything.length ? `Add the first one with Add ${kind.One}, or bring in a list with Import.` : null}
                            </Empty>
                        ) : (
                            <Paged rows={rows} label={kind.many} keepAs='list' resetKey={`${tab}|${query}|${Object.values(filters).join('|')}|${sort.key}|${sort.down}`}>{(shown) => (
                                <table className='ux-table'>
                                    <thead>
                                        <tr>
                                            {COLUMNS.map((column) => <SortHeading key={column.key} column={column} sort={sort} onSort={setSort} />)}
                                            <th className='is-end' aria-label='Edit' />
                                        </tr>
                                    </thead>
                                    <tbody>
                                        {shown.map((entry) => (
                                            <tr key={entry.id} className={`is-link${openId === entry.id ? ' is-selected' : ''}`} onClick={() => openRow(entry)}>
                                                <td data-label='ID' className='ux-id'>{entry.documentNo || '-'}</td>
                                                <td>
                                                    <div className='org-name'>
                                                        <button type='button' className='ux-row-button'>{entry.name || `Unnamed ${kind.one}`}</button>
                                                        {entry.twice ? <Tag tone='bad'>On the list twice</Tag> : null}
                                                    </div>
                                                </td>
                                                <td data-label='Description' className='org-description'>{entry.description || '-'}</td>
                                                <td data-label='People now'>{peopleKnown ? entry.here.length : '-'}</td>
                                                <td data-label='People who left'>{peopleKnown ? entry.left.length : '-'}</td>
                                                <td data-label='Added' className='ux-date'>{addedText(entry) || '-'}</td>
                                                <td className='is-end'><Button small aria-label={`Edit ${entry.name}`} onClick={(event) => { event.stopPropagation(); openRow(entry, true) }}>Edit</Button></td>
                                            </tr>
                                        ))}
                                    </tbody>
                                </table>
                            )}</Paged>
                        )}
            </Card>
            {openId && (isNew || row) ? (
                <OrgListPanel
                    key={openId}
                    kind={kind}
                    row={isNew ? null : row}
                    fields={fields}
                    isNew={isNew}
                    editing={editing}
                    changed={changed}
                    saving={saving}
                    status={status}
                    problem={problem}
                    peopleKnown={peopleKnown}
                    photoOf={(person) => fileSrc(person.profilePhotoId, 'small')}
                    openPerson={(person) => linkTo('employees', { person: person.i_d }, kind.Many)}
                    onField={onField}
                    onEdit={() => openRow(row, true)}
                    onDiscard={() => { setEditing(false); start(valuesOf(row)) }}
                    onSave={save}
                    onCheckDelete={() => ask(`${kind.path}/deleteCheck`, { id: openId })}
                    onDelete={remove}
                    onClose={close}
                />
            ) : null}
            {moving === 'import' ? <ListImport path={kind.path} words={words.import} ask={ask} onDone={() => refresh(true)} onClose={() => setMoving('')} /> : null}
            {moving === 'export' ? (
                <ListExport
                    path={kind.path}
                    words={words.export}
                    ask={ask}
                    shown={rows}
                    everything={everything}
                    idOf={(entry) => entry.id}
                    pdfColumns={() => PDF_COLUMNS}
                    company={companyRecord?.name || company}
                    onClose={() => setMoving('')}
                />
            ) : null}
        </main>
    )
}

export default withPlace(OrgListPage)
