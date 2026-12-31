import { useContext, useEffect, useMemo, useRef, useState } from 'react'
import { IoAdd, IoArrowBack, IoDownloadOutline, IoMoonOutline, IoRefresh } from 'react-icons/io5'
import ContextProvider from '../../Resources/ContextProvider'
import { Button, Card, Dialog, Empty, Field, LoadFailed, Loading, Notice, Paged, SearchBox, SectionHead, SlideOver, Stat, TableRoom, Tabs, Tag } from '../Shared/ui/kit'
import { useAskedFor, useKept, useModuleLink, withPlace } from '../Shared/ui/place'
import useWho from '../Inventory/useWho'
import { money } from '../Attendance/attendanceFields'
import { generatePDF } from '../../utils/exportUtils'
import './FrontOffice.css'

/**
 * Hotel front office (server: wageserver UserModule/FrontOffice/frontOffice.js).
 *
 * Reservations for future dates, check-in that opens the guest's folio,
 * extras during the stay, night audit that charges each night, check-out
 * that settles the folio and can bill part to a company, housekeeping and
 * the hotel figures. The older Accommodation page keeps working as it does;
 * its bookings hold their rooms here too.
 *
 * The page shows only the buttons the overview says this person may use,
 * and the server checks the same permission on every request. Nothing is
 * deleted: a cancelled stay stays on the list, and folio lines are
 * corrected on the folio.
 */
const HERE = 'Front office'
const STATES = {
    reserved: { label: 'Reserved', tone: '' },
    'checking-in': { label: 'Checking in', tone: 'warn' },
    'checked-in': { label: 'In house', tone: 'good' },
    'checked-out': { label: 'Left', tone: '' },
    cancelled: { label: 'Cancelled', tone: '' },
    'no-show': { label: 'No-show', tone: 'warn' },
}
const ROOM_STATES = { clean: 'Clean', inspected: 'Inspected', dirty: 'Dirty', 'out-of-order': 'Out of order' }
const CELL = { free: 'Free', reserved: 'Reserved', occupied: 'In house', booked: 'Accommodation booking', 'out-of-order': 'Out of order' }
const SOURCES = [['walk-in', 'Walk-in'], ['phone', 'Phone'], ['email', 'Email'], ['website', 'Website'], ['agent', 'Agent or booking site'], ['corporate', 'Company'], ['other', 'Other']]
const GUARANTEES = [['none', 'None'], ['deposit', 'Deposit'], ['card', 'Card'], ['company', 'Company pays']]
const PLAN_KINDS = [['rack', 'Standard rate'], ['corporate', 'Company rate'], ['seasonal', 'Seasonal'], ['weekday-weekend', 'Weekday and weekend'], ['long-stay', 'Long stay']]
const RULES = [['none', 'No fee'], ['first-night', 'First night'], ['percent', 'Part of the stay']]
const when = (ms) => (ms ? new Date(ms).toLocaleString(undefined, { day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' }) : '')
const dayText = (day) => (day ? new Date(`${day}T00:00:00`).toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' }) : '')
const addDays = (day, count) => new Date(Date.parse(`${day}T00:00:00Z`) + count * 864e5).toISOString().slice(0, 10)
const freshKey = () => `k${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`
const round2 = (value) => Math.round((Number(value) || 0) * 100) / 100

const FrontOffice = () => {
    const { server, fetchServer, setAlert, setAlertState, setAlertTimeout, companyRecord, company, centralCompany } = useContext(ContextProvider)
    const ask = (path, body = {}) => fetchServer('POST', body, `front-office/${path}`, server)
    const say = (text) => { setAlertState('success'); setAlert(text); setAlertTimeout(3500) }
    const who = useWho()
    const linkTo = useModuleLink()
    const { asked: askedReservation, from, back, done: doneReservation } = useAskedFor('reservation')
    const { asked: askedGl, from: glFrom, back: glBack, done: doneGl } = useAskedFor('openGlSource')
    const backFrom = from || glFrom
    const goBack = from ? back : glBack

    const [tab, setTab] = useKept('tab', 'today')
    const [query, setQuery] = useKept('query', '')
    const [status, setStatus] = useKept('status', '')
    const [openId, setOpenId] = useKept('open', null)
    const [data, setData] = useState(null)
    const [failed, setFailed] = useState('')
    const [problem, setProblem] = useState('')
    const [busy, setBusy] = useState(false)
    const [form, setForm] = useState(null)
    const [list, setList] = useState(null)
    const [board, setBoard] = useState(null)
    const [boardFrom, setBoardFrom] = useState('')
    const [report, setReport] = useState(null)
    const [range, setRange] = useState({ from: '', to: '' })
    const [detail, setDetail] = useState(null)
    const [audit, setAudit] = useState(null)
    const turn = useRef(0)

    const load = async () => {
        const mine = turn.current + 1
        turn.current = mine
        const resp = await ask('overview')
        if (turn.current !== mine) return
        if (resp?.err || !resp?.ok) { setFailed(resp?.mess || 'Front office could not be loaded. Check the connection and try again.'); return }
        setFailed('')
        setData(resp)
    }
    useEffect(() => { load() }, []) // eslint-disable-line react-hooks/exhaustive-deps

    const loadList = async () => {
        setList(null)
        const resp = await ask('reservations/list', { status, search: query.trim() })
        setList(resp?.ok ? resp.reservations : [])
        if (!resp?.ok) setProblem(resp?.mess || 'Reservations could not be loaded.')
    }
    const loadBoard = async (start) => {
        setBoard(null)
        const resp = await ask('board', { from: start, days: 14 })
        if (resp?.ok) { setBoard(resp.board); setBoardFrom(resp.from) } else { setBoard([]); setProblem(resp?.mess || 'The room board could not be loaded.') }
    }
    const loadReport = async (next = range) => {
        setReport(null)
        const resp = await ask('reports', next)
        if (resp?.ok) { setReport(resp); setRange({ from: resp.from, to: resp.to }) } else { setReport({ failed: resp?.mess || 'The reports could not be loaded.' }) }
    }
    const loadDetail = async (id) => {
        setDetail(null)
        const resp = await ask('reservations/get', { id })
        if (resp?.ok) setDetail(resp)
        else { setOpenId(null); setProblem(resp?.mess || 'That reservation could not be opened. You may not have access to it.') }
    }
    useEffect(() => { if (tab === 'reservations' && data) loadList() }, [tab, status, data]) // eslint-disable-line react-hooks/exhaustive-deps
    useEffect(() => { if (tab === 'board' && data) loadBoard(boardFrom || data.businessDay) }, [tab, data]) // eslint-disable-line react-hooks/exhaustive-deps
    useEffect(() => { if (tab === 'reports' && data && !report) loadReport() }, [tab, data]) // eslint-disable-line react-hooks/exhaustive-deps
    useEffect(() => { if (openId && data) loadDetail(openId) }, [openId, data]) // eslint-disable-line react-hooks/exhaustive-deps

    // A reservation number opened from elsewhere (?reservation=RES-000001),
    // found through the list route, which checks access.
    useEffect(() => {
        if (!askedReservation || !data) return
        (async () => {
            const resp = await ask('reservations/list', { search: askedReservation })
            const found = (resp?.reservations || []).find((r) => r.reservationNo === askedReservation)
            if (found) setOpenId(found._id)
            else setProblem(`Reservation ${askedReservation} could not be opened. You may not have access to it, or it does not exist.`)
            doneReservation()
        })()
    }, [askedReservation, data]) // eslint-disable-line react-hooks/exhaustive-deps
    // A ledger entry opened from the General Ledger: Reservations:<id>:<entry>.
    useEffect(() => {
        if (!askedGl || !data) return
        const [source, id] = askedGl.split(':')
        if (source === 'Reservations' && id) setOpenId(id)
        doneGl()
    }, [askedGl, data]) // eslint-disable-line react-hooks/exhaustive-deps

    const act = async (path, body, after) => {
        setBusy(true)
        setProblem('')
        const resp = await ask(path, body)
        setBusy(false)
        if (resp?.err || !resp?.ok) { setProblem(resp?.mess || 'That did not go through. Check the connection and try again.'); return null }
        say(resp.mess || 'Done.')
        setForm(null)
        if (after) after(resp)
        await load()
        if (tab === 'reservations') loadList()
        if (tab === 'board') loadBoard(boardFrom)
        if (openId) loadDetail(openId)
        return resp
    }

    const companyInfo = useMemo(() => ({
        name: companyRecord?.name || company || 'Company',
        address: companyRecord?.address || '',
        phone: companyRecord?.phone || companyRecord?.mobile || '',
        email: companyRecord?.email || companyRecord?.emailid || '',
        logoUrl: centralCompany?.logoUrl || null,
    }), [company, companyRecord, centralCompany])

    // The guest's bill: every line on the folio, as a receipt once settled.
    const billPdf = async ({ reservation, folio, lines }) => {
        const rows = lines.map((l) => ({ date: l.postingDate, what: l.description, amount: money(l.amount) }))
        const saved = await generatePDF(rows, [
            { name: 'Date', reference: 'date' },
            { name: 'What', reference: 'what' },
            { name: 'Amount', reference: 'amount', numeric: true },
        ], companyInfo, when(Date.now()), `${folio?.status === 'closed' ? 'Receipt' : 'Bill'} for ${reservation.reservationNo}`, {
            Guest: `${reservation.guestName} (${reservation.guestId})`,
            Room: `${reservation.roomNo}, ${reservation.typeName}`,
            Stay: `${reservation.arrival} to ${reservation.departure}`,
            Folio: folio ? `${folio.folioNo}, owes ${money(folio.balance)}` : 'Not opened',
            ...(reservation.invoiceNo ? { Invoice: `${reservation.invoiceNo}, ${reservation.companyName}` } : {}),
        })
        if (saved !== false) say('Bill downloaded.')
    }

    const folioLink = (folioNo) => {
        if (!folioNo) return ''
        const go = linkTo('folios', { folio: folioNo }, HERE)
        return go ? <button type='button' className='ux-row-button fo-inline' onClick={go}>{folioNo}</button> : folioNo
    }
    const invoiceLink = (invoiceNo) => {
        const go = linkTo('business-partners', { doc: invoiceNo }, HERE)
        return go ? <button type='button' className='ux-row-button fo-inline' onClick={go}>{invoiceNo}</button> : invoiceNo
    }
    const openButton = (r) => <button type='button' className='ux-row-button fo-inline' onClick={() => setOpenId(r._id)}>{r.reservationNo}</button>
    const guestOf = (r) => (r.guestId ? `${r.guestName} (${r.guestId})` : r.groupName || 'No guest yet')

    if (!data && failed) return <main className='ux fo'><SectionHead title='Front office' /><Card><LoadFailed onRetry={load}>{failed}</LoadFailed></Card></main>

    const may = data?.may || {}
    const tabs = [
        { key: 'today', label: 'Today' },
        { key: 'reservations', label: 'Reservations' },
        { key: 'board', label: 'Room board' },
        { key: 'housekeeping', label: 'Housekeeping' },
        { key: 'reports', label: 'Reports' },
        ...((data?.rateRequests || []).length ? [{ key: 'rates', label: `Rate changes (${data.rateRequests.length})` }] : []),
        ...(may.setup ? [{ key: 'setup', label: 'Setup' }] : []),
    ]
    const resTable = (rows, label, empty) => (rows.length ? (
        <Paged rows={rows} label={label} size={20} resetKey={`${label}${query}`}>{(page) => (
            <TableRoom>
                <table className='ux-table'>
                    <thead><tr><th>Reservation</th><th>Guest</th><th>Room</th><th>Stay</th><th className='is-num'>Stay total</th><th>Folio</th><th>State</th></tr></thead>
                    <tbody>
                        {page.map((r) => (
                            <tr key={r._id}>
                                <td>{openButton(r)}{r.groupNo ? <small className='fo-sub'>{`Group ${r.groupNo}`}</small> : null}</td>
                                <td>{guestOf(r)}</td>
                                <td>{r.roomNo || 'Not given yet'}<small className='fo-sub'>{r.typeName}</small></td>
                                <td>{`${dayText(r.arrival)} to ${dayText(r.departure)}`}<small className='fo-sub'>{`${r.nights} night${r.nights === 1 ? '' : 's'}`}</small></td>
                                <td className='is-num'>{money(r.total)}</td>
                                <td>{folioLink(r.folioNo) || '-'}</td>
                                <td><Tag tone={STATES[r.status]?.tone}>{STATES[r.status]?.label || r.status}</Tag></td>
                            </tr>
                        ))}
                    </tbody>
                </table>
            </TableRoom>
        )}</Paged>
    ) : <Empty>{empty}</Empty>)

    const startAudit = async () => {
        setProblem('')
        setAudit({ loading: true })
        const resp = await ask('night-audit/preview')
        if (resp?.ok) setAudit(resp)
        else { setAudit(null); setProblem(resp?.mess || 'Night audit could not be prepared.') }
    }

    return (
        <main className='ux fo'>
            <SectionHead
                title='Front office'
                description={data ? `Business day ${dayText(data.businessDay)}. Reservations, arrivals, the stay and departures, with each night charged to the guest's folio by night audit.` : 'Reservations, arrivals, the stay and departures.'}
                actions={(
                    <>
                        {backFrom && !openId ? <Button onClick={goBack}><IoArrowBack /> Back to {backFrom}</Button> : null}
                        {may.audit ? <Button onClick={startAudit} disabled={!data}><IoMoonOutline /> Night audit</Button> : null}
                        {may.reservations ? <Button variant='primary' disabled={!data || !(data.types || []).length} onClick={() => { setProblem(''); setForm({ kind: 'reserve' }) }}><IoAdd /> New reservation</Button> : null}
                    </>
                )}
            />
            {problem && !form && !audit ? <div className='ux-message'><Notice tone='warn' title='That did not go through' action={<Button small onClick={() => setProblem('')}>Dismiss</Button>}><span role='alert'>{problem}</span></Notice></div> : null}
            {failed && data ? <div className='ux-message'><Notice tone='warn' title='This may be out of date' action={<Button small onClick={load}>Try again</Button>}>{failed}</Notice></div> : null}
            {data && !(data.types || []).length ? <div className='ux-message'><Notice tone='warn' title='No room types yet'>{may.setup ? 'Group your rooms into room types and give each a base rate under Setup. Rooms are the products in the room category.' : 'A workspace admin groups the rooms into room types under Setup before reservations can be made.'}</Notice></div> : null}
            {data && !may.folios ? <div className='ux-message'><Notice tone='warn' title='Folios is needed for check-in'>Check-in opens a folio for each guest. A workspace admin can add Folios under Settings, Billing.</Notice></div> : null}

            <div className='ux-stats'>
                <Stat label='Arriving' value={String(data?.arrivals?.length ?? '')} loading={!data} note='Reserved for today or earlier, not checked in' onOpen={data ? () => setTab('today') : undefined} openLabel='Show arrivals' />
                <Stat label='In house' value={String(data?.inHouse?.length ?? '')} loading={!data} note={data ? `${data.rooms.length} room${data.rooms.length === 1 ? '' : 's'} in all` : ''} onOpen={data ? () => setTab('today') : undefined} openLabel='Show who is in house' />
                <Stat label='Leaving' value={String(data?.departures?.length ?? '')} loading={!data} tone={data?.departures?.length ? 'warn' : ''} note='Due out today or earlier' onOpen={data ? () => setTab('today') : undefined} openLabel='Show departures' />
                <Stat label='Rooms to clean' value={String((data?.rooms || []).filter((r) => r.state === 'dirty').length)} loading={!data} onOpen={data ? () => setTab('housekeeping') : undefined} openLabel='Show housekeeping' note={data?.lastAudit ? `Last night audit ${dayText(data.lastAudit.day)}` : 'No night audit yet'} />
            </div>

            <Tabs label='What to show' items={tabs} value={tab} onChange={setTab} />

            {!data ? <Card><Loading label='Loading front office' rows={5} /></Card> : null}

            {data && tab === 'today' ? (
                <div className='fo-stack'>
                    <Card flush title='Arrivals' description='Reserved for the business day or earlier and not checked in yet. Night audit lists any left at the end of the day.'>
                        {resTable(data.arrivals, 'Arrivals', 'No one is due to arrive.')}
                    </Card>
                    <Card flush title='Departures' description='Due out on the business day or earlier.'>
                        {resTable(data.departures, 'Departures', 'No one is due to leave.')}
                    </Card>
                    <Card flush title='In house' description='Checked in now. Tills charge these guests by room number through Charge to folio.'>
                        {resTable(data.inHouse, 'In house', 'No one is checked in.')}
                    </Card>
                </div>
            ) : null}

            {data && tab === 'reservations' ? (
                <Card flush>
                    <div className='ux-toolbar'>
                        <SearchBox label='Search' placeholder='Number, guest, group, room or folio' value={query} onChange={(e) => setQuery(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); loadList() } }} />
                        <Field label='State'>
                            <select value={status} onChange={(e) => setStatus(e.target.value)}>
                                <option value=''>All</option>
                                {Object.entries(STATES).filter(([key]) => key !== 'checking-in').map(([key, s]) => <option key={key} value={key}>{s.label}</option>)}
                            </select>
                        </Field>
                        <Button onClick={loadList}>Search</Button>
                    </div>
                    {!list ? <Loading label='Loading reservations' rows={5} /> : resTable(list, 'Reservations', 'No reservation matches.')}
                </Card>
            ) : null}

            {data && tab === 'board' ? (
                <Card flush title='Room board' description='Two weeks from the day chosen. Older Accommodation bookings hold their rooms here too.' actions={(
                    <>
                        <Field label='From'><input type='date' value={boardFrom} onChange={(e) => e.target.value && loadBoard(e.target.value)} /></Field>
                        <Button onClick={() => loadBoard(addDays(boardFrom, -7))}>Week before</Button>
                        <Button onClick={() => loadBoard(addDays(boardFrom, 7))}>Week after</Button>
                    </>
                )}>
                    {!board ? <Loading label='Loading the room board' rows={6} /> : !board.length ? <Empty>No rooms yet. Rooms are the products in the room category.</Empty> : (
                        <TableRoom>
                            <table className='ux-table fo-board'>
                                <thead><tr><th>Room</th>{board[0].cells.map((c) => <th key={c.day}>{new Date(`${c.day}T00:00:00`).toLocaleDateString(undefined, { weekday: 'short', day: 'numeric' })}</th>)}</tr></thead>
                                <tbody>
                                    {board.map((room) => (
                                        <tr key={room.roomNo}>
                                            <td><strong>{room.name || `Room ${room.roomNo}`}</strong><small className='fo-sub'>{room.typeName || 'No type'}</small></td>
                                            {room.cells.map((c) => (
                                                <td key={c.day} className={`fo-cell is-${c.status}`} title={`${CELL[c.status]}${c.reservationNo ? `, ${c.reservationNo} ${c.guestName}` : ''}${c.documentNo ? `, ${c.documentNo}` : ''}`}>
                                                    {c.reservationNo ? <button type='button' className='ux-row-button' onClick={() => {
                                                        const found = [...data.inHouse, ...data.arrivals, ...(list || [])].find((r) => r.reservationNo === c.reservationNo)
                                                        if (found) setOpenId(found._id)
                                                        else { setTab('reservations'); setQuery(c.reservationNo) }
                                                    }}>{c.guestName || c.reservationNo}</button> : CELL[c.status]}
                                                </td>
                                            ))}
                                        </tr>
                                    ))}
                                </tbody>
                            </table>
                        </TableRoom>
                    )}
                </Card>
            ) : null}

            {data && tab === 'housekeeping' ? (
                <div className='fo-stack'>
                    <Card flush title='Rooms' description='Each room as housekeeping last left it. A dirty or out of order room cannot be checked into.'>
                        <TableRoom>
                            <table className='ux-table'>
                                <thead><tr><th>Room</th><th>Type</th><th>State</th><th>Note</th><th>Changed by</th><th>Actions</th></tr></thead>
                                <tbody>
                                    {data.rooms.map((room) => (
                                        <tr key={room.roomNo}>
                                            <td><strong>{room.name}</strong></td>
                                            <td>{room.typeName || 'No type'}</td>
                                            <td><Tag tone={room.state === 'dirty' || room.state === 'out-of-order' ? 'warn' : 'good'}>{ROOM_STATES[room.state] || room.state}</Tag></td>
                                            <td>{room.stateNote || '-'}</td>
                                            <td>{room.stateBy ? who(room.stateBy) : '-'}<small className='fo-sub'>{when(room.stateAt)}</small></td>
                                            <td>
                                                <span className='fo-actions'>
                                                    {may.housekeeping ? <Button small onClick={() => setForm({ kind: 'state', roomNo: room.roomNo, state: room.state })}>Change state</Button> : null}
                                                    {may.housekeeping ? <Button small onClick={() => setForm({ kind: 'task', roomNo: room.roomNo })}>Give a task</Button> : null}
                                                </span>
                                            </td>
                                        </tr>
                                    ))}
                                </tbody>
                            </table>
                        </TableRoom>
                    </Card>
                    <Card flush title='Open tasks' description='Finishing a cleaning task marks the room clean; an inspection marks it inspected.'>
                        {data.tasks.length ? (
                            <TableRoom>
                                <table className='ux-table'>
                                    <thead><tr><th>Task</th><th>Room</th><th>What</th><th>Given to</th><th>Due</th><th>Notes</th><th>Actions</th></tr></thead>
                                    <tbody>
                                        {data.tasks.map((t) => (
                                            <tr key={t._id}>
                                                <td>{t.taskNo}<small className='fo-sub'>{`${who(t.createdBy)}, ${when(t.createdAt)}`}</small></td>
                                                <td>{t.roomNo}</td>
                                                <td>{t.kind}</td>
                                                <td>{t.assignedTo ? who(t.assignedTo) : 'Anyone'}</td>
                                                <td>{t.due ? dayText(t.due) : '-'}</td>
                                                <td>{t.notes || '-'}</td>
                                                <td><Button small disabled={busy} onClick={() => act('tasks/done', { id: t._id })}>Done</Button></td>
                                            </tr>
                                        ))}
                                    </tbody>
                                </table>
                            </TableRoom>
                        ) : <Empty>No open tasks.</Empty>}
                    </Card>
                    <Card flush title='Lost and found' description='Items held until they are given back or disposed of.' actions={may.housekeeping ? <Button small onClick={() => setForm({ kind: 'lost' })}><IoAdd /> Record an item</Button> : null}>
                        {data.lost.length ? (
                            <TableRoom>
                                <table className='ux-table'>
                                    <thead><tr><th>Item</th><th>Room</th><th>What</th><th>Kept at</th><th>Found by</th><th>Actions</th></tr></thead>
                                    <tbody>
                                        {data.lost.map((l) => (
                                            <tr key={l._id}>
                                                <td>{l.itemNo}</td>
                                                <td>{l.roomNo || '-'}</td>
                                                <td>{l.description}</td>
                                                <td>{l.storedAt || '-'}</td>
                                                <td>{who(l.foundBy)}<small className='fo-sub'>{when(l.foundAt)}</small></td>
                                                <td>{may.housekeeping ? <Button small onClick={() => setForm({ kind: 'lostClose', item: l })}>Give back or dispose</Button> : null}</td>
                                            </tr>
                                        ))}
                                    </tbody>
                                </table>
                            </TableRoom>
                        ) : <Empty>Nothing is being held.</Empty>}
                    </Card>
                </div>
            ) : null}

            {data && tab === 'reports' ? (
                <Card title='Hotel figures' description='From the room nights night audit charged. Rooms out of order still count as available.' actions={(
                    <>
                        <Field label='From'><input type='date' value={range.from} onChange={(e) => setRange({ ...range, from: e.target.value })} /></Field>
                        <Field label='To'><input type='date' value={range.to} onChange={(e) => setRange({ ...range, to: e.target.value })} /></Field>
                        <Button onClick={() => loadReport(range)}><IoRefresh /> Show</Button>
                    </>
                )}>
                    {!report ? <Loading label='Working out the figures' rows={5} /> : report.failed ? <LoadFailed onRetry={() => loadReport(range)}>{report.failed}</LoadFailed> : (
                        <div className='fo-stack'>
                            <div className='ux-stats'>
                                <Stat label='Occupancy' value={`${report.figures.occupancyPct}%`} note={`${report.figures.sold} of ${report.figures.available} room nights`} />
                                <Stat label='Average daily rate' value={money(report.figures.adr)} note='Room revenue per night sold' />
                                <Stat label='Revenue per available room' value={money(report.figures.revpar)} note={`${report.roomCount} rooms over ${report.days} days`} />
                                <Stat label='Room revenue' value={money(report.figures.revenue)} note='Before tax and service charge' />
                            </div>
                            <h3 className='ux-section'>Revenue by source</h3>
                            {report.figures.bySource.length ? (
                                <TableRoom>
                                    <table className='ux-table'>
                                        <thead><tr><th>Source</th><th className='is-num'>Nights</th><th className='is-num'>Room revenue</th></tr></thead>
                                        <tbody>{report.figures.bySource.map((s) => <tr key={s.source}><td>{(SOURCES.find(([key]) => key === s.source) || [s.source, s.source])[1]}</td><td className='is-num'>{s.nights}</td><td className='is-num'>{money(s.revenue)}</td></tr>)}</tbody>
                                    </table>
                                </TableRoom>
                            ) : <Empty>No nights were charged in these dates.</Empty>}
                            <h3 className='ux-section'>Arrivals in these dates</h3>
                            {resTable(report.arrivals, 'Arrivals in these dates', 'No arrivals in these dates.')}
                            <h3 className='ux-section'>Departures in these dates</h3>
                            {resTable(report.departures, 'Departures in these dates', 'No departures in these dates.')}
                            <h3 className='ux-section'>In house now</h3>
                            {resTable(report.inHouse, 'In house now', 'No one is checked in.')}
                        </div>
                    )}
                </Card>
            ) : null}

            {data && tab === 'rates' ? (
                <Card flush title='Rate changes waiting' description='Rates other than the plan, asked for on reservations. Approval Rules, Front office, Rate overrides sets who decides.'>
                    <TableRoom>
                        <table className='ux-table'>
                            <thead><tr><th>Reservation</th><th>Guest</th><th className='is-num'>Asked</th><th>Why</th><th>Asked by</th><th>Actions</th></tr></thead>
                            <tbody>
                                {data.rateRequests.map((r) => (
                                    <tr key={r._id}>
                                        <td>{openButton(r)}</td>
                                        <td>{guestOf(r)}</td>
                                        <td className='is-num'>{`${money(r.rateRequest.rate)} a night`}</td>
                                        <td>{r.rateRequest.reason}</td>
                                        <td>{who(r.rateRequest.requestedBy)}<small className='fo-sub'>{when(r.rateRequest.requestedAt)}</small></td>
                                        <td>{r.canDecideRate ? <Button small onClick={() => setForm({ kind: 'decide', reservation: r })}>Decide</Button> : <small className='fo-sub'>Waiting for someone else</small>}</td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </TableRoom>
                </Card>
            ) : null}

            {data && tab === 'setup' && may.setup ? <Setup data={data} busy={busy} onSave={act} who={who} /> : null}

            {openId ? (
                <SlideOver wide title={detail ? `Reservation ${detail.reservation.reservationNo}` : 'Reservation'} subtitle={detail ? guestOf(detail.reservation) : ''} onClose={() => { setOpenId(null); setDetail(null) }} footer={(
                    <>
                        {detail ? <Button onClick={() => billPdf(detail)}><IoDownloadOutline /> Download the bill</Button> : null}
                        <Button variant='primary' onClick={() => { setOpenId(null); setDetail(null) }}>Close</Button>
                    </>
                )}>
                    {!detail ? <Loading label='Loading the reservation' rows={6} /> : (
                        <ReservationPanel
                            detail={detail} may={may} busy={busy} who={who} folioLink={folioLink} invoiceLink={invoiceLink}
                            onForm={(kind, extra = {}) => { setProblem(''); setForm({ kind, reservation: detail.reservation, folio: detail.folio, ...extra }) }}
                            onRepost={(key) => act('reservations/repost', { id: detail.reservation._id, key })}
                            onWithdraw={() => act('rate/withdraw', { id: detail.reservation._id })}
                            problem={problem}
                        />
                    )}
                </SlideOver>
            ) : null}

            {audit ? (
                <Dialog wide title={audit.day ? `Night audit for ${dayText(audit.day)}` : 'Night audit'} onClose={() => setAudit(null)} onSubmit={() => act('night-audit/run', { day: audit.day }, () => setAudit(null))} footer={(
                    <>
                        <Button onClick={() => setAudit(null)}>Cancel</Button>
                        <Button type='submit' variant='primary' disabled={busy || audit.loading || audit.day > audit.realDay}>{busy ? 'Running...' : 'Charge the nights and close the day'}</Button>
                    </>
                )}>
                    {audit.loading ? <Loading label='Working out the nights' rows={4} /> : (
                        <div className='fo-stack'>
                            {problem ? <Notice tone='warn' title='That did not go through'><span role='alert'>{problem}</span></Notice> : null}
                            {audit.day > audit.realDay ? <Notice tone='warn' title='Not yet'>{`${dayText(audit.day)} has not ended. Night audit runs at the end of the business day.`}</Notice> : null}
                            <p className='ux-note'>{`Each guest in house is charged the night of ${dayText(audit.day)} on their folio, with tax and service charge. Then the business day moves to ${dayText(addDays(audit.day, 1))}. A night is never charged twice.`}</p>
                            <h3 className='ux-section'>{`Nights to charge, ${money(audit.total)}`}</h3>
                            {audit.nights.length ? (
                                <TableRoom>
                                    <table className='ux-table'>
                                        <thead><tr><th>Reservation</th><th>Guest</th><th>Room</th><th>Folio</th><th className='is-num'>Room</th><th className='is-num'>Tax</th><th className='is-num'>Service</th><th className='is-num'>Total</th></tr></thead>
                                        <tbody>{audit.nights.map((n) => <tr key={n.reservationNo}><td>{n.reservationNo}</td><td>{n.guestName}</td><td>{n.roomNo}</td><td>{n.folioNo}</td><td className='is-num'>{money(n.room)}</td><td className='is-num'>{money(n.tax)}</td><td className='is-num'>{money(n.service)}</td><td className='is-num'>{money(n.total)}</td></tr>)}</tbody>
                                    </table>
                                </TableRoom>
                            ) : <Empty>No guest is in house, so no night is charged.</Empty>}
                            <h3 className='ux-section'>Arrivals not checked in</h3>
                            {audit.arrivals.length ? (
                                <ul className='fo-list'>{audit.arrivals.map((r) => <li key={r._id}>{`${r.reservationNo}, ${r.guestName}, due ${dayText(r.arrival)}`} <Button small onClick={() => setForm({ kind: 'noShow', reservation: r })}>Mark as no-show</Button></li>)}</ul>
                            ) : <p className='ux-note'>None.</p>}
                            <h3 className='ux-section'>Departures not checked out</h3>
                            {audit.departures.length ? <ul className='fo-list'>{audit.departures.map((r) => <li key={r._id}>{`${r.reservationNo}, ${r.guestName}, room ${r.roomNo}, due out ${dayText(r.departure)}. They are charged another night if they stay.`}</li>)}</ul> : <p className='ux-note'>None.</p>}
                        </div>
                    )}
                </Dialog>
            ) : null}

            {form ? <Forms form={form} data={data} busy={busy} problem={problem} onClose={() => { setForm(null); setProblem('') }} act={act} /> : null}
        </main>
    )
}

/** One reservation: the stay, money, folio lines and what can be done next. */
const ReservationPanel = ({ detail, may, busy, who, folioLink, invoiceLink, onForm, onRepost, onWithdraw, problem }) => {
    const { reservation: r, folio, lines } = detail
    const reserved = r.status === 'reserved'
    const inHouse = r.status === 'checked-in'
    return (
        <div className='fo-stack'>
            {problem ? <Notice tone='warn' title='That did not go through'><span role='alert'>{problem}</span></Notice> : null}
            <div className='fo-panel-actions'>
                {reserved && may.reservations ? <Button onClick={() => onForm('reserve')}>Change</Button> : null}
                {reserved && (may.reservations || may.checkInOut) ? <Button onClick={() => onForm('assign')}>Give a room</Button> : null}
                {reserved && may.reservations ? <Button onClick={() => onForm('deposit')}>Take a deposit</Button> : null}
                {reserved && may.checkInOut ? <Button variant='primary' disabled={!may.folios} onClick={() => onForm('checkIn')}>Check in</Button> : null}
                {inHouse && (may.checkInOut || may.housekeeping) ? <Button onClick={() => onForm('charge')}>Add a charge</Button> : null}
                {inHouse && may.checkInOut ? <Button variant='primary' onClick={() => onForm('checkOut')}>Check out</Button> : null}
                {(reserved || inHouse) && may.overrideRate && r.rateRequest?.status !== 'requested' ? <Button onClick={() => onForm('rate')}>Change the rate</Button> : null}
                {reserved && may.reservations ? <Button onClick={() => onForm('cancel')}>Cancel</Button> : null}
                {['cancelled', 'no-show', 'reserved'].includes(r.status) && r.depositHeld > 0 && may.reservations ? <Button onClick={() => onForm('refund')}>Refund the deposit</Button> : null}
            </div>
            {r.rateRequest?.status === 'requested' ? (
                <Notice tone='warn' title='Rate change waiting' action={r.canWithdrawRate ? <Button small disabled={busy} onClick={onWithdraw}>Withdraw</Button> : null}>
                    {`${money(r.rateRequest.rate)} a night, asked by ${who(r.rateRequest.requestedBy)}: ${r.rateRequest.reason}. It waits on Approval Rules, Front office, Rate overrides.`}
                </Notice>
            ) : null}
            <dl className='fo-facts'>
                <div><dt>State</dt><dd><Tag tone={STATES[r.status]?.tone}>{STATES[r.status]?.label || r.status}</Tag></dd></div>
                <div><dt>Guest</dt><dd>{r.guestId ? `${r.guestName} (${r.guestId})` : 'Not named yet'}{r.phone ? `, ${r.phone}` : ''}</dd></div>
                {r.groupNo ? <div><dt>Group</dt><dd>{`${r.groupName} (${r.groupNo})`}</dd></div> : null}
                <div><dt>Room</dt><dd>{`${r.roomNo || 'Not given yet'}, ${r.typeName}`}</dd></div>
                <div><dt>Stay</dt><dd>{`${dayText(r.arrival)} to ${dayText(r.departure)}, ${r.nights} night${r.nights === 1 ? '' : 's'}, ${r.adults} adult${r.adults === 1 ? '' : 's'}${r.children ? `, ${r.children} children` : ''}`}</dd></div>
                <div><dt>Rate</dt><dd>{`${r.planName}${r.rateOverride ? `, changed to ${money(r.rateOverride)} a night` : ''}`}</dd></div>
                <div><dt>Stay total</dt><dd>{money(r.total)}</dd></div>
                <div><dt>Source and guarantee</dt><dd>{`${(SOURCES.find(([k]) => k === r.source) || ['', r.source])[1]}, ${(GUARANTEES.find(([k]) => k === r.guarantee) || ['', r.guarantee])[1]}`}</dd></div>
                {r.companyName ? <div><dt>Company</dt><dd>{r.companyName}</dd></div> : null}
                <div><dt>Deposit held</dt><dd>{money(r.depositHeld)}{r.depositApplied ? `, ${money(r.depositApplied)} moved to the folio at check-in` : ''}</dd></div>
                <div><dt>Reserved</dt><dd>{`${who(r.madeBy)}, ${when(r.madeAt)}`}</dd></div>
                {r.checkedInAt ? <div><dt>Checked in</dt><dd>{`${who(r.checkedInBy)}, ${when(r.checkedInAt)}. ${r.idType} ${r.idNumber}, ${r.keys} key${r.keys === 1 ? '' : 's'}${r.keyNo ? ` (${r.keyNo})` : ''}`}</dd></div> : null}
                {r.checkedOutAt ? <div><dt>Checked out</dt><dd>{`${who(r.checkedOutBy)}, ${when(r.checkedOutAt)}`}{r.invoiceNo ? <>{', invoice '}{invoiceLink(r.invoiceNo)}</> : null}</dd></div> : null}
                {r.endedAt ? <div><dt>{r.status === 'no-show' ? 'No-show' : 'Cancelled'}</dt><dd>{`${who(r.endedBy)}, ${when(r.endedAt)}: ${r.endReason}${r.fee ? `. Fee ${money(r.fee)}` : ''}`}</dd></div> : null}
                {folio ? <div><dt>Folio</dt><dd>{folioLink(folio.folioNo)}{`, ${folio.status}, ${folio.balance >= 0 ? `owes ${money(folio.balance)}` : `in credit ${money(-folio.balance)}`}`}</dd></div> : null}
                {r.notes ? <div><dt>Notes</dt><dd>{r.notes}</dd></div> : null}
            </dl>
            {(r.deposits || []).length ? (
                <>
                    <h3 className='ux-section'>Money before arrival</h3>
                    <TableRoom>
                        <table className='ux-table'>
                            <thead><tr><th>Date</th><th>What</th><th className='is-num'>Amount</th><th>How</th><th>By</th><th>Ledger</th></tr></thead>
                            <tbody>
                                {r.deposits.map((d) => (
                                    <tr key={d.key}>
                                        <td>{dayText(d.postingDate)}</td>
                                        <td>{{ deposit: 'Deposit', refund: 'Refund', fee: 'Fee kept' }[d.kind]}{d.reason ? <small className='fo-sub'>{d.reason}</small> : null}</td>
                                        <td className='is-num'>{money(d.amount)}</td>
                                        <td>{d.payPoint ? `${d.payPoint}${d.receipt ? `, ${d.receipt}` : ''}` : '-'}</td>
                                        <td>{who(d.by)}</td>
                                        <td>{d.ledger === 'failed' && may.reservations ? <Button small disabled={busy} onClick={() => onRepost(d.key)}>Post to ledger</Button> : <Tag tone={d.ledger === 'posted' ? 'good' : 'warn'}>{d.ledger === 'posted' ? 'Posted' : d.ledger}</Tag>}</td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </TableRoom>
                </>
            ) : null}
            {folio ? (
                <>
                    <h3 className='ux-section'>Folio lines</h3>
                    {lines.length ? (
                        <TableRoom>
                            <table className='ux-table'>
                                <thead><tr><th>Date</th><th>What</th><th className='is-num'>Amount</th><th>By</th></tr></thead>
                                <tbody>{lines.map((l) => <tr key={l._id} className={l.corrected ? 'is-corrected' : ''}><td>{dayText(l.postingDate)}</td><td>{l.description}{l.corrected ? <small className='fo-sub'>Corrected</small> : null}</td><td className='is-num'>{money(l.amount)}</td><td>{who(l.by)}</td></tr>)}</tbody>
                            </table>
                        </TableRoom>
                    ) : <Empty>Nothing on the folio yet.</Empty>}
                    <p className='ux-note'>A wrong line is corrected on the folio itself, under Folios, with a reason and approval.</p>
                </>
            ) : null}
            <h3 className='ux-section'>History</h3>
            <ul className='fo-history'>
                {(r.history || []).slice().reverse().map((h, i) => <li key={i}>{`${when(h.at)}: ${h.action}${h.note ? `, ${h.note}` : ''} by ${who(h.by)}`}</li>)}
            </ul>
        </div>
    )
}

/** Every small form the page opens, by kind. */
const Forms = ({ form, data, busy, problem, onClose, act }) => {
    const r = form.reservation
    const [v, setV] = useState(() => {
        if (form.kind === 'reserve' && r) {
            return { guestId: r.guestId, typeId: r.typeId, planId: r.planId, roomNo: r.roomNo, arrival: r.arrival, departure: r.departure, source: r.source, guarantee: r.guarantee, companyId: r.companyId, adults: r.adults, children: r.children, notes: r.notes, phone: r.phone, groupName: r.groupName || '', count: 1 }
        }
        if (form.kind === 'reserve') return { arrival: data.businessDay, departure: addDays(data.businessDay, 1), source: 'walk-in', guarantee: 'none', adults: 1, children: 0, count: 1, typeId: data.types[0]?._id || '', key: freshKey() }
        if (form.kind === 'checkOut') {
            const owes = round2(form.folio?.balance)
            return { companyAmount: r.guarantee === 'company' && owes > 0 ? owes : 0, payments: [{ payPoint: data.payMethods[0] || 'cash', amount: r.guarantee === 'company' ? 0 : Math.max(0, owes), receipt: '' }], refund: { payPoint: data.payMethods[0] || 'cash', receipt: '' }, key: freshKey() }
        }
        if (form.kind === 'state') return { state: form.state, note: '' }
        return { key: freshKey(), payPoint: data.payMethods[0] || 'cash', keys: 1, what: 'extra', kind: 'clean', status: 'returned' }
    })
    const set = (field) => (e) => setV({ ...v, [field]: e.target.type === 'checkbox' ? e.target.checked : e.target.value })
    const id = r?._id
    const methods = (data.payMethods || []).map((m) => <option key={m} value={m}>{m.toUpperCase()}</option>)
    const foot = (label) => (
        <>
            <Button onClick={onClose}>Cancel</Button>
            <Button type='submit' variant='primary' disabled={busy}>{busy ? 'Saving...' : label}</Button>
        </>
    )
    const shell = (title, label, submit, children, wide = false) => (
        <Dialog title={title} wide={wide} onClose={onClose} onSubmit={submit} footer={foot(label)}>
            {problem ? <div className='ux-message'><Notice tone='warn' title='That did not go through'><span role='alert'>{problem}</span></Notice></div> : null}
            <div className='fo-form'>{children}</div>
        </Dialog>
    )
    const type = (data.types || []).find((t) => t._id === v.typeId)

    switch (form.kind) {
        case 'reserve': return shell(r ? `Change ${r.reservationNo}` : 'New reservation', r ? 'Save changes' : 'Reserve', () => act('reservations/save', {
            ...v, id: r?._id, count: Number(v.count) || 1, adults: Number(v.adults) || 1, children: Number(v.children) || 0,
            ...(v.rateOverride ? { rateOverride: Number(v.rateOverride), rateReason: v.rateReason } : {}),
        }), (
            <>
                <Field label='Guest' hint='Guests are added under Accommodation, Guests. Leave empty to hold rooms for a group.'>
                    <select value={v.guestId || ''} onChange={set('guestId')}>
                        <option value=''>No guest yet</option>
                        {data.guests.map((g) => <option key={g.id} value={g.id}>{`${g.name} (${g.id})`}</option>)}
                    </select>
                </Field>
                <Field label='Group name' hint='For a group or a block of rooms held for one.'><input value={v.groupName || ''} maxLength={120} onChange={set('groupName')} /></Field>
                {!r ? <Field label='Rooms' hint='More than one makes a reservation per room, all in one group.'><input type='number' min='1' max='50' value={v.count} onChange={set('count')} /></Field> : null}
                <Field label='Room type'>
                    <select value={v.typeId || ''} onChange={set('typeId')} required>
                        {data.types.filter((t) => t.active !== false).map((t) => <option key={t._id} value={t._id}>{`${t.name}, ${money(t.baseRate)} a night`}</option>)}
                    </select>
                </Field>
                <Field label='Room' hint='Optional until check-in.'>
                    <select value={v.roomNo || ''} onChange={set('roomNo')}>
                        <option value=''>Give one later</option>
                        {(type?.rooms || []).map((roomNo) => <option key={roomNo} value={roomNo}>{`Room ${roomNo}`}</option>)}
                    </select>
                </Field>
                <Field label='Arrival'><input type='date' value={v.arrival || ''} onChange={set('arrival')} required /></Field>
                <Field label='Departure'><input type='date' value={v.departure || ''} onChange={set('departure')} required /></Field>
                <Field label='Rate plan'>
                    <select value={v.planId || ''} onChange={set('planId')}>
                        <option value=''>Base rate of the room type</option>
                        {data.plans.filter((p) => p.active !== false).map((p) => <option key={p._id} value={p._id}>{p.name}</option>)}
                    </select>
                </Field>
                <Field label='Source'><select value={v.source} onChange={set('source')}>{SOURCES.map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select></Field>
                <Field label='Guarantee'><select value={v.guarantee} onChange={set('guarantee')}>{GUARANTEES.map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select></Field>
                <Field label='Company' hint='For a company rate or a company that pays.'>
                    <select value={v.companyId || ''} onChange={set('companyId')}>
                        <option value=''>None</option>
                        {data.companies.map((c) => <option key={c._id} value={c._id}>{`${c.name}${c.customerNo ? ` (${c.customerNo})` : ''}`}</option>)}
                    </select>
                </Field>
                <Field label='Adults'><input type='number' min='1' max='20' value={v.adults} onChange={set('adults')} /></Field>
                <Field label='Children'><input type='number' min='0' max='20' value={v.children} onChange={set('children')} /></Field>
                <Field label='Phone'><input value={v.phone || ''} maxLength={30} onChange={set('phone')} /></Field>
                {!r && data.may.overrideRate ? <Field label='Different nightly rate' hint='Optional. Waits for approval unless you approve rate changes yourself.'><input type='number' min='0' step='0.01' value={v.rateOverride || ''} onChange={set('rateOverride')} /></Field> : null}
                {!r && v.rateOverride ? <Field label='Why this rate'><input value={v.rateReason || ''} maxLength={300} onChange={set('rateReason')} required /></Field> : null}
                <Field label='Notes' wide><textarea value={v.notes || ''} maxLength={500} onChange={set('notes')} /></Field>
            </>
        ), true)
        case 'assign': {
            const ofType = (data.types.find((t) => t._id === r.typeId)?.rooms || [])
            return shell(`Give ${r.reservationNo} a room`, 'Save', () => act('reservations/assign', { id, roomNo: v.roomNo || '' }), (
                <Field label='Room' hint='Only rooms of the same type, free for every night.'>
                    <select value={v.roomNo ?? r.roomNo ?? ''} onChange={set('roomNo')}>
                        <option value=''>No room</option>
                        {ofType.map((roomNo) => <option key={roomNo} value={roomNo}>{`Room ${roomNo}`}</option>)}
                    </select>
                </Field>
            ))
        }
        case 'deposit': return shell(`Deposit on ${r.reservationNo}`, 'Take the deposit', () => act('reservations/deposit', { id, amount: Number(v.amount), payPoint: v.payPoint, receipt: v.receipt, key: v.key }), (
            <>
                <Field label='Amount'><input type='number' min='0' step='0.01' value={v.amount || ''} onChange={set('amount')} required /></Field>
                <Field label='Paid by'><select value={v.payPoint} onChange={set('payPoint')}>{methods}</select></Field>
                <Field label='Receipt or reference' hint='Needed for anything but cash.'><input value={v.receipt || ''} maxLength={80} onChange={set('receipt')} /></Field>
            </>
        ))
        case 'refund': return shell(`Refund on ${r.reservationNo}`, 'Refund', () => act('reservations/refund', { id, amount: Number(v.amount), payPoint: v.payPoint, receipt: v.receipt, reason: v.reason, key: v.key }), (
            <>
                <p className='ux-note'>{`${money(r.depositHeld)} of deposit is held.`}</p>
                <Field label='Amount'><input type='number' min='0' step='0.01' value={v.amount || ''} onChange={set('amount')} required /></Field>
                <Field label='Paid back by'><select value={v.payPoint} onChange={set('payPoint')}>{methods}</select></Field>
                <Field label='Reference'><input value={v.receipt || ''} maxLength={80} onChange={set('receipt')} /></Field>
                <Field label='Why' wide><input value={v.reason || ''} maxLength={300} onChange={set('reason')} required /></Field>
            </>
        ))
        case 'cancel':
        case 'noShow': return shell(form.kind === 'cancel' ? `Cancel ${r.reservationNo}` : `${r.reservationNo} did not arrive`, form.kind === 'cancel' ? 'Cancel the reservation' : 'Mark as no-show', () => act(form.kind === 'cancel' ? 'reservations/cancel' : 'reservations/no-show', { id, reason: v.reason }), (
            <>
                <p className='ux-note'>{`The fee set under Setup is kept from the deposit${r.depositHeld ? `, which is ${money(r.depositHeld)}` : ''}. The rest can then be refunded. The room is freed.`}</p>
                <Field label='Why' wide><input value={v.reason || ''} maxLength={300} onChange={set('reason')} required /></Field>
            </>
        ))
        case 'checkIn': return shell(`Check in ${r.guestName || r.reservationNo}`, 'Check in', () => act('check-in', { id, roomNo: v.roomNo || r.roomNo, idType: v.idType, idNumber: v.idNumber, keys: Number(v.keys) || 1, keyNo: v.keyNo }), (
            <>
                <Field label='Room'>
                    <select value={v.roomNo ?? r.roomNo ?? ''} onChange={set('roomNo')} required>
                        <option value=''>Choose the room</option>
                        {(data.types.find((t) => t._id === r.typeId)?.rooms || []).map((roomNo) => {
                            const room = data.rooms.find((x) => x.roomNo === roomNo)
                            return <option key={roomNo} value={roomNo}>{`Room ${roomNo}, ${ROOM_STATES[room?.state] || 'Clean'}`}</option>
                        })}
                    </select>
                </Field>
                <Field label='ID document'><input value={v.idType || ''} maxLength={60} placeholder='Passport, driving licence, NIN' onChange={set('idType')} required /></Field>
                <Field label='ID number'><input value={v.idNumber || ''} maxLength={60} onChange={set('idNumber')} required /></Field>
                <Field label='Keys given'><input type='number' min='0' max='10' value={v.keys} onChange={set('keys')} /></Field>
                <Field label='Key number' hint='Optional.'><input value={v.keyNo || ''} maxLength={40} onChange={set('keyNo')} /></Field>
                <p className='ux-note'>{`A folio opens for the stay, under Room ${v.roomNo || r.roomNo || ''}.${r.depositHeld ? ` The deposit of ${money(r.depositHeld)} moves onto it.` : ''}`}</p>
            </>
        ))
        case 'charge': return shell(`Charge ${r.guestName}, room ${r.roomNo}`, 'Charge the folio', () => act('charge', { id, what: v.what, amount: Number(v.amount), description: v.description, key: v.key }), (
            <>
                <Field label='What'>
                    <select value={v.what} onChange={set('what')}>
                        {data.may.checkInOut ? <option value='extra'>Other extra</option> : null}
                        {data.may.checkInOut ? <option value='laundry'>Laundry</option> : null}
                        <option value='minibar'>Minibar</option>
                    </select>
                </Field>
                <Field label='Amount'><input type='number' min='0' step='0.01' value={v.amount || ''} onChange={set('amount')} required /></Field>
                <Field label='Description' wide><input value={v.description || ''} maxLength={200} onChange={set('description')} /></Field>
            </>
        ))
        case 'checkOut': {
            const owes = round2(form.folio?.balance)
            const paying = round2((v.payments || []).reduce((s, p) => s + (Number(p.amount) || 0), 0))
            const left = round2(owes - (Number(v.companyAmount) || 0) - paying)
            const setPay = (at, field) => (e) => setV({ ...v, payments: v.payments.map((p, i) => (i === at ? { ...p, [field]: e.target.value } : p)) })
            return shell(`Check out ${r.guestName}, room ${r.roomNo}`, 'Settle and check out', () => act('check-out', {
                id, key: v.key, companyAmount: Number(v.companyAmount) || 0,
                payments: v.payments.map((p) => ({ ...p, amount: Number(p.amount) || 0 })), refund: v.refund,
            }), (
                <>
                    <p className='ux-note'>{owes >= 0 ? `The folio owes ${money(owes)}.` : `The folio is in credit by ${money(-owes)}, which goes back to the guest.`}</p>
                    {r.companyId && owes > 0 ? <Field label={`To ${r.companyName}`} hint='Billed as an invoice to the company.'><input type='number' min='0' step='0.01' value={v.companyAmount} onChange={set('companyAmount')} /></Field> : null}
                    {owes > 0 ? v.payments.map((p, at) => (
                        <div className='fo-pay' key={at}>
                            <Field label={`Payment ${at + 1}`}><select value={p.payPoint} onChange={setPay(at, 'payPoint')}>{methods}</select></Field>
                            <Field label='Amount'><input type='number' min='0' step='0.01' value={p.amount} onChange={setPay(at, 'amount')} /></Field>
                            <Field label='Receipt or reference'><input value={p.receipt} maxLength={80} onChange={setPay(at, 'receipt')} /></Field>
                        </div>
                    )) : null}
                    {owes > 0 && v.payments.length < 10 ? <Button onClick={() => setV({ ...v, payments: [...v.payments, { payPoint: data.payMethods[0] || 'cash', amount: 0, receipt: '' }] })}><IoAdd /> Split the payment</Button> : null}
                    {owes < 0 ? (
                        <>
                            <Field label='Paid back by'><select value={v.refund.payPoint} onChange={(e) => setV({ ...v, refund: { ...v.refund, payPoint: e.target.value } })}>{methods}</select></Field>
                            <Field label='Reference'><input value={v.refund.receipt} maxLength={80} onChange={(e) => setV({ ...v, refund: { ...v.refund, receipt: e.target.value } })} /></Field>
                        </>
                    ) : null}
                    {owes > 0 ? <p className={`ux-note${Math.abs(left) > 0.005 ? ' fo-bad' : ''}`} role='status'>{Math.abs(left) > 0.005 ? `${money(left)} is not covered yet. The company part and the payments must add up to what is owed.` : 'Everything owed is covered.'}</p> : null}
                </>
            ), true)
        }
        case 'rate': return shell(`Change the rate on ${r.reservationNo}`, 'Ask for this rate', () => act('rate/ask', { id, rate: Number(v.rate), reason: v.reason }), (
            <>
                <p className='ux-note'>Nights already charged keep their rate. Unless you approve rate changes yourself, it waits on Approval Rules, Front office, Rate overrides.</p>
                <Field label='Nightly rate'><input type='number' min='0' step='0.01' value={v.rate || ''} onChange={set('rate')} required /></Field>
                <Field label='Why' wide><input value={v.reason || ''} maxLength={300} onChange={set('reason')} required /></Field>
            </>
        ))
        case 'decide': return (
            <Dialog title={`Rate change on ${r.reservationNo}`} onClose={onClose} footer={(
                <>
                    <Button onClick={onClose}>Cancel</Button>
                    <Button disabled={busy} onClick={() => act('rate/decide', { id, approve: false, note: v.note })}>Turn down</Button>
                    <Button variant='primary' disabled={busy} onClick={() => act('rate/decide', { id, approve: true, note: v.note })}>Approve</Button>
                </>
            )}>
                {problem ? <div className='ux-message'><Notice tone='warn' title='That did not go through'><span role='alert'>{problem}</span></Notice></div> : null}
                <p>{`${money(r.rateRequest.rate)} a night instead of ${r.planName}. ${r.rateRequest.reason}`}</p>
                <Field label='Note' hint='Needed to turn it down.'><input value={v.note || ''} maxLength={300} onChange={set('note')} /></Field>
            </Dialog>
        )
        case 'state': return shell(`Room ${form.roomNo}`, 'Save', () => act('rooms/state', { roomNo: form.roomNo, state: v.state, note: v.note }), (
            <>
                <Field label='State'><select value={v.state} onChange={set('state')}>{Object.entries(ROOM_STATES).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select></Field>
                <Field label='Note' hint='Needed for out of order.' wide><input value={v.note || ''} maxLength={200} onChange={set('note')} /></Field>
            </>
        ))
        case 'task': return shell(`Task for room ${form.roomNo}`, 'Save the task', () => act('tasks/save', { roomNo: form.roomNo, kind: v.kind, assignedTo: v.assignedTo, due: v.due, notes: v.notes }), (
            <>
                <Field label='What'><select value={v.kind} onChange={set('kind')}>{[['clean', 'Clean'], ['inspect', 'Inspect'], ['turndown', 'Turn down'], ['maintenance', 'Repair'], ['other', 'Other']].map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select></Field>
                <Field label='Given to'>
                    <select value={v.assignedTo || ''} onChange={set('assignedTo')}>
                        <option value=''>Anyone</option>
                        {data.staff.map((p) => <option key={p.emailid} value={p.emailid}>{`${p.name || p.emailid} (${p.emailid})`}</option>)}
                    </select>
                </Field>
                <Field label='Due'><input type='date' value={v.due || ''} onChange={set('due')} /></Field>
                <Field label='Notes' wide><input value={v.notes || ''} maxLength={300} onChange={set('notes')} /></Field>
            </>
        ))
        case 'lost': return shell('Record a found item', 'Record it', () => act('lost/save', { roomNo: v.roomNo, description: v.description, storedAt: v.storedAt }), (
            <>
                <Field label='What was found' wide><input value={v.description || ''} maxLength={300} onChange={set('description')} required /></Field>
                <Field label='Room'><select value={v.roomNo || ''} onChange={set('roomNo')}><option value=''>Not in a room</option>{data.rooms.map((room) => <option key={room.roomNo} value={room.roomNo}>{room.name}</option>)}</select></Field>
                <Field label='Kept at'><input value={v.storedAt || ''} maxLength={120} onChange={set('storedAt')} /></Field>
            </>
        ))
        case 'lostClose': return shell(form.item.itemNo, 'Save', () => act('lost/update', { id: form.item._id, status: v.status, to: v.to, note: v.note }), (
            <>
                <Field label='What happened'><select value={v.status} onChange={set('status')}><option value='returned'>Given back</option><option value='disposed'>Disposed of</option></select></Field>
                {v.status === 'returned' ? <Field label='Given back to'><input value={v.to || ''} maxLength={120} onChange={set('to')} required /></Field> : null}
                <Field label='Note' wide><input value={v.note || ''} maxLength={300} onChange={set('note')} /></Field>
            </>
        ))
        default: return null
    }
}

/** Room types, rate plans and the front office rules, for workspace admins. */
const Setup = ({ data, busy, onSave, who }) => {
    const [type, setType] = useState(null)
    const [plan, setPlan] = useState(null)
    const s = data.settings || {}
    const [rules, setRules] = useState({
        taxPct: s.taxPct || 0, servicePct: s.servicePct || 0, checkInTime: s.checkInTime, checkOutTime: s.checkOutTime,
        cancel: { ...s.cancel }, noShow: { ...s.noShow }, businessDay: data.businessDay,
    })
    const rule = (name, label) => (
        <>
            <Field label={label}>
                <select value={rules[name]?.kind || 'none'} onChange={(e) => setRules({ ...rules, [name]: { ...rules[name], kind: e.target.value } })}>{RULES.map(([key, text]) => <option key={key} value={key}>{text}</option>)}</select>
            </Field>
            {rules[name]?.kind === 'percent' ? <Field label='Percent of the stay'><input type='number' min='1' max='100' value={rules[name].pct || ''} onChange={(e) => setRules({ ...rules, [name]: { ...rules[name], pct: e.target.value } })} /></Field> : null}
            {rules[name]?.kind !== 'none' ? <Field label='Free until this many hours before arrival'><input type='number' min='0' max='720' value={rules[name]?.freeHours || 0} onChange={(e) => setRules({ ...rules, [name]: { ...rules[name], freeHours: e.target.value } })} /></Field> : null}
        </>
    )
    const unassigned = data.rooms.filter((room) => !room.typeId)
    return (
        <div className='fo-stack'>
            <Card flush title='Room types' description='Rooms are the products in the room category. Each belongs to one type, with a base rate for a night.' actions={<Button small onClick={() => setType({ name: '', baseRate: '', maxGuests: 2, rooms: [] })}><IoAdd /> Add a room type</Button>}>
                {unassigned.length ? <div className='ux-message'><Notice tone='warn' title='Rooms with no type'>{`${unassigned.map((room) => room.name).join(', ')} cannot be reserved until they are given a type.`}</Notice></div> : null}
                {data.types.length ? (
                    <TableRoom>
                        <table className='ux-table'>
                            <thead><tr><th>Type</th><th className='is-num'>Base rate</th><th>Rooms</th><th>Guests</th><th>Changed by</th><th>Actions</th></tr></thead>
                            <tbody>{data.types.map((t) => <tr key={t._id}><td>{t.name}{t.active === false ? <small className='fo-sub'>Switched off</small> : null}</td><td className='is-num'>{money(t.baseRate)}</td><td>{(t.rooms || []).join(', ') || 'None'}</td><td>{t.maxGuests}</td><td>{who(t.updatedBy)}</td><td><Button small onClick={() => setType({ ...t })}>Change</Button></td></tr>)}</tbody>
                        </table>
                    </TableRoom>
                ) : <Empty>No room types yet.</Empty>}
            </Card>
            <Card flush title='Rate plans' description='A plan gives each room type a nightly rate, with a weekend rate for Friday and Saturday nights if set. Changing a plan does not change reservations already made.' actions={data.types.length ? <Button small onClick={() => setPlan({ name: '', kind: 'rack', rates: {} })}><IoAdd /> Add a rate plan</Button> : null}>
                {data.plans.length ? (
                    <TableRoom>
                        <table className='ux-table'>
                            <thead><tr><th>Plan</th><th>Kind</th><th>Rates</th><th>Applies</th><th>Actions</th></tr></thead>
                            <tbody>{data.plans.map((p) => (
                                <tr key={p._id}>
                                    <td>{p.name}{p.active === false ? <small className='fo-sub'>Switched off</small> : null}</td>
                                    <td>{(PLAN_KINDS.find(([k]) => k === p.kind) || ['', p.kind])[1]}</td>
                                    <td>{Object.entries(p.rates || {}).map(([typeId, rate]) => `${data.types.find((t) => t._id === typeId)?.name || 'Type'}: ${money(rate.weekday)}${rate.weekend ? `, weekend ${money(rate.weekend)}` : ''}`).join('; ')}</td>
                                    <td>{p.kind === 'seasonal' ? `${p.from} to ${p.to}` : p.kind === 'long-stay' ? `${p.minNights} nights or more` : p.kind === 'corporate' ? p.companyName : 'Any stay'}</td>
                                    <td><Button small onClick={() => setPlan({ ...p })}>Change</Button></td>
                                </tr>
                            ))}</tbody>
                        </table>
                    </TableRoom>
                ) : <Empty>No rate plans. Reservations use the base rate of the room type.</Empty>}
            </Card>
            <Card title='Rules' description='Tax and service charge are added to each night when night audit charges it. Tax needs its account chosen first under Settings, Accounting Links, Front office.' footer={<Button variant='primary' disabled={busy} onClick={() => onSave('setup/settings', rules)}>Save the rules</Button>}>
                <div className='fo-form'>
                    <Field label='Tax on rooms, percent'><input type='number' min='0' max='50' step='0.01' value={rules.taxPct} onChange={(e) => setRules({ ...rules, taxPct: e.target.value })} /></Field>
                    <Field label='Service charge, percent'><input type='number' min='0' max='50' step='0.01' value={rules.servicePct} onChange={(e) => setRules({ ...rules, servicePct: e.target.value })} /></Field>
                    <Field label='Check-in time'><input type='time' value={rules.checkInTime || '14:00'} onChange={(e) => setRules({ ...rules, checkInTime: e.target.value })} /></Field>
                    <Field label='Check-out time'><input type='time' value={rules.checkOutTime || '12:00'} onChange={(e) => setRules({ ...rules, checkOutTime: e.target.value })} /></Field>
                    {rule('cancel', 'Cancellation fee')}
                    {rule('noShow', 'No-show fee')}
                    <Field label='Business day' hint={data.lastAudit ? 'Night audit moves it now.' : 'Set once, before the first night audit.'}><input type='date' value={rules.businessDay} disabled={!!data.lastAudit} onChange={(e) => setRules({ ...rules, businessDay: e.target.value })} /></Field>
                </div>
            </Card>
            {type ? (
                <Dialog wide title={type._id ? `Change ${type.name}` : 'New room type'} onClose={() => setType(null)} onSubmit={() => onSave('setup/type', { id: type._id, name: type.name, code: type.code, baseRate: Number(type.baseRate), maxGuests: Number(type.maxGuests), rooms: type.rooms, active: type.active !== false }, () => setType(null))} footer={<><Button onClick={() => setType(null)}>Cancel</Button><Button type='submit' variant='primary' disabled={busy}>Save</Button></>}>
                    <div className='fo-form'>
                        <Field label='Name'><input value={type.name} maxLength={80} onChange={(e) => setType({ ...type, name: e.target.value })} required /></Field>
                        <Field label='Base rate for a night'><input type='number' min='0' step='0.01' value={type.baseRate} onChange={(e) => setType({ ...type, baseRate: e.target.value })} required /></Field>
                        <Field label='Most guests'><input type='number' min='1' max='20' value={type.maxGuests} onChange={(e) => setType({ ...type, maxGuests: e.target.value })} /></Field>
                        <Field label='In use'><select value={type.active === false ? 'no' : 'yes'} onChange={(e) => setType({ ...type, active: e.target.value === 'yes' })}><option value='yes'>Yes</option><option value='no'>Switched off</option></select></Field>
                    </div>
                    <fieldset className='fo-ticks'>
                        <legend>Rooms of this type</legend>
                        {data.rooms.map((room) => (
                            <label key={room.roomNo} className='fo-tick'>
                                <input type='checkbox' checked={(type.rooms || []).includes(room.roomNo)} onChange={(e) => setType({ ...type, rooms: e.target.checked ? [...(type.rooms || []), room.roomNo] : (type.rooms || []).filter((x) => x !== room.roomNo) })} />
                                {`${room.name}${room.typeName && room.typeId !== type._id ? `, now ${room.typeName}` : ''}`}
                            </label>
                        ))}
                    </fieldset>
                </Dialog>
            ) : null}
            {plan ? (
                <Dialog wide title={plan._id ? `Change ${plan.name}` : 'New rate plan'} onClose={() => setPlan(null)} onSubmit={() => onSave('setup/plan', { id: plan._id, ...plan, active: plan.active !== false }, () => setPlan(null))} footer={<><Button onClick={() => setPlan(null)}>Cancel</Button><Button type='submit' variant='primary' disabled={busy}>Save</Button></>}>
                    <div className='fo-form'>
                        <Field label='Name'><input value={plan.name} maxLength={80} onChange={(e) => setPlan({ ...plan, name: e.target.value })} required /></Field>
                        <Field label='Kind'><select value={plan.kind} onChange={(e) => setPlan({ ...plan, kind: e.target.value })}>{PLAN_KINDS.map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select></Field>
                        {plan.kind === 'seasonal' ? <Field label='First day'><input type='date' value={plan.from || ''} onChange={(e) => setPlan({ ...plan, from: e.target.value })} /></Field> : null}
                        {plan.kind === 'seasonal' ? <Field label='Last day'><input type='date' value={plan.to || ''} onChange={(e) => setPlan({ ...plan, to: e.target.value })} /></Field> : null}
                        {plan.kind === 'long-stay' ? <Field label='Least nights'><input type='number' min='2' max='90' value={plan.minNights || ''} onChange={(e) => setPlan({ ...plan, minNights: e.target.value })} /></Field> : null}
                        {plan.kind === 'corporate' ? (
                            <Field label='Company'>
                                <select value={plan.companyId || ''} onChange={(e) => setPlan({ ...plan, companyId: e.target.value })}>
                                    <option value=''>Choose the company</option>
                                    {data.companies.map((c) => <option key={c._id} value={c._id}>{`${c.name}${c.customerNo ? ` (${c.customerNo})` : ''}`}</option>)}
                                </select>
                            </Field>
                        ) : null}
                        <Field label='In use'><select value={plan.active === false ? 'no' : 'yes'} onChange={(e) => setPlan({ ...plan, active: e.target.value === 'yes' })}><option value='yes'>Yes</option><option value='no'>Switched off</option></select></Field>
                    </div>
                    <h3 className='ux-section'>Nightly rates</h3>
                    {data.types.map((t) => (
                        <div className='fo-pay' key={t._id}>
                            <strong>{t.name}</strong>
                            <Field label='Weekday'><input type='number' min='0' step='0.01' value={plan.rates?.[t._id]?.weekday || ''} onChange={(e) => setPlan({ ...plan, rates: { ...plan.rates, [t._id]: { ...plan.rates?.[t._id], weekday: e.target.value } } })} /></Field>
                            <Field label='Friday and Saturday'><input type='number' min='0' step='0.01' value={plan.rates?.[t._id]?.weekend || ''} onChange={(e) => setPlan({ ...plan, rates: { ...plan.rates, [t._id]: { ...plan.rates?.[t._id], weekend: e.target.value } } })} /></Field>
                        </div>
                    ))}
                </Dialog>
            ) : null}
        </div>
    )
}

export default withPlace(FrontOffice)
