import { useEffect, useRef, useState } from 'react'
import { Button, Card, Dialog, Empty, Field, LoadFailed, Loading, Notice, Paged, SearchBox, Tag } from '../Shared/ui/kit'
import { ApplyFilters, useDraft } from '../Shared/ui/draft'
import { EXPECTED_HELP, EXPECTED_LABEL, useExpectedCosts } from '../Shared/expectedCosts'
import { KIND_OPTIONS, money, nameOf, qty, showDate, showWhen } from './inventoryFields'

const MovementsTab = ({ ask, snap, backlog, today, kept, may, act, busy, problem, setProblem, onOpenProduct, onOpenReference, onReport }) => {
    const { moveFrom: from, setMoveFrom: setFrom, moveTo: to, setMoveTo: setTo, movePlace: place, setMovePlace: setPlace, moveKind: kind, setMoveKind: setKind, moveProduct: productId, setMoveProduct: setProductId, moveRef: reference, setMoveRef: setReference } = kept
    const expected = useExpectedCosts()
    const [lines, setLines] = useState(null)
    const [next, setNext] = useState(null)
    const [failed, setFailed] = useState('')
    const [dups, setDups] = useState(null)
    const [removing, setRemoving] = useState(null)
    const turn = useRef(0)
    const load = async (skip = 0) => {
        const mine = turn.current + 1
        turn.current = mine
        setFailed('')
        if (!skip) setLines(null)
        const resp = await ask('inventory/movements', { from, to, location: place, kind, productId, reference, skip })
        if (turn.current !== mine) return
        if (resp?.err || !resp?.ok) { setFailed(resp?.mess || 'The stock lines could not be loaded.'); return }
        setLines((was) => (skip ? [...(was || []), ...resp.lines] : resp.lines))
        setNext(resp.next)
        if (onReport && !skip) onReport(resp)
    }
    useEffect(() => { load(0) }, [from, to, place, kind, productId, reference]) // eslint-disable-line react-hooks/exhaustive-deps
    // Each change used to reload the lines from the server. The fields are
    // now held until Apply filters, so a range is asked for once.
    const filterDraft = useDraft({ from, to, kind, place, productId, reference })
    const draft = filterDraft.draft
    const applyFilters = () => {
        if (draft.from && draft.to && draft.from > draft.to) { setProblem('The From date is after the To date. Pick a From date on or before the To date.'); return }
        setProblem('')
        setFrom(draft.from); setTo(draft.to); setKind(draft.kind); setPlace(draft.place); setProductId(draft.productId); setReference(String(draft.reference || '').trim())
    }
    const findDups = async () => {
        setProblem('')
        const resp = await ask('inventory/duplicates', { from, to })
        if (resp?.err || !resp?.ok) { setProblem(resp?.mess || 'Duplicates could not be checked.'); return }
        setDups(resp.groups)
    }
    const filtered = place || kind || productId || reference
    return (
        <>
            <div className='ux-toolbar inv-wrap'>
                <Field label='From'><input type='date' value={draft.from} max={draft.to} disabled={!backlog} onChange={(event) => filterDraft.set('from', event.target.value)} /></Field>
                <Field label='To'><input type='date' value={draft.to} min={draft.from} max={today} disabled={!backlog} onChange={(event) => filterDraft.set('to', event.target.value)} /></Field>
                <Field label='Kind'><select value={draft.kind} onChange={(event) => filterDraft.set('kind', event.target.value)}>{KIND_OPTIONS.map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></Field>
                <Field label='Place'><select value={draft.place} onChange={(event) => filterDraft.set('place', event.target.value)}><option value=''>Every place</option>{(snap.places || []).map((p) => <option key={p.name} value={p.name}>{p.name}</option>)}</select></Field>
                <Field label='Product'><select value={draft.productId} onChange={(event) => filterDraft.set('productId', event.target.value)}><option value=''>Every product</option>{(snap.products || []).filter((p) => (p.type || 'goods') === 'goods').map((p) => <option key={p.i_d} value={p.i_d}>{nameOf(p.name, p.i_d)}</option>)}</select></Field>
                <form className='inv-ref' onSubmit={(event) => { event.preventDefault(); applyFilters() }}>
                    <SearchBox label='Reference' placeholder='PO, TRF, ADJ, order number' value={draft.reference} onChange={(event) => filterDraft.set('reference', event.target.value)} />
                </form>
                <ApplyFilters changed={filterDraft.changed} busy={lines === null && !failed} onApply={applyFilters} clearable={!!filtered} onClear={() => { setPlace(''); setKind(''); setProductId(''); setReference('') }} />
                {may.admin ? <Button small onClick={findDups}>Look for duplicates</Button> : null}
            </div>
            {!backlog ? <p className='ux-note'>Without backlog access only today’s lines are shown.</p> : null}
            {problem && !removing ? <div className='ux-message'><Notice tone='warn' title='Not done'>{problem}</Notice></div> : null}
            {dups ? (
                <Card title='Possible duplicates' description='Lines that match another line in every detail. Removing one keeps a copy in the corrections record.' actions={<Button small onClick={() => setDups(null)}>Close</Button>}>
                    {dups.length ? (
                        <table className='ux-table'>
                            <thead><tr><th>Product</th><th>Place</th><th>Date</th><th>Reference</th><th className='is-number'>Quantity</th><th className='is-number'>Extra copies</th><th /></tr></thead>
                            <tbody>{dups.map((g) => <tr key={g.ids.join()}><td>{nameOf(g.name, g.productId)}</td><td>{g.location}</td><td><span className='ux-date'>{showDate(g.postingDate)}</span></td><td>{g.orderNumber || g.referenceNo}</td><td className='is-number'>{qty(g.baseQuantity)}</td><td className='is-number'>{g.extra}</td><td><Button small variant='danger' onClick={() => { setProblem(''); setRemoving(g) }}>Remove one</Button></td></tr>)}</tbody>
                        </table>
                    ) : <Empty>No duplicates in this range.</Empty>}
                </Card>
            ) : null}
            {failed && !lines ? <LoadFailed onRetry={() => load(0)}>{failed}</LoadFailed> : !lines ? <Loading label='Loading the stock lines' rows={6} /> : (
                <Card flush>
                    {lines.length ? (
                        <Paged rows={lines} label='lines' size={50} keepAs='moves' resetKey={`${from}|${to}|${place}|${kind}|${productId}|${reference}`} more={!!next} onMore={() => load(next)}>{(page) => (
                            <table className='ux-table'>
                                <thead><tr><th>Line</th><th>Date</th><th>Product</th><th>Place</th><th>What happened</th><th>Reference</th><th className='is-number'>Quantity</th><th className='is-number'>Cost</th>{expected.show ? <th className='is-number' title={EXPECTED_HELP}>{EXPECTED_LABEL}</th> : null}<th>By</th></tr></thead>
                                <tbody>{page.map((l) => (
                                    <tr key={l._id}>
                                        <td><span className='ux-id'>{l.documentNo && onOpenReference(l) ? <button type='button' className='ux-row-button' title='Open the document this line came from' onClick={onOpenReference(l)}>{l.documentNo}</button> : l.documentNo || '-'}</span></td>
                                        <td><span className='ux-date'>{showDate(l.postingDate)}</span>{l.createdAt ? <small className='inv-sub'>{showWhen(l.createdAt)}</small> : null}</td>
                                        <td><button type='button' className='ux-row-button' onClick={() => onOpenProduct(l.productId)}>{l.name || l.productName || l.productId}</button></td>
                                        <td>{l.location || '-'}</td>
                                        <td>{l.label}{l.reason ? <small className='inv-sub'>{l.reason}</small> : null}{l.expiryDate ? <small className='inv-sub'>Expires {showDate(l.expiryDate)}</small> : null}</td>
                                        <td>{l.reference && onOpenReference(l) ? <button type='button' className='ux-row-button' onClick={onOpenReference(l)}>{l.reference}</button> : l.reference || '-'}</td>
                                        <td className='is-number'>{l.baseQuantity < 0 ? <Tag tone='warn'>{qty(l.baseQuantity)}</Tag> : <Tag tone='good'>+{qty(l.baseQuantity)}</Tag>}</td>
                                        <td className='is-number'>{money(l.totalCost)}</td>
                                        {expected.show ? <td className='is-number'>{expected.line(l._id) ? money(Math.sign(Number(l.totalCost) || 1) * expected.line(l._id)) : '-'}</td> : null}
                                        <td>{l.by || '-'}</td>
                                    </tr>
                                ))}</tbody>
                            </table>
                        )}</Paged>
                    ) : <Empty>No stock lines match.</Empty>}
                </Card>
            )}
            {removing ? (
                <Dialog title={`Remove one copy of ${removing.name}?`} onClose={() => setRemoving(null)} onSubmit={() => act('inventory/removeDuplicate', { lineId: removing.ids[removing.ids.length - 1] }, 'The duplicate could not be removed.', () => { setRemoving(null); findDups(); load(0) })} footer={<><Button onClick={() => setRemoving(null)}>Keep it</Button><Button variant='danger' type='submit' disabled={busy}>Remove one copy</Button></>}>
                    {problem ? <div className='ux-message'><Notice tone='warn' title='Not removed'>{problem}</Notice></div> : null}
                    <p>One of the {removing.extra + 1} identical lines is removed, so stock is counted once. A copy is kept in the corrections record. Lines with their own ledger entries cannot be removed this way.</p>
                </Dialog>
            ) : null}
        </>
    )
}

export default MovementsTab
