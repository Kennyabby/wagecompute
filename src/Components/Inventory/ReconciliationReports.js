import { useContext, useEffect, useRef, useState } from 'react'
import ContextProvider from '../../Resources/ContextProvider'
import { exportReconciliationExcel, exportReconciliationPDF } from '../../utils/reconciliationExport'
import { uploadFile, UPLOAD_ACCEPT } from '../../Resources/ClientServerAPIConn/API/fileCrudApi'
import { twoDp } from '../../Resources/twoDp'
import { Button, Card, Dialog, Empty, Field, LoadFailed, Loading, Notice, Stat, Tag } from '../Shared/ui/kit'
import { countOf, money, nameOf, round2, showDate, today } from './inventoryFields'
import { ShortageAccounts, nameOfAccount, useShortageAccounts, useStaffDebt } from '../Shared/staffDebt'
import StockTrail from './StockTrail'
import './InventoryPage.css'

// Column sums across a place's lines. The same fields and signs as each row,
// so the card summary and the TOTAL rows above and below the table agree.
const sumLines = (lines = []) => lines.reduce((acc, line) => {
    acc.openingQty += Number(line.openingQty) || 0
    acc.purchasedQty += Number(line.purchasedQty) || 0
    acc.soldQty += Math.abs(Number(line.soldQty) || 0)
    acc.transferInQty += Number(line.transferInQty) || 0
    acc.transferOutQty += Math.abs(Number(line.transferOutQty) || 0)
    acc.damagedQty += Math.abs(Number(line.damagedQty) || 0)
    acc.adjustmentQty += Number(line.adjustmentQty ?? round2((line.positiveAdjustmentQty || 0) + (line.negativeAdjustmentQty || 0)))
    acc.productionQty += Number(line.productionQty) || 0
    acc.systemClosingQty += Number(line.systemClosingQty) || 0
    acc.countedQuantity += Number(line.countedQuantity) || 0
    acc.qtyDifference += Number(line.qtyDifference) || 0
    acc.salesDifference += Number(line.salesDifference) || 0
    return acc
}, {
    openingQty: 0, purchasedQty: 0, soldQty: 0, transferInQty: 0, transferOutQty: 0,
    damagedQty: 0, adjustmentQty: 0, productionQty: 0, systemClosingQty: 0,
    countedQuantity: 0, qtyDifference: 0, salesDifference: 0,
})

const COLUMNS = [
    ['openingQty', 'Opening'], ['purchasedQty', 'Purchased'], ['soldQty', 'Sold'], ['transferInQty', 'Transfer in'],
    ['transferOutQty', 'Transfer out'], ['damagedQty', 'Damaged'], ['adjustmentQty', 'Adjustment'], ['productionQty', 'Production'],
    ['systemClosingQty', 'System closing'], ['countedQuantity', 'Counted'], ['qtyDifference', 'Difference'],
]
const cellOf = (line, key) => {
    if (key === 'countedQuantity') return line.countedQuantity == null ? '-' : round2(line.countedQuantity)
    if (key === 'adjustmentQty') return round2(line.adjustmentQty ?? ((line.positiveAdjustmentQty || 0) + (line.negativeAdjustmentQty || 0)))
    if (['soldQty', 'transferOutQty', 'damagedQty'].includes(key)) return round2(Math.abs(line[key] || 0))
    return round2(line[key] ?? 0)
}

/**
 * Saved stock counts for one day, place by place, and what admins do with
 * them: recompute, charge a shortage to the sessions of the day, post the
 * difference as a stock adjustment, and record money recovered from a
 * shortage. Moved here from Delivery. Every posting route checks admin on
 * the server (wageserver Inventory/inventoryReconciliation.js).
 */
const ReconciliationReports = ({ linkTo = null, onLinkUsed }) => {
    const { fetchServer, server, company, centralCompany, companyRecord, getEmployeeName, getSessionStart, getSessionEnd, allSessions, allDeliverySessions } = useContext(ContextProvider)
    const isAdmin = companyRecord?.status === 'admin'
    // Where staff are not charged, a shortage is posted to the adjustment
    // account or to one of the shortage accounts in Accounting Links.
    const { on: staffDebt } = useStaffDebt()
    const { accounts } = useShortageAccounts(!staffDebt && isAdmin)
    const [postTo, setPostTo] = useState('')
    const person = (id) => nameOf(getEmployeeName ? getEmployeeName(id) : '', id) || 'Unknown'
    const [date, setDate] = useState(linkTo?.postingDate || today())
    const [record, setRecord] = useState(null)
    const [state, setState] = useState({ loading: true, failed: '' })
    const [tries, setTries] = useState(0)
    const [open, setOpen] = useState(null)
    const [message, setMessage] = useState(null)
    const [busy, setBusy] = useState(false)
    const [outstanding, setOutstanding] = useState({})
    const [confirmAdjust, setConfirmAdjust] = useState(null)
    const [shortage, setShortage] = useState(null)
    const [recovery, setRecovery] = useState(null)
    const [recoveryFile, setRecoveryFile] = useState(null)
    const [target, setTarget] = useState(null)
    // What a ledger link points at once it is worked out: the place and person.
    const [wanted, setWanted] = useState(null)
    const [linkUsed, setLinkUsed] = useState(false)
    const placeRefs = useRef({})
    const rowRefs = useRef({})

    useEffect(() => {
        let cancelled = false
        setState({ loading: true, failed: '' })
        fetchServer('POST', { postingDate: date }, 'inventoryReconciliation/getForDate', server).then((resp) => {
            if (cancelled) return
            if (resp?.err) { setRecord(null); setState({ loading: false, failed: resp?.mess || 'The reconciliation for this day could not be loaded.' }); return }
            setRecord(resp?.exists ? resp.record : null)
            setState({ loading: false, failed: '' })
        }).catch(() => { if (!cancelled) setState({ loading: false, failed: 'The reconciliation could not be loaded. Check the connection.' }) })
        return () => { cancelled = true }
        // fetchServer is remade on every render; the day and Try again are the triggers.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [date, tries])

    const loadOutstanding = async () => {
        const resp = await fetchServer('POST', {}, 'inventoryReconciliation/getOutstandingShortage', server)
        if (!resp?.err) setOutstanding(resp?.outstandingByEmployee || {})
    }
    useEffect(() => { if (staffDebt) loadOutstanding() }, [date, staffDebt]) // eslint-disable-line react-hooks/exhaustive-deps

    // From a ledger entry. A recovery is posted on the day the money came
    // back, so the server is asked which count, place and person it settled.
    // Older links that only carry the person and a date still work.
    useEffect(() => {
        if (!linkTo || linkUsed) return
        setLinkUsed(true)
        onLinkUsed?.()
        if (!linkTo.sourceId) { if (linkTo.employeeId) setWanted({ employeeId: linkTo.employeeId, location: '' }); return }
        fetchServer('POST', { sourceId: linkTo.sourceId }, 'inventoryReconciliation/findShortage', server).then((resp) => {
            if (resp?.ok && resp.postingDate) {
                setDate(resp.postingDate)
                setWanted({ employeeId: resp.employeeId || linkTo.employeeId || '', location: resp.location || '', day: resp.postingDate })
            } else if (linkTo.employeeId) {
                setWanted({ employeeId: linkTo.employeeId, location: '' })
            } else {
                setMessage({ tone: 'warn', title: 'That charge was not found', text: resp?.mess || 'The count behind this ledger entry could not be found.' })
            }
        }).catch(() => setMessage({ tone: 'warn', title: 'That charge was not found', text: 'Check the connection and open the link again.' }))
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [linkTo, linkUsed])
    // Open the place and bring the person's charge into view once the day is drawn.
    useEffect(() => {
        if (!wanted || state.loading || !record) return
        // The day just changed: the record shown is still the previous day's.
        if (wanted.day && record.postingDate !== wanted.day) return
        const hasCharge = (loc) => (loc.shortagePostings || []).some((p) => String(p.employee_id) === String(wanted.employeeId))
        const match = (record.locations || []).find((loc) => (!wanted.location || loc.location === wanted.location) && (!wanted.employeeId || hasCharge(loc)))
            || (record.locations || []).find((loc) => loc.location === wanted.location)
        if (match) { setOpen(match.location); setTarget(hasCharge(match) ? `${match.location}::${wanted.employeeId}` : match.location) } else {
            setMessage({ tone: 'warn', title: 'That charge was not found', text: `No shortage charge for ${person(wanted.employeeId)} is saved on ${showDate(date)}. The count may have been recomputed since.` })
        }
        setWanted(null)
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [wanted, record, state.loading])
    // No dependency list: the row exists only a render or two after its place
    // opens, so this tries after each render and stops once it has scrolled.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    useEffect(() => {
        if (!target) return
        const el = rowRefs.current[target] || placeRefs.current[target.split('::')[0]]
        if (!el) return
        el.scrollIntoView({ behavior: 'smooth', block: 'center' })
        el.classList.add('gl-deep-link-highlight')
        setTimeout(() => el.classList.remove('gl-deep-link-highlight'), 2500)
        setTarget(null)
    })

    const say = (tone, title, text) => setMessage({ tone, title, text })
    const run = async (work) => {
        if (busy) return
        setBusy(true)
        setMessage(null)
        try { await work() } catch { say('bad', 'That did not go through', 'The connection dropped. Check it and try again.') } finally { setBusy(false) }
    }

    const recompute = (location) => run(async () => {
        const resp = await fetchServer('POST', { postingDate: date, location }, 'inventoryReconciliation/recompute', server)
        if (resp?.err) { say('bad', `${location} was not recomputed`, resp?.mess || 'Try again in a moment.'); return }
        setRecord(resp.record)
        say('good', `${location} recomputed`, `The count was compared with the records at the end of ${showDate(date)} again.`)
    })

    const postAdjustment = (location) => run(async () => {
        const resp = await fetchServer('POST', { postingDate: date, location, ...(postTo ? { accountCode: Number(postTo) } : {}) }, 'inventoryReconciliation/postAdjustment', server)
        setConfirmAdjust(null)
        if (resp?.err) { say('bad', 'The adjustment was not posted', resp?.mess || 'Try again in a moment.'); return }
        setRecord(resp.record)
        say('good', `Adjustment posted for ${location}`, `${countOf(resp.transactionsCount || 0, 'line', 'lines')} posted${postTo ? `, the shortage to ${nameOfAccount(accounts, postTo)}` : ''}. ${location} is now locked for ${showDate(date)}.`)
        setPostTo('')
    })

    // The sessions that sold at this place on the day. Asked from the server,
    // since this page may open before POS or Delivery has loaded any.
    const sessionsAt = async (location) => {
        const midday = new Date(`${date}T12:00:00`).getTime()
        const from = getSessionStart(midday)
        const to = getSessionEnd(from)
        const resp = await fetchServer('POST', { database: company, collection: 'POSSessions', prop: { wrh: location, start: { $gte: from, $lt: to } }, project: { orders: 0 } }, 'getDocsDetails', server)
        const list = !resp?.err && Array.isArray(resp?.record)
            ? resp.record
            : [...(allSessions || []), ...(allDeliverySessions || [])].filter((s) => s.wrh === location && s.start >= from && s.start < to)
        const seen = new Set()
        return list.filter((s) => (seen.has(s.start) ? false : seen.add(s.start)))
    }
    const startShortage = (location, available) => run(async () => {
        const sessions = await sessionsAt(location)
        setShortage({ location, available, allocations: sessions.map((s) => ({ start: s.start, employee_id: s.employee_id || s.handlerId || '', type: s.type, amount: 0 })) })
    })
    const postShortage = () => {
        const targetSessions = shortage.allocations.filter((a) => Number(a.amount) > 0).map(({ start, employee_id, amount }) => ({ start, employee_id, amount }))
        if (!targetSessions.length) { say('warn', 'No amount entered', 'Enter how much to charge at least one session.'); return }
        run(async () => {
            const resp = await fetchServer('POST', { postingDate: date, location: shortage.location, targetSessions }, 'inventoryReconciliation/postShortage', server)
            if (resp?.err) { say('bad', 'The shortage was not posted', resp?.mess || 'Try again in a moment.'); return }
            setRecord(resp.record)
            setShortage(null)
            say('good', `Shortage at ${shortage.location} charged`, `${countOf(targetSessions.length, 'session was', 'sessions were')} charged. ${shortage.location} is now locked for ${showDate(date)}.`)
        })
    }

    const postRecovery = () => run(async () => {
        let image = {}
        if (recoveryFile) {
            const res = await uploadFile(recoveryFile, `${company}/Inventory Shortage Recoveries`, `shortage-recovery-${recovery.employeeId}-${Date.now()}`, company, 'POSSessions', server)
            if (res?.err || (!res?.imgId && !res?.downloadLink)) { say('bad', 'The receipt was not uploaded', res?.mess || 'Choose the file again, or use a photo or PDF.'); return }
            image = { imgId: res.imgId || '', viewLink: res.viewLink || '', downloadLink: res.downloadLink || '' }
        }
        const resp = await fetchServer('POST', {
            employee_id: recovery.employeeId,
            amountRecovered: recovery.amount,
            recoveryPoint: recovery.recoveryPoint,
            recoveryReceipt: recovery.recoveryReceipt,
            recoveryTransferId: recovery.recoveryTransferId,
            ...image,
        }, 'inventoryReconciliation/postShortageRecovery', server)
        if (resp?.err || !resp?.ok) { say('bad', 'The recovery was not recorded', resp?.mess || 'Try again in a moment.'); return }
        say('good', `Recovered ${money(resp.appliedAmount || 0)} from ${person(recovery.employeeId)}`, Number(resp.unappliedAmount || 0) > 0 ? `${money(resp.unappliedAmount)} was more than they owed and was not applied.` : 'Their outstanding shortage has gone down by that amount.')
        setRecovery(null)
        setRecoveryFile(null)
        loadOutstanding()
    })

    const exportAs = (format, loc) => (format === 'excel' ? exportReconciliationExcel : exportReconciliationPDF)({
        companyInfo: { name: company, logoUrl: centralCompany?.logoUrl || null }, postingDate: date, location: loc.location, lines: loc.lines || [],
    })

    const grand = record?.grandTotals || { positiveDifferenceQty: 0, negativeDifferenceQty: 0, positiveDifferenceValue: 0, negativeDifferenceValue: 0 }
    const totalRow = (t, key) => (
        <tr key={key} className='inv-rec-total'>
            <td><strong>Total</strong></td>
            {COLUMNS.map(([k]) => <td key={k} className='is-number'><strong>{round2(t[k])}</strong></td>)}
            <td className='is-number'><strong>{round2(t.salesDifference).toLocaleString()}</strong></td>
        </tr>
    )

    return (
        <div className='inv-rec'>
            <Card>
                <div className='inv-fields'>
                    <Field label='Day counted' hint='Counts are saved under Count and save, one record per day.'>
                        <input type='date' value={date} max={today()} onChange={(e) => e.target.value && setDate(e.target.value)} />
                    </Field>
                </div>
            </Card>
            {message ? <div className='ux-message'><Notice tone={message.tone} title={message.title} action={<Button small onClick={() => setMessage(null)}>Done</Button>}>{message.text}</Notice></div> : null}

            {state.loading ? <Loading label={`Loading ${showDate(date)}`} rows={4} /> : null}
            {!state.loading && state.failed ? <LoadFailed onRetry={() => setTries((n) => n + 1)}>{state.failed}</LoadFailed> : null}
            {!state.loading && !state.failed && !record ? <Empty title={`Nothing was counted on ${showDate(date)}`}>Pick another day, or count the stock under Count and save.</Empty> : null}

            {!state.loading && record ? (
                <>
                    <div className='ux-stats'>
                        <Stat label='Over, every place' value={round2(grand.positiveDifferenceQty)} note={`${money(grand.positiveDifferenceValue)} at sales price`} />
                        <Stat label='Short, every place' value={round2(Math.abs(grand.negativeDifferenceQty))} tone={grand.negativeDifferenceQty ? 'warn' : ''} note={`${money(Math.abs(grand.negativeDifferenceValue))} at sales price`} />
                        <Stat label='Places counted' value={(record.locations || []).length} note={`${(record.locations || []).filter((l) => l.locked).length} locked`} />
                    </div>
                    <div className='inv-rec-places'>
                    {(record.locations || []).map((loc) => {
                        const totals = loc.totals || {}
                        const short = round2(Math.abs(totals.negativeDifferenceValue || 0))
                        const isOpen = open === loc.location
                        const t = sumLines(loc.lines || [])
                        return (
                            <div key={loc.location} ref={(el) => { if (el) placeRefs.current[loc.location] = el }}>
                                <Card
                                    title={loc.location}
                                    description={`Over ${round2(totals.positiveDifferenceQty || 0)} (${money(totals.positiveDifferenceValue || 0)}). Short ${round2(Math.abs(totals.negativeDifferenceQty || 0))} (${money(short)}). Counted sales value ${money(totals.countedSalesValue || 0)}.`}
                                    actions={(
                                        <>
                                            {loc.locked ? <Tag tone='warn'>Locked, {loc.lockedReason === 'shortage' ? (staffDebt ? 'shortage charged' : 'shortage posted') : loc.lockedReason === 'adjustment' ? 'adjustment posted' : loc.lockedReason}</Tag> : <Tag>Open</Tag>}
                                            <Button small aria-expanded={isOpen} onClick={() => setOpen(isOpen ? null : loc.location)}>{isOpen ? 'Hide the products' : 'Show the products and actions'}</Button>
                                        </>
                                    )}
                                >
                                    <div className='inv-rec-summary'>
                                        <span>Purchased <strong>{round2(t.purchasedQty)}</strong></span>
                                        <span>Transfers <strong>{round2(t.transferInQty + t.transferOutQty)}</strong> (in {round2(t.transferInQty)}, out {round2(t.transferOutQty)})</span>
                                        <span>Sold <strong>{round2(t.soldQty)}</strong></span>
                                        <span>Damaged <strong>{round2(t.damagedQty)}</strong></span>
                                        <span>Adjusted <strong>{round2(t.adjustmentQty)}</strong></span>
                                    </div>
                                    {isOpen ? (
                                        <>
                                            <div className='ux-toolbar inv-rec-actions'>
                                                {isAdmin && !loc.locked ? <Button disabled={busy} onClick={() => recompute(loc.location)}>Recompute against the records</Button> : null}
                                                {staffDebt && isAdmin && !loc.locked && short > 0 ? <Button disabled={busy} onClick={() => startShortage(loc.location, short)}>Charge the shortage to sessions</Button> : null}
                                                {isAdmin && !loc.locked ? <Button variant='primary' disabled={busy} onClick={() => { setPostTo(''); setConfirmAdjust(loc.location) }}>Post as a stock adjustment</Button> : null}
                                                <Button onClick={() => exportAs('excel', loc)}>Export to Excel</Button>
                                                <Button onClick={() => exportAs('pdf', loc)}>Export to PDF</Button>
                                            </div>
                                            {!isAdmin && !loc.locked ? <p className='ux-note'>{staffDebt ? 'Recomputing, charging a shortage and posting an adjustment are for admins.' : 'Recomputing and posting an adjustment are for admins.'}</p> : null}
                                            {staffDebt && loc.lockedReason === 'shortage' && (loc.shortagePostings || []).length ? (
                                                <div className='inv-rec-charges'>
                                                    <span className='ux-label'>Shortage charged to</span>
                                                    {loc.shortagePostings.map((posting, i) => {
                                                        const owed = Number(outstanding?.[posting.employee_id]) || 0
                                                        return (
                                                            <div key={i} className='inv-rec-charge' ref={(el) => { if (el) rowRefs.current[`${loc.location}::${posting.employee_id}`] = el }}>
                                                                <strong>{person(posting.employee_id)}</strong>
                                                                <span>Charged {money(posting.amountCharged || 0)} on {showDate(posting.postedAt)}</span>
                                                                <span className={owed > 0 ? 'inv-rec-owed' : 'ux-note'}>{owed > 0 ? `${money(owed)} still owed` : 'Nothing owed'}</span>
                                                                {isAdmin && owed > 0 ? <Button small disabled={busy} onClick={() => setRecovery({ employeeId: posting.employee_id, amount: '', recoveryPoint: '', recoveryReceipt: '', recoveryTransferId: '' })}>Record money recovered</Button> : null}
                                                            </div>
                                                        )
                                                    })}
                                                </div>
                                            ) : null}
                                            <div className='ux-table-room'>
                                                <table className='ux-table inv-rec-table'>
                                                    <thead><tr><th>Product</th>{COLUMNS.map(([k, label]) => <th key={k} className='is-number'>{label}</th>)}<th className='is-number'>Sales value difference</th></tr></thead>
                                                    <tbody>
                                                        {totalRow(t, 'top')}
                                                        {(loc.lines || []).map((line) => (
                                                            <tr key={line.productId} className={line.qtyDifference > 0 ? 'is-over' : line.qtyDifference < 0 ? 'is-short' : undefined}>
                                                                <td>{nameOf(line.name, line.productId)}</td>
                                                                {COLUMNS.map(([k]) => <td key={k} className='is-number'>{cellOf(line, k)}</td>)}
                                                                <td className='is-number'>{round2(line.salesDifference).toLocaleString()}</td>
                                                            </tr>
                                                        ))}
                                                        {totalRow(t, 'bottom')}
                                                    </tbody>
                                                </table>
                                            </div>
                                            <StockTrail
                                                path='inventoryReconciliation/stockTrail'
                                                body={{ postingDate: date, location: loc.location }}
                                                version={`${loc.locked ? 'locked' : 'open'}-${loc.savedAt || ''}`}
                                                names={new Map((loc.lines || []).map((line) => [line.productId, line.name]))}
                                                sentWord='Count saved'
                                                postedWord={loc.lockedReason === 'shortage' ? 'Shortage posted' : 'Adjustment posted'}
                                                intro='What each counted product held at this place when the count was saved and when its difference was posted, and the stock entries in between that changed it.'
                                                oldNote={loc.locked ? 'This count was posted before stock figures were kept with each count, so there are no figures to show.' : 'This count was saved before stock figures were kept with each count. What the place holds when its difference posts will be saved.'}
                                            />
                                        </>
                                    ) : null}
                                </Card>
                            </div>
                        )
                    })}
                    </div>
                </>
            ) : null}

            {confirmAdjust ? (
                <Dialog
                    title={`Post the count at ${confirmAdjust} as a stock adjustment`}
                    onClose={() => !busy && setConfirmAdjust(null)}
                    footer={<><Button disabled={busy} onClick={() => setConfirmAdjust(null)}>Cancel</Button><Button variant='primary' disabled={busy} onClick={() => postAdjustment(confirmAdjust)}>{busy ? 'Posting...' : 'Post the adjustment'}</Button></>}
                >
                    <p>Stock lines are posted for {confirmAdjust} on {showDate(date)} so the records match what was counted. The place is then locked for that day: {staffDebt ? 'it cannot be recounted, recomputed or charged to sessions.' : 'it cannot be recounted or recomputed.'}</p>
                    {!staffDebt && accounts.length && (record?.locations || []).some((loc) => loc.location === confirmAdjust && Number(loc.totals?.negativeDifferenceQty || 0) < 0) ? (
                        <>
                            <ShortageAccounts single total={1} label='Post what is short to' leave='The stock adjustment account' lines={postTo ? [{ accountCode: postTo, amount: 1 }] : []} onChange={(lines) => setPostTo(lines[0]?.accountCode || '')} accounts={accounts} disabled={busy} />
                            <p className='ux-note'>What is over goes to the stock adjustment account either way.</p>
                        </>
                    ) : null}
                </Dialog>
            ) : null}

            {shortage ? (
                <Dialog
                    wide
                    title={`Charge the shortage at ${shortage.location} to sessions`}
                    onClose={() => !busy && setShortage(null)}
                    footer={<><Button disabled={busy} onClick={() => setShortage(null)}>Cancel</Button><Button variant='primary' disabled={busy || !shortage.allocations.length} onClick={postShortage}>{busy ? 'Posting...' : 'Charge these sessions'}</Button></>}
                >
                    <p className='ux-note'>{`${money(shortage.available)} is short at sales price on ${showDate(date)}. Enter how much each session pays; it can be split. The place is locked once charged.`}</p>
                    {shortage.allocations.length ? (
                        <div className='ux-table-room'>
                            <table className='ux-table'>
                                <thead><tr><th>Session of</th><th>Kind</th><th>Started</th><th className='is-number'>Charge</th></tr></thead>
                                <tbody>
                                    {shortage.allocations.map((a, i) => (
                                        <tr key={a.start}>
                                            <td>{person(a.employee_id)}</td>
                                            <td>{a.type === 'delivery' ? 'Delivery' : 'POS'}</td>
                                            <td>{new Date(a.start).toLocaleString()}</td>
                                            <td className='is-number'>
                                                <input className='inv-num' type='number' min={0} inputMode='decimal' aria-label={`Charge for ${person(a.employee_id)}`} value={twoDp(a.amount)}
                                                    onChange={(e) => { const value = Number(e.target.value || 0); setShortage((was) => ({ ...was, allocations: was.allocations.map((x, j) => (j === i ? { ...x, amount: value } : x)) })) }} />
                                            </td>
                                        </tr>
                                    ))}
                                </tbody>
                            </table>
                        </div>
                    ) : <Empty title='No session sold here that day'>A shortage can only be charged to a POS or Delivery session that ran at this place on this day. Post it as a stock adjustment instead.</Empty>}
                </Dialog>
            ) : null}

            {recovery ? (
                <Dialog
                    title={`Record money recovered from ${person(recovery.employeeId)}`}
                    onClose={() => { if (!busy) { setRecovery(null); setRecoveryFile(null) } }}
                    footer={<><Button disabled={busy} onClick={() => { setRecovery(null); setRecoveryFile(null) }}>Cancel</Button><Button variant='primary' disabled={busy || !(Number(recovery.amount) > 0)} onClick={postRecovery}>{busy ? 'Recording...' : 'Record the recovery'}</Button></>}
                >
                    <p className='ux-note'>{`${money(Number(outstanding?.[recovery.employeeId]) || 0)} of shortage charges is still owed.`}</p>
                    <div className='inv-fields'>
                        <Field label='Amount recovered'>
                            <input type='number' min={0} inputMode='decimal' value={twoDp(recovery.amount)} onChange={(e) => setRecovery((was) => ({ ...was, amount: e.target.value }))} />
                        </Field>
                        <Field label='Received into'>
                            <select value={recovery.recoveryPoint} onChange={(e) => setRecovery((was) => ({ ...was, recoveryPoint: e.target.value, recoveryTransferId: '', recoveryReceipt: e.target.value === 'Employee' ? '' : was.recoveryReceipt }))}>
                                <option value=''>Pick where it was received</option>
                                <option value='cash'>Cash</option>
                                <option value='bank'>Bank</option>
                                <option value='Employee'>Employee (transfer)</option>
                            </select>
                        </Field>
                        <Field label='Receipt number' hint={recovery.recoveryPoint === 'Employee' ? 'Not needed for an employee transfer.' : undefined}>
                            <input type='text' placeholder='Receipt number' disabled={recovery.recoveryPoint === 'Employee'} value={recovery.recoveryReceipt} onChange={(e) => setRecovery((was) => ({ ...was, recoveryReceipt: e.target.value }))} />
                        </Field>
                        <Field label='Receipt photo or file' hint={recoveryFile ? recoveryFile.name : 'Optional.'}>
                            <input type='file' accept={UPLOAD_ACCEPT} onChange={(e) => setRecoveryFile(e.target.files?.[0] || null)} />
                        </Field>
                    </div>
                </Dialog>
            ) : null}
        </div>
    )
}

export default ReconciliationReports
