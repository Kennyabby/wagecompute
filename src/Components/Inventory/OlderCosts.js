import { useEffect, useRef, useState } from 'react'
import { Button, Card, Dialog, Loading, Notice, Paged, TableRoom } from '../Shared/ui/kit'
import { countOf, money, showDate, showWhen } from './inventoryFields'

const KEYS = ['sales', 'used', 'making', 'loss', 'counts', 'records']
const addUp = (list) => Object.fromEntries(KEYS.map((k) => [k, list.reduce((n, t) => n + Number(t?.[k] || 0), 0)]))
const profitOf = (t) => t.sales + t.loss + t.counts

/**
 * Purchases entered late before corrections were automatic. Nothing is posted
 * until an admin has seen the amounts and agreed to them. Shown to admins
 * only, and the server refuses everyone else.
 */
const OlderCosts = ({ ask, linkTo, onPosted }) => {
    const [plan, setPlan] = useState(null)
    const [note, setNote] = useState(null)
    const [asking, setAsking] = useState(false)
    const [busy, setBusy] = useState(false)
    const gone = useRef(false)

    const load = async () => {
        const resp = await ask('inventory/olderCosts')
        if (gone.current) return
        if (resp?.ok) setPlan(resp.plan)
        else setNote({ text: resp?.mess || 'The older records could not be loaded. Check the connection and try again.' })
    }
    /* eslint-disable react-hooks/exhaustive-deps */
    useEffect(() => { gone.current = false; load(); return () => { gone.current = true } }, [])
    useEffect(() => {
        if (plan?.status !== 'working') return undefined
        const timer = setTimeout(load, 1500)
        return () => clearTimeout(timer)
    }, [plan])
    /* eslint-enable react-hooks/exhaustive-deps */

    const check = async () => {
        setBusy(true); setNote(null)
        const resp = await ask('inventory/olderCosts', { start: true })
        setBusy(false)
        if (!resp?.ok) { setNote({ text: resp?.mess || 'The check could not be started. Try again.' }); return }
        setPlan({ status: 'working', rows: [], done: 0, total: 0 })
    }
    const post = async () => {
        setBusy(true); setNote(null)
        const resp = await ask('inventory/postOlderCosts', { token: plan.token })
        setBusy(false); setAsking(false)
        setNote({ ok: !!resp?.ok, text: resp?.mess || 'Nothing was posted. Check the connection and try again.' })
        load()
        if (resp?.ok) onPosted?.()
    }

    if (!plan) return note ? <div className='ux-message'><Notice tone='bad' title='Older records'>{note.text}</Notice></div> : null
    if (plan.status === 'none' && !plan.any) return null
    const rows = plan.status === 'ready' ? plan.rows : []
    const corrected = plan.status === 'ready' ? plan.corrected || [] : []
    const unmatched = rows.length ? plan.unmatched || [] : []
    const posting = addUp(rows.map((r) => r.all))
    const profit = profitOf(posting)

    const purchase = (r) => { const go = r.document ? linkTo('purchase', { purchase: r.document }, 'Inventory') : null; return go ? <button type='button' className='ux-row-button' onClick={go}>{r.document}</button> : r.document || 'No number' }
    const journal = (j) => { const go = j.no ? linkTo('journals', { entry: j.no, day: j.day }, 'Inventory') : null; return go ? <button type='button' className='ux-row-button' onClick={go}>{j.no}</button> : j.no || 'Journal' }

    return (
        <Card
            title='Purchases entered late before 31 December 2026'
            description='Costs have corrected themselves since that date. Purchases entered late before it left the sales and production after them at the old cost. Check them here. Checking posts nothing.'
            actions={<Button variant={rows.length || plan.status === 'posted' ? '' : 'primary'} disabled={busy || plan.status === 'working'} onClick={check}>{plan.status === 'none' ? 'Check older records' : 'Check again'}</Button>}
        >
            {note ? <div className='ux-message'><Notice tone={note.ok ? 'good' : 'bad'} title={note.ok ? 'Posting' : 'Not done'}><span role='status'>{note.text}</span></Notice></div> : null}
            {plan.status === 'working' ? <Loading label={plan.total ? `Working out ${plan.done} of ${countOf(plan.total, 'late entry', 'late entries')}` : 'Reading the older records'} rows={3} /> : null}
            {plan.status === 'failed' ? <Notice tone='bad' title='It did not finish'>{plan.error}</Notice> : null}
            {plan.status === 'posted' ? <p className='ux-note'>{`Posted as ${plan.runNo}. Open it in the list below to see every entry.`}</p> : null}
            {plan.status === 'ready' && !rows.length && !corrected.length ? <Notice tone='good' title='Nothing to correct'>{`Checked ${showWhen(plan.readyAt)}. ${plan.unchanged ? `${countOf(plan.unchanged, 'purchase was', 'purchases were')} entered late, and no later record needs a different cost.` : 'No purchase was entered late.'}`}</Notice> : null}
            {plan.status === 'ready' && !rows.length && corrected.length ? <Notice tone='good' title='Nothing left to correct'>Every late purchase that changed a cost has been corrected already.</Notice> : null}
            {unmatched.length ? (
                <div className='ux-message'><Notice tone='warn' title={`${countOf(unmatched.length, 'journal', 'journals')} moved cost in or out of stock by hand and fit none of these purchases`}>
                    If one of them corrected a purchase below, reverse it in Journals first and check again, so the cost is not counted twice.
                    <ul className='inv-older-list'>{unmatched.slice(0, 10).map((j) => <li key={`${j.no}${j.day}`}>{journal(j)} {`${showDate(j.day)}, ${money(j.amount)}. ${j.words}`}</li>)}</ul>
                </Notice></div>
            ) : null}
            {rows.length ? (
                <>
                    <div className='ux-stats'>
                        {[['Cost of sales', posting.sales], ['Losses', posting.loss], ['Stock counts', posting.counts], [profit < 0 ? 'Profit goes up by' : 'Profit goes down by', Math.abs(profit)]].map(([label, value]) => <div key={label} className='ux-stat'><span className='ux-stat-label'>{label}</span><strong className='ux-stat-value'>{money(value)}</strong></div>)}
                    </div>
                    <p className='ux-note'>{`${countOf(posting.records, 'correction', 'corrections')} from ${countOf(rows.length, 'purchase', 'purchases')}. Each goes on the day of the sale, production or other record it belongs to. Locked periods keep the costs they were locked with. Worked out ${showWhen(plan.readyAt)}.`}</p>
                    <Paged rows={rows} label='purchases' keepAs='olderCosts'>{(page) => (
                        <TableRoom><table className='ux-table'>
                            <thead><tr><th>Purchase</th><th>Goods came in</th><th>Entered</th><th>Products</th><th className='is-number'>Purchase cost</th><th className='is-number'>Records</th><th className='is-number'>Cost of sales</th><th className='is-number'>Losses and counts</th></tr></thead>
                            <tbody>{page.map((r) => (
                                <tr key={r.key}>
                                    <td>{purchase(r)}<small className='inv-sub'>{[r.vendor, r.takenBack ? 'Receipt was taken back' : ''].filter(Boolean).join('. ')}</small></td>
                                    <td>{showDate(r.fromDay)}</td><td>{showWhen(r.at)}</td>
                                    <td>{r.names.join(', ')}{r.products > r.names.length ? ` and ${r.products - r.names.length} more` : ''}</td>
                                    <td className='is-number'>{money(r.cost)}</td><td className='is-number'>{r.all.records}</td><td className='is-number'>{money(r.all.sales)}</td><td className='is-number'>{money(r.all.loss + r.all.counts)}</td>
                                </tr>
                            ))}</tbody>
                        </table></TableRoom>
                    )}</Paged>
                    <div className='inv-older-post'><Button variant='primary' disabled={!posting.records || busy} onClick={() => setAsking(true)}>Post these corrections</Button></div>
                </>
            ) : null}
            {corrected.length ? (
                <>
                    <h3 className='ux-section inv-gap'>Corrected already, left out</h3>
                    <Paged rows={corrected} label='purchases' keepAs='olderCorrected'>{(page) => (
                        <TableRoom><table className='ux-table'>
                            <thead><tr><th>Purchase</th><th>Goods came in</th><th>Corrected by journal</th><th>Date</th><th className='is-number'>Journal amount</th><th className='is-number'>Cost the purchase changed</th></tr></thead>
                            <tbody>{page.map((r) => <tr key={r.key}><td>{purchase(r)}<small className='inv-sub'>{r.vendor}</small></td><td>{showDate(r.fromDay)}</td><td>{journal(r.journal)}</td><td>{showDate(r.journal.day)}</td><td className='is-number'>{money(r.journal.amount)}</td><td className='is-number'>{money(r.whole)}</td></tr>)}</tbody>
                        </table></TableRoom>
                    )}</Paged>
                </>
            ) : null}
            {plan.status === 'ready' && plan.recalculated ? <p className='ux-note'>{`${countOf(plan.recalculated, 'record was', 'records were')} found with a cost worked out again after it was written. Those are not corrected again for a purchase their cost already counts.`}</p> : null}
            {asking ? (
                <Dialog title='Post these corrections?' onClose={() => setAsking(false)} onSubmit={post} footer={<><Button onClick={() => setAsking(false)}>Keep as it is</Button><Button variant='primary' type='submit' disabled={busy}>{busy ? 'Posting...' : 'Post them'}</Button></>}>
                    <p>{`Profit goes ${profit < 0 ? 'up' : 'down'} by ${money(Math.abs(profit))} in total. Each entry goes on the day the goods were sold, made or used, so reports for those months will change.`}</p>
                    <p>{`No record is changed or removed. This is done once and has no undo, so check the amounts first.`}</p>
                </Dialog>
            ) : null}
        </Card>
    )
}

export default OlderCosts
