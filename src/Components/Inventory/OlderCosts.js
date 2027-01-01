import { useEffect, useRef, useState } from 'react'
import { Button, Card, Check, Dialog, Loading, Notice, Paged, TableRoom } from '../Shared/ui/kit'
import { countOf, money, showDate, showWhen } from './inventoryFields'

const KEYS = ['sales', 'used', 'making', 'loss', 'counts', 'records']
const addUp = (list) => Object.fromEntries(KEYS.map((k) => [k, list.reduce((n, t) => n + Number(t?.[k] || 0), 0)]))
const profitOf = (t) => t.sales + t.loss + t.counts

/**
 * Purchases entered late before corrections were automatic. Nothing is posted
 * until an admin has seen the amounts and agreed to them. Shown to admins
 * only, and the server refuses everyone else.
 */
const OlderCosts = ({ ask, onPosted }) => {
    const [plan, setPlan] = useState(null)
    const [note, setNote] = useState(null)
    const [left, setLeft] = useState(() => new Set())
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
        setBusy(true); setNote(null); setLeft(new Set())
        const resp = await ask('inventory/olderCosts', { start: true })
        setBusy(false)
        if (!resp?.ok) { setNote({ text: resp?.mess || 'The check could not be started. Try again.' }); return }
        setPlan({ status: 'working', rows: [], done: 0, total: 0 })
    }
    const post = async () => {
        setBusy(true); setNote(null)
        const resp = await ask('inventory/postOlderCosts', { token: plan.token, leave: [...left] })
        setBusy(false); setAsking(false)
        setNote({ ok: !!resp?.ok, text: resp?.mess || 'Nothing was posted. Check the connection and try again.' })
        load()
        if (resp?.ok) onPosted?.()
    }
    const toggle = (key) => setLeft((old) => { const next = new Set(old); if (!next.delete(key)) next.add(key); return next })

    if (!plan) return note ? <div className='ux-message'><Notice tone='bad' title='Older records'>{note.text}</Notice></div> : null
    if (plan.status === 'none' && !plan.any) return null
    const rows = plan.status === 'ready' ? plan.rows : []
    const chosen = rows.filter((r) => !left.has(r.key))
    const posting = addUp(chosen.map((r) => r.all))
    const profit = profitOf(posting)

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
            {plan.status === 'ready' && !rows.length ? <Notice tone='good' title='Nothing to correct'>{`Checked ${showWhen(plan.readyAt)}. ${plan.unchanged ? `${countOf(plan.unchanged, 'purchase was', 'purchases were')} entered late, and no later record needs a different cost.` : 'No purchase was entered late.'}`}</Notice> : null}
            {rows.length ? (
                <>
                    <div className='ux-stats'>
                        {[['Cost of sales', posting.sales], ['Losses', posting.loss], ['Stock counts', posting.counts], [profit < 0 ? 'Profit goes up by' : 'Profit goes down by', Math.abs(profit)]].map(([label, value]) => <div key={label} className='ux-stat'><span className='ux-stat-label'>{label}</span><strong className='ux-stat-value'>{money(value)}</strong></div>)}
                    </div>
                    <p className='ux-note'>{`${countOf(posting.records, 'correction', 'corrections')} from ${countOf(chosen.length, 'purchase', 'purchases')}. Each goes on the day of the sale, production or other record it belongs to. Locked periods keep the costs they were locked with. Worked out ${showWhen(plan.readyAt)}. Untick a purchase if you already corrected it with a journal. It is then left as it is for good.`}</p>
                    <Paged rows={rows} label='purchases' keepAs='olderCosts'>{(page) => (
                        <TableRoom><table className='ux-table'>
                            <thead><tr><th>Correct</th><th>Purchase</th><th>Goods came in</th><th>Entered</th><th>Products</th><th className='is-number'>Purchase cost</th><th className='is-number'>Records</th><th className='is-number'>Cost of sales</th><th className='is-number'>Losses and counts</th></tr></thead>
                            <tbody>{page.map((r) => (
                                <tr key={r.key}>
                                    <td><Check label='' aria-label={`Correct ${r.document || r.key}`} checked={!left.has(r.key)} onChange={() => toggle(r.key)} /></td>
                                    <td>{r.document || 'No number'}<small className='inv-sub'>{[r.vendor, r.takenBack ? 'Receipt was taken back' : ''].filter(Boolean).join('. ')}</small></td>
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
            {asking ? (
                <Dialog title='Post these corrections?' onClose={() => setAsking(false)} onSubmit={post} footer={<><Button onClick={() => setAsking(false)}>Keep as it is</Button><Button variant='primary' type='submit' disabled={busy}>{busy ? 'Posting...' : 'Post them'}</Button></>}>
                    <p>{`Profit goes ${profit < 0 ? 'up' : 'down'} by ${money(Math.abs(profit))} in total. Each entry goes on the day the goods were sold, made or used, so reports for those months will change.`}</p>
                    <p>{`No record is changed or removed.${left.size ? ` ${countOf(left.size, 'purchase is', 'purchases are')} left as they are and will not be offered again.` : ''} This is done once and has no undo, so check the amounts first.`}</p>
                </Dialog>
            ) : null}
        </Card>
    )
}

export default OlderCosts
