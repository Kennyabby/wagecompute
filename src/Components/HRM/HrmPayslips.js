import { useEffect, useRef, useState } from 'react'
import { IoDocumentTextOutline, IoDownloadOutline, IoMailOutline } from 'react-icons/io5'
import { Button, Card, Empty, Field, Loading, Notice, Paged, SlideOver, Stat, TableRoom, Tag } from '../Shared/ui/kit'
import SheetExport from '../Shared/lists/SheetExport'
import { asSheet } from './HrmAttendance'
import { Person, countOf, hasRole, holds, naira, openDocument, showDay } from './hrmShared'

// Payslips and pension (plan 7.6 and 7.8). A payslip exists only for a line on
// an approved run, and the PDF is drawn by the server
// (UserModule/HRM/hrmPayslips.js), so what someone opens here is the same file
// that went out by email.

export const readsPension = (me) => holds(me, 'pension_management') || holds(me, 'payroll_read') || hasRole(me, 'super_admin')
export const sendsPayslips = (me) => holds(me, 'payroll_preparation')

const Problem = ({ text }) => (text ? <div className='ux-message'><Notice tone='warn' title='This needs your attention'><span role='alert'>{text}</span></Notice></div> : null)
const monthText = (month) => {
    const [year, m] = String(month || '').split('-').map(Number)
    return year && m ? new Date(Date.UTC(year, m - 1, 15)).toLocaleDateString('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' }) : month
}
const lastMonth = () => {
    const now = new Date(Date.now() + 3600e3)
    return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 1, 1)).toISOString().slice(0, 7)
}

/** Opens one payslip PDF. Returns an error message, or '' when it opened. */
const openSlip = async (ask, id) => {
    const resp = await ask('hrm/payslips/pdf', { id })
    if (resp.err || !resp.data) return resp.mess || 'The payslip could not be opened.'
    openDocument(resp)
    return ''
}

/** The payslips of one approved run: open any of them, or email them all. */
export const RunPayslips = ({ me, ask, say, run, onClose }) => {
    const [data, setData] = useState(null)
    const [problem, setProblem] = useState('')
    const [opening, setOpening] = useState('')
    const [sending, setSending] = useState(null)
    const stop = useRef(false)
    const fetchIt = async () => {
        const resp = await ask('hrm/payslips/run', { id: run.id })
        if (resp.err || !resp.payslips) { setProblem(resp.mess || 'The payslips could not be loaded.'); return }
        setData(resp)
    }
    useEffect(() => { fetchIt() }, [run.id]) // eslint-disable-line react-hooks/exhaustive-deps
    useEffect(() => () => { stop.current = true }, [])

    const open = async (id) => {
        setOpening(id)
        const failed = await openSlip(ask, id)
        setOpening('')
        if (failed) setProblem(failed)
    }

    // The server sends 15 at a time, so the page asks again until it says
    // done. That keeps each request short and lets the count move as it goes.
    const send = async (onlyUnsent) => {
        setProblem('')
        stop.current = false
        let from = 0
        let sent = 0
        let failed = 0
        setSending({ sent, failed, total: null })
        for (;;) {
            // eslint-disable-next-line no-await-in-loop
            const resp = await ask('hrm/payslips/send', { id: run.id, from, onlyUnsent })
            if (resp.err || !resp.results) { setProblem(resp.mess || 'The payslips could not be sent.'); break }
            sent += resp.results.filter((row) => row.ok).length
            failed += resp.results.filter((row) => !row.ok).length
            setSending({ sent, failed, total: resp.total })
            from = resp.next
            if (resp.done || stop.current) break
        }
        setSending(null)
        if (sent || failed) say(failed ? `${countOf(sent, 'payslip', 'payslips')} sent. ${countOf(failed, 'was', 'were')} not sent; the list shows why.` : `${countOf(sent, 'payslip', 'payslips')} sent.`, failed ? 'error' : 'success')
        fetchIt()
    }

    const slips = data?.payslips || []
    const unsent = slips.filter((slip) => !slip.sentAt).length
    const noEmail = slips.filter((slip) => !slip.email).length
    const sends = sendsPayslips(me)
    return (
        <SlideOver className='hrm-overlay' title={`Payslips for run ${run.no}`} subtitle={`${monthText(run.month)}, ${run.locationName}`} wide onClose={onClose}
            footer={sends && slips.length ? (
                <>
                    <Button disabled={!!sending} onClick={() => send(false)}>Send to everyone again</Button>
                    <Button variant='primary' disabled={!!sending || !unsent} onClick={() => send(true)}><IoMailOutline aria-hidden='true' /> {sending ? 'Sending' : unsent ? `Email ${countOf(unsent, 'payslip', 'payslips')} not sent yet` : 'Every payslip is sent'}</Button>
                </>
            ) : null}>
            <Problem text={problem} />
            {sending ? (
                <Notice tone='info' title='Sending payslips'>
                    <span role='status'>{sending.sent} sent{sending.failed ? `, ${sending.failed} not sent` : ''}{sending.total !== null ? ` of ${sending.total}` : ''}. Keep this panel open until it finishes.</span>
                </Notice>
            ) : null}
            {noEmail && sends ? <Notice tone='warn' title={`${countOf(noEmail, 'person has', 'people have')} no email address`}>Add one on the employee record under Contact, then send the ones not sent yet.</Notice> : null}
            {!data ? <Loading label='Loading the payslips' rows={5} /> : !slips.length ? <Empty title='No payslips here'>This run has no lines you can see.</Empty> : (
                <Paged rows={slips} label='payslips' size={25} sizes={[50, 100]}>
                    {(page) => (
                        <TableRoom>
                            <table className='ux-table'>
                                <thead><tr><th>Employee</th><th>Email</th><th className='is-number'>Net pay</th><th>Sent</th><th><span className='hrm-sr'>Open</span></th></tr></thead>
                                <tbody>{page.map((slip) => (
                                    <tr key={slip.id}>
                                        <td><Person id={slip.employeeId} name={slip.name} /></td>
                                        <td>{slip.email || <Tag tone='warn'>No email</Tag>}</td>
                                        <td className='is-number'>{naira(slip.net)}</td>
                                        <td>{slip.sentAt ? <Tag tone='good'>Sent {showDay(slip.sentAt)}</Tag> : slip.error ? <Tag tone='bad'>Not sent: {slip.error}</Tag> : <Tag>Not sent yet</Tag>}</td>
                                        <td><Button small disabled={opening === slip.id} onClick={() => open(slip.id)}><IoDocumentTextOutline aria-hidden='true' /> {opening === slip.id ? 'Opening' : 'Open PDF'}</Button></td>
                                    </tr>
                                ))}</tbody>
                            </table>
                        </TableRoom>
                    )}
                </Paged>
            )}
        </SlideOver>
    )
}

/** The pension paid over a range of months, for HR, finance and pension admins. */
export const PensionReport = ({ ask }) => {
    const [filter, setFilter] = useState({ from: lastMonth(), to: lastMonth(), location: '', department: '', employeeId: '' })
    const [locations, setLocations] = useState([])
    const [departments, setDepartments] = useState([])
    const [data, setData] = useState(null)
    const [busy, setBusy] = useState(false)
    const [problem, setProblem] = useState('')
    const [exporting, setExporting] = useState(false)
    useEffect(() => {
        ask('hrm/lists/options', { lists: ['locations', 'departments'] }).then((resp) => {
            setLocations(resp.lists?.locations || [])
            setDepartments(resp.lists?.departments || [])
        })
    }, []) // eslint-disable-line react-hooks/exhaustive-deps
    const set = (key) => (event) => setFilter({ ...filter, [key]: event.target.value })
    const run = async () => {
        setBusy(true)
        setProblem('')
        const resp = await ask('hrm/pension/report', filter)
        setBusy(false)
        if (resp.err || !resp.rows) { setProblem(resp.mess || 'The report could not be made.'); return }
        setData(resp)
    }
    useEffect(() => { run() }, []) // eslint-disable-line react-hooks/exhaustive-deps
    return (
        <>
            <div className='ux-grid hrm-filters'>
                <Field label='From'><input type='month' value={filter.from} onChange={set('from')} /></Field>
                <Field label='To'><input type='month' value={filter.to} min={filter.from} onChange={set('to')} /></Field>
                <Field label='Location'>
                    <select value={filter.location} onChange={set('location')}>
                        <option value=''>Every location</option>
                        {locations.map((place) => <option key={place.id} value={place.id}>{place.name}</option>)}
                    </select>
                </Field>
                <Field label='Department'>
                    <select value={filter.department} onChange={set('department')}>
                        <option value=''>Every department</option>
                        {departments.map((item) => <option key={item.id} value={item.name}>{item.name}</option>)}
                    </select>
                </Field>
                <Field label='Staff number (optional)'><input maxLength={40} value={filter.employeeId} onChange={set('employeeId')} /></Field>
                <div className='ux-actions'>
                    <Button variant='primary' disabled={busy || !filter.from} onClick={run}>{busy ? 'Working it out' : 'Show the report'}</Button>
                    {data?.rows.length ? <Button onClick={() => setExporting(true)}><IoDownloadOutline aria-hidden='true' /> Export</Button> : null}
                </div>
            </div>
            <Problem text={problem} />
            {!data ? <Loading rows={4} /> : (
                <>
                    <div className='ux-stats'>
                        <Stat label='Employee pension' value={naira(data.totals.employee)} note={countOf(data.totals.people, 'person', 'people')} />
                        <Stat label='Company pension' value={naira(data.totals.company)} />
                        <Stat label='Total to the funds' value={naira(data.totals.all)} note={filter.from === filter.to ? monthText(filter.from) : `${monthText(filter.from)} to ${monthText(filter.to)}`} />
                    </div>
                    {!data.rows.length ? <Empty title='No pension in these months'>Pension shows here once a payroll run with pension on it is approved.</Empty> : (
                        <Paged rows={data.rows} label='rows' size={25} sizes={[50, 100]}>
                            {(page) => (
                                <TableRoom>
                                    <table className='ux-table'>
                                        <thead><tr>{data.columns.map((heading, index) => <th key={heading} className={index >= 7 && index <= 9 ? 'is-number' : undefined}>{heading}</th>)}</tr></thead>
                                        {/* eslint-disable-next-line react/no-array-index-key */}
                                        <tbody>{page.map((row, rowIndex) => <tr key={`${row[0]}-${row[1]}-${rowIndex}`}>{row.map((cell, index) => <td key={data.columns[index]} className={index >= 7 && index <= 9 ? 'is-number' : undefined}>{index >= 7 && index <= 9 ? naira(cell) : index === 0 ? monthText(cell) : index === 10 ? showDay(cell) : cell || '-'}</td>)}</tr>)}</tbody>
                                    </table>
                                </TableRoom>
                            )}
                        </Paged>
                    )}
                </>
            )}
            {exporting ? (
                <SheetExport title='Export the pension report' file={`pension ${filter.from} to ${filter.to}`} onClose={() => setExporting(false)} choices={[
                    { key: 'all', label: 'Every row shown', note: 'One row per person per month.', sheet: 'Pension', make: async () => asSheet(data) },
                ]} />
            ) : null}
        </>
    )
}

/**
 * Every approved payslip in reach, across runs: find one person's slip for a
 * month without opening the run it was on.
 */
export const AllPayslips = ({ ask }) => {
    const [filter, setFilter] = useState({ from: lastMonth(), to: lastMonth(), location: '', department: '', employeeId: '' })
    const [locations, setLocations] = useState([])
    const [departments, setDepartments] = useState([])
    const [data, setData] = useState(null)
    const [busy, setBusy] = useState(false)
    const [problem, setProblem] = useState('')
    const [opening, setOpening] = useState('')
    const [exporting, setExporting] = useState(false)
    useEffect(() => {
        ask('hrm/lists/options', { lists: ['locations', 'departments'] }).then((resp) => {
            setLocations(resp.lists?.locations || [])
            setDepartments(resp.lists?.departments || [])
        })
    }, []) // eslint-disable-line react-hooks/exhaustive-deps
    const set = (key) => (event) => setFilter({ ...filter, [key]: event.target.value })
    const run = async () => {
        setBusy(true)
        setProblem('')
        const resp = await ask('hrm/payslips/list', filter)
        setBusy(false)
        if (resp.err || !resp.payslips) { setProblem(resp.mess || 'The payslips could not be loaded.'); setData((before) => before || { payslips: [] }); return }
        setData(resp)
    }
    useEffect(() => { run() }, []) // eslint-disable-line react-hooks/exhaustive-deps
    const open = async (id) => {
        setOpening(id)
        const failed = await openSlip(ask, id)
        setOpening('')
        if (failed) setProblem(failed)
    }
    const total = (key) => (data?.payslips || []).reduce((sum, slip) => sum + Number(slip[key] || 0), 0)
    const sheet = () => asSheet({
        columns: ['Month', 'Run', 'Staff number', 'Name', 'Department', 'Location', 'Gross', 'Deductions', 'Net pay', 'Email', 'Emailed on'],
        rows: data.payslips.map((slip) => [slip.month, slip.runNo, slip.employeeId, slip.name, slip.department, slip.location, slip.gross, slip.deductions, slip.net, slip.email, slip.sentAt ? showDay(slip.sentAt) : '']),
    })
    return (
        <>
            <div className='ux-grid hrm-filters'>
                <Field label='From'><input type='month' value={filter.from} onChange={set('from')} /></Field>
                <Field label='To'><input type='month' value={filter.to} min={filter.from} onChange={set('to')} /></Field>
                <Field label='Location'>
                    <select value={filter.location} onChange={set('location')}>
                        <option value=''>Every location</option>
                        {locations.map((place) => <option key={place.id} value={place.id}>{place.name}</option>)}
                    </select>
                </Field>
                <Field label='Department'>
                    <select value={filter.department} onChange={set('department')}>
                        <option value=''>Every department</option>
                        {departments.map((item) => <option key={item.id} value={item.name}>{item.name}</option>)}
                    </select>
                </Field>
                <Field label='Staff number (optional)'><input maxLength={40} value={filter.employeeId} onChange={set('employeeId')} /></Field>
                <div className='ux-actions'>
                    <Button variant='primary' disabled={busy || !filter.from} onClick={run}>{busy ? 'Finding them' : 'Show the payslips'}</Button>
                    {data?.payslips.length ? <Button onClick={() => setExporting(true)}><IoDownloadOutline aria-hidden='true' /> Export</Button> : null}
                </div>
            </div>
            <Problem text={problem} />
            {!data ? <Loading rows={4} /> : (
                <>
                    <div className='ux-stats'>
                        <Stat label='Payslips' value={countOf(data.payslips.length, 'payslip', 'payslips')} note={filter.from === filter.to ? monthText(filter.from) : `${monthText(filter.from)} to ${monthText(filter.to)}`} />
                        <Stat label='Gross' value={naira(total('gross'))} />
                        <Stat label='Net pay' value={naira(total('net'))} />
                    </div>
                    {!data.payslips.length ? <Empty title='No payslips in these months'>A payslip shows here once the payroll run it is on is approved.</Empty> : (
                        <Paged rows={data.payslips} label='payslips' size={25} sizes={[50, 100]}>
                            {(page) => (
                                <TableRoom>
                                    <table className='ux-table'>
                                        <thead><tr><th>Month</th><th>Run</th><th>Name (ID)</th><th>Department</th><th>Location</th><th className='is-number'>Gross</th><th className='is-number'>Deductions</th><th className='is-number'>Net pay</th><th>Emailed</th><th><span className='hrm-sr'>Open</span></th></tr></thead>
                                        <tbody>{page.map((slip) => (
                                            <tr key={slip.id}>
                                                <td>{monthText(slip.month)}</td>
                                                <td>{slip.runNo}</td>
                                                <td className='hrm-keep'><Person id={slip.employeeId} name={slip.name} /></td>
                                                <td className='hrm-keep'>{slip.department || '-'}</td>
                                                <td className='hrm-keep'>{slip.location || '-'}</td>
                                                <td className='is-number'>{naira(slip.gross)}</td>
                                                <td className='is-number'>{naira(slip.deductions)}</td>
                                                <td className='is-number'><strong>{naira(slip.net)}</strong></td>
                                                <td className='hrm-keep'>{slip.sentAt ? showDay(slip.sentAt) : slip.email ? <Tag>Not yet</Tag> : <Tag tone='warn'>No email</Tag>}</td>
                                                <td className='is-end'><Button small disabled={opening === slip.id} onClick={() => open(slip.id)}><IoDocumentTextOutline aria-hidden='true' /> {opening === slip.id ? 'Opening' : 'Open PDF'}</Button></td>
                                            </tr>
                                        ))}</tbody>
                                    </table>
                                </TableRoom>
                            )}
                        </Paged>
                    )}
                </>
            )}
            {exporting ? (
                <SheetExport title='Export the payslips' file={`payslips ${filter.from} to ${filter.to}`} onClose={() => setExporting(false)} choices={[
                    { key: 'all', label: 'Every payslip shown', note: 'One row per person per month.', sheet: 'Payslips', make: async () => sheet() },
                ]} />
            ) : null}
        </>
    )
}

/**
 * Basic Payroll's months from before the move to HRM, read only. Each saved
 * slip opens as the same payslip PDF HRM uses.
 */
export const BasicHistory = ({ ask }) => {
    const [months, setMonths] = useState(null)
    const [open, setOpen] = useState(null)
    const [slips, setSlips] = useState(null)
    const [problem, setProblem] = useState('')
    const [opening, setOpening] = useState('')
    useEffect(() => {
        ask('hrm/payslips/basic', {}).then((resp) => {
            if (resp.err || !resp.months) { setProblem(resp.mess || 'The months could not be loaded.'); setMonths([]); return }
            setMonths(resp.months)
        })
    }, []) // eslint-disable-line react-hooks/exhaustive-deps
    const show = async (month) => {
        setOpen(month)
        setSlips(null)
        const resp = await ask('hrm/payslips/basic', { no: month.no })
        if (resp.err || !resp.slips) { setProblem(resp.mess || 'The slips could not be loaded.'); setSlips([]); return }
        setSlips(resp.slips)
    }
    const pdf = async (id) => {
        setOpening(id)
        const failed = await openSlip(ask, id)
        setOpening('')
        if (failed) setProblem(failed)
    }
    return (
        <>
            <p className='hrm-note'>Pay slips saved in basic Payroll before this workspace moved to HRM. They are kept as they were saved and cannot change.</p>
            <Problem text={problem} />
            {!months ? <Loading rows={4} /> : !months.length ? <Empty title='No basic Payroll months'>This workspace has no pay slips from before HRM.</Empty> : (
                <Paged rows={months} label='months' size={20}>
                    {(page) => (
                        <TableRoom>
                            <table className='ux-table'>
                                <thead><tr><th>Month</th><th>Attendance post</th><th className='is-number'>People</th><th className='is-number'>Gross</th><th className='is-number'>Net pay</th></tr></thead>
                                <tbody>{page.map((month) => (
                                    <tr key={month.no}>
                                        <td><button type='button' className='ux-row-button' onClick={() => show(month)}>{monthText(month.month)}</button></td>
                                        <td>{month.no}</td><td className='is-number'>{month.people}</td><td className='is-number'>{naira(month.gross)}</td><td className='is-number'>{naira(month.net)}</td>
                                    </tr>
                                ))}</tbody>
                            </table>
                        </TableRoom>
                    )}
                </Paged>
            )}
            {open ? (
                <SlideOver className='hrm-overlay' title={`${monthText(open.month)}, basic Payroll`} subtitle={`Attendance post ${open.no}`} wide onClose={() => setOpen(null)}>
                    {!slips ? <Loading rows={5} /> : !slips.length ? <Empty title='No slips you can see' /> : (
                        <TableRoom>
                            <table className='ux-table'>
                                <thead><tr><th>Employee</th><th className='is-number'>Gross</th><th className='is-number'>Deductions</th><th className='is-number'>Net pay</th><th className='is-number'>Carried</th><th><span className='hrm-sr'>Open</span></th></tr></thead>
                                <tbody>{slips.map((slip) => (
                                    <tr key={slip.id}>
                                        <td><Person id={slip.employeeId} name={slip.name} /></td>
                                        <td className='is-number'>{naira(slip.gross)}</td><td className='is-number'>{naira(slip.deductions)}</td>
                                        <td className='is-number'>{slip.notPaid ? <Tag>Not paid</Tag> : naira(slip.net)}</td><td className='is-number'>{slip.carried ? naira(slip.carried) : '-'}</td>
                                        <td><Button small disabled={opening === slip.id} onClick={() => pdf(slip.id)}><IoDocumentTextOutline aria-hidden='true' /> {opening === slip.id ? 'Opening' : 'Open PDF'}</Button></td>
                                    </tr>
                                ))}</tbody>
                            </table>
                        </TableRoom>
                    )}
                </SlideOver>
            ) : null}
        </>
    )
}

/** The signed-in person's own payslips, newest first. */
export const MyPayslips = ({ ask }) => {
    const [data, setData] = useState(null)
    const [problem, setProblem] = useState('')
    const [opening, setOpening] = useState('')
    useEffect(() => {
        ask('hrm/payslips/mine', {}).then((resp) => {
            if (resp.err || !resp.payslips) { setProblem(resp.mess || 'Your payslips could not be loaded.'); setData({ payslips: [] }); return }
            setData(resp)
        })
    }, []) // eslint-disable-line react-hooks/exhaustive-deps
    const open = async (id) => {
        setOpening(id)
        const failed = await openSlip(ask, id)
        setOpening('')
        if (failed) setProblem(failed)
    }
    return (
        <Card title='My payslips' description='One for every month of approved pay.'>
            <Problem text={problem} />
            {!data ? <Loading rows={3} /> : !data.payslips.length ? <Empty title='No payslips yet'>Your payslip shows here once the month's payroll is approved.</Empty> : (
                <Paged rows={data.payslips} label='payslips' size={12}>
                    {(page) => (
                        <TableRoom>
                            <table className='ux-table'>
                                <thead><tr><th>Month</th><th className='is-number'>Gross</th><th className='is-number'>Deductions</th><th className='is-number'>Net pay</th><th><span className='hrm-sr'>Open</span></th></tr></thead>
                                <tbody>{page.map((slip) => (
                                    <tr key={slip.id}>
                                        <td>{monthText(slip.month)}{slip.basic ? <> <Tag>Basic Payroll</Tag></> : null}</td>
                                        <td className='is-number'>{naira(slip.gross)}</td>
                                        <td className='is-number'>{naira(slip.deductions)}</td>
                                        <td className='is-number'><strong>{naira(slip.net)}</strong></td>
                                        <td><Button small disabled={opening === slip.id} onClick={() => open(slip.id)}><IoDocumentTextOutline aria-hidden='true' /> {opening === slip.id ? 'Opening' : 'Open PDF'}</Button></td>
                                    </tr>
                                ))}</tbody>
                            </table>
                        </TableRoom>
                    )}
                </Paged>
            )}
        </Card>
    )
}

/** The signed-in person's own pension, month by month. */
export const MyPension = ({ ask }) => {
    const [data, setData] = useState(null)
    useEffect(() => {
        ask('hrm/pension/mine', {}).then((resp) => setData(resp.err || !resp.rows ? { rows: [], totals: { employee: 0, company: 0, all: 0 } } : resp))
    }, []) // eslint-disable-line react-hooks/exhaustive-deps
    return (
        <Card title='My pension' description='What went to your pension fund from approved pay.'>
            {!data ? <Loading rows={3} /> : (
                <>
                    <div className='ux-stats'>
                        <Stat label='From your pay' value={naira(data.totals.employee)} />
                        <Stat label='From the company' value={naira(data.totals.company)} />
                        <Stat label='Total' value={naira(data.totals.all)} note={countOf(data.rows.length, 'month', 'months')} />
                    </div>
                    {!data.rows.length ? <Empty title='No pension yet'>Pension shows here once it is taken from an approved month of pay.</Empty> : (
                        <Paged rows={data.rows} label='months' size={12}>
                            {(page) => (
                                <TableRoom>
                                    <table className='ux-table'>
                                        <thead><tr><th>Month</th><th>Fund</th><th className='is-number'>From your pay</th><th className='is-number'>From the company</th><th>Paid to the fund</th></tr></thead>
                                        <tbody>{page.map((row) => (
                                            <tr key={row.month}><td>{monthText(row.month)}</td><td>{row.fund || '-'}</td><td className='is-number'>{naira(row.employee)}</td><td className='is-number'>{naira(row.company)}</td><td>{row.paidOn ? showDay(row.paidOn) : 'Not yet'}</td></tr>
                                        ))}</tbody>
                                    </table>
                                </TableRoom>
                            )}
                        </Paged>
                    )}
                </>
            )}
        </Card>
    )
}
