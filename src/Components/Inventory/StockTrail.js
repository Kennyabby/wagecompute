import { useContext, useEffect, useMemo, useState } from 'react'
import ContextProvider from '../../Resources/ContextProvider'
import { Button, LoadFailed, Loading, Notice, TableRoom } from '../Shared/ui/kit'
import useWho from './useWho'
import { nameOf, qty } from './inventoryFields'

// Seconds are shown because two entries a few seconds apart can sit on
// either side of a request, and the trail is read to settle exactly that.
const stamp = (value) => {
    if (!value) return ''
    const date = new Date(value)
    return Number.isNaN(date.getTime()) ? String(value) : date.toLocaleString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', second: '2-digit' })
}
// Shown when a record has no saved figures, by where the record is.
const NOT_KEPT = {
    draft: 'Stock figures are saved when it is sent for approval.',
    requested: 'This was sent before stock figures were kept with each request. What each place holds when it posts will be saved.',
    posted: 'This was posted before stock figures were kept with each request, so there are no figures to show.',
    other: 'This was sent before stock figures were kept with each request, so there are no figures to show.',
}
const keyOf = (productId, location) => `${productId}::${location}`
const round4 = (value) => Math.round((Number(value) || 0) * 10000) / 10000

/**
 * The stock trail of one request: what each product held at each place when
 * it was sent for approval, at each approval and when it posted, and the
 * stock entries in between that explain the change. Read from the server
 * (Inventory/stockTrail.js), which saves the figures at the moment each one
 * describes and shows them to whoever can see the record.
 *
 * version reloads it when the record changes, so a request that posts while
 * open shows its posting figures.
 */
const StockTrail = ({ path = 'inventory/stockTrail', body, version = '', names = new Map(), sentWord = 'Sent for approval', postedWord = 'Posted', status = '', oldNote = '', intro = '' }) => {
    const { fetchServer, server } = useContext(ContextProvider)
    const who = useWho()
    const [state, setState] = useState({ loading: true, failed: '', trail: null })
    const [tries, setTries] = useState(0)
    const [eachEntry, setEachEntry] = useState(false)
    const asked = JSON.stringify(body || {})

    useEffect(() => {
        let gone = false
        setState((was) => ({ ...was, loading: true, failed: '' }))
        fetchServer('POST', JSON.parse(asked), path, server).then((resp) => {
            if (gone) return
            if (resp?.ok && resp.trail) setState({ loading: false, failed: '', trail: resp.trail })
            else setState({ loading: false, failed: resp?.mess || 'The stock trail could not be loaded.', trail: null })
        }).catch(() => { if (!gone) setState({ loading: false, failed: 'The stock trail could not be loaded. Check the connection.', trail: null }) })
        return () => { gone = true }
    }, [asked, path, version, tries]) // eslint-disable-line react-hooks/exhaustive-deps

    const trail = state.trail
    const view = useMemo(() => {
        if (!trail) return null
        const request = new Map((trail.request?.rows || []).map((r) => [keyOf(r.productId, r.location), r.quantity]))
        const approvals = (trail.approvals || []).map((a) => ({ ...a, map: new Map((a.rows || []).map((r) => [keyOf(r.productId, r.location), r.quantity])) }))
        const between = new Map()
        ;(trail.moves || []).forEach((m) => {
            const key = keyOf(m.productId, m.location)
            between.set(key, round4((between.get(key) || 0) + m.quantity))
        })
        const base = trail.posting?.rows || (trail.now?.rows || []).map((r) => ({ productId: r.productId, location: r.location, before: r.quantity }))
        const rows = base.map((r) => {
            const key = keyOf(r.productId, r.location)
            const atRequest = request.has(key) ? request.get(key) : null
            const moved = between.get(key) || 0
            const unplaced = atRequest === null ? 0 : round4(r.before - atRequest - moved)
            return { ...r, key, atRequest, moved, unplaced, atApprovals: approvals.map((a) => (a.map.has(key) ? a.map.get(key) : null)) }
        })
        return { rows, approvals, unplaced: rows.some((r) => Math.abs(r.unplaced) > 0.0001) }
    }, [trail])

    const label = (productId) => nameOf(names.get(productId), productId)
    const shown = (value) => (value === null || value === undefined ? <span className='inv-sub'>Not recorded</span> : qty(value))

    return (
        <section className='inv-trail' data-guide='stock-trail'>
            <h3 className='ux-section inv-gap'>Stock trail</h3>
            <p className='inv-trail-intro'>{intro || 'What each place held when this was sent for approval, at each approval and when it posted, and the stock entries in between that changed it.'}</p>
            {state.loading && !trail ? <Loading label='Loading the stock trail' rows={2} /> : null}
            {state.failed ? <LoadFailed onRetry={() => setTries((n) => n + 1)}>{state.failed}</LoadFailed> : null}
            {trail && !trail.request && !trail.posting ? (
                <Notice title='Not recorded'>{oldNote || NOT_KEPT[status] || NOT_KEPT.other}</Notice>
            ) : null}
            {trail && (trail.request || trail.posting) && view ? (
                <>
                    <dl className='ux-facts inv-facts'>
                        <div><dt>{sentWord}</dt><dd>{trail.request ? <>{stamp(trail.request.at)}<small className='inv-sub'>{who(trail.request.by) || '-'}</small></> : <span className='inv-sub'>Not recorded, sent before figures were kept</span>}</dd></div>
                        {view.approvals.map((a, i) => <div key={`${a.at}-${i}`}><dt>{`Approved at rank ${a.level}`}</dt><dd>{stamp(a.at)}<small className='inv-sub'>{who(a.by) || '-'}</small></dd></div>)}
                        {trail.posting
                            ? <div><dt>{postedWord}</dt><dd>{stamp(trail.posting.at)}<small className='inv-sub'>{who(trail.posting.by) || '-'}</small></dd></div>
                            : <div><dt>Now</dt><dd>{stamp(trail.now?.at)}<small className='inv-sub'>Not posted yet</small></dd></div>}
                    </dl>
                    <TableRoom>
                        <table className='ux-table'>
                            <thead>
                                <tr>
                                    <th>Product</th>
                                    <th>Place</th>
                                    <th className='is-number'>{sentWord}</th>
                                    {view.approvals.map((a, i) => <th key={`${a.at}-${i}`} className='is-number'>{`At rank ${a.level} approval`}</th>)}
                                    <th className='is-number'>{trail.posting ? 'Other entries in between' : 'Other entries since'}</th>
                                    {view.unplaced ? <th className='is-number'>Not matched to an entry</th> : null}
                                    {trail.posting ? <th className='is-number'>Before posting</th> : <th className='is-number'>Now</th>}
                                    {trail.posting ? <th className='is-number'>This posting</th> : null}
                                    {trail.posting ? <th className='is-number'>After posting</th> : null}
                                </tr>
                            </thead>
                            <tbody>{view.rows.map((r) => (
                                <tr key={r.key}>
                                    <td>{label(r.productId)}</td>
                                    <td>{r.location}</td>
                                    <td className='is-number'>{shown(r.atRequest)}</td>
                                    {r.atApprovals.map((value, i) => <td key={i} className='is-number'>{shown(value)}</td>)}
                                    <td className='is-number'>{r.atRequest === null ? '-' : qty(r.moved)}</td>
                                    {view.unplaced ? <td className='is-number'>{Math.abs(r.unplaced) > 0.0001 ? qty(r.unplaced) : '-'}</td> : null}
                                    <td className='is-number'>{qty(r.before)}</td>
                                    {trail.posting ? <td className='is-number'>{qty(r.change)}</td> : null}
                                    {trail.posting ? <td className='is-number'><strong>{qty(r.after)}</strong></td> : null}
                                </tr>
                            ))}</tbody>
                        </table>
                    </TableRoom>
                    {view.unplaced ? <p className='inv-trail-intro'>Not matched to an entry is a change the trail cannot tie to a timed stock entry, for example a line saved in the same second as the request. The figures on each side are still what the stock records held at those times.</p> : null}
                    {trail.request ? (
                        <>
                            <h4 className='inv-trail-sub'>{trail.posting ? 'What changed the stock in between' : 'What has changed the stock since'}</h4>
                            {(trail.moves || []).length ? (
                                <TableRoom>
                                    <table className='ux-table'>
                                        <thead><tr><th>Product</th><th>Place</th><th>Kind of entry</th><th className='is-number'>Entries</th><th className='is-number'>Quantity</th></tr></thead>
                                        <tbody>{[...trail.moves].sort((a, b) => label(a.productId).localeCompare(label(b.productId)) || a.location.localeCompare(b.location) || a.label.localeCompare(b.label)).map((m) => (
                                            <tr key={`${m.productId}-${m.location}-${m.label}`}>
                                                <td>{label(m.productId)}</td>
                                                <td>{m.location}</td>
                                                <td>{m.label}</td>
                                                <td className='is-number'>{m.count}</td>
                                                <td className='is-number'>{qty(m.quantity)}</td>
                                            </tr>
                                        ))}</tbody>
                                    </table>
                                </TableRoom>
                            ) : <p className='inv-trail-intro'>{trail.posting ? 'Nothing else moved these products at these places in between.' : 'Nothing else has moved these products at these places since.'}</p>}
                            {(trail.lines || []).length ? (
                                <div className='inv-trail-more'>
                                    <Button small onClick={() => setEachEntry((on) => !on)} aria-expanded={eachEntry}>{eachEntry ? 'Hide each entry' : `Show each entry (${trail.lines.length}${trail.more ? '+' : ''})`}</Button>
                                </div>
                            ) : null}
                            {eachEntry && (trail.lines || []).length ? (
                                <TableRoom>
                                    <table className='ux-table'>
                                        <thead><tr><th>Time</th><th>Product</th><th>Place</th><th>Kind of entry</th><th>Reference</th><th>By</th><th className='is-number'>Quantity</th></tr></thead>
                                        <tbody>{trail.lines.map((l, i) => (
                                            <tr key={`${l.at}-${i}`}>
                                                <td><span className='ux-date'>{stamp(l.at)}</span></td>
                                                <td>{label(l.productId)}</td>
                                                <td>{l.location}</td>
                                                <td>{l.label}</td>
                                                <td>{l.ref || '-'}</td>
                                                <td>{who(l.by) || '-'}</td>
                                                <td className='is-number'>{qty(l.quantity)}</td>
                                            </tr>
                                        ))}</tbody>
                                    </table>
                                </TableRoom>
                            ) : null}
                            {eachEntry && trail.more ? <p className='inv-trail-intro'>The first {trail.lines.length} entries are listed. The totals above count every entry.</p> : null}
                        </>
                    ) : null}
                </>
            ) : null}
        </section>
    )
}

export default StockTrail
