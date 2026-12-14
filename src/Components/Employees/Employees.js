import { useContext, useEffect, useMemo, useRef, useState } from 'react'
import { IoAdd, IoArrowDown, IoArrowUp, IoCloudUploadOutline, IoDownloadOutline, IoFunnelOutline } from 'react-icons/io5'
import ContextProvider from '../../Resources/ContextProvider'
import { uploadFile } from '../../Resources/ClientServerAPIConn/API/fileCrudApi'
import { Button, Card, Empty, Field, LoadFailed, Loading, Paged, SearchBox, SectionHead, Tabs } from '../Shared/ui/kit'
import Avatar from './Avatar'
import EmployeeExport from './EmployeeExport'
import EmployeeImport from './EmployeeImport'
import EmployeePanel from './EmployeePanel'
import { printEmployeeDocument } from './employeeDocuments'
import { FIRST_SORT, LIST_COLUMNS, MISSING, NO_FILTERS, blankEmployee, isDismissed, listEmployees, nameOf, nextEmployeeId, nextSort, photoField, showDate } from './employeeFields'
import './Employees.css'

const NO_PHOTOS = { profile: null, guarantor: null }
const PHOTO_PARTS = ['Id', 'Url', 'ViewLink', 'DownloadLink', 'LastUploadedBy']
const PHOTO_NAMES = { profile: 'Employee photo', guarantor: 'Guarantor photo' }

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
        setAlert, setAlertState, setAlertTimeout, fileSrc,
    } = useContext(ContextProvider)
    const [side, setSide] = useState('current')
    const [query, setQuery] = useState('')
    const [filters, setFilters] = useState(NO_FILTERS)
    const [filtersOpen, setFiltersOpen] = useState(false)
    const [sort, setSort] = useState(FIRST_SORT)
    const [moving, setMoving] = useState('') // 'import' or 'export' while that window is open
    const [load, setLoad] = useState('loading')
    // The record in the side panel. `null` is closed, 'new' a blank one.
    const [openId, setOpenId] = useState(null)
    const [opened, setOpened] = useState(null)
    const [editing, setEditing] = useState(false)
    const [fields, setFields] = useState(blankEmployee)
    const [changed, setChanged] = useState(false)
    const [pending, setPending] = useState(NO_PHOTOS)
    const [previews, setPreviews] = useState({})
    const [saving, setSaving] = useState(false)
    const [status, setStatus] = useState('')
    const [problem, setProblem] = useState('')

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
    const close = () => { setOpenId(null); setOpened(null); setEditing(false); clean(blankEmployee()) }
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
    const onFilter = (event) => { const { name, value } = event.target; setFilters((current) => ({ ...current, [name]: value })) }
    const clearFilters = () => { setFilters(NO_FILTERS); setQuery('') }
    const changeSide = (next) => {
        setSide(next)
        // The dates mean hired on one side and dismissed on the other.
        setFilters((current) => ({ ...current, from: '', to: '' }))
        if (next === 'current' && LIST_COLUMNS.find((column) => column.key === sort.key)?.dismissed) setSort(FIRST_SORT)
    }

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
                <select className='ux-input' aria-label='Department' name='department' value={filters.department} onChange={onFilter}>
                    <option value=''>All departments</option>
                    {departmentNames.map((name) => <option key={name} value={name}>{name}</option>)}
                </select>
                <select className='ux-input' aria-label='Position' name='position' value={filters.position} onChange={onFilter}>
                    <option value=''>All positions</option>
                    {positionNames.map((name) => <option key={name} value={name}>{name}</option>)}
                </select>
                <Button aria-expanded={filtersOpen} onClick={() => setFiltersOpen((open) => !open)}><IoFunnelOutline /> More filters</Button>
                {/* On a phone the headings are hidden, so the order is chosen here. */}
                <select className='ux-input emp-sort' aria-label='Sort employees' value={`${sort.key}|${sort.down ? 1 : 0}`} onChange={(event) => { const [key, down] = event.target.value.split('|'); setSort({ key, down: down === '1' }) }}>
                    {columns.flatMap((column) => [[0, column.key === 'id' ? 'earliest first' : column.date ? 'oldest first' : 'A to Z'], [1, column.key === 'id' ? 'latest first' : column.date ? 'newest first' : 'Z to A']].map(([down, text]) => <option key={`${column.key}${down}`} value={`${column.key}|${down}`}>{column.label}, {text}</option>))}
                </select>
                {narrowed ? <Button variant='quiet' onClick={clearFilters}>Clear</Button> : null}
                <span className='ux-count' role='status'>{rows.length} {rows.length === 1 ? 'person' : 'people'}</span>
            </div>
            {filtersOpen ? (
                <div className='emp-filters'>
                    <Field label='Gender'>
                        <select name='gender' value={filters.gender} onChange={onFilter}><option value=''>Any</option><option>Male</option><option>Female</option></select>
                    </Field>
                    <Field label='Details missing'>
                        <select name='missing' value={filters.missing} onChange={onFilter}>
                            <option value=''>Show everyone</option>
                            {Object.entries(MISSING).map(([key, [label]]) => <option key={key} value={key}>{label}</option>)}
                        </select>
                    </Field>
                    <Field label={showingDismissed ? 'Dismissed from' : 'Hired from'}><input type='date' name='from' max={filters.to || undefined} value={filters.from} onChange={onFilter} /></Field>
                    <Field label={showingDismissed ? 'Dismissed to' : 'Hired to'}><input type='date' name='to' min={filters.from || undefined} value={filters.to} onChange={onFilter} /></Field>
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
                            <Paged rows={rows} label='employees' resetKey={`${side}|${query}|${Object.values(filters).join('|')}|${sort.key}|${sort.down}`}>{(shown) => (
                                <table className='ux-table'>
                                    <thead>
                                        <tr>
                                            {columns.map((column) => (
                                                <th key={column.key} aria-sort={sort.key === column.key ? (sort.down ? 'descending' : 'ascending') : 'none'}>
                                                    <button type='button' className='emp-heading' onClick={() => setSort(nextSort(sort, column.key))}>
                                                        {column.label}
                                                        {sort.key === column.key ? (sort.down ? <IoArrowDown aria-hidden='true' /> : <IoArrowUp aria-hidden='true' />) : <IoArrowUp aria-hidden='true' className='is-idle' />}
                                                    </button>
                                                </th>
                                            ))}
                                            {canEdit ? <th className='is-end' aria-label='Edit' /> : null}
                                        </tr>
                                    </thead>
                                    <tbody>
                                        {shown.map((person) => {
                                            const name = nameOf(person) || 'Unnamed employee'
                                            return (
                                                <tr key={person.i_d} className={`is-link${openId === person.i_d ? ' is-selected' : ''}`} onClick={() => openPerson(person)}>
                                                    <td data-label='ID' className='emp-id'>{person.i_d}</td>
                                                    <td>
                                                        <div className='emp-person'>
                                                            <Avatar name={name} photo={fileSrc(person.profilePhotoId, 'small')} />
                                                            <button type='button' className='ux-row-button'>{name}</button>
                                                        </div>
                                                    </td>
                                                    <td data-label='Department'>{person.department || '-'}</td>
                                                    <td data-label='Position'>{person.position || '-'}</td>
                                                    <td data-label='Phone'>{person.phoneNo || '-'}</td>
                                                    <td data-label='Email'>{person.email || person.emailid || '-'}</td>
                                                    <td data-label='Hired' className='emp-date'>{showDate(person.hiredDate) || '-'}</td>
                                                    {showingDismissed ? <><td data-label='Dismissed' className='emp-date'>{showDate(person.dismissalDate)}</td><td data-label='Reason'>{person.dismissalReason || '-'}</td></> : null}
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
                    onClose={close}
                />
            ) : null}
            {moving === 'import' ? <EmployeeImport ask={(path, body) => fetchServer('POST', body, path, server)} onDone={() => refresh(true)} onClose={() => setMoving('')} /> : null}
            {moving === 'export' ? <EmployeeExport ask={(path, body) => fetchServer('POST', body, path, server)} shown={rows} people={people} company={companyRecord?.name || company} canSeePay={canSeePay} onClose={() => setMoving('')} /> : null}
        </main>
    )
}

export default Employees
