import { useEffect, useState } from 'react'
import { IoRefresh } from 'react-icons/io5'
import { Button, Card, Empty, LoadFailed, Loading, Notice, Paged, SlideOver, TableRoom, Tag } from '../Shared/ui/kit'
import { useKept } from '../Shared/ui/place'
import { useExpectedCosts } from '../Shared/expectedCosts'
import OlderCosts from './OlderCosts'
import useWho from './useWho'
import { countOf, money, nameOf, showDate, showWhen } from './inventoryFields'

const HERE = 'Inventory'
const STATE = { queued: ['Waiting to run', 'warn'], running: ['Running', 'warn'], done: ['Done', 'good'], failed: ['Stopped', 'bad'], cancelled: ['Not posted', 'warn'] }
const KIND = { sales: 'Cost of sales', used: 'Used in production', made: 'Goods made', variance: 'Production difference', loss: 'Damage or loss', count: 'Stock count', transfer: 'Transfer', purchase: 'Purchase' }

/**
 * What a late purchase, freight or invoice did to the cost of the records
 * after it. Each run posts only the differences and never changes a record.
 */
const CorrectionsTab = ({ ask, linkTo, openRun = '' }) => {
    const who = useWho()
    const expected = useExpectedCosts()
    const [data, setData] = useState(null)
    const [failed, setFailed] = useState('')
    const [open, setOpen] = useKept('correction', '')
    const [lines, setLines] = useState(null)
    const [busy, setBusy] = useState(false)
    const [note, setNote] = useState(null)

    const load = async () => {
        const resp = await ask('inventory/costCorrections')
        if (resp?.err || !resp?.ok) { setFailed(resp?.mess || 'The cost corrections could not be loaded.'); return }
        setFailed(''); setData(resp)
        const asked = openRun && resp.runs.find((r) => [r.runNo, r.id].includes(openRun))
        if (asked && !data) setOpen(asked.id)
    }
    const run = data?.runs.find((r) => r.id === open)
    const loadLines = async (id) => {
        setLines(null)
        const resp = await ask('inventory/costCorrections', { id })
        setLines(resp?.ok ? resp.lines : { failed: resp?.mess || 'The records could not be loaded.' })
    }
    /* eslint-disable react-hooks/exhaustive-deps */
    useEffect(() => { load() }, [])
    useEffect(() => { if (run) loadLines(run.id) }, [run?.id, run?.status])
    /* eslint-enable react-hooks/exhaustive-deps */
    // One just posted is followed until it is finished.
    const moving = data?.runs.some((r) => ['queued', 'running'].includes(r.status))
    useEffect(() => {
        if (!moving) return undefined
        const timer = setTimeout(load, 2000)
        return () => clearTimeout(timer)
    }, [data]) // eslint-disable-line react-hooks/exhaustive-deps
    const again = async (id) => {
        setBusy(true); setNote(null)
        const resp = await ask('inventory/retryCostCorrection', { id })
        setBusy(false)
        setNote({ ok: !!resp?.ok, text: resp?.mess || 'It could not be run again. Check the connection and try again.' })
        load()
    }
    // What set a run off: the purchase, or the landed cost it came from.
    const cause = (r) => {
        const go = !r.reference ? null : /^LC-/i.test(r.reference) ? linkTo('landed-cost', { cost: r.reference }, HERE) : linkTo('purchase', { purchase: r.reference }, HERE)
        return go ? <button type='button' className='ux-row-button' onClick={go}>{r.reference}</button> : r.reference || '-'
    }
    const t = run?.totals || {}

    if (failed && !data) return <LoadFailed onRetry={load}>{failed}</LoadFailed>
    if (!data) return <Loading label='Loading cost corrections' rows={5} />
    return (
        <>
            {note ? <div className='ux-message'><Notice tone={note.ok ? 'good' : 'bad'} title={note.ok ? 'Finished' : 'Not finished'}><span role='status'>{note.text}</span></Notice></div> : null}
            {expected.waiting ? <div className='ux-message'><Notice title={`${money(expected.waiting)} of goods have no vendor invoice yet`}>{`${money(expected.stock())} of that cost is still in stock, and the rest is in sales and other records at the cost expected. When an invoice is recorded for a different amount, the difference is posted on those records and listed here.`}</Notice></div> : null}
            {data.mayRetry ? <OlderCosts ask={ask} linkTo={linkTo} onPosted={load} /> : null}
            <Card flush title='Cost corrections' description='When a purchase, freight or a vendor invoice is entered late, every sale, production and other record since then gets an entry for the exact difference, on its own day. This happens as soon as the late entry is saved.' actions={<Button onClick={load}><IoRefresh /> Refresh</Button>}>
                {data.runs.length ? (
                    <Paged rows={data.runs} label='corrections' keepAs='corrections'>{(rows) => (
                        <table className='ux-table'>
                            <thead><tr><th>Number</th><th>Entered</th><th>What was entered</th><th>Document</th><th>Goods came in</th><th>Records corrected</th><th className='is-number'>Cost of sales</th><th className='is-number'>Used in production</th><th className='is-number'>Losses and counts</th><th>State</th></tr></thead>
                            <tbody>{rows.map((r) => (
                                <tr key={r.id}>
                                    <td><button type='button' className='ux-row-button' onClick={() => setOpen(r.id)}>{r.runNo}</button></td>
                                    <td>{showWhen(r.at)}<small className='inv-sub'>{who(r.by)}</small></td>
                                    <td>{r.words}</td><td>{cause(r)}</td><td>{showDate(r.fromDay)}</td>
                                    <td>{r.totals?.records ? <>{countOf(r.totals.records, 'record', 'records')}<small className='inv-sub'>{r.firstDay ? `${showDate(r.firstDay)} to ${showDate(r.lastDay)}` : ''}</small></> : '-'}</td>
                                    <td className='is-number'>{r.totals ? money(r.totals.sales) : '-'}</td><td className='is-number'>{r.totals ? money(r.totals.used) : '-'}</td><td className='is-number'>{r.totals ? money(Number(r.totals.loss) + Number(r.totals.counts)) : '-'}</td>
                                    <td><Tag tone={STATE[r.status]?.[1]}>{STATE[r.status]?.[0] || r.status}</Tag></td>
                                </tr>
                            ))}</tbody>
                        </table>
                    )}</Paged>
                ) : <Empty title='No corrections yet'>Nothing has been entered late for goods that were already sold or used.</Empty>}
            </Card>
            {run ? (
                <SlideOver wide title={run.runNo} subtitle={run.words} onClose={() => setOpen('')} footer={data.mayRetry && !['done', 'cancelled'].includes(run.status) ? <Button variant='primary' disabled={busy} onClick={() => again(run.id)}>{busy ? 'Running...' : 'Run it again'}</Button> : null}>
                    {run.status === 'failed' ? <div className='ux-message'><Notice tone='bad' title='It stopped before it finished'>{`${run.error} ${data.mayRetry ? 'Run it again to finish. Nothing is posted twice.' : 'A workspace admin can run it again.'}`}</Notice></div> : null}
                    {run.status === 'cancelled' ? <div className='ux-message'><Notice title='Nothing was posted'>{run.error}</Notice></div> : null}
                    {run.moved ? <div className='ux-message'><Notice title='Some of this belongs to a locked period'>{`${countOf(run.moved, 'entry was', 'entries were')} for days in a locked period. The locked months are unchanged. The amounts are posted on ${showDate(run.lastDay)} or the first open day, and each names the day it belongs to.`}</Notice></div> : null}
                    <div className='ux-stats'>
                        {[['Cost of sales', t.sales], ['Used in production', t.used], ['Losses', t.loss], ['Stock counts', t.counts]].map(([label, value]) => <div key={label} className='ux-stat'><span className='ux-stat-label'>{label}</span><strong className='ux-stat-value'>{money(value || 0)}</strong></div>)}
                    </div>
                    <h3 className='ux-section inv-gap'>Entries it posted</h3>
                    {!lines ? <Loading label='Loading the entries' rows={4} /> : lines.failed ? <LoadFailed onRetry={() => loadLines(run.id)}>{lines.failed}</LoadFailed> : lines.length ? (
                        <Paged rows={lines} label='entries' resetKey={run.id}>{(rows) => (
                            <TableRoom><table className='ux-table'>
                                <thead><tr><th>Date</th><th>Belongs to</th><th>Product</th><th>Place</th><th>What it corrects</th><th className='is-number'>Records</th><th className='is-number'>Change in stock value</th></tr></thead>
                                <tbody>{rows.map((l) => <tr key={l._id}><td>{showDate(l.postingDate)}</td><td>{l.correctsDay ? showDate(l.correctsDay) : 'The same day'}</td><td>{nameOf(l.name, l.productId)}</td><td>{l.location}</td><td>{KIND[l.correctionKind] || l.correctionKind}</td><td className='is-number'>{l.corrects}</td><td className='is-number'>{money(l.totalCost)}</td></tr>)}</tbody>
                            </table></TableRoom>
                        )}</Paged>
                    ) : <Empty title='No entries'>No record needed a different cost.</Empty>}
                </SlideOver>
            ) : null}
        </>
    )
}

export default CorrectionsTab
