import { useEffect, useMemo, useRef, useState } from 'react'
import { IoDownloadOutline, IoSwapHorizontal } from 'react-icons/io5'
import { Button, Card, Check, Dialog, Empty, Field, LoadFailed, Loading, Notice, Paged, SearchBox, Stat, Tag } from '../Shared/ui/kit'
import { SortHeading } from '../Shared/lists/sorting'
import SheetExport from '../Shared/lists/SheetExport'
import { generatePDF } from '../../utils/exportUtils'
import { countOf, inOrder, matches, money, qty, round2, showDate } from './inventoryFields'

const num = (value) => Number(value) || 0
const sumOf = (rows, get) => round2(rows.reduce((sum, r) => sum + num(get(r)), 0))
const quiet = (value, show) => (Math.abs(num(value)) < 0.0001 ? <span className='ux-muted'>-</span> : show(value))

// Every column the old Stock page offered, plus the newer kinds of stock line
// (damage, production, other), so a closing figure can always be traced.
// `kind` decides the format and whether a total makes sense.
const COLUMNS = [
    { key: 'name', label: 'Product', group: 'Product', fixed: true },
    { key: 'location', label: 'Place', group: 'Product', fixed: true, placesOnly: true },
    { key: 'category', label: 'Category', group: 'Product', show: false },
    { key: 'unit', label: 'Unit', group: 'Product' },
    { key: 'openingQty', label: 'Opening', group: 'Opening', kind: 'qty' },
    { key: 'openingCost', label: 'Opening value', group: 'Opening', kind: 'money' },
    { key: 'purchasedQty', label: 'Bought', group: 'Purchases', kind: 'qty' },
    { key: 'purchaseCost', label: 'Purchase cost', group: 'Purchases', kind: 'money' },
    { key: 'transferInQty', label: 'Moved in', group: 'Transfers', kind: 'qty' },
    { key: 'transferInCost', label: 'Moved in value', group: 'Transfers', kind: 'money', show: false },
    { key: 'transferOutQty', label: 'Moved out', group: 'Transfers', kind: 'qty' },
    { key: 'transferOutCost', label: 'Moved out value', group: 'Transfers', kind: 'money', show: false },
    { key: 'soldQty', label: 'Sold', group: 'Sales', kind: 'qty' },
    { key: 'salesValue', label: 'Sales value', group: 'Sales', kind: 'money' },
    { key: 'costOfGoodsSold', label: 'Cost of goods sold', group: 'Sales', kind: 'money' },
    { key: 'netAdjustmentQty', label: 'Counts, net', group: 'Adjustments', kind: 'qty', get: (r) => num(r.positiveAdjustmentQty) + num(r.negativeAdjustmentQty) },
    { key: 'netAdjustmentCost', label: 'Counts, net value', group: 'Adjustments', kind: 'money', show: false, get: (r) => num(r.positiveAdjustmentCost) + num(r.negativeAdjustmentCost) },
    { key: 'positiveAdjustmentQty', label: 'Counted up', group: 'Adjustments', kind: 'qty', show: false },
    { key: 'positiveAdjustmentCost', label: 'Counted up value', group: 'Adjustments', kind: 'money', show: false },
    { key: 'negativeAdjustmentQty', label: 'Counted down', group: 'Adjustments', kind: 'qty', show: false },
    { key: 'negativeAdjustmentCost', label: 'Counted down value', group: 'Adjustments', kind: 'money', show: false },
    { key: 'damagedQty', label: 'Damage and loss', group: 'Losses and production', kind: 'qty' },
    { key: 'damagedCost', label: 'Damage and loss value', group: 'Losses and production', kind: 'money', show: false },
    { key: 'madeQty', label: 'Production', group: 'Losses and production', kind: 'qty', get: (r) => num(r.productionOutputQty) + num(r.productionConsumptionQty) + num(r.productionVarianceQty) },
    { key: 'madeCost', label: 'Production value', group: 'Losses and production', kind: 'money', show: false, get: (r) => num(r.productionOutputCost) + num(r.productionConsumptionCost) + num(r.productionVarianceCost) },
    { key: 'unsortedQty', label: 'Other', group: 'Losses and production', kind: 'qty' },
    { key: 'systemClosingQty', label: 'Closing', group: 'Closing', kind: 'qty' },
    { key: 'costPrice', label: 'Average cost', group: 'Closing', kind: 'price' },
    { key: 'closingValue', label: 'Closing cost', group: 'Closing', kind: 'money' },
    { key: 'closingSalesValue', label: 'Closing value at sales price', group: 'Closing', kind: 'money' },
]
const valueOf = (column, row) => (column.get ? column.get(row) : row[column.key])
const SORTABLE = COLUMNS.map((c) => ({ key: c.key, label: c.label, number: !!c.kind, sortBy: c.get }))
const SAVED = 'inventoryStockColumns.v2'
const DEFAULT_SHOWN = COLUMNS.filter((c) => c.show !== false).map((c) => c.key)
const shownAtStart = () => {
    try {
        const saved = JSON.parse(window.localStorage.getItem(SAVED) || 'null')
        if (Array.isArray(saved)) return saved.filter((key) => COLUMNS.some((c) => c.key === key))
    } catch { /* a damaged preference falls back to the default */ }
    return DEFAULT_SHOWN
}
const NUMBER_KEYS = ['openingQty', 'openingCost', 'purchasedQty', 'purchaseCost', 'soldQty', 'salesValue', 'costOfGoodsSold', 'transferInQty', 'transferInCost', 'transferOutQty', 'transferOutCost', 'damagedQty', 'damagedCost', 'positiveAdjustmentQty', 'positiveAdjustmentCost', 'negativeAdjustmentQty', 'negativeAdjustmentCost', 'productionConsumptionQty', 'productionConsumptionCost', 'productionOutputQty', 'productionOutputCost', 'productionVarianceQty', 'productionVarianceCost', 'unsortedQty', 'unsortedCost', 'systemClosingQty', 'systemClosingCost', 'closingValue', 'closingSalesValue']

// One row per product adds its places together, as the old page did for
// "All warehouses". Prices are per product, so they are carried, not added.
const perProduct = (rows) => {
    const byId = new Map()
    rows.forEach((r) => {
        const was = byId.get(r.productId)
        if (!was) { byId.set(r.productId, { ...r, places: [r.location], restockLevel: null }); return }
        NUMBER_KEYS.forEach((key) => { was[key] = round2(num(was[key]) + num(r[key])) })
        was.places.push(r.location)
    })
    return [...byId.values()].map((r) => ({ ...r, location: countOf(r.places.length, 'place', 'places') }))
}

const show = (column, value) => {
    if (column.kind === 'money' || column.kind === 'price') return quiet(value, money)
    if (column.kind === 'qty') return quiet(value, (v) => qty(v))
    return value || '-'
}

const ColumnsDialog = ({ shown, onChange, onClose }) => {
    const groups = [...new Set(COLUMNS.map((c) => c.group))]
    const flip = (key) => onChange(shown.includes(key) ? shown.filter((k) => k !== key) : COLUMNS.filter((c) => c.key === key || shown.includes(c.key)).map((c) => c.key))
    return (
        <Dialog wide title='Choose the columns' onClose={onClose} footer={<><Button onClick={() => onChange(DEFAULT_SHOWN)}>Back to the usual columns</Button><Button variant='primary' onClick={onClose}>Done</Button></>}>
            <p className='ux-muted'>Your choice is kept on this device. Product and place are always shown.</p>
            <div className='inv-columns'>
                {groups.map((group) => (
                    <fieldset key={group} className='inv-column-group'>
                        <legend>{group}</legend>
                        {COLUMNS.filter((c) => c.group === group && !c.fixed).map((c) => <Check key={c.key} label={c.label} checked={shown.includes(c.key)} onChange={() => flip(c.key)} />)}
                    </fieldset>
                ))}
            </div>
        </Dialog>
    )
}

const StockTab = ({ ask, snap, may = {}, backlog, today, kept, company, onOpenProduct, onReport, onTransfer }) => {
    const { stockFrom: from, setStockFrom: setFrom, stockTo: to, setStockTo: setTo, stockPlace: place, setStockPlace: setPlace, stockQuery: query, setStockQuery: setQuery, stockSort: sort, setStockSort: setSort } = kept
    const [report, setReport] = useState(null)
    const [failed, setFailed] = useState('')
    const [loading, setLoading] = useState(false)
    const turn = useRef(0)
    // Dates, place and category are drafts until Apply filters is pressed. A
    // date box reports every part typed, so loading on each change asked the
    // server for half-typed dates and showed whichever answer came back last.
    const [category, setCategory] = useState('')
    const [draft, setDraft] = useState({ from, to, place, category })
    useEffect(() => { setDraft({ from, to, place, category }) }, [from, to, place, category])
    const [rowsBy, setRowsBy] = useState('product')
    const [shownKeys, setShownKeys] = useState(shownAtStart)
    const [choosing, setChoosing] = useState(false)
    const [exporting, setExporting] = useState(false)
    const [making, setMaking] = useState(false)
    const [moving, setMoving] = useState(null)
    const [amounts, setAmounts] = useState({})
    const isDay = (day) => /^\d{4}-\d{2}-\d{2}$/.test(day || '')
    const wrongRange = !isDay(draft.from) || !isDay(draft.to) ? 'Choose both dates.' : draft.from > draft.to ? 'From must be on or before To.' : draft.to > today ? 'To cannot be after today.' : ''
    const changed = draft.from !== from || draft.to !== to || draft.place !== place || draft.category !== category

    const load = async () => {
        const mine = turn.current + 1
        turn.current = mine
        setLoading(true)
        setFailed('')
        const resp = await ask('inventory/stockReport', { from, to, location: place })
        if (turn.current !== mine) return
        setLoading(false)
        if (resp?.err || !resp?.ok) setFailed(resp?.mess || 'The stock report could not be worked out.')
        else { setReport(resp); if (onReport) onReport(resp) }
    }
    useEffect(() => { load() }, [from, to, place]) // eslint-disable-line react-hooks/exhaustive-deps
    const apply = () => {
        if (wrongRange) return
        setCategory(draft.category)
        // Only the category changed: it is applied to the rows already loaded.
        if (draft.from === from && draft.to === to && draft.place === place) { if (!changed) load(); return }
        setFrom(draft.from)
        setTo(draft.to)
        setPlace(draft.place)
    }
    const reset = () => { setDraft({ from: today, to: today, place: '', category: '' }); setCategory(''); setFrom(today); setTo(today); setPlace('') }
    const keepColumns = (keys) => { setShownKeys(keys); try { window.localStorage.setItem(SAVED, JSON.stringify(keys)) } catch { /* private windows may refuse storage */ } }

    const categoryName = useMemo(() => new Map((snap.categories || []).map((c) => [c.code, c.name])), [snap.categories])
    const units = useMemo(() => new Map((snap.products || []).map((p) => [p.i_d, p.salesUom || ''])), [snap.products])
    const raw = useMemo(() => (report?.rows || []).map((r) => ({ ...r, unit: r.unit || units.get(r.productId) || '', categoryCode: r.category, category: categoryName.get(r.category) || r.category || '' })), [report, units, categoryName])
    const inCategory = useMemo(() => raw.filter((r) => !category || r.categoryCode === category), [raw, category])
    const byPlace = rowsBy === 'place' || !!moving
    const rows = useMemo(() => {
        const base = moving ? inCategory.filter((r) => r.location === moving.from) : inCategory
        const grouped = byPlace ? base : perProduct(base)
        return inOrder(grouped.filter((r) => matches({ search: `${r.productId} ${r.name} ${r.location} ${r.category}` }, query)), sort, SORTABLE)
    }, [inCategory, byPlace, moving, query, sort])
    const columns = COLUMNS.filter((c) => (c.fixed || shownKeys.includes(c.key)) && (!c.placesOnly || byPlace))
    const totalOf = (column) => (column.kind === 'qty' || column.kind === 'money' ? sumOf(rows, (r) => valueOf(column, r)) : null)
    const where = `${place || 'every place'}${category ? `, ${categoryName.get(category) || category}` : ''}`

    const flat = () => [
        ...rows.map((r) => Object.fromEntries(columns.map((c) => [c.key, c.key === 'name' ? `${r.name} (${r.productId})` : c.kind ? round2(valueOf(c, r)) : (r[c.key] || '')]))),
        Object.fromEntries(columns.map((c, i) => [c.key, i === 0 ? 'Total' : totalOf(c) ?? ''])),
    ]
    const pdf = async () => {
        setMaking(true)
        try {
            const list = flat().map((row) => Object.fromEntries(columns.map((c) => [c.key, (c.kind === 'money' || c.kind === 'price') && row[c.key] !== '' ? money(row[c.key]) : row[c.key]])))
            await generatePDF(list, columns.map((c) => ({ name: c.label, reference: c.key, numeric: !!c.kind })), company, `${showDate(report.from)} to ${showDate(report.to)}`, 'Stock report', { Places: place || 'Every place', ...(category ? { Category: categoryName.get(category) || category } : {}) })
        } finally { setMaking(false) }
    }

    const places = (snap.places || []).map((p) => p.name)
    const moveLines = Object.entries(amounts).map(([productId, quantity]) => ({ productId, quantity: Number(quantity) })).filter((l) => l.quantity > 0)
    const moveWrong = !moving ? '' : !moving.from || !moving.to ? 'Choose where the stock leaves from and where it goes.' : moving.from === moving.to ? 'The two places must be different.' : !moveLines.length ? 'Type a quantity against each product to move.' : ''
    const startMoving = () => { setAmounts({}); setMoving({ from: place || '', to: '' }) }
    const stopMoving = () => { setMoving(null); setAmounts({}) }
    const writeOrder = () => { if (moveWrong) return; onTransfer({ from: moving.from, to: moving.to, lines: moveLines }); stopMoving() }

    return (
        <>
            <Card>
                <div className='inv-fields inv-ledger-filters'>
                    <Field label='From' hint={backlog ? '' : 'Without backlog access the report covers today.'}><input type='date' value={draft.from} max={draft.to || today} disabled={!backlog} onChange={(event) => setDraft((was) => ({ ...was, from: event.target.value }))} /></Field>
                    <Field label='To'><input type='date' value={draft.to} min={draft.from} max={today} disabled={!backlog} onChange={(event) => setDraft((was) => ({ ...was, to: event.target.value }))} /></Field>
                    <Field label='Place'><select value={draft.place} disabled={!!moving} onChange={(event) => setDraft((was) => ({ ...was, place: event.target.value }))}><option value=''>Every place</option>{places.map((name) => <option key={name} value={name}>{name}</option>)}</select></Field>
                    <Field label='Category'><select value={draft.category} onChange={(event) => setDraft((was) => ({ ...was, category: event.target.value }))}><option value=''>Every category</option>{(snap.categories || []).map((c) => <option key={c.code} value={c.code}>{c.name}</option>)}</select></Field>
                </div>
                <div className='ux-toolbar inv-ledger-actions'>
                    <Button variant='primary' disabled={loading || !!wrongRange} onClick={apply}>{loading ? 'Loading...' : 'Apply filters'}</Button>
                    <Button disabled={loading} onClick={reset}>Reset</Button>
                    <Button disabled={loading} onClick={() => load()}>Refresh</Button>
                    <span className='ux-muted ux-push'>{wrongRange || (changed ? 'Press Apply filters to show the new choice.' : report && !loading ? `Showing ${showDate(report.from)} to ${showDate(report.to)}, ${where}${report.limited ? ', today only' : ''}` : '')}</span>
                </div>
            </Card>
            <div className='ux-toolbar'>
                <SearchBox label='Search the report' placeholder='Product, ID, place or category' value={query} onChange={(event) => setQuery(event.target.value)} />
                <select className='ux-input' aria-label='Rows' value={rowsBy} disabled={!!moving} onChange={(event) => setRowsBy(event.target.value)}>
                    <option value='product'>One row per product</option>
                    <option value='place'>One row per product at each place</option>
                </select>
                <Button onClick={() => setChoosing(true)}>Choose the columns</Button>
                <Button disabled={!rows.length || loading} onClick={() => setExporting(true)}><IoDownloadOutline /> Export to Excel</Button>
                <Button disabled={!rows.length || loading || making} onClick={pdf}>{making ? 'Making the PDF...' : 'Download as PDF'}</Button>
                {may.request && onTransfer && !moving ? <Button onClick={startMoving}><IoSwapHorizontal /> Transfer from this list</Button> : null}
            </div>
            {moving ? (
                <Card className='inv-move'>
                    <div className='inv-fields'>
                        <Field label='Move from'><select value={moving.from} onChange={(event) => { setAmounts({}); setMoving((was) => ({ ...was, from: event.target.value })) }}><option value=''>Choose a place</option>{places.map((name) => <option key={name} value={name}>{name}</option>)}</select></Field>
                        <Field label='Move to'><select value={moving.to} onChange={(event) => setMoving((was) => ({ ...was, to: event.target.value }))}><option value=''>Choose a place</option>{places.filter((name) => name !== moving.from).map((name) => <option key={name} value={name}>{name}</option>)}</select></Field>
                    </div>
                    <p className='ux-note'>Type how many of each product to move, then write the transfer order. It is checked and approved like any other order before stock moves.{place && place !== moving.from ? ' The report above only covers the place chosen in the filters, so choose Every place and apply to see the others.' : ''}</p>
                    <div className='ux-toolbar'>
                        <Button variant='primary' disabled={!!moveWrong} onClick={writeOrder}>{moveLines.length ? `Write the transfer order (${countOf(moveLines.length, 'product', 'products')})` : 'Write the transfer order'}</Button>
                        <Button onClick={stopMoving}>Stop transferring</Button>
                        {moveWrong ? <span className='ux-muted'>{moveWrong}</span> : null}
                    </div>
                </Card>
            ) : null}
            {failed ? <LoadFailed onRetry={load}>{failed}</LoadFailed> : !report || loading ? <Loading label='Working out the stock' rows={6} /> : (
                <>
                    <div className='ux-stats'>
                        <Stat label='Closing cost' value={money(sumOf(rows, (r) => r.closingValue))} note={`${showDate(report.to)}, at cost price`} />
                        <Stat label='Closing value at sales price' value={money(sumOf(rows, (r) => r.closingSalesValue))} note={`${showDate(report.to)}, at today's sales price`} />
                        <Stat label='Bought' value={qty(sumOf(rows, (r) => r.purchasedQty))} note={money(sumOf(rows, (r) => r.purchaseCost))} />
                        <Stat label='Sold' value={qty(Math.abs(sumOf(rows, (r) => r.soldQty)))} note={`${money(Math.abs(sumOf(rows, (r) => r.salesValue)))} in sales, ${money(Math.abs(sumOf(rows, (r) => r.costOfGoodsSold)))} at cost`} />
                        <Stat label='Lost or written off' value={qty(Math.abs(sumOf(rows, (r) => r.damagedQty)))} tone={sumOf(rows, (r) => r.damagedQty) ? 'warn' : ''} note={money(Math.abs(sumOf(rows, (r) => r.damagedCost)))} />
                    </div>
                    {moving && !moving.from ? <Notice tone='info' title='Choose where the stock leaves from'>The list then shows what that place holds.</Notice> : null}
                    <Card flush>
                        {rows.length ? (
                            <Paged rows={rows} label='lines' size={50} sizes={[250, 500]} keepAs='stock' resetKey={`${query}|${place}|${category}|${from}|${to}|${rowsBy}|${moving?.from}|${sort.key}${sort.down}`}>{(page) => (
                                <table className='ux-table inv-report'>
                                    <thead>
                                        <tr>
                                            {columns.map((c) => <SortHeading key={c.key} column={SORTABLE.find((s) => s.key === c.key)} sort={sort} onSort={setSort} className={c.kind ? 'is-number' : undefined} />)}
                                            {moving ? <><th className='is-number'>Quantity to move</th><th className='is-number'>Value to move</th></> : null}
                                        </tr>
                                    </thead>
                                    <tbody>{page.map((r) => (
                                        <tr key={`${r.productId}-${byPlace ? r.location : 'all'}`}>
                                            {columns.map((c) => {
                                                if (c.key === 'name') return <td key={c.key}><button type='button' className='ux-row-button' data-row-open onClick={() => onOpenProduct(r.productId)}>{r.name}</button><small className='inv-sub'>{r.productId}{r.missing ? ', no longer in Products' : ''}</small></td>
                                                if (c.key === 'systemClosingQty') return <td key={c.key} className='is-number'><strong>{r.systemClosingQty < 0 ? <Tag tone='bad'>{qty(r.systemClosingQty)}</Tag> : r.restockLevel !== null && r.restockLevel !== undefined && r.systemClosingQty <= r.restockLevel ? <Tag tone='warn'>{qty(r.systemClosingQty)}</Tag> : qty(r.systemClosingQty)}</strong></td>
                                                return <td key={c.key} className={c.kind ? 'is-number' : undefined}>{show(c, valueOf(c, r))}</td>
                                            })}
                                            {moving ? (
                                                <>
                                                    <td className='is-number'><input className='ux-input inv-move-qty' type='number' min='0' step='any' aria-label={`Quantity of ${r.name} to move`} value={amounts[r.productId] || ''} onChange={(event) => setAmounts((was) => ({ ...was, [r.productId]: event.target.value }))} /></td>
                                                    <td className='is-number'>{money(round2(num(amounts[r.productId]) * num(r.costPrice)))}</td>
                                                </>
                                            ) : null}
                                        </tr>
                                    ))}</tbody>
                                    <tfoot>
                                        <tr className='is-total'>
                                            {columns.map((c, i) => <th key={c.key} className={c.kind ? 'is-number' : undefined}>{i === 0 ? `Total, ${countOf(rows.length, 'line', 'lines')}` : totalOf(c) === null ? '' : show(c, totalOf(c))}</th>)}
                                            {moving ? <><th className='is-number'>{qty(sumOf(moveLines, (l) => l.quantity))}</th><th className='is-number'>{money(sumOf(rows, (r) => num(amounts[r.productId]) * num(r.costPrice)))}</th></> : null}
                                        </tr>
                                    </tfoot>
                                </table>
                            )}</Paged>
                        ) : <Empty>{moving && moving.from ? `${moving.from} held nothing in this range.` : `Nothing was on hand or moved at ${where} in this range.`}</Empty>}
                    </Card>
                    <p className='ux-note'>Totals cover every line that matches, on every page. Other counts stock lines of a kind the report does not sort, so the closing figure still adds up. Closing cost and average cost use today's cost price, and closing value at sales price uses today's sales price. Highlighted closing figures are at or under the restock level, or below zero.</p>
                </>
            )}
            {choosing ? <ColumnsDialog shown={shownKeys} onChange={keepColumns} onClose={() => setChoosing(false)} /> : null}
            {exporting && report ? (
                <SheetExport
                    title='Export the stock report'
                    file={`stock ${report.from} to ${report.to}`}
                    choices={[{ key: 'stock', sheet: 'Stock', label: 'The stock report', note: `${countOf(rows.length, 'line', 'lines')} with the columns shown, and a total row.`, make: () => ({ columns: columns.map((c) => ({ name: c.key, heading: c.label, type: c.kind ? 'number' : 'text' })), rows: flat() }) }]}
                    onClose={() => setExporting(false)}
                />
            ) : null}
        </>
    )
}

export default StockTab
