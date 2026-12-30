import { useEffect, useMemo, useState } from 'react'
import { IoAdd, IoArrowBack, IoCloudUploadOutline, IoDownloadOutline, IoHomeOutline, IoKeyOutline, IoArchiveOutline } from 'react-icons/io5'
import { Button, Card, Dialog, Empty, Field, LoadFailed, Loading, Notice, Paged, SearchBox, Tabs, TableRoom, Tag } from '../Shared/ui/kit'
import { useAskedFor, useKept } from '../Shared/ui/place'
import ListExport from '../Shared/lists/ListExport'
import ListImport from '../Shared/lists/ListImport'
import Avatar from '../Shared/lists/Avatar'
import HrmEmployeePanel from './HrmEmployeePanel'
import { EveryAppraisal, EveryDocument } from './HrmRecords'
import { nameOf } from './hrmEmployeeFields'
import { askedView, countOf, hasRole, holds, showDay } from './hrmShared'

const SHOWS = [
    { key: 'active', label: 'Working here' },
    { key: 'exited', label: 'Left' },
    { key: 'archived', label: 'Archived' },
]
const FILES = { sheet: 'Employees', one: 'employee', many: 'employees' }
const IMPORT_WORDS = {
    ...FILES,
    title: 'Import employees',
    subtitle: 'Add people from Excel, or change many at once. Nothing is saved until you press Import.',
    steps: 'It has a guide to each column. A file from Export also works.',
    details: 'Employee details',
    added: () => 'They are on the list now.',
    twice: 'Nobody is added twice.',
    leftOut: 'A monthly gross with its start date adds a salary row.',
}
const EXPORT_WORDS = { ...FILES, title: 'Export employees', legend: 'Which', all: 'Everyone on this tab', allNote: 'Within the locations you cover.', excelNote: 'It can be changed and imported again.' }
const PDF_COLUMNS = [['i_d', 'Staff no.'], ['firstName', 'First name'], ['lastName', 'Last name'], ['department', 'Department'], ['position', 'Position'], ['level', 'Level'], ['workLocation', 'Location']]
    .map(([key, label]) => ({ key, label, text: (row) => row[key] }))

// Who may open the people list, documents, and appraisals. The server checks
// each again (hrmEmployees.js); these only decide which views are offered.
export const readsPeople = (me) => holds(me, 'employee_management') || hasRole(me, 'super_admin', 'hr_admin', 'department_manager', 'store_manager')
export const readsAllDocuments = (me) => holds(me, 'document_upload') || holds(me, 'employee_management')
export const readsAllAppraisals = (me) => hasRole(me, 'super_admin', 'hr_admin')

const HrmEmployees = ({ me, ask, say, fileSrc, upload, company }) => {
    const views = [
        ...(readsPeople(me) ? SHOWS : []),
        ...(readsAllDocuments(me) ? [{ key: 'documents', label: 'Documents' }] : []),
        ...(readsAllAppraisals(me) ? [{ key: 'appraisals', label: 'Appraisals' }] : []),
    ]
    const [kept, setShow] = useKept('show', askedView('employees', views, views[0]?.key || 'active'))
    const show = views.some((item) => item.key === kept) ? kept : views[0]?.key || 'active'
    const records = show === 'documents' || show === 'appraisals'
    const [query, setQuery] = useKept('peopleQuery', '')
    const [rows, setRows] = useState(null)
    const [load, setLoad] = useState('loading')
    const [problem, setProblem] = useState('')
    const [lists, setLists] = useState({})
    const [picked, setPicked] = useState([])
    const [openId, setOpenId] = useKept('person', null, (id) => id !== 'new')
    const [moving, setMoving] = useState('')
    const [housing, setHousing] = useState(null) // the bulk housing dialog
    const [loginResults, setLoginResults] = useState(null)
    const { asked, from, back, done: doneAsking } = useAskedFor('person')

    const canEdit = holds(me, 'employee_management')
    const canLogins = holds(me, 'user_management')

    const refresh = async () => {
        setLoad((now) => (now === 'ready' ? 'ready' : 'loading'))
        const [resp, opts] = await Promise.all([
            ask('hrm/employees/list', { show }),
            ask('hrm/lists/options', { lists: ['departments', 'designations', 'levels', 'housingLevels', 'locations', 'banks', 'docTypes'] }),
        ])
        if (resp.err || !resp.rows) { setLoad('failed'); setProblem(resp.mess || ''); return }
        setRows(resp.rows)
        setLists(opts.lists || {})
        setLoad('ready')
    }
    useEffect(() => {
        setPicked([])
        if (!records) refresh()
        else if (!Object.keys(lists).length) ask('hrm/lists/options', { lists: ['departments', 'designations', 'levels', 'housingLevels', 'locations', 'banks', 'docTypes'] }).then((opts) => setLists(opts.lists || {}))
    }, [show]) // eslint-disable-line react-hooks/exhaustive-deps
    // A link from another page opens that person.
    useEffect(() => { if (asked) setOpenId(asked) }, [asked]) // eslint-disable-line react-hooks/exhaustive-deps

    const shown = useMemo(() => {
        const words = query.trim().toLowerCase()
        return (rows || []).filter((row) => !words || [row.i_d, row.name, row.department, row.position, row.levelName, row.workLocationName, row.email].some((value) => String(value || '').toLowerCase().includes(words)))
    }, [rows, query])

    const toggle = (id, on) => setPicked((now) => (on ? [...new Set([...now, id])] : now.filter((one) => one !== id)))
    const allOnPage = (page) => page.length && page.every((row) => picked.includes(row.i_d))

    const giveLogins = async () => {
        const resp = await ask('hrm/logins/give', { ids: picked })
        if (resp.err) { say(resp.mess || 'The logins could not be given.', 'error'); return }
        setLoginResults(resp.results)
        setPicked([])
    }
    const archive = async () => {
        const resp = await ask('hrm/employees/archive', { ids: picked, archived: show !== 'archived' })
        if (resp.err) { say(resp.mess || 'They could not be archived.', 'error'); return }
        say(show === 'archived' ? 'Brought back to the list of people who left.' : `${countOf(resp.changed, 'person', 'people')} archived.`)
        setPicked([])
        refresh()
    }
    const setHousingLevel = async () => {
        const resp = await ask('hrm/employees/housing', { ids: picked, housingLevel: housing.value })
        if (resp.err) { setHousing({ ...housing, problem: resp.mess || 'It could not be set.' }); return }
        setHousing(null)
        setPicked([])
        say(`Housing cost level set for ${countOf(resp.changed, 'person', 'people')}.`)
        refresh()
    }
    const close = () => { setOpenId(null); doneAsking() }

    return (
        <>
            {from ? <div className='ux-toolbar'><Button onClick={back}><IoArrowBack /> Back to {from}</Button></div> : null}
            <Tabs label='What to show' items={views.map((item) => ({ ...item, label: item.key === show && rows && !records ? `${item.label} (${rows.length})` : item.label }))} value={show} onChange={setShow} />
            {show === 'documents' ? <EveryDocument ask={ask} lists={lists} onOpenPerson={readsPeople(me) ? setOpenId : null} />
                : show === 'appraisals' ? <EveryAppraisal ask={ask} onOpenPerson={setOpenId} />
                    : (
                        <>
                <div className='ux-toolbar'>
                    <SearchBox label='Search by name, staff number, department, level or location' value={query} onChange={(event) => setQuery(event.target.value)} />
                    {canEdit ? <Button onClick={() => setMoving('import')}><IoCloudUploadOutline /> Import</Button> : null}
                    {canEdit ? <Button disabled={!rows?.length} onClick={() => setMoving('export')}><IoDownloadOutline /> Export</Button> : null}
                    {canEdit ? <Button variant='primary' onClick={() => setOpenId('new')}><IoAdd /> Add employee</Button> : null}
                    <span className='ux-count' role='status'>{countOf(shown.length, 'person', 'people')}</span>
                </div>
                {picked.length ? (
                    <div className='ux-toolbar hrm-picked' role='region' aria-label='For the people chosen'>
                        <strong>{countOf(picked.length, 'person', 'people')} chosen</strong>
                        {canLogins && show === 'active' ? <Button onClick={giveLogins}><IoKeyOutline /> Give sign-ins</Button> : null}
                        {canEdit && show === 'active' ? <Button onClick={() => setHousing({ value: '' })}><IoHomeOutline /> Set housing cost level</Button> : null}
                        {canEdit && show !== 'active' ? <Button onClick={archive}><IoArchiveOutline /> {show === 'archived' ? 'Bring back' : 'Archive'}</Button> : null}
                        <Button variant='quiet' onClick={() => setPicked([])}>Clear the choice</Button>
                    </div>
                ) : null}
                <Card flush>
                    {load === 'loading' && !rows ? <Loading label='Loading the employees' rows={6} />
                        : load === 'failed' ? <LoadFailed onRetry={refresh}>{problem || 'The employees could not be loaded. Check the connection and try again.'}</LoadFailed>
                            : !shown.length ? (
                                <Empty title={query ? 'Nothing matches' : show === 'active' ? 'Nobody on the list yet' : show === 'exited' ? 'Nobody has left' : 'Nobody is archived'}>
                                    {query ? 'Try another word, or look under another tab.' : show === 'active' && canEdit ? 'Add people one at a time with Add employee, or bring in a list with Import.' : null}
                                </Empty>
                            ) : (
                                <Paged rows={shown} label='employees' keepAs={`people ${show}`} resetKey={`${show}|${query}`}>{(page) => (
                                    <TableRoom>
                                        <table className='ux-table'>
                                            <thead>
                                                <tr>
                                                    {canEdit || canLogins ? <th className='hrm-tick'><input type='checkbox' aria-label='Choose everyone on this page' checked={!!allOnPage(page)} onChange={(event) => page.forEach((row) => toggle(row.i_d, event.target.checked))} /></th> : null}
                                                    <th>Employee</th><th>Staff no.</th><th>Department</th><th>Position</th><th>Level</th><th>Location</th><th>{show === 'active' ? 'Joined' : 'Left'}</th><th>Status</th>
                                                </tr>
                                            </thead>
                                            <tbody>
                                                {page.map((row) => (
                                                    <tr key={row.i_d} className={`is-link${openId === row.i_d ? ' is-selected' : ''}`} onClick={() => setOpenId(row.i_d)}>
                                                        {canEdit || canLogins ? <td className='hrm-tick' onClick={(event) => event.stopPropagation()}><input type='checkbox' aria-label={`Choose ${nameOf(row)}`} checked={picked.includes(row.i_d)} onChange={(event) => toggle(row.i_d, event.target.checked)} /></td> : null}
                                                        <td><div className='ux-person'><Avatar name={nameOf(row)} photo={row.profilePhotoId ? fileSrc(row.profilePhotoId, 'small') : ''} /><button type='button' className='ux-row-button'>{nameOf(row)}</button></div></td>
                                                        <td data-label='Staff no.' className='ux-id'>{row.i_d}</td>
                                                        <td data-label='Department'>{row.department || '-'}</td>
                                                        <td data-label='Position'>{row.position || '-'}</td>
                                                        <td data-label='Level'>{row.levelName || '-'}</td>
                                                        <td data-label='Location'>{row.workLocationName || '-'}</td>
                                                        <td data-label={show === 'active' ? 'Joined' : 'Left'} className='ux-date'>{showDay(show === 'active' ? row.hiredDate : row.dismissalDate) || '-'}</td>
                                                        <td data-label='Status'>{row.exited ? <Tag tone='bad'>{row.exitType || 'Left'}</Tag> : row.employmentStatus === 'On leave' ? <Tag tone='warn'>On leave</Tag> : <Tag tone='good'>Active</Tag>}</td>
                                                    </tr>
                                                ))}
                                            </tbody>
                                        </table>
                                    </TableRoom>
                                )}</Paged>
                            )}
                </Card>
                        </>
                    )}
            {openId ? (
                <HrmEmployeePanel
                    key={openId}
                    id={openId === 'new' ? null : openId}
                    me={me}
                    ask={ask}
                    say={say}
                    lists={lists}
                    fileSrc={fileSrc}
                    upload={upload}
                    onSaved={(id) => { setOpenId(id); refresh() }}
                    onClose={close}
                />
            ) : null}
            {moving === 'import' ? <ListImport path='hrm/employees' words={IMPORT_WORDS} ask={ask} onDone={refresh} onClose={() => setMoving('')} /> : null}
            {moving === 'export' ? (
                <ListExport
                    path='hrm/employees'
                    words={EXPORT_WORDS}
                    ask={ask}
                    shown={shown}
                    everything={rows || []}
                    idOf={(row) => row.i_d}
                    pdfColumns={() => PDF_COLUMNS}
                    company={company}
                    onClose={() => setMoving('')}
                />
            ) : null}
            {housing ? (
                <Dialog
                    title='Set the housing cost level'
                    onClose={() => setHousing(null)}
                    onSubmit={setHousingLevel}
                    footer={<><Button onClick={() => setHousing(null)}>Cancel</Button><Button variant='primary' type='submit'>Set it for {countOf(picked.length, 'person', 'people')}</Button></>}
                >
                    {housing.problem ? <Notice tone='warn'>{housing.problem}</Notice> : null}
                    <p>It sets their rent relief for PAYE from now on. Salary rows already saved keep the figures they had.</p>
                    <Field label='Housing cost level'>
                        <select value={housing.value} onChange={(event) => setHousing({ ...housing, value: event.target.value })}>
                            <option value=''>None</option>
                            {(lists.housingLevels || []).map((entry) => <option key={entry.id} value={entry.id}>{entry.name}</option>)}
                        </select>
                    </Field>
                </Dialog>
            ) : null}
            {loginResults ? (
                <Dialog
                    wide
                    title='Sign-ins'
                    onClose={() => setLoginResults(null)}
                    footer={<Button variant='primary' onClick={() => setLoginResults(null)}>Done</Button>}
                >
                    <p>Each person given a sign-in is emailed a link to choose their password. Their sign-in ID is their staff number.</p>
                    <TableRoom>
                        <table className='ux-table'>
                            <thead><tr><th>Employee</th><th>What happened</th></tr></thead>
                            <tbody>
                                {loginResults.map((result) => (
                                    <tr key={result.id}>
                                        <td>{result.name ? `${result.name} (${result.id})` : result.id}</td>
                                        <td className='is-stack'>
                                            {!result.ok ? <span>{result.problem}</span>
                                                : result.emailed ? <span>Sign-in made. The link went to {result.to}.</span>
                                                    : <span>Sign-in made, but {result.emailProblem}</span>}
                                        </td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </TableRoom>
                </Dialog>
            ) : null}
        </>
    )
}

export default HrmEmployees
