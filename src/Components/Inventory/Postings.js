import { useEffect, useMemo, useRef, useState } from 'react'
import { Button, Card, Empty, Field, LoadFailed, Loading, Notice, Paged, SearchBox, SlideOver, TableRoom, Tag } from '../Shared/ui/kit'
import { useKept } from '../Shared/ui/place'
import { ApplyFilters, useDraft } from '../Shared/ui/draft'
import { SortHeading, SortSelect } from '../Shared/lists/sorting'
import SheetExport from '../Shared/lists/SheetExport'
import { EXPECTED_HELP, EXPECTED_LABEL, useExpectedCosts } from '../Shared/expectedCosts'
import useWho from './useWho'
import { countOf, inOrder, money, nameOf, qty, showDate, showWhen, today } from './inventoryFields'

// Adjustments and transfers as they were posted, rebuilt by /inventory/postings
// from their stock lines. This is where everything posted before transfer
// orders and the new count sheet lives, so nothing earlier goes missing.

const WORDS = {
    adjustments: { one: 'adjustment', many: 'adjustments', title: 'Past adjustments', empty: 'No adjustment was posted in this range.', search: 'Search by number, place, product, reason or person' },
    transfers: { one: 'transfer', many: 'transfers', title: 'Earlier transfers', empty: 'No transfer without a transfer order was posted in this range.', search: 'Search by reference, place, product or person' },
}

const columnsFor = (kind, expected) => [
    { key: 'postingDate', label: 'Date', date: true, sortBy: (r) => `${r.postingDate}|${String(r.at || 0).padStart(15, '0')}` },
    { key: 'ref', label: 'Reference' },
    ...(kind === 'transfers' ? [{ key: 'from', label: 'From' }, { key: 'to', label: 'To' }] : [{ key: 'from', label: 'Place' }, { key: 'reason', label: 'Reason' }]),
    { key: 'count', label: 'Products', number: true },
    { key: 'value', label: kind === 'transfers' ? 'Value moved' : 'Value changed', number: true },
    ...(expected ? [{ key: 'expected', label: EXPECTED_LABEL, number: true }] : []),
    { key: 'by', label: 'Posted by' },
    ...(kind === 'transfers' ? [{ key: 'approvedBy', label: 'Approved by' }] : []),
]
const NEWEST = { key: 'postingDate', down: true }

const Detail = ({ kind, posting, expected, onOpenProduct, onMovements, onClose }) => {
    const isTransfer = kind === 'transfers'
    const who = useWho()
    return (
        <SlideOver
            wide
            title={posting.ref || (isTransfer ? `Transfer of ${showDate(posting.postingDate)}` : `Adjustment of ${showDate(posting.postingDate)}`)}
            subtitle={isTransfer ? `${posting.from || 'Unknown place'} to ${posting.to || 'unknown place'}` : posting.from}
            onClose={onClose}
            footer={<>{posting.ref && onMovements ? <Button onClick={() => onMovements(posting.ref)}>Show the stock lines</Button> : null}<Button onClick={onClose}>Close</Button></>}
        >
            <dl className='inv-facts'>
                <div><dt>Date</dt><dd>{showDate(posting.postingDate)}</dd></div>
                {isTransfer && posting.requestedBy ? <div><dt>Asked by</dt><dd>{who(posting.requestedBy)}</dd></div> : null}
                {isTransfer ? <div><dt>Approved by</dt><dd>{posting.approvedBy ? who(posting.approvedBy) : 'Posted without approval'}</dd></div> : null}
                {isTransfer && posting.approvedBy ? <div><dt>Approved at</dt><dd>{posting.approvedAt ? showWhen(posting.approvedAt) : 'Not recorded'}</dd></div> : null}
                <div><dt>Posted by</dt><dd>{posting.by ? who(posting.by) : '-'}</dd></div>
                <div><dt>Posted at</dt><dd>{posting.at ? showWhen(posting.at) : '-'}</dd></div>
                {posting.reason ? <div><dt>Reason</dt><dd>{posting.reason}</dd></div> : null}
                {posting.notes ? <div><dt>Notes</dt><dd>{posting.notes}</dd></div> : null}
                <div><dt>{isTransfer ? 'Value moved' : 'Value changed'}</dt><dd>{money(posting.value)}</dd></div>
                {expected ? <div title={EXPECTED_HELP}><dt>{EXPECTED_LABEL}</dt><dd>{money(expected)}</dd></div> : null}
                {posting.documentNos.length ? <div><dt>Stock lines</dt><dd>{posting.documentNos.slice(0, 12).join(', ')}{posting.documentNos.length > 12 ? ` and ${posting.documentNos.length - 12} more` : ''}</dd></div> : null}
            </dl>
            {!posting.ref ? <p className='ux-note'>Posted before references were kept. Its lines were grouped by who posted them, the day, the places and the time.</p> : null}
            <h3 className='ux-section inv-gap'>Products</h3>
            <TableRoom>
                <table className='ux-table'>
                    <thead><tr><th>Product</th>{isTransfer ? null : <th>Place</th>}{!isTransfer && posting.lines.some((l) => l.counted !== null) ? <><th className='is-number'>Records showed</th><th className='is-number'>Counted</th></> : null}<th className='is-number'>{isTransfer ? 'Quantity' : 'Change'}</th><th className='is-number'>Value</th></tr></thead>
                    <tbody>{posting.lines.map((l, i) => (
                        <tr key={`${l.productId}-${l.location}-${i}`}>
                            <td><button type='button' className='ux-row-button' onClick={() => onOpenProduct(l.productId)}>{nameOf(l.name, l.productId)}</button></td>
                            {isTransfer ? null : <td>{l.location}</td>}
                            {!isTransfer && posting.lines.some((x) => x.counted !== null) ? <><td className='is-number'>{l.system !== null ? qty(l.system) : '-'}</td><td className='is-number'>{l.counted !== null ? qty(l.counted) : '-'}</td></> : null}
                            <td className='is-number'>{isTransfer ? qty(l.quantity, l.unit) : <Tag tone={l.quantity < 0 ? 'warn' : 'good'}>{l.quantity > 0 ? '+' : ''}{qty(l.quantity, l.unit)}</Tag>}</td>
                            <td className='is-number'>{money(l.value)}</td>
                        </tr>
                    ))}</tbody>
                </table>
            </TableRoom>
        </SlideOver>
    )
}

// openRef: { ref, day } from a stock line. The list is narrowed to that day
// and reference, the posting opens, and onOpenRefDone(found) is told.
const Postings = ({ kind, ask, snap, backlog, onOpenProduct, onMovements, actions, openRef, onOpenRefDone }) => {
    const words = WORDS[kind]
    const expected = useExpectedCosts()
    const columns = useMemo(() => columnsFor(kind, expected.show), [kind, expected.show])
    const who = useWho()
    const [from, setFrom] = useKept(`${kind}.from`, backlog ? '2000-01-01' : today())
    const [to, setTo] = useKept(`${kind}.to`, today())
    const [place, setPlace] = useKept(`${kind}.place`, '')
    const [query, setQuery] = useKept(`${kind}.query`, '')
    const [sort, setSort] = useKept(`${kind}.sort`, NEWEST)
    const [openKey, setOpenKey] = useKept(`${kind}.open`, null)
    const [data, setData] = useState(null)
    const [failed, setFailed] = useState('')
    const [exporting, setExporting] = useState(false)
    const turn = useRef(0)
    const range = { from: backlog ? from : today(), to: backlog ? to : today() }
    // Dates and place wait for Apply filters, so a range is asked for once.
    // The search box stays instant; it already waits for typing to stop.
    const filterDraft = useDraft({ from: range.from, to: range.to, place })
    const draft = filterDraft.draft
    const badDates = !!draft.from && !!draft.to && draft.from > draft.to
    const applyFilters = () => { if (badDates) return; if (backlog) { setFrom(draft.from); setTo(draft.to) } setPlace(draft.place) }

    const load = async (more = false) => {
        const mine = turn.current + 1
        turn.current = mine
        setFailed('')
        const resp = await ask('inventory/postings', { kind, from: range.from, to: range.to, location: place, query, skip: more ? data.next : 0 })
        if (turn.current !== mine) return false
        if (resp?.err || !resp?.ok) { setFailed(resp?.mess || `${words.title} could not be loaded. Check the connection and try again.`); return false }
        setData(more ? { ...resp, postings: [...data.postings, ...resp.postings] } : resp)
        return resp.postings.length > 0
    }
    // The search runs on the server too, so it reaches every page; typing waits a moment first.
    useEffect(() => { const t = setTimeout(() => load(), query ? 350 : 0); return () => clearTimeout(t) }, [range.from, range.to, place, query]) // eslint-disable-line react-hooks/exhaustive-deps

    const asked = useRef(null)
    useEffect(() => {
        if (!openRef) return
        asked.current = openRef
        if (backlog && openRef.day) { setFrom(openRef.day); setTo(openRef.day) }
        setPlace('')
        setQuery(openRef.ref)
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [openRef])
    useEffect(() => {
        const want = asked.current
        if (!want || !data || query !== want.ref) return
        asked.current = null
        const hit = data.postings.find((p) => p.ref === want.ref)
        if (hit) setOpenKey(hit.key)
        onOpenRefDone?.(!!hit)
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [data])

    const rows = useMemo(() => (data ? inOrder(data.postings.map((p) => ({ ...p, count: p.lines.length })), sort, columns) : []), [data, sort, columns])
    const open = openKey && data ? data.postings.find((p) => p.key === openKey) : null

    return (
        <>
            <div className='ux-toolbar inv-postings-bar'>
                <SearchBox label={`Search ${words.many}`} placeholder={words.search} value={query} onChange={(e) => setQuery(e.target.value)} />
                <Field label='From'><input type='date' value={draft.from} disabled={!backlog} max={draft.to} onChange={(e) => filterDraft.set('from', e.target.value)} /></Field>
                <Field label='To'><input type='date' value={draft.to} disabled={!backlog} min={draft.from} max={today()} onChange={(e) => filterDraft.set('to', e.target.value)} /></Field>
                <Field label='Place'><select value={draft.place} onChange={(e) => filterDraft.set('place', e.target.value)}><option value=''>Every place</option>{(snap.places || []).map((p) => <option key={p.name} value={p.name}>{p.name}</option>)}</select></Field>
                <ApplyFilters changed={filterDraft.changed && !badDates} onApply={applyFilters} clearable={!!place} onClear={() => setPlace('')} />
                {badDates ? <span className='ux-pending' role='status'>The From date is after the To date. Pick an earlier From date.</span> : null}
                <span className='ux-phone-only'><SortSelect label='Order' columns={columns} sort={sort} onSort={setSort} /></span>
                <span className='ux-push' />
                {data?.postings.length ? <Button onClick={() => setExporting(true)}>Export</Button> : null}
                {actions}
            </div>
            {!backlog ? <p className='ux-note'>Without backlog access only today is shown.</p> : null}
            {failed && data ? <div className='ux-message'><Notice tone='warn' title='Not refreshed'>{failed}</Notice></div> : null}
            {data?.capped ? <div className='ux-message'><Notice tone='warn' title='Only the latest 60,000 stock lines were read'>Choose a shorter range to see older ones.</Notice></div> : null}
            {failed && !data ? <LoadFailed onRetry={() => load()}>{failed}</LoadFailed> : !data ? <Loading label={`Loading ${words.many}`} rows={5} /> : (
                <Card flush title={words.title} description={`${countOf(data.total, words.one, words.many)}, ${showDate(data.from)} to ${showDate(data.to)}, newest first.`}>
                    {rows.length ? (
                        <Paged rows={rows} label={words.many} size={25} keepAs={`${kind}.page`} resetKey={`${sort.key}|${sort.down}|${range.from}|${range.to}|${place}|${query}`} more={data.more} onMore={() => load(true)}>{(page) => (
                            <table className='ux-table'>
                                <thead><tr>{columns.map((c) => <SortHeading key={c.key} column={c} sort={sort} onSort={setSort} className={c.number ? 'is-number' : undefined} />)}</tr></thead>
                                <tbody>{page.map((p) => (
                                    <tr key={p.key}>
                                        <td><span className='ux-date'>{showDate(p.postingDate)}</span></td>
                                        <td><button type='button' className='ux-row-button' onClick={() => setOpenKey(p.key)}>{p.ref || 'No reference'}</button></td>
                                        <td>{p.from || '-'}</td>
                                        <td>{kind === 'transfers' ? (p.to || '-') : (p.reason || '-')}</td>
                                        <td className='is-number'>{p.count}</td>
                                        <td className='is-number'>{money(p.value)}</td>
                                        {expected.show ? <td className='is-number'>{p.ref && expected.ref(p.ref) ? money(expected.ref(p.ref)) : '-'}</td> : null}
                                        <td>{p.by ? who(p.by) : '-'}</td>
                                        {kind === 'transfers' ? <td>{p.approvedBy ? <>{who(p.approvedBy)}{p.approvedAt ? <small className='inv-sub'>{showWhen(p.approvedAt)}</small> : null}</> : '-'}</td> : null}
                                    </tr>
                                ))}</tbody>
                            </table>
                        )}</Paged>
                    ) : <Empty>{query || place ? 'Nothing matches. Clear the search or the place.' : words.empty}</Empty>}
                </Card>
            )}
            {open ? <Detail expected={expected.ref(open?.ref)} kind={kind} posting={open} onOpenProduct={(id) => { setOpenKey(null); onOpenProduct(id) }} onMovements={onMovements ? (ref) => { setOpenKey(null); onMovements(ref) } : null} onClose={() => setOpenKey(null)} /> : null}
            {exporting && data ? (
                <SheetExport
                    title={`Export ${words.many}`}
                    file={`${words.many} ${data.from} to ${data.to}`}
                    choices={[
                        { key: 'list', sheet: words.title, label: words.title, note: `${countOf(rows.length, words.one, words.many)} loaded, one row each.`, make: () => ({ columns: [{ name: 'postingDate', heading: 'Date', type: 'date' }, { name: 'ref', heading: 'Reference' }, { name: 'from', heading: kind === 'transfers' ? 'From' : 'Place' }, ...(kind === 'transfers' ? [{ name: 'to', heading: 'To' }] : [{ name: 'reason', heading: 'Reason' }]), { name: 'count', heading: 'Products', type: 'number' }, { name: 'value', heading: 'Value', type: 'number' }, ...(expected.show ? [{ name: 'expected', heading: EXPECTED_LABEL, type: 'number' }] : []), { name: 'by', heading: 'Posted by' }, ...(kind === 'transfers' ? [{ name: 'requestedBy', heading: 'Asked by' }, { name: 'approvedBy', heading: 'Approved by' }, { name: 'approvedAt', heading: 'Approved at' }] : [])], rows: rows.map((p) => ({ ...p, expected: p.ref ? expected.ref(p.ref) : 0, by: who(p.by), requestedBy: who(p.requestedBy), approvedBy: who(p.approvedBy), approvedAt: p.approvedAt ? showWhen(p.approvedAt) : '' })) }) },
                        { key: 'lines', sheet: 'Products', label: 'Every product line', note: 'One row per product in each one.', make: () => ({ columns: [{ name: 'postingDate', heading: 'Date', type: 'date' }, { name: 'ref', heading: 'Reference' }, { name: 'from', heading: kind === 'transfers' ? 'From' : 'Place' }, { name: 'to', heading: 'To' }, { name: 'productId', heading: 'Product ID' }, { name: 'name', heading: 'Product' }, { name: 'quantity', heading: 'Quantity', type: 'number' }, { name: 'value', heading: 'Value', type: 'number' }, { name: 'by', heading: 'Posted by' }], rows: rows.flatMap((p) => p.lines.map((l) => ({ ...l, postingDate: p.postingDate, ref: p.ref, from: kind === 'transfers' ? p.from : l.location, to: p.to, by: who(p.by) }))) }) },
                    ]}
                    onClose={() => setExporting(false)}
                />
            ) : null}
        </>
    )
}

export default Postings
