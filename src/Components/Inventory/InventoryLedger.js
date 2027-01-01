import { useEffect, useMemo, useRef, useState } from 'react'
import { Button, Card, Check, Dialog, Empty, Field, LoadFailed, Loading, Notice, Paged, PickMany, SearchBox, Stat, Tag } from '../Shared/ui/kit'
import { useKept } from '../Shared/ui/place'
import { SortHeading, SortSelect } from '../Shared/lists/sorting'
import SheetExport from '../Shared/lists/SheetExport'
import { generatePDF } from '../../utils/exportUtils'
import { EXPECTED_HELP, EXPECTED_LABEL, useExpectedCosts } from '../Shared/expectedCosts'
import useWho from './useWho'
import { countOf, inOrder, matches, money, nameOf, qty, round2, showDate, today } from './inventoryFields'
import { glMissingText } from '../../Resources/glLink'

// The old Overview's filters, tiles and transactions table, read from
// /inventory/ledger. The tiles always count every kind of movement, so that
// opening stock plus the movements is closing stock; the type filter narrows
// the table only.

const TYPES = [
    ['Purchase', 'Purchases'],
    ['Sales', 'Sales'],
    ['Transfer Receipt', 'Transfers in'],
    ['Transfer Shipment', 'Transfers out'],
    ['Positive Entry', 'Adjustments up'],
    ['Nagative Entry', 'Adjustments down'],
    ['Damage/Loss', 'Damage and loss'],
    ['Production', 'Production'],
]

const COLUMNS = [
    { key: 'postingDate', label: 'Date', date: true, sortBy: (r) => `${r.postingDate}|${String(r.createdAt || 0).padStart(15, '0')}|${r._id}` },
    { key: 'label', label: 'Type' },
    { key: 'documentNo', label: 'Document no' },
    { key: 'name', label: 'Product' },
    { key: 'location', label: 'Place' },
    { key: 'baseQuantity', label: 'Quantity', number: true },
    { key: 'running', label: 'Running total', number: true },
    { key: 'balance', label: 'Balance at the place', number: true },
    { key: 'unitCost', label: 'Unit cost', number: true },
    { key: 'unitSales', label: 'Sales price', number: true },
    { key: 'totalCost', label: 'Total cost', number: true, sortBy: (r) => Math.abs(r.totalCost) },
    { key: 'expected', label: EXPECTED_LABEL, number: true },
    { key: 'totalSales', label: 'Total sales', number: true, sortBy: (r) => Math.abs(r.totalSales) },
    { key: 'reference', label: 'Reference' },
    { key: 'by', label: 'By' },
]
const NEWEST = { key: 'postingDate', down: true }

// What each tile adds up, from the stock report buckets.
const TILES = {
    opening: { title: 'Opening stock', qty: ['openingQty'], cost: ['openingCost'] },
    purchases: { title: 'Purchases', qty: ['purchasedQty'], cost: ['purchaseCost'] },
    sales: { title: 'Sales', qty: ['soldQty'], cost: ['costOfGoodsSold'], value: ['salesValue'] },
    transfers: { title: 'Transfers', qty: ['transferInQty', 'transferOutQty'], cost: ['transferInCost', 'transferOutCost'] },
    adjustments: { title: 'Adjustments', qty: ['positiveAdjustmentQty', 'negativeAdjustmentQty'], cost: ['positiveAdjustmentCost', 'negativeAdjustmentCost'] },
    other: { title: 'Production and losses', qty: ['damagedQty', 'productionConsumptionQty', 'productionOutputQty', 'productionVarianceQty', 'unsortedQty'], cost: ['damagedCost', 'productionConsumptionCost', 'productionOutputCost', 'productionVarianceCost', 'unsortedCost'] },
    closing: { title: 'Closing stock', qty: ['systemClosingQty'], cost: ['systemClosingCost'] },
}
const sumOf = (row, keys) => round2(keys.reduce((sum, k) => sum + (Number(row?.[k]) || 0), 0))
const signed = (n) => `${n > 0 ? '+' : ''}${qty(n)}`
const pct = (part, whole) => (whole ? `${round2((part / whole) * 100)}%` : '-')

// Other lines show their cost without a sign, since the quantity says which
// way it went. A correction has no quantity, so its sign has to be shown.
const costOf = (l) => (l.documentType === 'Cost Correction' || l.documentType === 'Landed Cost' ? l.totalCost : Math.abs(l.totalCost))
const monthStart = () => `${today().slice(0, 8)}01`

/** Per product, with each place under it, for one tile. */
const breakdownOf = (rows, tile, expectedAt) => {
    const spec = TILES[tile]
    const byProduct = new Map()
    rows.forEach((r) => {
        const quantity = sumOf(r, spec.qty)
        const cost = sumOf(r, spec.cost)
        const value = spec.value ? Math.abs(sumOf(r, spec.value)) : 0
        if (!quantity && !cost && !value) return
        const p = byProduct.get(r.productId) || { productId: r.productId, name: r.name, unit: r.unit, quantity: 0, cost: 0, value: 0, expected: 0, places: [] }
        p.quantity = round2(p.quantity + quantity)
        p.cost = round2(p.cost + cost)
        p.value = round2(p.value + value)
        const expected = expectedAt(r.productId, r.location)
        p.expected = round2(p.expected + expected)
        p.places.push({ location: r.location, quantity, cost, value, expected })
        byProduct.set(r.productId, p)
    })
    const list = [...byProduct.values()].sort((a, b) => Math.abs(b.quantity) - Math.abs(a.quantity))
    const total = list.reduce((t, p) => ({ quantity: round2(t.quantity + p.quantity), cost: round2(t.cost + p.cost), value: round2(t.value + p.value), expected: round2(t.expected + p.expected) }), { quantity: 0, cost: 0, value: 0, expected: 0 })
    return { list, total }
}

const Breakdown = ({ tile, expectedAt, rows, range, places, company, onOpenProduct, onClose }) => {
    const spec = TILES[tile]
    const { list, total } = useMemo(() => breakdownOf(rows, tile, expectedAt || (() => 0)), [rows, tile, expectedAt])
    const [busy, setBusy] = useState(false)
    const withValue = !!spec.value
    const unit = (q, c) => (q ? money(Math.abs(c / q)) : '-')
    const pdf = async () => {
        setBusy(true)
        try {
            const flat = []
            list.forEach((p) => {
                flat.push({ name: nameOf(p.name, p.productId), quantity: signed(p.quantity), value: withValue ? money(p.value) : '', unit: unit(p.quantity, p.cost), cost: money(p.cost) })
                p.places.forEach((l) => flat.push({ name: `    ${l.location}`, quantity: signed(l.quantity), value: withValue ? money(l.value) : '', unit: unit(l.quantity, l.cost), cost: money(l.cost) }))
            })
            flat.push({ name: 'Total', quantity: signed(total.quantity), value: withValue ? money(total.value) : '', unit: unit(total.quantity, total.cost), cost: money(total.cost) })
            await generatePDF(flat, [
                { name: 'Product', reference: 'name' },
                { name: 'Quantity', reference: 'quantity', numeric: true },
                ...(withValue ? [{ name: 'Sales value', reference: 'value', numeric: true }] : []),
                { name: 'Unit cost', reference: 'unit', numeric: true },
                { name: 'Total cost', reference: 'cost', numeric: true },
            ], company, `${showDate(range.from)} to ${showDate(range.to)}`, `${spec.title} by product`, places.length ? { Places: places.join(', ') } : {})
        } finally {
            setBusy(false)
        }
    }
    return (
        <Dialog wide title={`${spec.title} by product`} onClose={onClose} footer={<><Button onClick={onClose}>Close</Button><Button variant='primary' disabled={busy || !list.length} onClick={pdf}>{busy ? 'Making the PDF...' : 'Download as PDF'}</Button></>}>
            <p className='ux-muted'>{showDate(range.from)} to {showDate(range.to)}{places.length ? `, at ${places.join(', ')}` : ', every place'}. Costs are what each line was posted at.</p>
            {list.length ? (
                <div className='inv-breakdown'>
                    <table className='ux-table'>
                        <thead><tr><th>Product and place</th><th className='is-number'>Quantity</th><th className='is-number'>Share</th>{withValue ? <><th className='is-number'>Sales value</th><th className='is-number'>Share of sales</th></> : null}<th className='is-number'>Unit cost</th><th className='is-number'>Total cost</th>{expectedAt ? <th className='is-number' title={EXPECTED_HELP}>{EXPECTED_LABEL}</th> : null}<th className='is-number'>Share of cost</th></tr></thead>
                        <tbody>
                            {list.map((p) => [
                                <tr key={p.productId} className='inv-strong'>
                                    <td><button type='button' className='ux-row-button' onClick={() => onOpenProduct(p.productId)}>{nameOf(p.name, p.productId)}</button></td>
                                    <td className='is-number'>{signed(p.quantity)}{p.unit ? ` ${p.unit}` : ''}</td>
                                    <td className='is-number'>{pct(p.quantity, total.quantity)}</td>
                                    {withValue ? <><td className='is-number'>{money(p.value)}</td><td className='is-number'>{pct(p.value, total.value)}</td></> : null}
                                    <td className='is-number'>{unit(p.quantity, p.cost)}</td>
                                    <td className='is-number'>{money(p.cost)}</td>
                                    {expectedAt ? <td className='is-number'>{p.expected ? money(p.expected) : '-'}</td> : null}
                                    <td className='is-number'>{pct(p.cost, total.cost)}</td>
                                </tr>,
                                ...(p.places.length > 1 || p.places[0]?.location ? p.places.map((l) => (
                                    <tr key={`${p.productId}|${l.location}`} className='inv-sub-row'>
                                        <td>{l.location || 'No place'}</td>
                                        <td className='is-number'>{signed(l.quantity)}</td>
                                        <td className='is-number'>{pct(l.quantity, p.quantity)}</td>
                                        {withValue ? <><td className='is-number'>{money(l.value)}</td><td /></> : null}
                                        <td className='is-number'>{unit(l.quantity, l.cost)}</td>
                                        <td className='is-number'>{money(l.cost)}</td>
                                        {expectedAt ? <td className='is-number'>{l.expected ? money(l.expected) : '-'}</td> : null}
                                        <td />
                                    </tr>
                                )) : []),
                            ])}
                        </tbody>
                        <tfoot><tr><th>Total</th><th className='is-number'>{signed(total.quantity)}</th><th className='is-number'>100%</th>{withValue ? <><th className='is-number'>{money(total.value)}</th><th className='is-number'>100%</th></> : null}<th className='is-number'>{unit(total.quantity, total.cost)}</th><th className='is-number'>{money(total.cost)}</th>{expectedAt ? <th className='is-number'>{money(total.expected)}</th> : null}<th className='is-number'>100%</th></tr></tfoot>
                    </table>
                </div>
            ) : <Empty>Nothing of this kind in the range.</Empty>}
        </Dialog>
    )
}

const InventoryLedger = ({ ask, snap, may, backlog, company, waiting, highlight, onHighlightDone, onOpenProduct, onOpenReference, onOpenTab }) => {
    const who = useWho()
    const expected = useExpectedCosts()
    const firstDay = backlog ? monthStart() : today()
    const [from, setFrom] = useKept('led.from', firstDay)
    const [to, setTo] = useKept('led.to', today())
    const [places, setPlaces] = useKept('led.places', [])
    const [types, setTypes] = useKept('led.types', [])
    const [ids, setIds] = useKept('led.ids', [])
    const [query, setQuery] = useKept('led.query', '')
    const [sort, setSort] = useKept('led.sort', NEWEST)
    const [onlyTwins, setOnlyTwins] = useKept('led.twins', false)
    const [data, setData] = useState(null)
    const [failed, setFailed] = useState('')
    const [loading, setLoading] = useState(false)
    const [tile, setTile] = useState('')
    const [picked, setPicked] = useState([])
    const [removing, setRemoving] = useState(null)
    const [progress, setProgress] = useState(null)
    const [problem, setProblem] = useState('')
    const [exporting, setExporting] = useState(false)
    const [printing, setPrinting] = useState(false)
    const turn = useRef(0)
    const shownRange = { from: backlog ? from : today(), to: backlog ? to : today() }

    const load = async (body = { from: shownRange.from, to: shownRange.to, locations: places, types, productIds: ids }) => {
        const mine = turn.current + 1
        turn.current = mine
        setLoading(true)
        setFailed('')
        const resp = await ask('inventory/ledger', body)
        if (turn.current !== mine) return
        setLoading(false)
        if (resp?.err || !resp?.ok) setFailed(resp?.mess || 'The transactions could not be loaded. Check the connection and try again.')
        else { setData(resp); setPicked([]) }
    }
    useEffect(() => { load() }, []) // eslint-disable-line react-hooks/exhaustive-deps
    // Opened from a ledger entry: the dates around it, then the line itself.
    useEffect(() => {
        if (!highlight?.id) return
        setFrom(highlight.from); setTo(highlight.to); setPlaces([]); setTypes([]); setIds([]); setQuery(''); setOnlyTwins(false); setSort(NEWEST)
        load({ from: highlight.from, to: highlight.to, locations: [], types: [], productIds: [] })
    }, [highlight?.id]) // eslint-disable-line react-hooks/exhaustive-deps

    const reset = () => {
        setFrom(firstDay); setTo(today()); setPlaces([]); setTypes([]); setIds([]); setQuery(''); setOnlyTwins(false)
        load({ from: firstDay, to: today(), locations: [], types: [], productIds: [] })
    }

    const lines = useMemo(() => {
        if (!data) return []
        const kept = data.lines.map((l) => ({ ...l, expected: expected.line(l._id) })).filter((l) => (!onlyTwins || l.twins) && matches({ search: `${l.name} ${l.productId} ${l.location} ${l.postingDate} ${showDate(l.postingDate)} ${l.reference} ${l.documentNo} ${l.label} ${l.by}` }, query))
        return inOrder(kept, sort, COLUMNS)
        // expected is remade on every render; waiting changes when its figures do.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [data, onlyTwins, query, sort, expected.waiting])
    const columns = COLUMNS.filter((c) => c.key !== 'expected' || expected.show)
    // The days and products here are the ones the tiles add up, unless places
    // or products were chosen, which the daily figures do not split by.
    const spread = expected.show && data && !places.length && !ids.length ? expected.between(data.from, data.to) : null
    // For the breakdown behind a tile: closing stock by place, and the rest
    // from the lines of that kind. Opening stock is from before the range.
    const expectedAt = useMemo(() => {
        if (!expected.show || !data || tile === 'opening' || !tile) return null
        if (tile === 'closing') return data.to === today() ? expected.place : null
        if (types.length) return null
        const kinds = { purchases: (l) => l.entryType === 'Purchase', sales: (l) => l.entryType === 'Sales', transfers: (l) => /transfer/i.test(l.documentType), adjustments: (l) => /adjustment/i.test(l.documentType), other: (l) => /damage|consumption|output|variance/i.test(l.entryType) }
        const sums = new Map()
        data.lines.filter(kinds[tile]).forEach((l) => { const key = `${l.productId}|${l.location}`; sums.set(key, round2((sums.get(key) || 0) + expected.line(l._id))) })
        return (id, place) => sums.get(`${id}|${place}`) || 0
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [expected.show, expected.waiting, data, tile, types.length])
    const expectedRow = (amount) => (amount ? [[EXPECTED_LABEL, money(amount)]] : [])
    const twins = data ? data.lines.filter((l) => l.twins) : []
    const extras = data ? data.lines.filter((l) => l.extraCopy) : []
    const pickable = lines.filter((l) => l.twins)
    const pickedSet = new Set(picked)
    const allPicked = pickable.length > 0 && pickable.every((l) => pickedSet.has(l._id))

    // Once the days around the linked line are in and it is not among them,
    // say so; a silent list leaves the person looking for it.
    useEffect(() => {
        if (!highlight?.id || !data || data.from !== highlight.from || data.to !== highlight.to) return
        if (data.lines.some((l) => l._id === highlight.id)) return
        setProblem(glMissingText('stock line'))
        onHighlightDone?.()
    }, [highlight?.id, data]) // eslint-disable-line react-hooks/exhaustive-deps
    useEffect(() => {
        if (!highlight?.id || !data) return
        const row = document.querySelector(`[data-line="${highlight.id}"]`)
        if (row) { row.scrollIntoView({ block: 'center', behavior: 'smooth' }); onHighlightDone?.() }
    })

    const removeLines = async (list) => {
        setProblem('')
        setProgress({ done: 0, total: list.length })
        for (let i = 0; i < list.length; i += 1) {
            // One at a time: each removal checks again that its twin is still there.
            const resp = await ask('inventory/removeDuplicate', { lineId: list[i]._id }) // eslint-disable-line no-await-in-loop
            if (resp?.err || !resp?.ok) {
                setProblem(`${i ? `${countOf(i, 'copy was', 'copies were')} removed, then ` : ''}${list[i].name} on ${showDate(list[i].postingDate)} was not: ${resp?.mess || 'the server did not answer.'}`)
                break
            }
            setProgress({ done: i + 1, total: list.length })
        }
        setProgress(null)
        setRemoving(null)
        load()
    }

    if (failed && !data) return <LoadFailed onRetry={() => load()}>{failed}</LoadFailed>
    if (!data) return <Loading label='Loading the transactions' rows={5} />

    const T = data.totals
    const open = data.mayBreakdown ? (key) => () => setTile(key) : () => undefined
    const transfersNet = sumOf(T, TILES.transfers.cost)
    const adjustNet = sumOf(T, TILES.adjustments.cost)
    const otherQty = sumOf(T, TILES.other.qty)
    const productOptions = (snap.products || []).filter((p) => (p.type || 'goods') === 'goods').map((p) => [p.i_d, nameOf(p.name, p.i_d)])
    const exportRows = () => ({
        columns: [
            { name: 'postingDate', heading: 'Date', type: 'date' }, { name: 'label', heading: 'Type' }, { name: 'documentNo', heading: 'Line' }, { name: 'name', heading: 'Product' }, { name: 'productId', heading: 'Product ID' },
            { name: 'location', heading: 'Place' }, { name: 'baseQuantity', heading: 'Quantity', type: 'number' }, { name: 'running', heading: 'Running total', type: 'number' }, { name: 'balance', heading: 'Balance at the place', type: 'number' },
            { name: 'unitCost', heading: 'Unit cost', type: 'number' }, { name: 'unitSales', heading: 'Sales price', type: 'number' }, { name: 'totalCost', heading: 'Total cost', type: 'number' }, ...(expected.show ? [{ name: 'expected', heading: EXPECTED_LABEL, type: 'number' }] : []),
            { name: 'totalSales', heading: 'Total sales', type: 'number' }, { name: 'reference', heading: 'Reference' }, { name: 'by', heading: 'By' },
        ],
        rows: lines.map((l) => ({ ...l, by: who(l.by), totalCost: costOf(l), totalSales: Math.abs(l.totalSales), unitSales: l.unitSales ?? '' })),
    })

    // The lines as filtered and ordered on screen, on the shared PDF design.
    // Running total and sales price stay in the spreadsheet export: fifteen
    // columns do not fit a printed page.
    const downloadPdf = async () => {
        setPrinting(true)
        try {
            const sign = (n) => (Number(n) > 0 ? `+${n}` : String(n ?? ''))
            const rows = lines.map((l) => ({
                date: showDate(l.postingDate), label: l.label || '', documentNo: l.documentNo || '', product: nameOf(l.name, l.productId), location: l.location || '',
                quantity: sign(l.baseQuantity), balance: String(l.balance ?? ''), unitCost: money(l.unitCost), totalCost: money(costOf(l)), expected: l.expected ? money(l.expected) : '', totalSales: l.totalSales ? money(Math.abs(l.totalSales)) : '', by: who(l.by),
            }))
            await generatePDF(rows, [
                { name: 'Date', reference: 'date' }, { name: 'Type', reference: 'label' }, { name: 'Line', reference: 'documentNo' }, { name: 'Product', reference: 'product' }, { name: 'Place', reference: 'location' },
                { name: 'Quantity', reference: 'quantity', numeric: true }, { name: 'Balance at the place', reference: 'balance', numeric: true }, { name: 'Unit cost', reference: 'unitCost', numeric: true },
                { name: 'Total cost', reference: 'totalCost', numeric: true }, ...(expected.show ? [{ name: EXPECTED_LABEL, reference: 'expected', numeric: true }] : []), { name: 'Total sales', reference: 'totalSales', numeric: true }, { name: 'By', reference: 'by' },
            ], company, `${showDate(data.from)} to ${showDate(data.to)}`, 'Stock transactions', places.length ? { Places: places.join(', ') } : {})
        } finally {
            setPrinting(false)
        }
    }

    return (
        <section className='inv-ledger' aria-label='Stock movements for a period'>
            <Card>
                <div className='inv-fields inv-ledger-filters'>
                    <Field label='From' hint={backlog ? '' : 'Without backlog access only today can be shown.'}><input type='date' value={shownRange.from} disabled={!backlog} max={shownRange.to} onChange={(e) => setFrom(e.target.value)} /></Field>
                    <Field label='To'><input type='date' value={shownRange.to} disabled={!backlog} min={shownRange.from} max={today()} onChange={(e) => setTo(e.target.value)} /></Field>
                    <PickMany label='Place' options={(snap.places || []).map((p) => [p.name, p.name])} value={places} onChange={setPlaces} all='Every place' />
                    <PickMany label='Type' options={TYPES} value={types} onChange={setTypes} all='Every type' />
                    <PickMany label='Product' options={productOptions} value={ids} onChange={setIds} all='Every product' />
                </div>
                <div className='ux-toolbar inv-ledger-actions'>
                    <Button variant='primary' disabled={loading} onClick={() => load()}>{loading ? 'Loading...' : 'Apply filters'}</Button>
                    <Button disabled={loading} onClick={reset}>Reset</Button>
                    <Button disabled={loading} onClick={() => load()}>Refresh</Button>
                    <span className='ux-muted ux-push'>Showing {showDate(data.from)} to {showDate(data.to)}{data.limited ? ', today only' : ''}</span>
                </div>
                {failed ? <Notice tone='warn' title='Not refreshed'>{failed} The figures below are from the last load.</Notice> : null}
            </Card>

            <div className='ux-stats inv-tiles'>
                <Stat label='Opening stock' value={qty(T.openingQty)} rows={[['Cost', money(T.openingCost)]]} onOpen={open('opening')} openLabel={data.mayBreakdown ? 'Show by product' : undefined} />
                <Stat label='Purchases' value={signed(T.purchasedQty)} tone='good' rows={[['Cost', money(T.purchaseCost)]]} onOpen={open('purchases')} openLabel='Show by product' />
                <Stat label='Sales' value={signed(T.soldQty)} rows={[['Sales value', money(Math.abs(T.salesValue))], ['Cost of goods sold', money(Math.abs(T.costOfGoodsSold))], ...expectedRow(spread?.sales)]} onOpen={open('sales')} openLabel='Show by product' />
                <Stat label='Transfers' value={`${signed(T.transferInQty)} / ${signed(T.transferOutQty)}`} note={waiting ? `${countOf(waiting, 'order waits', 'orders wait')} for approval` : 'In / out'} tone={waiting ? 'warn' : ''} rows={[['In', money(T.transferInCost)], ['Out', money(Math.abs(T.transferOutCost))], ['Net', money(transfersNet)]]} onOpen={open('transfers')} openLabel='Show by product' />
                <Stat label='Adjustments' value={`${signed(T.positiveAdjustmentQty)} / ${signed(T.negativeAdjustmentQty)}`} note='Up / down' rows={[['Up', money(T.positiveAdjustmentCost)], ['Down', money(Math.abs(T.negativeAdjustmentCost))], ['Net', money(adjustNet)]]} onOpen={open('adjustments')} openLabel='Show by product' />
                <Stat label='Production and losses' value={signed(otherQty)} rows={[['Damage and loss', money(Math.abs(T.damagedCost))], ['Made', money(T.productionOutputCost)], ['Used up', money(Math.abs(T.productionConsumptionCost))], ...expectedRow(spread && spread.loss + spread.making)]} onOpen={open('other')} openLabel='Show by product' />
                <Stat label='Closing stock' value={qty(T.systemClosingQty)} tone={T.systemClosingQty < 0 ? 'bad' : ''} rows={[['Cost', money(T.systemClosingCost)], ['Average cost', T.systemClosingQty > 0 ? money(T.systemClosingCost / T.systemClosingQty) : '-'], ...expectedRow(spread && data.to === today() ? expected.stock() : 0)]} onOpen={open('closing')} openLabel='Show by product' />
                <Stat label='Lines entered twice' value={countOf(twins.length, 'line', 'lines')} tone={twins.length ? 'warn' : ''} note={twins.length ? `${countOf(extras.length, 'extra copy', 'extra copies')}` : 'None in this range'} onOpen={twins.length ? () => setOnlyTwins(!onlyTwins) : undefined} openLabel={onlyTwins ? 'Show every line' : 'Show only these'} />
            </div>
            <div className='inv-ledger-notes'>
                {waiting ? <Notice tone='warn' title={`${countOf(waiting, 'transfer order waits', 'transfer orders wait')} for approval`} action={<Button small onClick={() => onOpenTab('transfers', { status: 'requested' })}>{may.approve ? 'Review the requests' : 'See the requests'}</Button>}>Stock moves only once each one is approved.</Notice> : null}
                {types.length ? <p className='ux-note'>The tiles count every type, so opening stock plus the movements gives closing stock. The type filter narrows the table below.</p> : null}
                {!data.mayBreakdown ? <p className='ux-note'>The breakdown by product behind each tile needs the Export inventory report permission.</p> : null}
            </div>

            <Card
                flush
                title='Transactions'
                description={`${countOf(lines.length, 'line', 'lines')}${onlyTwins ? ' entered twice' : ''}, ${showDate(data.from)} to ${showDate(data.to)}.`}
                actions={(
                    <>
                        {data.mayClean && picked.length ? <Button small variant='danger' disabled={!!progress} onClick={() => setRemoving({ list: lines.filter((l) => pickedSet.has(l._id)), what: 'picked' })}>Remove the {countOf(picked.length, 'chosen copy', 'chosen copies')}</Button> : null}
                        {data.mayClean && extras.length ? <Button small disabled={!!progress} onClick={() => setRemoving({ list: extras, what: 'extras' })}>Remove every extra copy ({extras.length})</Button> : null}
                        {may.export || may.admin ? <Button small disabled={!lines.length || printing} onClick={downloadPdf}>{printing ? 'Making the PDF...' : 'Download as PDF'}</Button> : null}
                        {may.export || may.admin ? <Button small disabled={!lines.length} onClick={() => setExporting(true)}>Export</Button> : null}
                    </>
                )}
            >
                <div className='ux-toolbar inv-ledger-search'>
                    <SearchBox label='Search the lines' placeholder='Order, product, date, place, reference or line number' value={query} onChange={(e) => setQuery(e.target.value)} />
                    {twins.length ? <Check label='Only lines entered twice' checked={onlyTwins} onChange={(e) => setOnlyTwins(e.target.checked)} /> : null}
                    <span className='ux-phone-only'><SortSelect label='Order' columns={COLUMNS} sort={sort} onSort={setSort} /></span>
                    {progress ? <span className='ux-muted ux-push' role='status'>Removing {progress.done} of {progress.total}...</span> : null}
                </div>
                {problem ? <div className='ux-message'><Notice tone='warn' title='Stopped'>{problem}</Notice></div> : null}
                {data.capped ? <div className='ux-message'><Notice tone='warn' title='Only the latest 20,000 lines are shown'>Choose a shorter range, a place or a product to see all of them.</Notice></div> : null}
                {lines.length ? (
                    <Paged rows={lines} label='lines' size={25} sizes={[250, 500]} keepAs='led.page' resetKey={`${query}|${onlyTwins}|${sort.key}|${sort.down}|${data.from}|${data.to}`} show={highlight?.id ? { find: (l) => l._id === highlight.id } : undefined}>{(page) => (
                        <table className='ux-table inv-ledger-table'>
                            <thead>
                                <tr>
                                    {data.mayClean && pickable.length ? <th className='inv-pick'><input type='checkbox' aria-label='Choose every line entered twice' checked={allPicked} onChange={() => setPicked(allPicked ? [] : pickable.map((l) => l._id))} /></th> : null}
                                    {columns.map((c) => <SortHeading key={c.key} column={c} sort={sort} onSort={setSort} className={c.number ? 'is-number' : undefined} />)}
                                    {data.mayClean && pickable.length ? <th><span className='ux-visually-hidden'>Remove</span></th> : null}
                                </tr>
                            </thead>
                            <tbody>{page.map((l) => {
                                const go = onOpenReference(l)
                                return (
                                    <tr key={l._id} data-line={l._id} className={l._id === highlight?.id ? 'is-found' : l.twins ? 'is-changed' : undefined}>
                                        {data.mayClean && pickable.length ? <td className='inv-pick'>{l.twins ? <input type='checkbox' aria-label={`Choose ${l.name} on ${showDate(l.postingDate)}`} checked={pickedSet.has(l._id)} onChange={() => setPicked((was) => (pickedSet.has(l._id) ? was.filter((k) => k !== l._id) : [...was, l._id]))} /> : null}</td> : null}
                                        <td><span className='ux-date'>{showDate(l.postingDate)}</span></td>
                                        <td>{l.label}{l.twins ? <> <Tag tone='warn'>{l.twins} copies</Tag></> : null}</td>
                                        <td>{l.documentNo ? (go ? <button type='button' className='ux-row-button' title='Open the document this line came from' onClick={go}>{l.documentNo}</button> : l.documentNo) : '-'}</td>
                                        <td><button type='button' className='ux-row-button' onClick={() => onOpenProduct(l.productId)}>{nameOf(l.name, l.productId)}</button></td>
                                        <td>{l.location || '-'}</td>
                                        <td className='is-number'>{l.baseQuantity < 0 ? <span className='inv-out'>{signed(l.baseQuantity)}</span> : <span className='inv-in'>{signed(l.baseQuantity)}</span>}</td>
                                        <td className='is-number'>{qty(l.running)}</td>
                                        <td className='is-number'>{l.balance < 0 ? <Tag tone='bad'>{qty(l.balance)}</Tag> : qty(l.balance)}</td>
                                        <td className='is-number'>{l.unitCost ? money(l.unitCost) : '-'}</td>
                                        <td className='is-number'>{l.unitSales !== null ? money(l.unitSales) : '-'}</td>
                                        <td className='is-number'>{l.totalCost ? money(Math.abs(l.totalCost)) : '-'}</td>
                                        {expected.show ? <td className='is-number'>{l.expected ? money(l.expected) : '-'}</td> : null}
                                        <td className='is-number'>{l.totalSales ? money(Math.abs(l.totalSales)) : '-'}</td>
                                        <td>{l.reference ? (go ? <button type='button' className='ux-row-button' onClick={go}>{l.reference}</button> : l.reference) : '-'}</td>
                                        <td>{l.by ? who(l.by) : '-'}</td>
                                        {data.mayClean && pickable.length ? <td>{l.twins ? <Button small disabled={!!progress} onClick={() => setRemoving({ list: [l], what: 'one' })}>Remove this copy</Button> : null}</td> : null}
                                    </tr>
                                )
                            })}</tbody>
                        </table>
                    )}</Paged>
                ) : <Empty>{data.lines.length ? 'No line matches the search.' : 'No stock moved in this range. Widen the dates or clear a filter.'}</Empty>}
            </Card>

            <p className='ux-note'>Running total is all stock in the chosen places and products after each line, so the latest line equals Closing stock. Balance at the place is that one product at that one place after the line.</p>

            {tile && data.rows ? <Breakdown tile={tile} expectedAt={expectedAt} rows={data.rows} range={data} places={places} company={company} onOpenProduct={(id) => { setTile(''); onOpenProduct(id) }} onClose={() => setTile('')} /> : null}
            {removing ? (
                <Dialog
                    title={removing.what === 'one' ? `Remove one copy of ${removing.list[0].name}?` : `Remove ${countOf(removing.list.length, 'copy', 'copies')}?`}
                    onClose={() => { if (!progress) setRemoving(null) }}
                    onSubmit={() => removeLines(removing.list)}
                    footer={<><Button disabled={!!progress} onClick={() => setRemoving(null)}>Keep them</Button><Button variant='danger' type='submit' disabled={!!progress}>{progress ? `Removing ${progress.done} of ${progress.total}...` : 'Remove'}</Button></>}
                >
                    <p>{removing.what === 'extras' ? 'One line of each group stays; every other copy is removed.' : 'The line is removed only while its twin is still there.'} A copy of each removed line is kept in the corrections record. A line with its own ledger entries is refused, and stock should then be corrected with a count.</p>
                </Dialog>
            ) : null}
            {exporting ? <SheetExport title='Export the transactions' file={`transactions ${data.from} to ${data.to}`} choices={[{ key: 'lines', sheet: 'Transactions', label: 'Transactions', note: `${countOf(lines.length, 'line', 'lines')} as shown, in this order.`, make: exportRows }]} onClose={() => setExporting(false)} /> : null}
        </section>
    )
}

export default InventoryLedger
