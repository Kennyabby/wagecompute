import { useContext, useEffect, useMemo, useRef, useState } from 'react'
import { IoCloudUploadOutline, IoDownloadOutline, IoFunnelOutline } from 'react-icons/io5'
import ContextProvider from '../../Resources/ContextProvider'
import useOpenApproval from '../../Resources/useOpenApproval'
import { Button, Card, Dialog, Empty, Field, LoadFailed, Loading, Notice, Paged, SearchBox, SectionHead, Tabs, Tag } from '../Shared/ui/kit'
import { useAskedFor, useKept, useModuleLink, withPlace } from '../Shared/ui/place'
import { SortHeading, SortSelect } from '../Shared/lists/sorting'
import SheetExport from '../Shared/lists/SheetExport'
import { showDate } from '../Employees/employeeFields'
import AttendanceImport from './AttendanceImport'
import AttendancePanel from './AttendancePanel'
import { COLUMNS, FIRST_SORT, LOOKS, MONTHS, NO_FILTERS, countOf, figure, keyOf, listPosts, money, monthText, peopleText } from './attendanceFields'
import './Attendance.css'

const MODULE = 'attendance'
const SECTION = 'postattendance'
const STATES = {
    waiting: { key: 'waiting', label: 'Waiting for approval', tab: 'Waiting for approval', none: 'Nothing is waiting for approval' },
    approved: { key: 'approved', label: 'Approved, not yet posted', tab: 'Approved', none: 'Nothing approved is left to post' },
    rejected: { key: 'rejected', label: 'Rejected', tab: 'Rejected', none: 'Nothing was rejected' },
}
const stateOf = (approval) => (approval.approved ? STATES.approved : approval.message ? STATES.rejected : STATES.waiting)

const REQUEST_COLUMNS = [
    { key: 'createdAt', label: 'Sent', date: true }, { key: 'period', label: 'Month', date: true }, { key: 'postingDate', label: 'Posting date', date: true },
    { key: 'people', label: 'People', number: true }, { key: 'days', label: 'Days worked', number: true }, { key: 'handlerId', label: 'Sent by' },
]
const requestRow = (approval) => {
    const data = approval.data || {}
    const payees = Array.isArray(data.payees) ? data.payees : []
    return {
        approval, createdAt: approval.createdAt, handlerId: approval.handlerId || '', postingDate: approval.postingDate || '', title: monthText(data), year: String(data.year || ''),
        period: `${data.year}-${String(MONTHS.indexOf(String(data.month || '').toUpperCase()) + 1).padStart(2, '0')}`,
        people: payees.length, days: payees.reduce((sum, payee) => sum + Number(payee['Total Days'] || 0), 0),
    }
}

const ApproveDialog = ({ title, busy, approve, reason, onApprove, onReason, onSubmit, onClose }) => (
    <Dialog title={title} onClose={onClose} onSubmit={onSubmit} footer={<><Button disabled={busy} onClick={onClose}>Cancel</Button><Button variant={approve ? 'primary' : 'danger'} type='submit' disabled={busy || (!approve && !reason.trim())}>{approve ? 'Approve' : 'Reject'}</Button></>}>
        <fieldset className='ux-choice' disabled={busy}>
            <legend>Your answer</legend>
            <label className='ux-check'><input type='radio' name='answer' checked={approve} onChange={() => onApprove(true)} /><span>Approve<small>The days can then be posted, or are posted at once if Settings says so.</small></span></label>
            <label className='ux-check'><input type='radio' name='answer' checked={!approve} onChange={() => onApprove(false)} /><span>Reject<small>The person who sent it sees your reason and can send it again.</small></span></label>
        </fieldset>
        {approve ? null : <Field label='Reason'><textarea rows={3} maxLength={500} value={reason} onChange={(event) => onReason(event.target.value)} /></Field>}
    </Dialog>
)

const Attendance = () => {
    const {
        storePath, fetchServer, server, intervalPeriod, company, companyRecord, employees, getEmployees, fileSrc, years,
        attendance, getAttendance, settings, setAlert, setAlertState, setAlertTimeout,
        approvals, getApprovals, removeApproval, requestApproval, postApprovalUpdate, canApproveSection, isOwnApproval,
        curApproval, setCurApproval, approvalStatus, setApprovalStatus, approvalMessage, setApprovalMessage,
    } = useContext(ContextProvider)

    const [answer, setAnswer] = useState(null)
    const [failed, setFailed] = useState('')
    const [tab, setTab] = useKept('tab', 'posted')
    const [query, setQuery] = useKept('query', '')
    const [filters, setFilters] = useKept('filters', NO_FILTERS)
    const [filtersOpen, setFiltersOpen] = useKept('filtersOpen', false)
    const [sort, setSort] = useKept('sort', FIRST_SORT)
    const [requestSort, setRequestSort] = useKept('requestSort', { key: 'createdAt', down: true })
    const [openNo, setOpenNo] = useKept('openNo', null)
    const [moving, setMoving] = useState('') // 'import' or 'export' while that window is open
    const [saving, setSaving] = useState(false)
    const [problem, setProblem] = useState('')
    const [answering, setAnswering] = useState(false)
    const turn = useRef(0)
    const { asked, from, back, done } = useAskedFor('no')
    const linkTo = useModuleLink()

    useEffect(() => {
        storePath('attendance')
        document.title = 'Attendance | Enterprise Compute Central'
    }, [storePath])

    const ask = (path, body = {}) => fetchServer('POST', body, path, server)
    const say = (text) => { setAlertState('success'); setAlert(text); setAlertTimeout(3000) }
    const load = async () => {
        const mine = turn.current + 1
        turn.current = mine
        const resp = await ask('attendance/list')
        if (turn.current !== mine) return
        if (resp?.err || !resp?.posts) setFailed(resp?.mess || 'Attendance could not be loaded. Check the connection and try again.')
        else { setAnswer(resp); setFailed('') }
    }
    // Again when someone else posts, deletes or saves a pay slip: the live
    // update changes `attendance`.
    useEffect(() => {
        if (company) load()
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [company, attendance])
    useEffect(() => {
        const name = company || window.localStorage.getItem('sessn-cmp')
        if (!name) return undefined
        const refresh = () => { getApprovals(name, companyRecord); getEmployees(name, companyRecord); load() }
        refresh()
        const timer = setInterval(refresh, intervalPeriod)
        return () => clearInterval(timer)
        // The helpers are remade on every render; these are what it depends on.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [company, intervalPeriod])

    // Posted by the server the moment it was finally approved (Settings,
    // Approval Rules), so it shows up in the list straight away.
    useEffect(() => {
        const refresh = (event) => {
            if (event.detail?.module !== MODULE) return
            getAttendance(company, companyRecord)
            load()
            setCurApproval(null)
        }
        window.addEventListener('wc:approval-auto-posted', refresh)
        return () => window.removeEventListener('wc:approval-auto-posted', refresh)
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [company, companyRecord, setCurApproval])
    useOpenApproval(MODULE, (approval) => { setCurApproval(approval) })
    // A request opened in another module is not this page's to show.
    const request = curApproval?.module === MODULE && curApproval.data ? curApproval : null
    useEffect(() => () => setCurApproval(null), []) // eslint-disable-line react-hooks/exhaustive-deps

    const posts = useMemo(() => answer?.posts || [], [answer])
    const pay = !!answer?.pay
    const admin = companyRecord?.status === 'admin'
    const seesAll = admin || companyRecord?.access === 'admin' || !!companyRecord?.permissions?.includes('all')
    const approver = canApproveSection(MODULE, SECTION)
    const requests = useMemo(() => {
        const groups = { waiting: [], approved: [], rejected: [] }
        ;(approvals || []).filter((approval) => approval.module === MODULE && keyOf(approval.section) === SECTION).forEach((approval) => {
            const { key } = stateOf(approval)
            // Anyone here may know that a month is waiting. The rest is for
            // whoever sent it and whoever can act on it.
            if (key === 'waiting' || seesAll || approver || isOwnApproval(approval)) groups[key].push(requestRow(approval))
        })
        return groups
        // isOwnApproval only reads the signed-in person.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [approvals, seesAll, approver, companyRecord?.emailid])

    const columns = COLUMNS.filter((column) => pay || !column.needsPay)
    const rows = useMemo(() => listPosts(posts, { ...filters, query, sort }), [posts, filters, query, sort])
    const asking = STATES[tab] ? tab : ''
    const requestRows = useMemo(() => {
        if (!asking) return []
        const words = keyOf(query).split(/\s+/).filter(Boolean)
        const { key, down } = requestSort
        return requests[asking]
            .filter((row) => (!filters.year || row.year === filters.year) && words.every((word) => keyOf(`${row.title} ${row.handlerId} ${row.postingDate}`).includes(word)))
            .sort((a, b) => { const order = typeof a[key] === 'number' ? a[key] - b[key] : String(a[key]).localeCompare(String(b[key])); return down ? -order : order })
    }, [asking, requests, query, filters.year, requestSort])
    const last = useMemo(() => [...posts].sort((a, b) => Number(b.no) - Number(a.no)).find((post) => post.columns) || null, [posts])
    const labels = useMemo(() => (settings || []).find((setting) => setting.name === 'import_columns')?.import_columns || [], [settings])

    // A link from Payroll or a search names the post by number.
    useEffect(() => {
        if (asked && answer) { setTab('posted'); setOpenNo(Number(asked)) }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [asked, !!answer])
    const post = openNo === null ? null : posts.find((entry) => Number(entry.no) === Number(openNo)) || null
    const missing = openNo !== null && answer && !post

    const open = (row) => { setProblem(''); setCurApproval(null); setOpenNo(row.no) }
    const openRequest = (approval) => { setProblem(''); setOpenNo(null); setCurApproval(approval) }
    const close = () => { setProblem(''); setOpenNo(null); setCurApproval(null); done() }
    const changed = () => { getAttendance(company, companyRecord); getApprovals(company, companyRecord); return load() }

    const posted = async (resp, approval) => {
        if (approval) await removeApproval(company, MODULE, SECTION, { createdAt: approval.createdAt, postingDate: approval.postingDate })
        setCurApproval(null)
        await changed()
        setTab('posted')
        setOpenNo(Number(resp.no))
        say(resp.duplicate ? `This was already posted as ${resp.documentNo || `no. ${resp.no}`}. Nothing was posted again.` : `Attendance posted as ${resp.documentNo || `no. ${resp.no}`}.`)
    }
    const postFile = async (body) => {
        const resp = await ask('attendance/post', body)
        if (resp.err || !resp.no) return resp.mess || 'It could not be posted. Nothing was saved. Please try again.'
        setMoving('')
        await posted(resp)
        return ''
    }
    const send = async (data, previous) => {
        const createdAt = previous?.createdAt || Date.now()
        const body = {
            data, createdAt, postingDate: new Date().toISOString().slice(0, 10), isApproval: true, handlerId: companyRecord?.emailid,
            messages: previous ? [...(Array.isArray(previous.messages) ? previous.messages : []), { message: previous.message, createdAt: Date.now() }] : [],
        }
        const resp = await requestApproval(company, MODULE, SECTION, body)
        if (!resp.completed) return resp.mess || 'The request could not be sent. Please try again.'
        if (previous) await removeApproval(company, MODULE, SECTION, { createdAt: previous.createdAt, postingDate: previous.postingDate })
        await changed()
        setTab('waiting')
        say('Sent for approval. It is posted once it is approved.')
        return ''
    }
    const requestFile = async ({ rows: counted, ...body }, check) => {
        const problemWith = await send({
            month: body.month, year: body.year, payees: check.payees, record: body.record, columns: body.columns, format: body.format,
            createdAt: new Date().toISOString().slice(0, 10), lastUpdatedBy: companyRecord?.emailid,
        })
        if (!problemWith) setMoving('')
        return problemWith
    }
    const during = async (work) => {
        if (saving) return
        setSaving(true)
        setProblem('')
        const problemWith = await work()
        setSaving(false)
        if (problemWith) setProblem(problemWith)
    }
    const postRequest = () => during(async () => {
        const resp = await ask('attendance/post', { approval: request.createdAt })
        if (resp.err || !resp.no) return resp.mess || 'It could not be posted. Please try again.'
        await posted(resp, request)
        return ''
    })
    const resend = () => during(async () => { const bad = await send(request.data, request); if (!bad) setCurApproval(null); return bad })
    const removeRequest = () => during(async () => {
        const resp = await removeApproval(company, MODULE, SECTION, { createdAt: request.createdAt, postingDate: request.postingDate })
        if (!resp.completed) return resp.mess || 'The request could not be removed. Please try again.'
        setCurApproval(null)
        getApprovals(company, companyRecord)
        say('Request removed.')
        return ''
    })
    const remove = () => during(async () => {
        const resp = await ask('attendance/delete', { no: post.no })
        if (resp.err || !resp.deleted) return resp.mess || 'It could not be deleted. Please try again.'
        close()
        changed()
        say(`Attendance for ${monthText(post)} deleted.`)
        return ''
    })

    const onFilter = (event) => { const { name, value } = event.target; setFilters((current) => ({ ...current, [name]: value })) }
    const narrowed = !!query.trim() || Object.values(filters).some(Boolean)
    const yearsUsed = [...new Set([...posts.map((row) => row.year), ...Object.values(requests).flat().map((row) => row.year)])].filter(Boolean).sort().reverse()
    const senders = [...new Map(posts.map((row) => [keyOf(row.postedBy), row.postedBy])).values()].filter(Boolean).sort()
    const counts = Object.keys(STATES).filter((key) => requests[key].length || tab === key)
    const unpaid = pay ? posts.filter((row) => row.noPay > 0) : []

    const summary = () => {
        if (!answer) return 'Days worked each month, from the clock to Payroll.'
        const latest = [...posts].sort((a, b) => b.period.localeCompare(a.period) || b.no - a.no)[0]
        if (!latest) return 'Post a month from your clock\'s file. Payroll is worked out from it.'
        const same = posts.filter((row) => row.period === latest.period)
        const total = (field) => same.reduce((sum, row) => sum + row[field], 0)
        return `The latest is ${monthText(latest)}: ${peopleText(total('people'))} and ${figure(total('days'))} days.`
    }
    const shown = asking ? requestRows : rows
    const photos = useMemo(() => new Map((employees || []).map((person) => [String(person.i_d), person.profilePhotoId])), [employees])

    return (
        <main className='ux att'>
            <SectionHead
                title='Attendance'
                description={summary()}
                actions={(
                    <>
                        <Button disabled={!posts.length} onClick={() => setMoving('export')}><IoDownloadOutline /> Export</Button>
                        <Button variant='primary' disabled={!answer} onClick={() => setMoving('import')}><IoCloudUploadOutline /> Post attendance</Button>
                    </>
                )}
            />
            {failed && answer ? <div className='ux-message'><Notice tone='warn' title='This may be out of date' action={<Button small onClick={load}>Try again</Button>}>{failed}</Notice></div> : null}
            {unpaid.length ? (
                <div className='ux-message'>
                    <Notice tone='warn' title={`${countOf(unpaid.length, 'month has', 'months have')} people with no pay`} action={<Button small onClick={() => { setTab('posted'); setFilters({ ...NO_FILTERS, look: 'noPay' }); setFiltersOpen(true) }}>Show {unpaid.length === 1 ? 'it' : 'them'}</Button>}>
                        {unpaid.slice(0, 4).map(monthText).join(', ')}{unpaid.length > 4 ? ` and ${unpaid.length - 4} more` : ''}. The accounts count nothing for them until Payroll works it out.
                    </Notice>
                </div>
            ) : null}
            {missing ? <div className='ux-message'><Notice tone='warn' title='That attendance is no longer there' action={<Button small onClick={close}>Close</Button>}>It may have been deleted.</Notice></div> : null}
            {counts.length ? <Tabs label='Posted or waiting' items={[{ key: 'posted', label: `Posted (${posts.length})` }, ...counts.map((key) => ({ key, label: `${STATES[key].tab} (${requests[key].length})` }))]} value={asking || 'posted'} onChange={setTab} /> : null}
            <div className='ux-toolbar'>
                <SearchBox label={asking ? 'Search by month, date or sender' : 'Search by month, ID, poster or person'} value={query} onChange={(event) => setQuery(event.target.value)} />
                <select className='ux-input' aria-label='Year' name='year' value={filters.year} onChange={onFilter}>
                    <option value=''>Any year</option>
                    {yearsUsed.map((year) => <option key={year} value={year}>{year}</option>)}
                </select>
                {asking ? <SortSelect label='Sort requests' columns={REQUEST_COLUMNS} sort={requestSort} onSort={setRequestSort} /> : (
                    <>
                        <Button aria-expanded={filtersOpen} onClick={() => setFiltersOpen((was) => !was)}><IoFunnelOutline /> More filters</Button>
                        <SortSelect label='Sort attendance' columns={columns} sort={sort} onSort={setSort} />
                    </>
                )}
                {narrowed ? <Button variant='quiet' onClick={() => { setFilters(NO_FILTERS); setQuery('') }}>Clear</Button> : null}
                <span className='ux-count' role='status'>{asking ? countOf(shown.length, 'request', 'requests') : countOf(shown.length, 'posting', 'postings')}</span>
            </div>
            {filtersOpen && !asking ? (
                <div className='ux-filters'>
                    <Field label='Posted by'>
                        <select name='by' value={filters.by} onChange={onFilter}>
                            <option value=''>Anyone</option>
                            {senders.map((name) => <option key={name} value={name}>{name}</option>)}
                        </select>
                    </Field>
                    <Field label='Needs a look'>
                        <select name='look' value={filters.look} onChange={onFilter}>
                            <option value=''>Show all</option>
                            {Object.entries(LOOKS).filter(([key]) => pay || key !== 'noPay').map(([key, [label]]) => <option key={key} value={key}>{label}</option>)}
                        </select>
                    </Field>
                </div>
            ) : null}
            <Card flush>
                {asking ? (
                    !shown.length ? <Empty title={narrowed ? 'Nothing matches' : STATES[asking].none} /> : (
                        <Paged rows={shown} label='requests' keepAs='requests' resetKey={`${tab}|${query}|${filters.year}|${requestSort.key}|${requestSort.down}`}>{(page) => (
                            <table className='ux-table'>
                                <thead><tr>{REQUEST_COLUMNS.map((column) => <SortHeading key={column.key} column={column} sort={requestSort} onSort={setRequestSort} />)}<th>State</th></tr></thead>
                                <tbody>
                                    {page.map((row) => (
                                        <tr key={row.createdAt} className={`is-link${request?.createdAt === row.createdAt ? ' is-selected' : ''}`} onClick={() => openRequest(row.approval)}>
                                            <td data-label='Sent' className='ux-date'>{showDate(row.createdAt)}</td>
                                            <td><button type='button' className='ux-row-button'>{row.title}</button></td>
                                            <td data-label='Posting date' className='ux-date'>{showDate(row.postingDate) || 'Not given'}</td>
                                            <td data-label='People'>{row.people}</td>
                                            <td data-label='Days worked'>{figure(row.days)}</td>
                                            <td data-label='Sent by'>{row.handlerId || '-'}</td>
                                            <td data-label='State'><Tag tone={asking === 'approved' ? 'good' : asking === 'rejected' ? 'bad' : ''}>{asking === 'waiting' && row.approval.approvers?.length ? 'Verified once' : STATES[asking].tab}</Tag></td>
                                        </tr>
                                    ))}
                                </tbody>
                            </table>
                        )}</Paged>
                    )
                ) : !answer && failed ? <LoadFailed onRetry={() => { setFailed(''); load() }}>{failed}</LoadFailed>
                    : !answer ? <Loading label='Loading attendance' rows={6} />
                        : !shown.length ? <Empty title={narrowed ? 'Nothing matches' : 'No attendance yet'}>{narrowed ? 'Try another word or fewer filters.' : 'Press Post attendance and choose the file from your clock. There is a template for filling it in by hand.'}</Empty> : (
                            <Paged rows={shown} label='attendance' keepAs='list' resetKey={`${query}|${Object.values(filters).join('|')}|${sort.key}|${sort.down}`}>{(page) => (
                                <table className='ux-table'>
                                    <thead><tr>{columns.map((column) => <SortHeading key={column.key} column={column} sort={sort} onSort={setSort} />)}</tr></thead>
                                    <tbody>
                                        {page.map((row) => (
                                            <tr key={row.no} className={`is-link${post?.no === row.no ? ' is-selected' : ''}`} onClick={() => open(row)}>
                                                <td data-label='ID' className='ux-id'>{row.documentNo || `No. ${row.no}`}</td>
                                                <td><button type='button' className='ux-row-button'>{monthText(row)}</button></td>
                                                <td data-label='People'><span className='att-tags'>{row.people}{row.unlisted ? <Tag tone='bad'>{row.unlisted} not listed</Tag> : null}</span></td>
                                                <td data-label='Days worked'>{figure(row.days)}</td>
                                                <td data-label='Hours'>{figure(row.hours)}</td>
                                                {pay ? <td data-label='Pay'><span className='att-tags'>{money(row.pay)}{row.noPay ? <Tag tone='bad'>{row.noPay} missing</Tag> : null}</span></td> : null}
                                                <td data-label='Pay slips saved'>{row.people && row.saved === row.people ? <Tag tone='good'>All {row.saved}</Tag> : `${row.saved} of ${row.people}`}</td>
                                                <td data-label='Posted'><span className='att-posted'>{showDate(row.postedAt) || '-'}{row.postedBy ? <small>{row.postedBy}</small> : null}</span></td>
                                            </tr>
                                        ))}
                                    </tbody>
                                </table>
                            )}</Paged>
                        )}
            </Card>
            {post || request ? (
                <AttendancePanel
                    key={post ? `post ${post.no}` : `request ${request.createdAt}`}
                    ask={ask}
                    post={post}
                    approval={post ? null : request}
                    stateOf={stateOf}
                    pay={pay}
                    photoOf={(person) => fileSrc(person.profilePhotoId || photos.get(String(person.id)), 'small')}
                    openPerson={(person) => linkTo('employees', { person: person.id }, 'Attendance')}
                    openPayroll={post ? linkTo('payroll', { month: post.period }, 'Attendance') : undefined}
                    from={post && asked ? from : ''}
                    onBack={back}
                    approver={approver}
                    mayPost={approver || (request && isOwnApproval(request))}
                    mayRemove={admin}
                    mine={request && isOwnApproval(request)}
                    saving={saving}
                    problem={problem}
                    onApprove={() => { setApprovalStatus(true); setApprovalMessage(''); setAnswering(true) }}
                    onPost={postRequest}
                    onResend={resend}
                    onRemove={removeRequest}
                    onDelete={remove}
                    onRecounted={() => { changed(); say('Attendance counted again.') }}
                    onClose={close}
                />
            ) : null}
            {answering && request ? (
                <ApproveDialog
                    title={`Attendance, ${monthText(request.data)}`}
                    busy={saving}
                    approve={!!approvalStatus}
                    reason={approvalMessage || ''}
                    onApprove={setApprovalStatus}
                    onReason={setApprovalMessage}
                    onSubmit={() => during(async () => { await postApprovalUpdate(company, MODULE, SECTION, request); setAnswering(false); return '' })}
                    onClose={() => { if (!saving) setAnswering(false) }}
                />
            ) : null}
            {moving === 'import' ? (
                <AttendanceImport ask={ask} labels={labels} last={last} approver={!!answer?.approver} pay={pay} maxRows={answer?.maxRows || 10000} years={(years || []).map(String).filter((year) => Number(year) <= new Date().getFullYear() + 1)} onPost={postFile} onRequest={requestFile} onClose={() => setMoving('')} />
            ) : null}
            {moving === 'export' ? (
                <SheetExport
                    title='Export attendance'
                    file={new Date().toISOString().slice(0, 10)}
                    choices={[
                        { key: 'shown', sheet: 'Attendance months', label: 'The postings on screen', note: `${countOf(rows.length, 'posting', 'postings')}, one row each. To export the people of a month, open it and press Export.`, make: () => ({ columns: [...columns.map((column) => ({ name: column.key, heading: column.label, type: column.number ? 'number' : column.key === 'postedAt' ? 'date' : 'text' })), { name: 'postedBy', heading: 'Posted by' }], rows: rows.map((row) => ({ ...row, id: row.documentNo || row.no, period: monthText(row) })) }) },
                    ]}
                    onClose={() => setMoving('')}
                />
            ) : null}
        </main>
    )
}

export default withPlace(Attendance)
