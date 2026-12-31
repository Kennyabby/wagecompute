import { useContext, useEffect, useMemo, useState } from 'react'
import { IoArrowBack, IoDownloadOutline, IoRefresh } from 'react-icons/io5'
import ContextProvider from '../../Resources/ContextProvider'
import { Button, Card, Dialog, Empty, Field, LoadFailed, Loading, Notice, Paged, SectionHead, SlideOver, Stat, TableRoom, Tabs, Tag } from '../Shared/ui/kit'
import { useAskedFor, useKept, useModuleLink, withPlace } from '../Shared/ui/place'
import useWho from '../Inventory/useWho'
import { generatePDF } from '../../utils/exportUtils'
import { AddButton, FORMS, litres, naira, timeOf } from './forecourtForms'
import './Forecourt.css'

/**
 * Forecourt: attendants' shifts by the meters, dips and deliveries, wet stock
 * reconciliation, dated prices, fleet vehicles, and the tanks, pumps and
 * nozzles behind them. Every figure comes from the server, which also decides
 * who may do what (wageserver Forecourt/forecourt.js).
 */
const HERE = 'Forecourt'
const RECON_WORDS = { requested: ['Waiting for approval', 'warn'], posted: ['Posted', 'good'], rejected: ['Turned down', 'bad'], withdrawn: ['Withdrawn', ''] }
const DELIVERY_WORDS = { unloading: ['Unloading', 'warn'], unlinked: ['Needs its purchase', 'warn'], done: ['Done', 'good'], cancelled: ['Cancelled', ''] }
const thisMonth = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}` }

const Forecourt = () => {
    const { server, fetchServer, setAlert, setAlertState, setAlertTimeout, company, companyRecord, centralCompany } = useContext(ContextProvider)
    const who = useWho()
    const linkTo = useModuleLink()
    const { asked: askedRecon, from, back, done: doneRecon } = useAskedFor('recon')
    const ask = (path, body = {}) => fetchServer('POST', { ...body, tzOffset: new Date().getTimezoneOffset() }, `forecourt/${path}`, server)
    const say = (text, state = 'success') => { setAlertState(state); setAlert(text); setAlertTimeout(4500) }

    const [tab, setTab] = useKept('tab', 'shifts')
    const [openId, setOpenId] = useKept('shift', '')
    const [month, setMonth] = useKept('month', thisMonth())
    const [raw, setRaw] = useState(null)
    const [failed, setFailed] = useState('')
    const [fleet, setFleet] = useState(null)
    const [checked, setChecked] = useState(null)
    const [form, setForm] = useState(null)
    const [problem, setProblem] = useState('')
    const [busy, setBusy] = useState('')

    const data = useMemo(() => {
        if (!raw || raw.approverOnly) return raw
        const names = new Map(raw.tanks.map((t) => [t._id, t.productName]))
        return { ...raw, nozzles: raw.nozzles.map((n) => ({ ...n, productName: names.get(n.tankId) || n.productId })) }
    }, [raw])
    const may = data?.may || {}

    const load = async () => {
        const resp = await ask('overview')
        if (!resp?.ok) { setFailed(resp?.mess || 'Forecourt could not be loaded. Check the connection and try again.'); return }
        setFailed('')
        setRaw(resp)
    }
    const loadFleet = async (m = month) => {
        setFleet(null)
        const resp = await ask('fleet/list', { month: m })
        setFleet(resp?.ok ? resp : { failed: resp?.mess || 'The fleet could not be loaded.' })
    }
    const check = async (shiftId) => {
        setChecked(null)
        const resp = await ask('shifts/check', { shiftId })
        setChecked(resp?.ok ? { ...resp, shiftId } : { shiftId, failed: resp?.mess || 'The shift could not be checked.' })
    }
    /* eslint-disable react-hooks/exhaustive-deps */
    useEffect(() => { document.title = 'Forecourt | Enterprise Compute Central'; load() }, [])
    useEffect(() => { if (tab === 'fleet' && may.manage && data?.fleet) loadFleet() }, [tab, may.manage, month])
    const shift = data?.shifts?.find((s) => s._id === openId)
    useEffect(() => { if (shift?.status === 'closed') check(shift._id); else setChecked(null) }, [shift?._id, shift?.status])
    // A stock line in Inventory opens the reconciliation it came from.
    useEffect(() => { if (askedRecon && data) setTab('wetstock') }, [askedRecon, !!data])
    /* eslint-enable react-hooks/exhaustive-deps */

    const start = (kind, values = {}) => { setProblem(''); setForm({ kind, ...values }) }
    const run = async (path, body, key = path) => {
        setBusy(key)
        const resp = await ask(path, body)
        setBusy('')
        return resp
    }
    const submit = async () => {
        const def = FORMS[form.kind]
        setProblem('')
        const resp = await run(def.path, def.body(form, data))
        if (!resp?.ok) { setProblem(resp?.mess || 'That did not go through. Check the connection and try again.'); return }
        say(resp.mess || 'Saved.')
        const was = form.kind
        setForm(null)
        await load()
        if (was === 'vehicle') loadFleet()
        if (was === 'correct') check(openId)
    }
    const direct = async (path, body, key) => {
        const resp = await run(path, body, key)
        say(resp?.mess || 'That did not go through. Check the connection and try again.', resp?.ok ? 'success' : 'error')
        await load()
        return resp
    }
    const preview = async (tank) => {
        const resp = await run('recons/preview', { closingDipId: tank.lastDip._id }, `recon-${tank._id}`)
        if (resp?.ok) start('recon', { closingDipId: tank.lastDip._id, tankName: tank.name, preview: resp })
        else say(resp?.mess || 'The reconciliation could not be worked out.', 'error')
    }

    const link = (page, params, text) => {
        if (!text) return '-'
        const go = linkTo(page, params, HERE)
        return go ? <button type='button' className='ux-row-button fc-inline' onClick={go}>{text}</button> : text
    }
    const order = (no) => link('pos', { openGlSource: `Orders:${no}` }, no)
    const purchase = (no) => link('purchase', { purchase: no }, no)

    const companyInfo = {
        name: companyRecord?.name || company || 'Company', address: companyRecord?.address || '', phone: companyRecord?.phone || companyRecord?.mobile || '',
        email: companyRecord?.email || companyRecord?.emailid || '', logoUrl: centralCompany?.logoUrl || null,
    }
    const pdf = async (rows, columns, dates, title, filters = {}) => { if (await generatePDF(rows, columns, companyInfo, dates, title, filters) !== false) say(`${title} downloaded.`) }
    const shiftPdf = (s) => pdf(s.lines.map((l) => ({ nozzle: l.nozzleName, fuel: l.productName, opening: litres(l.opening), closing: l.closing === null ? '-' : litres(l.closing), tests: litres(l.tests), sold: litres(l.sold), value: naira(l.value) })), [
        { name: 'Nozzle', reference: 'nozzle' }, { name: 'Fuel', reference: 'fuel' }, { name: 'Opening', reference: 'opening', numeric: true }, { name: 'Closing', reference: 'closing', numeric: true },
        { name: 'Tests', reference: 'tests', numeric: true }, { name: 'Litres sold', reference: 'sold', numeric: true }, { name: 'Value', reference: 'value', numeric: true },
    ], `${timeOf(s.openedAt)} to ${timeOf(s.closedAt)}`, `Shift ${s.shiftNo}`, { Attendant: who(s.employee), 'Litres sold': litres(s.lines.reduce((n, l) => n + l.sold, 0)), Value: naira(s.lines.reduce((n, l) => n + l.value, 0)) })
    const reconPdf = () => pdf(data.recons.map((r) => ({ no: r.reconNo, tank: r.tankName, from: r.openingDip.day, to: r.closingDip.day, opening: litres(r.opening), delivered: litres(r.delivered), sales: litres(r.sales), expected: litres(r.expected), closing: litres(r.closing), variance: litres(r.variance), state: RECON_WORDS[r.status][0] })), [
        { name: 'Number', reference: 'no' }, { name: 'Tank', reference: 'tank' }, { name: 'From', reference: 'from' }, { name: 'To', reference: 'to' }, { name: 'Opening', reference: 'opening', numeric: true }, { name: 'Delivered', reference: 'delivered', numeric: true },
        { name: 'Sold', reference: 'sales', numeric: true }, { name: 'Should hold', reference: 'expected', numeric: true }, { name: 'Closing', reference: 'closing', numeric: true }, { name: 'Variance', reference: 'variance', numeric: true }, { name: 'State', reference: 'state' },
    ], `To ${new Date().toISOString().slice(0, 10)}`, 'Wet stock reconciliations')
    const statement = async (folio) => {
        const resp = await run('fleet/statement', { folioId: folio._id, month }, `statement-${folio._id}`)
        if (!resp?.ok) { say(resp?.mess || 'The statement could not be made.', 'error'); return }
        if (!resp.rows.length) { say(`No vehicle of ${resp.holderName} filled up in ${month}.`, 'info'); return }
        await pdf(resp.rows.map((r) => ({ ...r, amount: naira(r.amount), driver: r.driver || '-' })), [{ name: 'Date', reference: 'day' }, { name: 'Vehicle', reference: 'plate' }, { name: 'Driver', reference: 'driver' }, { name: 'Order', reference: 'orderNumber' }, { name: 'Amount', reference: 'amount', numeric: true }], month, `Fleet statement ${resp.folioNo}`, { For: resp.holderName, Total: naira(resp.total), 'Folio owes now': naira(resp.balance) })
    }

    const reconTable = (rows) => (
        <Paged rows={rows} label='reconciliations' keepAs='recons' show={askedRecon ? { find: (r) => r.reconNo === askedRecon } : undefined}>{(page) => (
            <TableRoom>
                <table className='ux-table'>
                    <thead><tr><th>Number</th><th>Tank</th><th>Dips</th><th className='is-num'>Opening</th><th className='is-num'>Delivered</th><th className='is-num'>Sold</th><th className='is-num'>Should hold</th><th className='is-num'>Closing</th><th className='is-num'>Variance</th><th>State</th><th /></tr></thead>
                    <tbody>
                        {page.map((r) => (
                            <tr key={r._id} className={r.reconNo === askedRecon ? 'fc-asked' : undefined}>
                                <td>{r.reconNo}</td>
                                <td>{r.tankName}<small className='fc-sub'>{r.location}</small></td>
                                <td>{`${r.openingDip.day} to ${r.closingDip.day}`}</td>
                                <td className='is-num'>{litres(r.opening)}</td>
                                <td className='is-num'>{litres(r.delivered)}</td>
                                <td className='is-num'>{litres(r.sales)}</td>
                                <td className='is-num'>{litres(r.expected)}</td>
                                <td className='is-num'>{litres(r.closing)}</td>
                                <td className='is-num'>{litres(r.variance)}<small className='fc-sub'>{r.within ? 'Within tolerance' : `Tolerance ${litres(r.tolerance)}`}</small></td>
                                <td>
                                    <Tag tone={RECON_WORDS[r.status]?.[1]}>{RECON_WORDS[r.status]?.[0] || r.status}</Tag>
                                    <small className='fc-sub'>{`Sent by ${who(r.requestedBy)}`}</small>
                                    {r.decidedBy ? <small className='fc-sub'>{`${r.status === 'rejected' ? 'Turned down' : 'Approved'} by ${who(r.decidedBy)}`}</small> : null}
                                    {r.status === 'requested' && r.approvals?.length ? <small className='fc-sub'>{`Approved so far: ${r.approvals.map((a) => `${who(a.by)} at rank ${a.level}`).join(', ')}`}</small> : null}
                                    {r.reason ? <small className='fc-sub'>{r.reason}</small> : null}
                                    {r.decisionNote ? <small className='fc-sub'>{r.decisionNote}</small> : null}
                                </td>
                                <td className='fc-actions'>
                                    {r.mayDecide ? <Button small variant='primary' onClick={() => start('decide', { recon: r, approve: true })}>Approve</Button> : null}
                                    {r.mayDecide ? <Button small onClick={() => start('decide', { recon: r, approve: false })}>Turn down</Button> : null}
                                    {r.status === 'requested' && r.mine ? <Button small disabled={!!busy} onClick={() => direct('recons/withdraw', { id: r._id })}>Withdraw</Button> : null}
                                </td>
                            </tr>
                        ))}
                    </tbody>
                </table>
            </TableRoom>
        )}</Paged>
    )

    const waiting = (data?.recons || []).filter((r) => r.status === 'requested').length
    const tabs = data?.approverOnly ? [{ key: 'wetstock', label: `Wet stock (${waiting})` }] : [
        { key: 'shifts', label: 'Shifts' }, { key: 'tanks', label: 'Tanks and dips' }, { key: 'wetstock', label: waiting ? `Wet stock (${waiting})` : 'Wet stock' }, { key: 'prices', label: 'Prices' },
        ...(may.manage && data?.fleet ? [{ key: 'fleet', label: 'Fleet' }] : []),
        ...(may.manage ? [{ key: 'setup', label: 'Setup' }] : []),
    ]
    const showing = data?.approverOnly ? 'wetstock' : tab
    const deliveries = (data?.dips || []).filter((d) => d.kind === 'delivery')
    const dips = (data?.dips || []).filter((d) => d.kind === 'dip')
    const Fields = form ? FORMS[form.kind].Fields : null

    return (
        <main className='ux fc'>
            {from ? <Button variant='quiet' onClick={() => { doneRecon(); back() }}><IoArrowBack /> {`Back to ${from}`}</Button> : null}
            <SectionHead
                title='Forecourt'
                description='Meters, dips, deliveries and prices, and what they say was sold.'
                actions={<Button onClick={load}><IoRefresh /> Refresh</Button>}
            />
            {data ? <Tabs label='What to show' items={tabs} value={showing} onChange={setTab} /> : null}
            {!data && !failed ? <Card><Loading label='Loading the forecourt' rows={5} /></Card> : null}
            {failed ? <LoadFailed onRetry={load}>{failed}</LoadFailed> : null}

            {data && !data.approverOnly && !data.nozzles.length ? (
                <Notice tone='warn' title='Not set up yet'>{may.manage ? 'Under Setup, add the tanks first, then the pumps, then the nozzles with what each meter reads now. Then record a first dip of each tank.' : 'Someone with Set up Forecourt adds the tanks, pumps and nozzles first.'}</Notice>
            ) : null}

            {data && showing === 'shifts' ? (
                <Card flush title='Shifts' description="The meters each attendant sells from, on the POS session they already have open." actions={may.meters ? <AddButton disabled={!data.nozzles.length} onClick={() => start('openShift', { nozzleIds: [], readings: {} })}>Open a shift</AddButton> : null}>
                    {data.shifts.length ? (
                        <Paged rows={data.shifts} label='shifts' keepAs='shifts'>{(page) => (
                            <TableRoom>
                                <table className='ux-table'>
                                    <thead><tr><th>Shift</th><th>Attendant</th><th>Opened</th><th>Closed</th><th>Nozzles</th><th className='is-num'>Litres sold</th><th className='is-num'>Value</th><th>State</th></tr></thead>
                                    <tbody>
                                        {page.map((s) => (
                                            <tr key={s._id}>
                                                <td><button type='button' className='ux-row-button fc-inline' onClick={() => setOpenId(s._id)}>{s.shiftNo}</button></td>
                                                <td>{who(s.employee)}<small className='fc-sub'>{s.wrh}</small></td>
                                                <td>{timeOf(s.openedAt)}</td>
                                                <td>{timeOf(s.closedAt)}</td>
                                                <td>{s.lines.map((l) => l.nozzleName).join(', ')}</td>
                                                <td className='is-num'>{s.status === 'open' ? '-' : litres(s.lines.reduce((n, l) => n + l.sold, 0))}</td>
                                                <td className='is-num'>{s.status === 'open' ? '-' : naira(s.lines.reduce((n, l) => n + l.value, 0))}</td>
                                                <td><Tag tone={s.status === 'open' ? 'warn' : 'good'}>{s.status === 'open' ? 'Open' : 'Closed'}</Tag>{s.ringUp ? <small className='fc-sub'>{`Rung up as ${s.ringUp.orderNumber}${s.ringUp.status === 'stock' ? ', stock waiting' : ''}`}</small> : null}</td>
                                            </tr>
                                        ))}
                                    </tbody>
                                </table>
                            </TableRoom>
                        )}</Paged>
                    ) : <Empty>No shifts yet. Open one once the attendant has started their POS session.</Empty>}
                </Card>
            ) : null}

            {data && showing === 'tanks' ? (
                <>
                    <Card flush title='Tanks' description='The last dip beside what Inventory holds at the same place. Tanks sharing a place share its figure.' actions={may.dips && data.tanks.length ? <><Button onClick={() => start('startDelivery', { readings: {} })}>Start a delivery</Button><AddButton onClick={() => start('dip', { readings: {} })}>Record a dip</AddButton></> : null}>
                        {data.tanks.length ? (
                            <TableRoom>
                                <table className='ux-table'>
                                    <thead><tr><th>Tank</th><th>Fuel</th><th className='is-num'>Capacity</th><th className='is-num'>Last dip</th><th>Dipped</th><th>Place</th><th className='is-num'>In the books there</th></tr></thead>
                                    <tbody>
                                        {data.tanks.map((t) => (
                                            <tr key={t._id}>
                                                <td>{t.name}{t.active ? null : <small className='fc-sub'>Stopped</small>}</td>
                                                <td>{`${t.productName} (${t.productId})`}</td>
                                                <td className='is-num'>{litres(t.capacity)}</td>
                                                <td className='is-num'>{t.lastDip ? litres(t.lastDip.litres) : '-'}{t.lastDip ? <small className='fc-sub'>{`${Math.round((t.lastDip.litres / t.capacity) * 100)}% full`}</small> : null}</td>
                                                <td>{t.lastDip ? timeOf(t.lastDip.at) : 'Not yet'}</td>
                                                <td>{t.location}</td>
                                                <td className='is-num'>{link('inventory', { product: t.productId }, litres(t.bookStock))}</td>
                                            </tr>
                                        ))}
                                    </tbody>
                                </table>
                            </TableRoom>
                        ) : <Empty>No tanks yet.</Empty>}
                    </Card>
                    <Card flush title='Deliveries' description='A dip before and after, against the goods received on the purchase.'>
                        {deliveries.length ? (
                            <Paged rows={deliveries} label='deliveries' keepAs='deliveries'>{(page) => (
                                <TableRoom>
                                    <table className='ux-table'>
                                        <thead><tr><th>Delivery</th><th>Tank</th><th>Date</th><th>Truck</th><th className='is-num'>Before</th><th className='is-num'>After</th><th className='is-num'>By the dips</th><th>Purchase</th><th className='is-num'>On the purchase</th><th className='is-num'>Short</th><th>State</th><th /></tr></thead>
                                        <tbody>
                                            {page.map((d) => (
                                                <tr key={d._id}>
                                                    <td>{d.deliveryNo}<small className='fc-sub'>{who(d.by)}</small></td>
                                                    <td>{d.tankName}</td>
                                                    <td>{timeOf(d.at)}</td>
                                                    <td>{d.truck || '-'}{d.waybill ? <small className='fc-sub'>{`Waybill ${d.waybill}`}</small> : null}</td>
                                                    <td className='is-num'>{litres(d.before.litres)}</td>
                                                    <td className='is-num'>{d.after ? litres(d.after.litres) : '-'}</td>
                                                    <td className='is-num'>{d.measured === undefined ? '-' : litres(d.measured)}</td>
                                                    <td>{purchase(d.purchaseNo)}</td>
                                                    <td className='is-num'>{d.litres === undefined ? '-' : litres(d.litres)}</td>
                                                    <td className='is-num'>{d.short === undefined ? '-' : litres(d.short)}</td>
                                                    <td><Tag tone={DELIVERY_WORDS[d.status]?.[1]}>{DELIVERY_WORDS[d.status]?.[0] || d.status}</Tag></td>
                                                    <td className='fc-actions'>
                                                        {may.dips && d.status === 'unloading' ? <><Button small variant='primary' onClick={() => start('finishDelivery', { delivery: d, readings: {} })}>Second dip</Button><Button small onClick={() => start('cancelDelivery', { delivery: d })}>Cancel delivery</Button></> : null}
                                                        {may.dips && d.status === 'unlinked' ? <Button small variant='primary' onClick={() => start('linkDelivery', { delivery: d })}>Link purchase</Button> : null}
                                                    </td>
                                                </tr>
                                            ))}
                                        </tbody>
                                    </table>
                                </TableRoom>
                            )}</Paged>
                        ) : <Empty>No deliveries yet.</Empty>}
                    </Card>
                    <Card flush title='Dips'>
                        {dips.length ? (
                            <Paged rows={dips} label='dips' keepAs='dips'>{(page) => (
                                <TableRoom>
                                    <table className='ux-table'>
                                        <thead><tr><th>Tank</th><th>Taken</th><th>Business day</th><th className='is-num'>Dip</th><th className='is-num'>Litres</th><th>By</th><th>Note</th></tr></thead>
                                        <tbody>{page.map((d) => <tr key={d._id}><td>{d.tankName}</td><td>{timeOf(d.at)}</td><td>{d.day}</td><td className='is-num'>{d.dip ?? '-'}</td><td className='is-num'>{litres(d.litres)}</td><td>{who(d.by)}</td><td>{d.note || '-'}</td></tr>)}</tbody>
                                    </table>
                                </TableRoom>
                            )}</Paged>
                        ) : <Empty>No dips yet. The first dip of a tank is where its reconciliation starts.</Empty>}
                    </Card>
                </>
            ) : null}

            {data && showing === 'wetstock' ? (
                <>
                    {data.approverOnly || !may.dips || !data.tanks.length ? null : (
                        <Card title='Reconcile a tank' description={`Up to its last dip. Tolerance: ${litres(data.settings.tolerancePct)}% of the litres sold, at least ${litres(data.settings.toleranceLitres)} litres.`}>
                            <div className='fc-buttons'>
                                {data.tanks.filter((t) => t.active).map((t) => <Button key={t._id} disabled={!t.lastDip || !!busy} onClick={() => preview(t)}>{busy === `recon-${t._id}` ? 'Working it out...' : `${t.name}${t.lastDip ? `, dip of ${t.lastDip.day}` : ', no dip yet'}`}</Button>)}
                            </div>
                        </Card>
                    )}
                    <Card flush title='Reconciliations' description='Opening dip plus deliveries, less what the meters sold, against the closing dip. An approved variance changes stock and posts to the ledger.' actions={data.approverOnly ? null : <Button disabled={!data.recons.length} onClick={reconPdf}><IoDownloadOutline /> Wet stock PDF</Button>}>
                        {askedRecon && !data.recons.some((r) => r.reconNo === askedRecon) ? <div className='ux-message'><Notice tone='warn'>{`${askedRecon} is not among the latest reconciliations shown here.`}</Notice></div> : null}
                        {data.recons.length ? reconTable(data.recons) : <Empty>{data.approverOnly ? 'Nothing is waiting for you.' : 'No reconciliations yet.'}</Empty>}
                    </Card>
                </>
            ) : null}

            {data && showing === 'prices' ? (
                <Card flush title='Price changes' description='A change starts when it is saved. The litres before it stay at the old price.' actions={may.manage ? <AddButton disabled={!data.nozzles.length} onClick={() => start('price', { readings: {} })}>Change a price</AddButton> : null}>
                    <div className='fc-stats ux-stats'>{[...new Map(data.tanks.map((t) => [t.productId, t])).values()].map((t) => <Stat key={t.productId} label={`${t.productName} (${t.productId})`} value={naira(t.price)} note='a litre now' />)}</div>
                    {data.prices.length ? (
                        <Paged rows={data.prices} label='price changes' keepAs='prices'>{(page) => (
                            <TableRoom>
                                <table className='ux-table'>
                                    <thead><tr><th>Fuel</th><th>Changed</th><th className='is-num'>From</th><th className='is-num'>To</th><th>Meters at the change</th><th>By</th><th>Note</th></tr></thead>
                                    <tbody>{page.map((p) => <tr key={p._id}><td>{`${p.productName} (${p.productId})`}</td><td>{timeOf(p.at)}</td><td className='is-num'>{naira(p.from)}</td><td className='is-num'>{naira(p.to)}</td><td>{p.readings.length ? p.readings.map((r) => `${r.nozzleName} at ${litres(r.reading)}`).join(', ') : 'None were selling'}</td><td>{who(p.by)}</td><td>{p.note || '-'}</td></tr>)}</tbody>
                                </table>
                            </TableRoom>
                        )}</Paged>
                    ) : <Empty>No price changes yet.</Empty>}
                </Card>
            ) : null}

            {data && showing === 'fleet' ? (
                <Card flush title='Fleet vehicles' description='Vehicles that fill up on a customer folio. Once a folio has one, every charge on it at the till names a vehicle.' actions={<><Field label='Month'><input type='month' value={month} onChange={(e) => e.target.value && setMonth(e.target.value)} /></Field><AddButton disabled={!fleet?.folios} onClick={() => start('vehicle', { active: true })}>Add a vehicle</AddButton></>}>
                    {!fleet ? <Loading label='Loading vehicles' rows={4} /> : fleet.failed ? <LoadFailed onRetry={() => loadFleet()}>{fleet.failed}</LoadFailed> : fleet.vehicles.length ? (
                        <>
                            <div className='fc-buttons fc-pad'>
                                {fleet.folios.filter((f) => fleet.vehicles.some((v) => v.folioId === f._id)).map((f) => <Button key={f._id} small disabled={!!busy} onClick={() => statement(f)}><IoDownloadOutline /> {`Statement of ${f.holderName}`}</Button>)}
                            </div>
                            <Paged rows={fleet.vehicles} label='vehicles' keepAs='vehicles'>{(page) => (
                                <TableRoom>
                                    <table className='ux-table'>
                                        <thead><tr><th>Vehicle</th><th>Account</th><th>Drivers</th><th className='is-num'>Limit a month</th><th className='is-num'>{`Used in ${month}`}</th><th className='is-num'>Fills</th><th>State</th><th /></tr></thead>
                                        <tbody>
                                            {page.map((v) => (
                                                <tr key={v._id}>
                                                    <td>{v.plate}</td>
                                                    <td>{v.holderName}<small className='fc-sub'>{link('folios', { folio: v.folioId }, v.folioNo)}</small></td>
                                                    <td>{v.drivers.join(', ') || 'Anyone'}</td>
                                                    <td className='is-num'>{v.monthlyLimit ? naira(v.monthlyLimit) : 'No limit'}</td>
                                                    <td className='is-num'>{naira(v.used)}</td>
                                                    <td className='is-num'>{v.fills}</td>
                                                    <td><Tag tone={v.active ? 'good' : ''}>{v.active ? 'May fill up' : 'Stopped'}</Tag></td>
                                                    <td className='fc-actions'><Button small onClick={() => start('vehicle', { id: v._id, was: v.plate, plate: v.plate, folioId: v.folioId, monthlyLimit: v.monthlyLimit || '', driversText: v.drivers.join('\n'), active: v.active })}>Change</Button></td>
                                                </tr>
                                            ))}
                                        </tbody>
                                    </table>
                                </TableRoom>
                            )}</Paged>
                        </>
                    ) : <Empty>No vehicles yet.</Empty>}
                </Card>
            ) : null}

            {data && showing === 'setup' && may.manage ? (
                <>
                    <Card flush title='Tanks' actions={<><Button onClick={() => start('tolerance', { tolerancePct: data.settings.tolerancePct, toleranceLitres: data.settings.toleranceLitres })}>Wet stock tolerance</Button><AddButton onClick={() => start('tank', { active: true })}>Add a tank</AddButton></>}>
                        {data.tanks.length ? (
                            <TableRoom>
                                <table className='ux-table'>
                                    <thead><tr><th>Tank</th><th>Fuel</th><th>Place</th><th className='is-num'>Capacity</th><th>Calibration table</th><th>State</th><th /></tr></thead>
                                    <tbody>{data.tanks.map((t) => <tr key={t._id}><td>{t.name}</td><td>{`${t.productName} (${t.productId})`}</td><td>{t.location}</td><td className='is-num'>{litres(t.capacity)}</td><td>{t.table?.length ? `${t.table.length} rows, ${t.table[0].dip} to ${t.table[t.table.length - 1].dip}` : 'None, litres are entered'}</td><td>{t.active ? 'In use' : 'Stopped'}</td><td className='fc-actions'><Button small onClick={() => start('tank', { id: t._id, was: t.name, name: t.name, productId: t.productId, location: t.location, capacity: t.capacity, active: t.active, tableText: (t.table || []).map((r) => `${r.dip} ${r.litres}`).join('\n') })}>Change</Button></td></tr>)}</tbody>
                                </table>
                            </TableRoom>
                        ) : <Empty>No tanks yet.</Empty>}
                    </Card>
                    <Card flush title='Pumps' actions={<AddButton onClick={() => start('pump', { active: true })}>Add a pump</AddButton>}>
                        {data.pumps.length ? (
                            <TableRoom>
                                <table className='ux-table'>
                                    <thead><tr><th>Pump</th><th>Nozzles</th><th>State</th><th /></tr></thead>
                                    <tbody>{data.pumps.map((p) => <tr key={p._id}><td>{p.name}</td><td>{data.nozzles.filter((n) => n.pumpId === p._id).map((n) => n.name).join(', ') || '-'}</td><td>{p.active ? 'In use' : 'Stopped'}</td><td className='fc-actions'><Button small onClick={() => start('pump', { id: p._id, was: p.name, name: p.name, active: p.active })}>Change</Button></td></tr>)}</tbody>
                                </table>
                            </TableRoom>
                        ) : <Empty>No pumps yet.</Empty>}
                    </Card>
                    <Card flush title='Nozzles' actions={<AddButton disabled={!data.pumps.length || !data.tanks.length} onClick={() => start('nozzle', { active: true })}>Add a nozzle</AddButton>}>
                        {data.nozzles.length ? (
                            <Paged rows={data.nozzles} label='nozzles' keepAs='nozzles'>{(page) => (
                                <TableRoom>
                                    <table className='ux-table'>
                                        <thead><tr><th>Nozzle</th><th>Pump</th><th>Tank</th><th>Fuel</th><th className='is-num'>Meter reads</th><th className='is-num'>Litres through it here</th><th>State</th><th /></tr></thead>
                                        <tbody>{page.map((n) => <tr key={n._id}><td>{n.name}</td><td>{data.pumps.find((p) => p._id === n.pumpId)?.name || n.pumpName}</td><td>{data.tanks.find((t) => t._id === n.tankId)?.name || n.tankName}</td><td>{`${n.productName} (${n.productId})`}</td><td className='is-num'>{litres(n.reading)}</td><td className='is-num'>{litres(n.total)}</td><td>{n.openShiftId ? 'On a shift' : n.active ? 'In use' : 'Stopped'}</td><td className='fc-actions'><Button small onClick={() => start('nozzle', { id: n._id, was: n.name, name: n.name, meterMax: n.meterMax || '', active: n.active })}>Change</Button><Button small disabled={!!n.openShiftId} onClick={() => start('meter', { nozzle: n })}>Set the meter</Button></td></tr>)}</tbody>
                                    </table>
                                </TableRoom>
                            )}</Paged>
                        ) : <Empty>No nozzles yet.</Empty>}
                    </Card>
                </>
            ) : null}

            {shift ? (
                <SlideOver
                    wide
                    title={`Shift ${shift.shiftNo}`}
                    subtitle={`${who(shift.employee)}, ${timeOf(shift.openedAt)}${shift.closedAt ? ` to ${timeOf(shift.closedAt)}` : ', still open'}`}
                    onClose={() => setOpenId('')}
                    footer={(
                        <>
                            <Button onClick={() => shiftPdf(shift)}><IoDownloadOutline /> Shift PDF</Button>
                            {may.meters && shift.status === 'open' ? <Button onClick={() => start('test', { shift })}>Record a pump test</Button> : null}
                            {may.meters && shift.status === 'open' ? <Button variant='primary' onClick={() => start('closeShift', { shift, readings: {} })}>Close shift</Button> : null}
                            {may.manage && shift.status === 'closed' ? <Button onClick={() => start('correct', { shift })}>Correct a reading</Button> : null}
                        </>
                    )}
                >
                    <TableRoom>
                        <table className='ux-table'>
                            <thead><tr><th>Nozzle</th><th>Fuel</th><th className='is-num'>Opening</th><th className='is-num'>Closing</th><th className='is-num'>Tests</th><th className='is-num'>Sold</th><th>At each price</th><th className='is-num'>Value</th></tr></thead>
                            <tbody>
                                {shift.lines.map((l) => (
                                    <tr key={l.nozzleId}>
                                        <td>{l.nozzleName}<small className='fc-sub'>{l.tankName}</small></td>
                                        <td>{`${l.productName} (${l.productId})`}</td>
                                        <td className='is-num'>{litres(l.opening)}{l.gap ? <small className='fc-sub'>{`${litres(l.gap)} litres moved before it opened`}</small> : null}</td>
                                        <td className='is-num'>{l.closing === null ? '-' : litres(l.closing)}</td>
                                        <td className='is-num'>{litres(l.tests.reduce((n, t) => n + t.litres, 0))}</td>
                                        <td className='is-num'>{shift.status === 'open' ? '-' : litres(l.sold)}</td>
                                        <td>{l.parts.map((p, i) => <small key={i} className='fc-sub'>{shift.status === 'open' ? naira(p.price) : `${litres(p.sold)} at ${naira(p.price)}`}</small>)}</td>
                                        <td className='is-num'>{shift.status === 'open' ? '-' : naira(l.value)}</td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </TableRoom>
                    {shift.reason ? <p className='ux-note'>{`Meters had moved before it opened: ${shift.reason}`}</p> : null}
                    {shift.status === 'closed' ? (
                        <section className='fc-section'>
                            <h3 className='ux-section'>Against the till</h3>
                            {!checked ? <Loading label='Checking the orders of this session' rows={2} /> : checked.failed ? <LoadFailed onRetry={() => check(shift._id)}>{checked.failed}</LoadFailed> : (
                                <>
                                    <p className='ux-note'>{`${checked.shifts.join(', ')} together, against every order of ${who(shift.employee)} that day.`}</p>
                                    <TableRoom>
                                        <table className='ux-table'>
                                            <thead><tr><th>Fuel</th><th className='is-num'>By the meters</th><th className='is-num'>Rung up</th><th className='is-num'>Difference</th></tr></thead>
                                            <tbody>{checked.products.map((p) => <tr key={p.productId}><td>{`${p.name} (${p.productId})`}</td><td className='is-num'>{litres(p.metered)}</td><td className='is-num'>{litres(p.rung)}</td><td className='is-num'>{p.unrung > 0 ? `${litres(p.unrung)} not rung up` : p.unrung < 0 ? `${litres(-p.unrung)} too many rung up` : 'None'}</td></tr>)}</tbody>
                                        </table>
                                    </TableRoom>
                                    {checked.products.some((p) => p.unrung < 0) ? <Notice tone='warn'>The till has more litres than the meters. Check the readings and the tests, or look for an order entered twice.</Notice> : null}
                                    {checked.expected ? (
                                        <dl className='fc-facts'>
                                            <div><dt>Value by the meters</dt><dd>{naira(checked.expected.value)}</dd></div>
                                            <div><dt>Card, transfer, vouchers and points</dt><dd>{naira(checked.expected.otherMeans)}</dd></div>
                                            <div><dt>On folios and fleet accounts</dt><dd>{naira(checked.expected.account)}</dd></div>
                                            <div><dt>Discounts</dt><dd>{naira(checked.expected.discounts)}</dd></div>
                                            <div><dt>Not paid yet</dt><dd>{naira(checked.expected.unpaid)}</dd></div>
                                            <div><dt>Expected cash for fuel</dt><dd><strong>{naira(checked.expected.cash)}</strong></dd></div>
                                        </dl>
                                    ) : <p className='ux-note'>Expected cash is shown once the session ends, or to people who may see open session sales.</p>}
                                    {shift.ringUp ? (
                                        <Notice tone={shift.ringUp.status === 'done' ? 'good' : 'warn'} title={`Rung up as ${shift.ringUp.orderNumber}`} action={may.meters && shift.ringUp.status !== 'done' ? <Button small disabled={!!busy} onClick={() => direct('shifts/ringUp', { shiftId: shift._id }).then(() => check(shift._id))}>Send it again</Button> : null}>
                                            <span>{`${litres(shift.ringUp.litres)} litres, ${naira(shift.ringUp.amount)} by ${who(shift.ringUp.by)}. `}{order(shift.ringUp.orderNumber)}{shift.ringUp.problem ? ` ${shift.ringUp.problem}` : ''}</span>
                                        </Notice>
                                    ) : null}
                                    {may.meters && checked.sessionOpen && checked.products.some((p) => p.unrung > 0) && (!shift.ringUp || shift.ringUp.status === 'done') ? (
                                        <Notice tone='warn' title='Some fuel is not on any order' action={<Button small variant='primary' disabled={!!busy || checked.openShifts.length > 0} onClick={() => direct('shifts/ringUp', { shiftId: shift._id }).then(() => check(shift._id))}>{busy === 'shifts/ringUp' ? 'Ringing up...' : 'Ring up the difference'}</Button>}>
                                            {checked.openShifts.length ? `Close ${checked.openShifts.join(', ')} first.` : 'It becomes one cash order on their session, so it is in what they count at the end.'}
                                        </Notice>
                                    ) : null}
                                    {!checked.sessionOpen && checked.products.some((p) => p.unrung > 0) ? <Notice tone='warn'>Their session has ended, so the missing litres can no longer be rung up on it. The stock stays in the books until it is counted in Inventory.</Notice> : null}
                                </>
                            )}
                        </section>
                    ) : null}
                    <section className='fc-section'>
                        <h3 className='ux-section'>History</h3>
                        <ul className='fc-history'>{shift.history.map((h, i) => <li key={i}>{`${timeOf(h.at)}, ${who(h.by)}: ${h.action}${h.note ? `. ${h.note}` : ''}`}</li>)}</ul>
                    </section>
                </SlideOver>
            ) : null}

            {form ? (
                <Dialog
                    title={FORMS[form.kind].title(form)}
                    onClose={() => setForm(null)}
                    onSubmit={submit}
                    footer={<><Button onClick={() => setForm(null)}>Cancel</Button><Button type='submit' variant='primary' disabled={!!busy}>{busy ? 'Saving...' : FORMS[form.kind].submit}</Button></>}
                >
                    {problem ? <div className='ux-message'><Notice tone='bad' title='That did not go through'><span role='alert'>{problem}</span></Notice></div> : null}
                    <div className='fc-form'><Fields form={form} set={(next) => setForm((f) => ({ ...f, ...next }))} data={data} fleet={fleet} who={who} /></div>
                </Dialog>
            ) : null}
        </main>
    )
}

export default withPlace(Forecourt)
