import { useEffect, useMemo, useState } from 'react'
import { IoArrowBack } from 'react-icons/io5'
import { useKept } from '../Shared/ui/place'
import { Button, Dialog, Empty, LoadFailed, Loading, Notice, Paged, SearchBox, SlideOver, Tabs, Tag } from '../Shared/ui/kit'
import Avatar from '../Shared/lists/Avatar'
import { SortHeading, SortSelect } from '../Shared/lists/sorting'
import SheetExport from '../Shared/lists/SheetExport'
import AttendanceRecount from './AttendanceRecount'
import { FORMATS, countOf, figure, keyOf, money, monthText, peopleText } from './attendanceFields'
import { showDate } from '../Employees/employeeFields'

const COLUMNS = [
    { key: 'id', label: 'ID' }, { key: 'name', label: 'Name' }, { key: 'department', label: 'Department' }, { key: 'position', label: 'Position' },
    { key: 'days', label: 'Days worked', number: true }, { key: 'hours', label: 'Hours', number: true }, { key: 'expected', label: 'Expected days', number: true }, { key: 'absent', label: 'Absent days', number: true }, { key: 'pay', label: 'Pay', number: true },
]
const inOrder = (people, { key, down }) => [...people].sort((a, b) => {
    const order = typeof a[key] === 'number' ? a[key] - (b[key] || 0) : String(a[key] ?? '').localeCompare(String(b[key] ?? ''), undefined, { numeric: true, sensitivity: 'base' })
    return down ? -order : order
})

/** The file's own rows, all of them or one person's. */
const ClockRows = ({ ask, what, person, onClear }) => {
    const [sheet, setSheet] = useState(null)
    const [failed, setFailed] = useState('')
    const [query, setQuery] = useState('')
    const load = async () => {
        setFailed('')
        const resp = await ask('attendance/rows', what)
        if (resp.err || !resp.rows) setFailed(resp.mess || 'The rows could not be loaded. Check the connection and try again.')
        else setSheet(resp)
    }
    useEffect(() => { load() }, []) // eslint-disable-line react-hooks/exhaustive-deps
    const rows = useMemo(() => {
        if (!sheet) return []
        const at = sheet.headings.indexOf(sheet.columns?.id || 'Person ID')
        const digits = (value) => String(value ?? '').replace(/\D/g, '').replace(/^0+/, '') || keyOf(value)
        const words = keyOf(query).split(/\s+/).filter(Boolean)
        return sheet.rows.filter((row) => (!person || at < 0 || digits(row[at]) === digits(person.id)) && words.every((word) => keyOf(row.join(' ')).includes(word)))
    }, [sheet, person, query])
    if (failed) return <LoadFailed onRetry={load}>{failed}</LoadFailed>
    if (!sheet) return <Loading label='Loading the file' rows={5} />
    if (!sheet.rows.length) return <Empty title='The file was not kept'>Months posted before October 2025 hold only the totals.</Empty>
    return (
        <>
            <div className='ux-toolbar'>
                <SearchBox label='Search the rows' value={query} onChange={(event) => setQuery(event.target.value)} />
                {person ? <Button small onClick={onClear}>Only {person.name || person.id}. Show everyone</Button> : null}
                <span className='ux-count' role='status'>{countOf(rows.length, 'row', 'rows')}</span>
            </div>
            <div className='ux-card'>
                {rows.length ? (
                    <Paged rows={rows} label='rows' resetKey={`${person?.id}|${query}`}>{(shown, start) => (
                        <table className='ux-table'>
                            <thead><tr>{sheet.headings.map((heading) => <th key={heading}>{heading}</th>)}</tr></thead>
                            <tbody>{shown.map((row, index) => <tr key={start + index}>{row.map((cell, at) => <td key={sheet.headings[at]} data-label={sheet.headings[at]}>{String(cell) || '-'}</td>)}</tr>)}</tbody>
                        </table>
                    )}</Paged>
                ) : <Empty title='Nothing matches' />}
            </div>
        </>
    )
}

/**
 * One month: posted, or a request waiting to be. `post` is a row of the
 * Attendance list; `approval` a request. Exactly one is given.
 */
const AttendancePanel = ({ ask, post, approval, stateOf, pay, photoOf, openPerson, openPayroll, from, onBack, approver, mayPost, mayRemove, mine, saving, problem, onApprove, onPost, onResend, onRemove, onDelete, onRecounted, onClose }) => {
    const what = useMemo(() => (post ? { no: post.no } : { approval: approval.createdAt }), [post?.no, approval?.createdAt]) // eslint-disable-line react-hooks/exhaustive-deps
    const keep = post ? `att ${post.no}` : ''
    const [side, setSide] = useKept(keep && `${keep} side`, 'people')
    const [query, setQuery] = useKept(keep && `${keep} query`, '')
    const [sort, setSort] = useKept(keep && `${keep} sort`, { key: 'id', down: false })
    const [person, setPerson] = useState(null)
    const [detail, setDetail] = useState(null)
    const [failed, setFailed] = useState('')
    const [asking, setAsking] = useState('')
    const [verdict, setVerdict] = useState(null)

    const load = async () => {
        setFailed('')
        const resp = await ask(post ? 'attendance/open' : 'attendance/approval', what)
        if (resp.err || !resp.people) setFailed(resp.mess || 'It could not be loaded. Check the connection and try again.')
        else setDetail(resp)
    }
    useEffect(() => { setDetail(null); load() }, [what, post?.pay, post?.saved]) // eslint-disable-line react-hooks/exhaustive-deps

    const people = useMemo(() => {
        const words = keyOf(query).split(/\s+/).filter(Boolean)
        return inOrder((detail?.people || []).filter((entry) => words.every((word) => keyOf(`${entry.id} ${entry.name} ${entry.department} ${entry.position}`).includes(word))), sort)
    }, [detail, query, sort])
    const extra = useMemo(() => [...new Set((detail?.people || []).flatMap((entry) => Object.keys(entry.more || {})))], [detail])
    const columns = COLUMNS.filter((column) => pay || column.key !== 'pay')
    const total = (field) => (detail?.people || []).reduce((sum, entry) => sum + Number(entry[field] || 0), 0)
    const data = post || approval.data || {}
    const title = monthText(data)
    const state = approval ? stateOf(approval) : null
    const format = FORMATS.find(([key]) => key === (post?.format || data.format))

    const makeTotals = () => ({ columns: columns.map((column) => ({ name: column.key, heading: column.label, type: column.number ? 'number' : 'text' })), rows: people })
    const makeRecord = async () => {
        const resp = await ask('attendance/rows', { ...what, exporting: true })
        if (resp.err || !resp.rows) throw new Error(resp.mess || 'The rows could not be loaded. Please try again.')
        if (!resp.rows.length) throw new Error('The file was not kept for this month, so only the totals can be exported.')
        return { columns: resp.headings.map((heading, index) => ({ name: String(index), heading })), rows: resp.rows.map((row) => Object.fromEntries(row.map((cell, index) => [index, cell]))) }
    }

    const askDelete = async () => {
        setVerdict(null)
        setAsking('delete')
        const resp = await ask('attendance/deleteCheck', { no: post.no })
        setVerdict(resp.err || resp.allowed === undefined ? { failed: true, reason: resp.mess || 'It could not be checked. Please try again.' } : resp)
    }

    return (
        <>
            <SlideOver
                wide
                className='att-panel'
                title={`Attendance, ${title}`}
                subtitle={post ? (post.documentNo || `No. ${post.no}`) : state.label}
                onClose={() => { if (!saving) onClose() }}
                footer={post ? (
                    <>
                        {from ? <Button className={post.deletable ? undefined : 'ux-push'} onClick={onBack}><IoArrowBack /> Back to {from}</Button> : null}
                        {post.deletable ? <Button variant='danger' className='ux-push' disabled={saving} onClick={askDelete}>Delete</Button> : null}
                        {post.fileRows ? <Button disabled={!detail} onClick={() => setAsking('recount')}>Recount hours</Button> : null}
                        <Button disabled={!detail} onClick={() => setAsking('export')}>Export</Button>
                        {openPayroll ? <Button variant='primary' onClick={openPayroll}>Open in Payroll</Button> : <Button variant='primary' onClick={onClose}>Close</Button>}
                    </>
                ) : (
                    <>
                        {mayRemove ? <Button variant='danger' className='ux-push' disabled={saving} onClick={() => setAsking('remove')}>Remove request</Button> : null}
                        <Button disabled={!detail} onClick={() => setAsking('export')}>Export</Button>
                        {state.key === 'rejected' && mine ? <Button disabled={saving} onClick={onResend}>Send again</Button> : null}
                        {state.key === 'waiting' && approver ? <Button variant='primary' disabled={saving} onClick={onApprove}>Approve or reject</Button> : null}
                        {state.key === 'approved' && mayPost ? <Button variant='primary' disabled={saving} onClick={onPost}>{saving ? 'Posting...' : 'Post attendance'}</Button> : null}
                    </>
                )}
            >
                {problem ? <div className='ux-message'><Notice tone='warn' title='This needs your attention'><span role='alert'>{problem}</span></Notice></div> : null}
                {approval ? <div className='ux-message'><Notice tone={state.key === 'rejected' ? 'warn' : state.key === 'approved' ? 'good' : ''} title={state.label}>{state.key === 'rejected' ? approval.message : state.key === 'approved' ? 'It can be posted now. Its days and pay are the ones below.' : approval.approvers?.length ? 'Verified once, and waiting for the final approval.' : 'Nothing is posted until it is approved.'}</Notice></div> : null}
                {detail?.locked ? <div className='ux-message'><Notice title='This month is closed in the accounts'>{detail.locked}</Notice></div> : null}
                {pay && post?.noPay ? <div className='ux-message'><Notice tone='warn' title={`${peopleText(post.noPay)} ${post.noPay === 1 ? 'has' : 'have'} no pay on this month`} action={openPayroll ? <Button small onClick={openPayroll}>Open in Payroll</Button> : null}>So the accounts count nothing for them. Payroll can work it out.</Notice></div> : null}
                <dl className='ux-facts att-facts'>
                    <div><dt>People</dt><dd>{detail ? detail.people.length : '-'}</dd></div>
                    <div><dt>Days and hours</dt><dd>{detail ? `${figure(total('days'))} days, ${figure(total('hours'))} hours` : '-'}</dd></div>
                    {pay ? <div><dt>Pay for the days worked</dt><dd>{detail ? money(total('pay')) : '-'}</dd></div> : null}
                    {post ? <div><dt>Pay slips saved</dt><dd>{post.saved} of {post.people}</dd></div> : null}
                    <div><dt>{post ? 'Posted' : 'Sent'}</dt><dd>{showDate(post ? post.postedAt : approval.createdAt) || 'Not recorded'}{(post?.postedBy || approval?.handlerId) ? ` by ${post?.postedBy || approval.handlerId}` : ''}</dd></div>
                    {post?.approvedBy ? <div><dt>Approved by</dt><dd>{post.approvedBy}</dd></div> : null}
                    {format ? <div><dt>Hours were written as</dt><dd>{format[1]}</dd></div> : null}
                </dl>
                <Tabs label='People or the file' items={[{ key: 'people', label: `People${detail ? ` (${detail.people.length})` : ''}` }, { key: 'rows', label: 'The clock\'s rows' }]} value={side} onChange={(key) => { setSide(key); setPerson(null) }} />
                {side === 'rows' ? <ClockRows ask={ask} what={what} person={person} onClear={() => setPerson(null)} />
                    : failed ? <LoadFailed onRetry={load}>{failed}</LoadFailed>
                        : !detail ? <Loading label='Loading the people' rows={6} /> : (
                            <>
                                <div className='ux-toolbar'>
                                    <SearchBox label='Search by name, ID, department or position' value={query} onChange={(event) => setQuery(event.target.value)} />
                                    <SortSelect label='Sort people' columns={columns} sort={sort} onSort={setSort} />
                                    <span className='ux-count' role='status'>{peopleText(people.length)}</span>
                                </div>
                                <div className='ux-card'>
                                    {!people.length ? <Empty title={query ? 'Nothing matches' : 'Nobody is on it'} /> : (
                                        <Paged rows={people} label='people' keepAs={keep && `${keep} people`} resetKey={`${query}|${sort.key}|${sort.down}`}>{(shown) => (
                                            <table className='ux-table'>
                                                <thead><tr>{columns.map((column) => <SortHeading key={column.key} column={column} sort={sort} onSort={setSort} />)}{extra.map((name) => <th key={name}>{name}</th>)}<th aria-label='Days' /></tr></thead>
                                                <tbody>
                                                    {shown.map((entry) => {
                                                        const open = entry.listed ? openPerson(entry) : undefined
                                                        const name = entry.name || 'Unnamed'
                                                        return (
                                                            <tr key={entry.id}>
                                                                <td data-label='ID' className='ux-id'>{entry.id}</td>
                                                                <td><div className='ux-person'><Avatar name={name} photo={photoOf(entry)} />{open ? <button type='button' className='ux-row-button' title='Open their employee record' onClick={open}>{name}</button> : <span>{name}</span>}{entry.listed ? null : <Tag tone='bad'>Not on the list</Tag>}</div></td>
                                                                <td data-label='Department'>{entry.department || '-'}</td>
                                                                <td data-label='Position'>{entry.position || '-'}</td>
                                                                <td data-label='Days worked'>{figure(entry.days)}</td>
                                                                <td data-label='Hours'>{figure(entry.hours)}</td>
                                                                <td data-label='Expected days'>{figure(entry.expected)}</td>
                                                                <td data-label='Absent days'>{figure(entry.absent)}</td>
                                                                {pay ? <td data-label='Pay'>{entry.pay === null ? <Tag tone='bad'>Missing</Tag> : money(entry.pay)}</td> : null}
                                                                {extra.map((key) => <td key={key} data-label={key}>{entry.more?.[key] ?? '-'}</td>)}
                                                                <td className='is-end'><Button small aria-label={`See the days of ${name}`} onClick={() => { setPerson(entry); setSide('rows') }}>Days</Button></td>
                                                            </tr>
                                                        )
                                                    })}
                                                </tbody>
                                            </table>
                                        )}</Paged>
                                    )}
                                </div>
                            </>
                        )}
            </SlideOver>
            {asking === 'export' ? (
                <SheetExport
                    title={`Export ${title}`}
                    file={title}
                    choices={[
                        { key: 'totals', sheet: 'Attendance', label: 'Days for each person', note: `${peopleText(people.length)}, in the order on screen.`, make: makeTotals },
                        { key: 'record', sheet: 'Attendance record', label: 'The clock\'s own rows', note: 'Every day, as in the file that was posted.', make: makeRecord },
                    ]}
                    onClose={() => setAsking('')}
                />
            ) : null}
            {asking === 'recount' ? <AttendanceRecount ask={ask} post={post} pay={pay} title={title} onDone={() => { setAsking(''); load(); onRecounted() }} onClose={() => setAsking('')} /> : null}
            {asking === 'remove' ? (
                <Dialog title='Remove this request?' onClose={() => setAsking('')} onSubmit={() => { setAsking(''); onRemove() }} footer={<><Button onClick={() => setAsking('')}>Keep</Button><Button variant='danger' type='submit'>Remove request</Button></>}>
                    <p>{title} was not posted, and the file that came with it goes too. It can be sent again from the file.</p>
                </Dialog>
            ) : null}
            {asking === 'delete' ? (
                <Dialog
                    title={verdict && !verdict.allowed ? 'This cannot be deleted' : `Delete ${title}?`}
                    onClose={() => setAsking('')}
                    onSubmit={() => { if (verdict?.allowed) { setAsking(''); onDelete() } }}
                    footer={verdict && !verdict.allowed ? (
                        <>{verdict.failed ? <Button onClick={askDelete}>Try again</Button> : null}<Button variant='primary' onClick={() => setAsking('')}>Close</Button></>
                    ) : (
                        <><Button onClick={() => setAsking('')}>Keep</Button><Button variant='danger' type='submit' disabled={!verdict}>{verdict ? 'Delete attendance' : 'Checking...'}</Button></>
                    )}
                >
                    {!verdict ? <p role='status'>Checking the accounts and the pay slips...</p>
                        : !verdict.allowed ? <p role='alert'>{verdict.reason}</p>
                            : <p role='status'>The days and pay of {peopleText(post.people)} go with it{verdict.saved ? `, and so do ${countOf(verdict.saved, 'saved pay slip', 'saved pay slips')}` : ''}. It cannot be brought back, but the file can be posted again.</p>}
                </Dialog>
            ) : null}
        </>
    )
}

export default AttendancePanel
