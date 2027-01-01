import { useContext, useEffect, useState } from 'react'
import { IoAdd, IoArrowBack, IoCallOutline, IoClose, IoDownloadOutline, IoRefresh } from 'react-icons/io5'
import ContextProvider from '../../Resources/ContextProvider'
import { Button, Card, Check, Dialog, Empty, Field, LoadFailed, Loading, Notice, Paged, SearchBox, SectionHead, SlideOver, Tabs, Tag } from '../Shared/ui/kit'
import { useAskedFor, useKept, withPlace } from '../Shared/ui/place'
import { dayOf, Facts, has, History, naira, nameAndId, Problem, qty, timeOf, useModulePage } from '../Shared/modulePage'
import { generatePDF } from '../../utils/exportUtils'
import StopForm from './StopForm'
import { ShortageAccounts, useShortageAccounts, useStaffDebt } from '../Shared/staffDebt'

/**
 * Delivery runs: a vehicle, a driver and the shipments they take. The driver
 * records each stop on a phone; someone else counts the cash and closes the
 * run, which posts the stock, the payments and any shortage. The server
 * decides who may do what (wageserver DeliveryRuns/deliveryRuns.js).
 */
const STATE = { planned: ['Planned', ''], out: ['On the road', 'warn'], back: ['Back, to be closed', 'warn'], closing: ['Being closed', 'warn'], closed: ['Closed', 'good'], cancelled: ['Cancelled', ''] }
const STOP = { waiting: ['To deliver', ''], delivered: ['Delivered', 'good'], part: ['Part delivered', 'warn'], failed: ['Not delivered', 'bad'] }
const LIVE = ['planned', 'out', 'back', 'closing']

const RunForm = ({ run, data, page, onClose, onDone }) => {
    const [form, setForm] = useState({ day: run?.day || data.today || dayOf(), driverId: run?.driverId || '', vehicle: run?.vehicle || '', notes: run?.notes || '' })
    const [stops, setStops] = useState((run?.stops || []).map((s) => ({ kind: s.kind, no: s.no, customerName: s.customerName, address: s.address, phone: s.phone, note: s.note })))
    const [words, setWords] = useState('')
    const [orders, setOrders] = useState([])
    const [problem, setProblem] = useState('')
    const [busy, setBusy] = useState(false)
    const set = (next) => setForm((f) => ({ ...f, ...next }))
    const on = (s) => stops.some((x) => x.kind === s.kind && x.no === s.no)
    const toggle = (s) => setStops(on(s) ? stops.filter((x) => !(x.kind === s.kind && x.no === s.no)) : [...stops, { kind: s.kind, no: s.no, customerName: s.customerName, address: '', phone: '', note: '' }])
    const edit = (i, next) => setStops(stops.map((s, n) => (n === i ? { ...s, ...next } : s)))
    const move = (i) => setStops(stops.map((s, n) => (n === i - 1 ? stops[i] : n === i ? stops[i - 1] : s)))
    useEffect(() => {
        if (words.trim().length < 3) { setOrders([]); return undefined }
        let left = false
        const timer = setTimeout(() => page.ask('orders/find', { query: words.trim() }).then((resp) => { if (!left) setOrders(resp.orders || []) }), 350)
        return () => { left = true; clearTimeout(timer) }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [words])
    const save = async () => {
        setBusy(true); setProblem('')
        const resp = await page.send('save', { ...form, ...(run ? { id: run._id } : {}), stops: stops.map(({ customerName: _c, ...s }) => s) }, { quiet: true })
        setBusy(false)
        if (!resp.ok) { setProblem(resp.mess); return }
        onDone(resp)
    }
    const found = [...(data.shipments || []).filter((s) => has(s, words, ['no', 'customerName', 'orderNo', 'day'])).slice(0, 60), ...orders]
    return (
        <SlideOver title={run ? `Change ${run.runNo}` : 'Plan a delivery run'} subtitle='One vehicle, one driver, and what they take.' wide onClose={onClose} footer={<><Button onClick={onClose}>Cancel</Button><Button variant='primary' disabled={busy || !stops.length} onClick={save}>{busy ? 'Saving...' : 'Save the run'}</Button></>}>
            <Problem>{problem}</Problem>
            <div className='mp-form'>
                <div className='ux-grid'>
                    <Field label='Day'><input type='date' min={data.today} value={form.day} onChange={(e) => set({ day: e.target.value })} /></Field>
                    <Field label='Driver' hint='Someone with a sign-in and Drive delivery runs records the stops on their phone.'><select value={form.driverId} onChange={(e) => set({ driverId: e.target.value })}><option value=''>Choose the driver</option>{data.employees.map((p) => <option key={p.id} value={p.id}>{nameAndId(p.name, p.id)}</option>)}</select></Field>
                    <Field label='Vehicle' hint='Its plate number, for example.'><input list='dr-vehicles' maxLength={60} value={form.vehicle} onChange={(e) => set({ vehicle: e.target.value })} /></Field>
                    <Field label='Notes for the driver'><input maxLength={500} value={form.notes} onChange={(e) => set({ notes: e.target.value })} /></Field>
                </div>
                <datalist id='dr-vehicles'>{(data.vehicles || []).map((v) => <option key={v} value={v} />)}</datalist>
                <fieldset className='mp-box'>
                    <legend>What goes on it</legend>
                    <SearchBox label='Search shipments, or type a POS order number' value={words} onChange={(e) => setWords(e.target.value)} />
                    <div className='mp-choose'>
                        {found.map((s) => <Check key={`${s.kind}:${s.no}`} label={`${s.kind === 'order' ? 'POS order ' : ''}${s.no}${s.customerName ? `, ${s.customerName}` : ''}`} note={`${s.day}, ${naira(s.total)}${s.orderNo ? `, order ${s.orderNo}` : ''}`} checked={on(s)} onChange={() => toggle(s)} />)}
                        {!found.length ? <p className='ux-note'>{words ? 'Nothing matches. A POS order shows once it is marked delivered from stock.' : 'Every recent shipment is already on a run. Ship a sales order in Sales first.'}</p> : null}
                    </div>
                </fieldset>
                {stops.length ? (
                    <fieldset className='mp-box'>
                        <legend>{`Stops, in order (${stops.length})`}</legend>
                        {stops.map((s, i) => (
                            <div key={`${s.kind}:${s.no}`} className='mp-stop'>
                                <div className='mp-stop-head'><div><strong>{`${i + 1}. ${s.no}`}</strong>{s.customerName ? `, ${s.customerName}` : ''}</div><div className='mp-buttons'>{i ? <Button small onClick={() => move(i)}>Move up</Button> : null}<Button small iconOnly variant='quiet' aria-label={`Take ${s.no} off`} onClick={() => toggle(s)}><IoClose /></Button></div></div>
                                <div className='ux-grid'>
                                    <Field label='Address' hint='Empty uses the customer’s own.'><input maxLength={300} value={s.address} onChange={(e) => edit(i, { address: e.target.value })} /></Field>
                                    <Field label='Phone'><input type='tel' maxLength={40} value={s.phone} onChange={(e) => edit(i, { phone: e.target.value })} /></Field>
                                    <Field label='Note'><input maxLength={300} value={s.note} onChange={(e) => edit(i, { note: e.target.value })} /></Field>
                                </div>
                            </div>
                        ))}
                    </fieldset>
                ) : null}
            </div>
        </SlideOver>
    )
}

const CloseForm = ({ run, page, onClose }) => {
    const back = run.stops.flatMap((s) => s.lines.filter((l) => l.back > 0).map((l) => ({ ...l, no: s.no })))
    const [form, setForm] = useState({ counted: '', goodsReceived: false, acceptShort: false, note: '', accountCode: '' })
    const { on: staffDebt } = useStaffDebt()
    const { accounts, defaultAccount } = useShortageAccounts(!staffDebt)
    const [problem, setProblem] = useState('')
    const [busy, setBusy] = useState(false)
    const again = run.status === 'closing'
    const short = !again && run.expectedCash > 0 && form.counted !== '' ? Math.round((run.expectedCash - Number(form.counted)) * 100) / 100 : 0
    const close = async () => {
        setBusy(true); setProblem('')
        const resp = await page.send('close', { id: run._id, ...form }, { quiet: true })
        setBusy(false)
        if (!resp.ok) { setProblem(resp.mess); return }
        onClose()
    }
    return (
        <Dialog wide title={`Close ${run.runNo}`} onClose={onClose} onSubmit={close} footer={<><Button onClick={onClose}>Cancel</Button><Button type='submit' variant='primary' disabled={busy || (!again && ((back.length > 0 && !form.goodsReceived) || (short > 0 && !form.acceptShort)))}>{busy ? 'Closing...' : 'Close the run'}</Button></>}>
            <Problem>{problem}</Problem>
            <div className='mp-form'>
                {again ? <p>It stopped part way. Closing it again finishes the rest, and nothing is posted twice.</p> : (
                    <>
                        {back.length ? (
                            <fieldset className='mp-box'>
                                <legend>Goods that came back</legend>
                                <ul className='mp-history'>{back.map((l, i) => <li key={i}>{`${qty(l.back)} of ${nameAndId(l.name, l.productId)} from ${l.no}${l.location ? `, to ${l.location}` : ''}`}</li>)}</ul>
                                <Check label='I have these goods' note='They go back into stock. Write off anything damaged in Inventory after.' checked={form.goodsReceived} onChange={(e) => setForm({ ...form, goodsReceived: e.target.checked })} />
                            </fieldset>
                        ) : null}
                        {run.expectedCash > 0 ? (
                            <>
                                <Field label='Cash counted' hint={`The driver recorded ${naira(run.expectedCash)} in cash.`}><input required type='number' inputMode='decimal' min='0' step='any' value={form.counted} onChange={(e) => setForm({ ...form, counted: e.target.value, acceptShort: false })} /></Field>
                                {short > 0 && !staffDebt ? <ShortageAccounts single total={short} label='Put the missing cash to' lines={[{ accountCode: form.accountCode || defaultAccount || '', amount: short }]} onChange={(lines) => setForm({ ...form, accountCode: lines[0]?.accountCode || '' })} accounts={accounts} disabled={busy} /> : null}
                                {short > 0 ? <Check label={staffDebt ? `${naira(short)} is missing and becomes a debt of ${run.driverName}` : `${naira(short)} is missing and goes to that account`} checked={form.acceptShort} onChange={(e) => setForm({ ...form, acceptShort: e.target.checked })} /> : null}
                            </>
                        ) : <p>No cash was recorded on this run.</p>}
                        <Field label='Note' hint='Optional.'><input maxLength={300} value={form.note} onChange={(e) => setForm({ ...form, note: e.target.value })} /></Field>
                    </>
                )}
            </div>
        </Dialog>
    )
}

const Proof = ({ run, stop, page, onClose }) => {
    const { fileSrc } = useContext(ContextProvider)
    const [proof, setProof] = useState(null)
    const [failed, setFailed] = useState('')
    const load = async () => { setFailed(''); const resp = await page.ask('proof', { id: run._id, stopId: stop.id }); if (resp.ok) setProof(resp.proof); else setFailed(resp.mess) }
    useEffect(() => { load() }, []) // eslint-disable-line react-hooks/exhaustive-deps
    return (
        <Dialog wide title={`Proof for ${stop.no}`} onClose={onClose} footer={<Button onClick={onClose}>Close</Button>}>
            {failed ? <LoadFailed onRetry={load}>{failed}</LoadFailed> : !proof ? <Loading label='Loading the proof' rows={3} /> : (
                <div className='mp-form'>
                    <Facts rows={[['Taken by', proof.recipient], ['When', timeOf(proof.at)], ['Recorded by', page.who(proof.by)]]} />
                    {proof.signature ? <div><p className='ux-note'>Signature</p><img className='mp-proof' src={proof.signature} alt={`Signature of ${proof.recipient}`} /></div> : null}
                    {proof.photoId ? <div><p className='ux-note'>Photo</p><a href={fileSrc?.(proof.photoId)} target='_blank' rel='noopener noreferrer'><img className='mp-proof' src={fileSrc?.(proof.photoId)} alt='The goods as delivered' /></a></div> : null}
                </div>
            )}
        </Dialog>
    )
}

const DeliveryRuns = () => {
    const { on: staffDebt } = useStaffDebt()
    const page = useModulePage('deliveryRuns', 'Delivery runs')
    const { data, failed, busy, load, send, say, who, link, companyInfo } = page
    const { asked, from, back } = useAskedFor('run')
    const [tab, setTab] = useKept('tab', 'open')
    const [words, setWords] = useKept('words', '')
    const [openId, setOpenId] = useKept('open', '')
    const [editing, setEditing] = useState(null)
    const [stopId, setStopId] = useState('')
    const [proofId, setProofId] = useState('')
    const [closing, setClosing] = useState(false)
    const [cancelling, setCancelling] = useState(null)
    const [problem, setProblem] = useState('')
    const may = data?.may || {}
    const run = data?.runs?.find((r) => r._id === openId)
    /* eslint-disable react-hooks/exhaustive-deps */
    useEffect(() => { if (asked && data) { const found = data.runs.find((r) => [r.runNo, r._id].includes(asked)); if (found) { setTab(LIVE.includes(found.status) ? 'open' : 'past'); setOpenId(found._id) } } }, [asked, !!data])
    /* eslint-enable react-hooks/exhaustive-deps */

    const rows = (data?.runs || []).filter((r) => LIVE.includes(r.status) === (tab === 'open') && has({ ...r, s: r.stops.map((s) => `${s.no} ${s.customerName}`).join(' ') }, words, ['runNo', 'driverName', 'vehicle', 's']))
    const drives = run && ((may.drive && run.mine) || may.plan)
    const left = run ? run.stops.filter((s) => s.status === 'waiting').length : 0
    const docOf = (s) => (s.kind === 'order' ? link('pos', { openGlSource: `Orders:${s.no}` }, s.no) : link('business-partners', { doc: s.no }, s.no))
    const sheet = async () => {
        const done = await generatePDF(run.stops.map((s, i) => ({ n: String(i + 1), no: s.no, who: s.customerName || '-', where: [s.address, s.phone, s.note].filter(Boolean).join(', ') || '-', goods: s.lines.map((l) => `${qty(l.quantity)} ${l.name}${l.back ? `, ${qty(l.back)} back` : ''}`).join('\n'), owed: naira(s.owed), state: STOP[s.status][0], got: s.collected ? `${naira(s.collected.amount)}, ${s.collected.method}` : '-', by: s.recipient || '' })), [
            { name: 'Stop', reference: 'n' }, { name: 'Document', reference: 'no' }, { name: 'Customer', reference: 'who' }, { name: 'Where', reference: 'where' }, { name: 'Goods', reference: 'goods' }, { name: 'Owed', reference: 'owed' }, { name: 'State', reference: 'state' }, { name: 'Collected', reference: 'got' }, { name: 'Taken by', reference: 'by' },
        ], companyInfo, run.day, `Delivery run ${run.runNo}`, { Driver: nameAndId(run.driverName, run.driverId), Vehicle: run.vehicle })
        if (done !== false) say('Run sheet downloaded.')
    }

    return (
        <main className='ux mp'>
            <SectionHead
                title='Delivery runs'
                description={may.all ? 'Which vehicle and driver take what, proof of each delivery, and the cash counted when they return.' : 'Your runs. Open one to start it and record each stop.'}
                actions={<>
                    {from ? <Button onClick={back}><IoArrowBack /> Back to {from}</Button> : null}
                    <Button onClick={load} disabled={!data}><IoRefresh /> Refresh</Button>
                    {may.plan ? <Button variant='primary' onClick={() => setEditing({})}><IoAdd /> Plan a run</Button> : null}
                </>}
            />
            {failed ? <LoadFailed onRetry={load}>{failed}</LoadFailed> : null}
            {!data && !failed ? <Card><Loading label='Loading delivery runs' rows={5} /></Card> : null}
            {data ? (
                <>
                    <Tabs label='What to show' value={tab} onChange={setTab} items={[{ key: 'open', label: `Open (${data.runs.filter((r) => LIVE.includes(r.status)).length})` }, { key: 'past', label: 'Closed and cancelled' }]} />
                    <div className='ux-toolbar'><SearchBox label='Search by run, driver, vehicle or stop' value={words} onChange={(e) => setWords(e.target.value)} /></div>
                    <Card flush title={tab === 'open' ? 'Open runs' : 'Closed and cancelled runs'}>
                        {rows.length ? (
                            <Paged rows={rows} label='runs' keepAs='runs' resetKey={`${tab}${words}`}>{(shown) => (
                                <table className='ux-table'>
                                    <thead><tr><th>Run</th><th>Day</th><th>Driver</th><th>Vehicle</th><th>Stops</th><th>Left</th><th>Returned</th><th>Closed</th><th className='is-num'>Cash</th><th className='is-num'>Short</th><th>State</th></tr></thead>
                                    <tbody>{shown.map((r) => (
                                        <tr key={r._id} className={[r.runNo, r._id].includes(asked) ? 'mp-asked' : ''}>
                                            <td><button type='button' className='ux-row-button mp-inline' onClick={() => setOpenId(r._id)}>{r.runNo}</button></td>
                                            <td>{r.day}</td><td>{nameAndId(r.driverName, r.driverId)}</td><td>{r.vehicle}</td>
                                            <td>{`${r.stops.filter((s) => s.status !== 'waiting').length} of ${r.stops.length} recorded`}</td>
                                            <td>{timeOf(r.startedAt)}</td><td>{timeOf(r.endedAt)}</td><td>{timeOf(r.closedAt)}</td>
                                            <td className='is-num'>{naira(r.expectedCash)}</td><td className='is-num'>{r.shortage ? naira(r.shortage) : '-'}</td>
                                            <td><Tag tone={STATE[r.status]?.[1]}>{STATE[r.status]?.[0]}</Tag></td>
                                        </tr>
                                    ))}</tbody>
                                </table>
                            )}</Paged>
                        ) : <Empty title={words ? 'Nothing matches' : tab === 'open' ? 'No open runs' : 'Nothing here yet'}>{words ? 'Try another word.' : may.plan ? 'Plan a run to send shipments out with a driver.' : 'A run shows here once someone plans it for you.'}</Empty>}
                    </Card>
                </>
            ) : null}

            {editing ? <RunForm run={editing._id ? editing : null} data={data} page={page} onClose={() => setEditing(null)} onDone={(resp) => { setEditing(null); setTab('open'); setOpenId(resp.id) }} /> : null}

            {run && !editing ? (
                <SlideOver
                    title={run.runNo} subtitle={`${nameAndId(run.driverName, run.driverId)}, ${run.vehicle}, ${run.day}`} wide className='mp-tall' onClose={() => setOpenId('')}
                    footer={<>
                        <Button className='ux-push' onClick={sheet}><IoDownloadOutline /> Run sheet</Button>
                        {may.plan && run.status === 'planned' ? <><Button variant='danger' onClick={() => { setProblem(''); setCancelling({ reason: '' }) }}>Cancel the run</Button><Button onClick={() => setEditing(run)}>Change</Button></> : null}
                        {drives && run.status === 'planned' ? <Button variant='primary' disabled={!!busy} onClick={() => send('start', { id: run._id })}>{busy === 'start' ? 'Starting...' : 'Start the run'}</Button> : null}
                        {drives && run.status === 'out' ? <Button variant='primary' disabled={!!busy || left > 0} title={left ? `${left} still to record` : undefined} onClick={() => send('end', { id: run._id })}>{busy === 'end' ? 'Saving...' : left ? `${left} still to record` : 'I am back'}</Button> : null}
                        {may.close && ['back', 'closing'].includes(run.status) && (!run.mine || may.plan) ? <Button variant='primary' disabled={!!busy} onClick={() => setClosing(true)}>Count and close</Button> : null}
                    </>}
                >
                    {run.closeError ? <div className='mp-problem'><Notice tone='bad' title='Closing stopped part way'>{run.closeError}</Notice></div> : null}
                    {run.leftOver?.length ? <div className='mp-problem'><Notice tone='warn' title='Left to do at the till'><ul className='mp-history'>{run.leftOver.map((w) => <li key={w}>{w}</li>)}</ul></Notice></div> : null}
                    <Facts rows={[
                        ['State', STATE[run.status]?.[0]], ['Planned', `${timeOf(run.createdAt)}, ${who(run.createdBy)}`], ['Left', run.startedAt ? timeOf(run.startedAt) : ''], ['Returned', run.endedAt ? timeOf(run.endedAt) : ''], ['Closed', run.closedAt ? `${timeOf(run.closedAt)}, ${who(run.closedBy)}` : ''],
                        ['Cash recorded', naira(run.expectedCash)], run.status === 'closed' ? ['Cash counted', naira(run.counted)] : ['', ''], run.shortage ? [run.shortageAccount ? `Short, put to ${run.shortageAccount.name}` : staffDebt ? 'Short, owed by the driver' : 'Short', naira(run.shortage)] : ['', ''], ['Notes', run.notes], ['Note at closing', run.closeNote],
                    ]} />
                    <section className='mp-section'>
                        <h3 className='ux-section'>Stops</h3>
                        {run.stops.map((s, i) => (
                            <div key={s.id} className='mp-stop'>
                                <div className='mp-stop-head'><div><strong>{`${i + 1}. `}{docOf(s)}</strong>{s.customerName ? `, ${s.customerName}` : ''}</div><Tag tone={STOP[s.status]?.[1]}>{STOP[s.status]?.[0]}</Tag></div>
                                {s.address ? <div><a className='mp-inline' href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(s.address)}`} target='_blank' rel='noopener noreferrer'>{s.address}</a></div> : null}
                                {s.note ? <p className='ux-note'>{s.note}</p> : null}
                                <ul>{s.lines.map((l) => <li key={l.at}>{`${qty(l.quantity)} of ${l.name}${l.back ? `, ${qty(l.back)} coming back` : ''}`}</li>)}</ul>
                                <p className='ux-note'>{[`${naira(s.owed)} owed`, s.collected ? `${naira(s.collected.amount)} collected by ${s.collected.method}${s.collected.reference ? `, ${s.collected.reference}` : ''}` : '', s.recipient ? `taken by ${s.recipient}` : '', s.reason, s.at ? timeOf(s.at) : ''].filter(Boolean).join('. ')}</p>
                                <div className='mp-buttons'>
                                    {s.phone ? <a className='ux-btn is-small' href={`tel:${s.phone.replace(/[^\d+]/g, '')}`}><IoCallOutline /> Call</a> : null}
                                    {drives && run.status === 'out' && s.status === 'waiting' ? <Button variant='primary' onClick={() => setStopId(s.id)}>Record this stop</Button> : null}
                                    {s.proofId ? <Button small onClick={() => setProofId(s.id)}>See the proof</Button> : null}
                                </div>
                            </div>
                        ))}
                    </section>
                    {run.did?.length ? <section className='mp-section'><h3 className='ux-section'>What closing it posted</h3><ul className='mp-history'>{run.did.map((w) => <li key={w}>{w}</li>)}</ul></section> : null}
                    <History steps={run.history} who={who} />
                </SlideOver>
            ) : null}

            {run && stopId ? <StopForm run={run} stop={run.stops.find((s) => s.id === stopId)} data={data} page={page} onClose={() => setStopId('')} /> : null}
            {run && proofId ? <Proof run={run} stop={run.stops.find((s) => s.id === proofId)} page={page} onClose={() => setProofId('')} /> : null}
            {run && closing ? <CloseForm run={run} page={page} onClose={() => setClosing(false)} /> : null}
            {run && cancelling ? (
                <Dialog title={`Cancel ${run.runNo}?`} onClose={() => setCancelling(null)} onSubmit={async () => { const resp = await send('cancel', { id: run._id, reason: cancelling.reason }, { quiet: true }); if (resp.ok) setCancelling(null); else setProblem(resp.mess) }} footer={<><Button onClick={() => setCancelling(null)}>Keep it</Button><Button type='submit' variant='danger' disabled={!!busy || !cancelling.reason.trim()}>Cancel the run</Button></>}>
                    <Problem>{problem}</Problem>
                    <p>Its stops can go on another run.</p>
                    <Field label='Why'><textarea rows={3} maxLength={300} value={cancelling.reason} onChange={(e) => setCancelling({ reason: e.target.value })} /></Field>
                </Dialog>
            ) : null}
        </main>
    )
}

export default withPlace(DeliveryRuns)
