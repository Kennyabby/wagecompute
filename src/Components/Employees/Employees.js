import { useContext, useEffect, useMemo, useRef, useState } from 'react'
import { IoAdd, IoCloudUploadOutline, IoDownloadOutline, IoFunnelOutline } from 'react-icons/io5'
import ContextProvider from '../../Resources/ContextProvider'
import { uploadFile } from '../../Resources/ClientServerAPIConn/API/fileCrudApi'
import { Button, Card, Dialog, Empty, Field, LoadFailed, Loading, Paged, SearchBox, SectionHead, Tabs } from '../Shared/ui/kit'
import { approvalsLost, describeApprovalChanges } from '../../Resources/approvalWorkflow'
import Avatar from '../Shared/lists/Avatar'
import ListExport from '../Shared/lists/ListExport'
import ListImport from '../Shared/lists/ListImport'
import { SortHeading, SortSelect } from '../Shared/lists/sorting'
import { useAskedFor, useKept, withPlace } from '../Shared/ui/place'
import EmployeePanel from './EmployeePanel'
import { printEmployeeDocument } from './employeeDocuments'
import { FIRST_SORT, LIST_COLUMNS, MISSING, NO_FILTERS, blankEmployee, isDismissed, listEmployees, nameOf, nextEmployeeId, photoField, showDate } from './employeeFields'
import './Employees.css'
import { ApplyFilters, useDraft } from '../Shared/ui/draft'

const NO_PHOTOS = { profile: null, guarantor: null }
const PHOTO_PARTS = ['Id', 'Url', 'ViewLink', 'DownloadLink', 'LastUploadedBy']
const PHOTO_NAMES = { profile: 'Employee photo', guarantor: 'Guarantor photo' }

const FILE_WORDS = { sheet: 'Employees', one: 'person', many: 'people', leftOut: "Photos are added on each person's record after the import." }
const IMPORT_WORDS = {
    ...FILE_WORDS,
    title: 'Import employees',
    subtitle: 'Add people from Excel, or change many records at once. Nothing is saved until you press Import.',
    steps: 'It has a guide and your own departments and positions. A file from Export also works. Photos are added on each record afterwards.',
    details: 'employee details',
    added: () => "Photos can be added on each person's record.",
    twice: 'Nobody is added twice.',
}
const EXPORT_WORDS = { ...FILE_WORDS, title: 'Export employees', legend: 'Who', all: 'Everyone', allNote: 'Current and dismissed.' }

const uploadProblem = (error) => {
    const text = String(error?.message || '')
    if (error?.code === 'GOOGLE_DRIVE_AUTH_EXPIRED' || /invalid_grant/i.test(text)) return 'Google Drive authorization has expired. Refresh the Google Drive token on the server, then try the photo again.'
    if (error?.code === 'UPLOAD_TIMEOUT') return 'The photo upload timed out. Try a smaller image or a stronger connection.'
    return text || 'The photo could not be uploaded.'
}

const Employees = () => {
    const {
        storePath, fetchServer, server, intervalPeriod,
        company, companyRecord, departments, positions, editAccess,
        employees, setEmployees, getEmployees,
        setAlert, setAlertState, setAlertTimeout, fileSrc, profiles, settings,
    } = useContext(ContextProvider)
    // What a dismissal took off Approval Rules, shown until read.
    const [approvalReport, setApprovalReport] = useState(null)
    const [side, setSide] = useKept('side', 'current')
    const [query, setQuery] = useKept('query', '')
    const [filters, setFilters] = useKept('filters', NO_FILTERS)
    const [filtersOpen, setFiltersOpen] = useKept('filtersOpen', false)
    const [sort, setSort] = useKept('sort', FIRST_SORT)
    const [moving, setMoving] = useState('') // 'import' or 'export' while that window is open
    const [load, setLoad] = useState('loading')
    // The record in the side panel. `null` is closed, 'new' a blank one.
    const [openId, setOpenId] = useKept('openId', null, (id) => id !== 'new')
    const [opened, setOpened] = useState(null)
    const [editing, setEditing] = useState(false)
    const [fields, setFields] = useState(blankEmployee)
    const [changed, setChanged] = useState(false)
    const [pending, setPending] = useState(NO_PHOTOS)
    const [previews, setPreviews] = useState({})
    const [saving, setSaving] = useState(false)
    const [status, setStatus] = useState('')
    const [problem, setProblem] = useState('')

    // Another page can ask for one person, as Departments does.
    const { asked, from, back, done } = useAskedFor('person')

    const isAdmin = companyRecord?.status === 'admin'
    const canEdit = isAdmin || !!editAccess?.employees
    // The same people the server leaves the pay fields in for.
    const canSeePay = isAdmin || companyRecord?.access === 'admin' || !!companyRecord?.permissions?.includes('all')
    const isNew = openId === 'new'
    const people = useMemo(() => employees || [], [employees])

    useEffect(() => {
        storePath('employees')
        document.title = 'Employees | Enterprise Compute Central'
    }, [storePath])

    const refresh = async (skipCache = false) => {
        const name = company || window.localStorage.getItem('sessn-cmp')
        if (!name) return
        const ok = await getEmployees(name, null, false, skipCache)
        setLoad(ok === false ? 'failed' : 'ready')
    }
    useEffect(() => {
        refresh()
        const timer = setInterval(refresh, intervalPeriod)
        return () => clearInterval(timer)
        // refresh is remade on every render; these are what it depends on.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [company, intervalPeriod])

    // A chosen picture is held by the browser until it is let go.
    const held = useRef([])
    const letGo = () => { held.current.forEach((address) => URL.revokeObjectURL(address)); held.current = [] }
    useEffect(() => letGo, [])

    const say = (state, text, time) => { setAlertState(state); setAlert(text); setAlertTimeout(time) }
    const clearPhotos = () => { letGo(); setPending(NO_PHOTOS); setPreviews({}) }
    const clean = (next) => { setFields(next); setChanged(false); setStatus(''); setProblem(''); clearPhotos() }
    const withoutId = ({ _id, ...rest }) => rest

    const openPerson = (employee, edit = false) => { setOpened(employee); setOpenId(employee.i_d); setEditing(edit); clean(withoutId(employee)) }
    const openNew = () => { setOpened(null); setOpenId('new'); setEditing(true); clean({ ...blankEmployee(), i_d: nextEmployeeId(people) }) }
    const close = () => { setOpenId(null); setOpened(null); setEditing(false); clean(blankEmployee()); done() }
    // Once for each request, or a reload of the list would undo an edit.
    const shownFor = useRef('')
    useEffect(() => {
        if (!asked || shownFor.current === asked) return
        const person = people.find((entry) => String(entry.i_d) === asked)
        if (person) {
            shownFor.current = asked
            setSide(isDismissed(person) ? 'dismissed' : 'current')
            openPerson(person)
        } else if (load === 'ready') {
            shownFor.current = asked
            say('error', `No employee with ID ${asked} is on the list now.`, 5000)
            done()
        }
        // openPerson, say and done are remade on every render.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [asked, people, load])

    const startEditing = () => { clean(withoutId(employee)); setOpened(employee); setEditing(true) }
    const discard = () => { clean(withoutId(employee)); setEditing(false) }

    // Someone else's change shows up while the record is only being read. During
    // an edit it stays as it was when Edit was pressed.
    const latest = people.find((entry) => entry.i_d === openId)
    const employee = editing ? opened : (latest || opened)

    const onField = (event) => {
        const { name, value } = event.target
        setFields((current) => ({ ...current, [name]: value }))
        setChanged(true)
    }

    const onPhoto = async (event, kind) => {
        let file = event.target.files?.[0]
        if (!file) return
        setProblem('')
        if (file.type === 'image/heic' || /\.heic$/i.test(file.name || '')) {
            setStatus('Converting the HEIC photo to JPEG...')
            try {
                // Large, and only iPhone photos need it.
                const { default: heic2any } = await import('heic2any')
                const blob = await heic2any({ blob: file, toType: 'image/jpeg', quality: 0.9 })
                file = new File([blob], `${(file.name || `${kind}-photo`).replace(/\.heic$/i, '')}.jpg`, { type: 'image/jpeg' })
            } catch (error) {
                setStatus('')
                setProblem('That HEIC photo could not be converted. Save it as a JPG and choose it again.')
                return
            }
            setStatus('')
        }
        const address = URL.createObjectURL(file)
        held.current.push(address)
        setPending((current) => ({ ...current, [kind]: file }))
        setPreviews((current) => ({ ...current, [kind]: address }))
        setChanged(true)
    }

    const uploadPhotos = async (record) => {
        const links = {}
        for (const kind of ['profile', 'guarantor']) {
            if (!pending[kind]) continue // eslint-disable-line no-continue
            setStatus(`${PHOTO_NAMES[kind]}: uploading...`)
            const folder = `${company}/Employee Photos/${kind === 'profile' ? 'Profile Photos' : 'Guarantor Photos'}`
            const sent = await uploadFile(pending[kind], folder, record.createdAt, company, 'Employees', server)
            const id = sent?.imgId || sent?.fileId || sent?.id || sent?.imageId || sent?.data?.id || sent?.data?.imgId || ''
            if (sent?.mess || sent?.err || !id) throw Object.assign(new Error(sent?.mess || `${PHOTO_NAMES[kind]} could not be uploaded.`), { code: sent?.code })
            // Kept on the record, so the plain Drive address and never one with
            // the file pass, which runs out. Screens show it through fileSrc.
            const values = { Id: id, Url: `https://drive.google.com/thumbnail?id=${id}&sz=w1000`, ViewLink: sent.viewLink || '', DownloadLink: sent.downloadLink || '', LastUploadedBy: companyRecord?.emailid || '' }
            PHOTO_PARTS.forEach((part) => { links[photoField(kind, part)] = values[part] })
        }
        return links
    }

    const write = (id, update) => fetchServer('POST', { database: company, collection: 'Employees', prop: [{ i_d: id }, update] }, 'updateOneDoc', server)

    const save = async () => {
        if (saving) return
        const id = String(fields.i_d || '').trim()
        if (!id) { setProblem('Employee ID is required before saving.'); return }
        setSaving(true)
        setProblem('')
        setStatus('Saving the employee...')
        try {
            let record
            if (isNew) {
                record = { ...fields, i_d: id, createdAt: Date.now() }
                const resp = await fetchServer('POST', { database: company, collection: 'Employees', update: record }, 'createDoc', server)
                if (resp.err) { setStatus(''); setProblem(resp.mess || 'The employee could not be saved. Please try again.'); return }
            } else {
                record = { ...withoutId(fields), createdAt: opened.createdAt || fields.createdAt || Date.now() }
                const resp = await write(opened.i_d, record)
                // `updated` is false when no record has this ID, which used to be
                // reported as a success while the old figures came back on reload.
                if (!resp.err && resp.approvalChanges?.length) {
                    setApprovalReport(resp.approvalChanges.flatMap(({ who, changes }) => describeApprovalChanges(changes, who)))
                }
                if (resp.err || resp.updated !== true) {
                    setStatus('')
                    // A dismissal refused because of open sessions lists them here.
                    setProblem(resp.err ? (resp.mess || 'The employee could not be saved. Please try again.') : `No employee record with ID ${opened.i_d} was found, so nothing was saved. Reload the page and try again.`)
                    return
                }
            }

            let photoProblem = ''
            if (pending.profile || pending.guarantor) {
                try {
                    const links = await uploadPhotos(record)
                    setStatus('Saving the photo to the record...')
                    const resp = await write(record.i_d, links)
                    if (resp?.err || resp?.updated !== true) throw new Error(resp?.mess || 'The photo was uploaded but could not be added to the record.')
                    record = { ...record, ...links }
                } catch (error) {
                    photoProblem = uploadProblem(error)
                }
            }

            setEmployees([...people.filter((entry) => entry.i_d !== record.i_d), record])
            setOpened(record)
            setOpenId(record.i_d)
            setFields(record)
            setStatus('')
            refresh(true)
            if (photoProblem) {
                // The photo stays chosen, so Save tries it again.
                setProblem(`The details were saved, but not the photo. ${photoProblem}`)
                return
            }
            setChanged(false)
            clearPhotos()
            setEditing(false)
            setSide(isDismissed(record) ? 'dismissed' : 'current')
            say('success', isNew ? 'Employee Added Successfully!' : 'Employee Details Updated Successfully!', 1500)
        } finally {
            setSaving(false)
        }
    }

    // Whether the record may go at all, asked before the person confirms.
    const checkDelete = () => fetchServer('POST', { i_d: opened.i_d }, 'employees/deleteCheck', server)

    const remove = async () => {
        setSaving(true)
        setProblem('')
        setStatus('Checking their history and deleting...')
        const resp = await fetchServer('POST', { database: company, collection: 'Employees', update: { i_d: opened.i_d } }, 'removeDoc', server)
        setSaving(false)
        setStatus('')
        if (resp.err) { setProblem(resp.mess || 'The employee could not be deleted. Please try again.'); return }
        setEmployees(people.filter((entry) => entry.i_d !== opened.i_d))
        close()
        say('success', 'Employee Deleted Successfully!', 3000)
        refresh(true)
    }

    const photos = Object.fromEntries(['profile', 'guarantor'].map((kind) => {
        const source = editing ? fields : (employee || {})
        return [kind, previews[kind] || fileSrc(source[photoField(kind, 'Id')]) || source[photoField(kind, 'Url')] || '']
    }))

    const print = async (type) => {
        const done = await printEmployeeDocument({
            type,
            employee,
            photo: type === 'guarantor' ? photos.guarantor : photos.profile,
            company: { name: companyRecord?.name || company, logoUrl: companyRecord?.logoUrl, signatureUrl: companyRecord?.signatureUrl },
            loadCompany: async () => {
                const resp = await fetchServer('POST', {}, 'getCompanyProfile', server).catch(() => null)
                const { name, logoUrl, signatureUrl } = (!resp?.err && resp?.record) || {}
                return Object.fromEntries(Object.entries({ name, logoUrl, signatureUrl }).filter(([, value]) => value))
            },
        })
        if (!done) say('error', 'The browser blocked the print window. Allow pop-ups for this site and try again.', 6000)
    }

    const dismissedCount = people.filter(isDismissed).length
    const rows = useMemo(() => listEmployees(people, { ...filters, side, query, sort }), [people, side, query, filters, sort])
    const namesOf = (list, field) => [...new Set([...(list || []).map((entry) => entry.name), ...people.map((entry) => entry[field])].filter(Boolean))].sort()
    const departmentNames = useMemo(() => namesOf(departments, 'department'), [departments, people]) // eslint-disable-line react-hooks/exhaustive-deps
    const positionNames = useMemo(() => namesOf(positions, 'position'), [positions, people]) // eslint-disable-line react-hooks/exhaustive-deps
    const choices = { departments: (departments || []).map((entry) => entry.name).filter(Boolean), positions: (positions || []).map((entry) => entry.name).filter(Boolean) }
    const showingDismissed = side === 'dismissed'
    const filterCount = Object.values(filters).filter(Boolean).length
    const narrowed = query.trim() || filterCount
    const columns = LIST_COLUMNS.filter((column) => showingDismissed || !column.dismissed)
    // Dates and the filters panel wait for Apply filters; search stays instant.
    const filterDraft = useDraft(filters)
    const onFilter = (event) => { const { name, value } = event.target; filterDraft.set(name, value) }
    const applyFilters = () => {
        const picked = filterDraft.draft
        if (picked.from && picked.to && picked.from > picked.to) { setAlertState('error'); setAlert('The From date is after the To date. Pick a From date on or before the To date.'); setAlertTimeout(5000); return }
        setFilters(picked)
    }
    const clearFilters = () => { setFilters(NO_FILTERS); setQuery('') }
    const changeSide = (next) => {
        setSide(next)
        // The dates mean hired on one side and dismissed on the other.
        setFilters((current) => ({ ...current, from: '', to: '' }))
        if (next === 'current' && LIST_COLUMNS.find((column) => column.key === sort.key)?.dismissed) setSort(FIRST_SORT)
    }

    // A dismissal that takes effect now ends the login, and the server then
    // takes it off Approval Rules. Said before saving, so it is no surprise.
    const dismissalWarning = (() => {
        if (!editing || isNew || !fields.dismissalDate || opened?.dismissalDate) return []
        if (String(fields.dismissalDate).slice(0, 10) > new Date().toISOString().slice(0, 10)) return []
        const login = (profiles || []).find((p) => String(p?.emailid || '').trim().toLowerCase() === String(fields.i_d || '').trim().toLowerCase())
        if (!login) return []
        const modules = (settings || []).find((entry) => entry?.name === 'approvalConfig')?.modules
        return describeApprovalChanges(approvalsLost(modules, login.emailid, null), login.emailid)
    })()

    return (
        <main className='ux emp'>
            <SectionHead
                title='Employees'
                description={`Everyone who works here or used to, across ${(departments || []).length} ${(departments || []).length === 1 ? 'department' : 'departments'}.`}
                actions={(
                    <>
                        {canEdit ? <Button onClick={() => setMoving('import')}><IoCloudUploadOutline /> Import</Button> : null}
                        <Button disabled={!people.length} onClick={() => setMoving('export')}><IoDownloadOutline /> Export</Button>
                        <Button variant='primary' onClick={openNew}><IoAdd /> Add Employee</Button>
                    </>
                )}
            />
            <Tabs
                label='Current or dismissed'
                items={[{ key: 'current', label: `Current (${people.length - dismissedCount})` }, { key: 'dismissed', label: `Dismissed (${dismissedCount})` }]}
                value={side}
                onChange={changeSide}
            />
            <div className='ux-toolbar'>
                <SearchBox label='Search by name, ID, role or phone' value={query} onChange={(event) => setQuery(event.target.value)} />
                <select className='ux-input' aria-label='Department' name='department' value={filterDraft.draft.department} onChange={onFilter}>
                    <option value=''>All departments</option>
                    {departmentNames.map((name) => <option key={name} value={name}>{name}</option>)}
                </select>
                <select className='ux-input' aria-label='Position' name='position' value={filterDraft.draft.position} onChange={onFilter}>
                    <option value=''>All positions</option>
                    {positionNames.map((name) => <option key={name} value={name}>{name}</option>)}
                </select>
                <Button aria-expanded={filtersOpen} onClick={() => setFiltersOpen((open) => !open)}><IoFunnelOutline /> More filters</Button>
                <SortSelect label='Sort employees' columns={columns} sort={sort} onSort={setSort} />
                <ApplyFilters changed={filterDraft.changed} onApply={applyFilters} clearable={narrowed} onClear={clearFilters} />
                <span className='ux-count' role='status'>{rows.length} {rows.length === 1 ? 'person' : 'people'}</span>
            </div>
            {filtersOpen ? (
                <div className='ux-filters'>
                    <Field label='Gender'>
                        <select name='gender' value={filterDraft.draft.gender} onChange={onFilter}><option value=''>Any</option><option>Male</option><option>Female</option></select>
                    </Field>
                    <Field label='Details missing'>
                        <select name='missing' value={filterDraft.draft.missing} onChange={onFilter}>
                            <option value=''>Show everyone</option>
                            {Object.entries(MISSING).map(([key, [label]]) => <option key={key} value={key}>{label}</option>)}
                        </select>
                    </Field>
                    <Field label={showingDismissed ? 'Dismissed from' : 'Hired from'}><input type='date' name='from' max={filterDraft.draft.to || undefined} value={filterDraft.draft.from} onChange={onFilter} /></Field>
                    <Field label={showingDismissed ? 'Dismissed to' : 'Hired to'}><input type='date' name='to' min={filterDraft.draft.from || undefined} value={filterDraft.draft.to} onChange={onFilter} /></Field>
                </div>
            ) : null}
            <Card flush>
                {!people.length && load === 'loading' ? <Loading label='Loading employees' rows={6} />
                    : !people.length && load === 'failed' ? <LoadFailed onRetry={() => { setLoad('loading'); refresh(true) }}>The employees could not be loaded. Check the connection and try again.</LoadFailed>
                        : !rows.length ? (
                            <Empty title={narrowed ? 'No one matches' : showingDismissed ? 'No one has been dismissed' : 'No employees yet'}>
                                {narrowed ? 'Try another name or fewer filters, or look under the other tab.' : showingDismissed ? null : 'Add the first person with Add Employee.'}
                            </Empty>
                        ) : (
                            <Paged rows={rows} label='employees' keepAs='list' resetKey={`${side}|${query}|${Object.values(filters).join('|')}|${sort.key}|${sort.down}`}>{(shown) => (
                                <table className='ux-table'>
                                    <thead>
                                        <tr>
                                            {columns.map((column) => <SortHeading key={column.key} column={column} sort={sort} onSort={setSort} />)}
                                            {canEdit ? <th className='is-end' aria-label='Edit' /> : null}
                                        </tr>
                                    </thead>
                                    <tbody>
                                        {shown.map((person) => {
                                            const name = nameOf(person) || 'Unnamed employee'
                                            return (
                                                <tr key={person.i_d} className={`is-link${openId === person.i_d ? ' is-selected' : ''}`} onClick={() => openPerson(person)}>
                                                    <td data-label='ID' className='ux-id'>{person.i_d}</td>
                                                    <td>
                                                        <div className='ux-person'>
                                                            <Avatar name={name} photo={fileSrc(person.profilePhotoId, 'small')} />
                                                            <button type='button' className='ux-row-button'>{name}</button>
                                                        </div>
                                                    </td>
                                                    <td data-label='Department'>{person.department || '-'}</td>
                                                    <td data-label='Position'>{person.position || '-'}</td>
                                                    <td data-label='Phone'>{person.phoneNo || '-'}</td>
                                                    <td data-label='Email'>{person.email || person.emailid || '-'}</td>
                                                    <td data-label='Hired' className='ux-date'>{showDate(person.hiredDate) || '-'}</td>
                                                    {showingDismissed ? <><td data-label='Dismissed' className='ux-date'>{showDate(person.dismissalDate)}</td><td data-label='Reason'>{person.dismissalReason || '-'}</td></> : null}
                                                    {canEdit ? <td className='is-end'><Button small aria-label={`Edit ${name}`} onClick={(event) => { event.stopPropagation(); openPerson(person, true) }}>Edit</Button></td> : null}
                                                </tr>
                                            )
                                        })}
                                    </tbody>
                                </table>
                            )}</Paged>
                        )}
            </Card>
            {openId && (isNew || employee) ? (
                <EmployeePanel
                    key={isNew ? 'new' : 'person'}
                    employee={employee}
                    fields={fields}
                    isNew={isNew}
                    editing={editing}
                    canEdit={canEdit}
                    canSeePay={canSeePay}
                    photos={photos}
                    avatar={previews.profile || fileSrc(employee?.profilePhotoId, 'small')}
                    pending={pending}
                    choices={choices}
                    saving={saving}
                    status={status}
                    problem={problem}
                    changed={changed}
                    onField={onField}
                    onPhoto={onPhoto}
                    onEdit={startEditing}
                    onDiscard={discard}
                    onSave={save}
                    onCheckDelete={checkDelete}
                    onDelete={remove}
                    onPrint={print}
                    from={from}
                    onBack={back}
                    onClose={close}
                    notice={dismissalWarning}
                />
            ) : null}
            {moving === 'import' ? <ListImport path='employees' words={IMPORT_WORDS} ask={(path, body) => fetchServer('POST', body, path, server)} onDone={() => refresh(true)} onClose={() => setMoving('')} /> : null}
            {moving === 'export' ? (
                <ListExport
                    path='employees'
                    words={{ ...EXPORT_WORDS, excelNote: `Every detail${canSeePay ? ', with salary and bank details' : ' you can see'}. It can be changed and imported again.` }}
                    ask={(path, body) => fetchServer('POST', body, path, server)}
                    shown={rows}
                    everything={people}
                    idOf={(person) => person.i_d}
                    pdfColumns={(list) => LIST_COLUMNS.filter((column) => !column.dismissed || list.some(isDismissed)).map((column) => (column.date ? { ...column, text: (person) => showDate(column.text(person)) } : column))}
                    company={companyRecord?.name || company}
                    onClose={() => setMoving('')}
                />
            ) : null}
            {approvalReport ? (
                <Dialog
                    title='Approval Rules were updated'
                    onClose={() => setApprovalReport(null)}
                    onSubmit={() => setApprovalReport(null)}
                    footer={<Button variant='primary' type='submit'>OK</Button>}
                >
                    {approvalReport.map((line) => <p key={line}>{line}</p>)}
                    <p className='ux-note'>The dismissal ended this login, so it can no longer approve. Change the workflows any time in Settings, Approval Rules.</p>
                </Dialog>
            ) : null}
        </main>
    )
}

export default withPlace(Employees)
