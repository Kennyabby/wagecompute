import { useMemo, useState } from 'react'
import { IoAdd, IoBarcodeOutline, IoCloudUploadOutline, IoDownloadOutline, IoFunnelOutline, IoQrCodeOutline } from 'react-icons/io5'
import { Button, Card, Dialog, Empty, Field, Notice, Paged, SearchBox, TableRoom, Tag } from '../Shared/ui/kit'
import { SortHeading, SortSelect } from '../Shared/lists/sorting'
import { downloadTemplate, inspectListFile, readListFile } from '../Shared/lists/listSheets'
import Barcodes from './Barcodes'
import { QrImage } from './ProductPanel'
import { EXPECTED_HELP } from '../Shared/expectedCosts'
import { PRODUCT_COLUMNS, productColumns, countOf, inOrder, matches, money, pictureOf, qty } from './inventoryFields'
import { twoDp } from '../../Resources/twoDp'

export const IMPORT_SPEC = {
    maxRows: 2000,
    columns: [
        { name: 'name', heading: 'Name', note: 'Required. Must not already be in Products.' },
        { name: 'type', heading: 'Kind', options: ['goods', 'services'], note: 'goods are stocked. Blank means goods.' },
        { name: 'category', heading: 'Category code', note: 'A category code from Settings.' },
        { name: 'salesUom', heading: 'Sold in', note: 'A unit code from Inventory, Units.' },
        { name: 'purchaseUom', heading: 'Bought in', note: 'A unit code from Inventory, Units.' },
        { name: 'barcode', heading: 'Barcode' },
        { name: 'salesPrice', heading: 'Sales price', type: 'number' },
        { name: 'vipPrice', heading: 'VIP price', type: 'number' },
        { name: 'costPrice', heading: 'Cost price', type: 'number', note: 'The cost of opening stock. Purchases replace it.' },
        { name: 'markUp', heading: 'Mark-up %', type: 'number' },
        { name: 'vatType', heading: 'VAT', options: ['inclusive', 'exclusive', 'zero', 'exempt'], note: 'Whether the sales price already has VAT in it. Blank means inclusive.' },
        { name: 'restockLevel', heading: 'Restock at', type: 'number' },
        { name: 'reorderQty', heading: 'Order this many', type: 'number' },
    ],
}
const WORDS = { sheet: 'Products', one: 'product', many: 'products', leftOut: 'Stock is not imported. Receive it with a purchase or a stock count.' }
const simpleHeading = (value) => String(value || '').toLowerCase().replace(/[^a-z0-9]/g, '')
// The VIP price column is for places that serve food and drink.
export const importSpecFor = (fit) => (fit.part('product:vip') ? IMPORT_SPEC : { ...IMPORT_SPEC, columns: IMPORT_SPEC.columns.filter((column) => column.name !== 'vipPrice') })
const matchHeaders = (spec, headers) => Object.fromEntries(spec.columns.map((column) => {
    const target = simpleHeading(column.heading)
    const name = simpleHeading(column.name)
    const match = headers.find((header) => [simpleHeading(header.label), simpleHeading(header.raw)].some((value) => value === target || value === name))
    return [column.name, match ? String(match.index) : '']
}))

const ImportDialog = ({ fit, ask, onDone, onClose }) => {
    const spec = importSpecFor(fit)
    const [rows, setRows] = useState(null)
    const [results, setResults] = useState(null)
    const [source, setSource] = useState(null)
    const [mapping, setMapping] = useState({})
    const [busy, setBusy] = useState(false)
    const [problem, setProblem] = useState('')
    const [round, setRound] = useState(0)
    const choose = async (event) => {
        const file = event.target.files?.[0]
        event.target.value = ''
        if (!file) return
        setProblem('')
        setRows(null)
        setResults(null)
        setSource(null)
        setBusy(true)
        try {
            const inspected = await inspectListFile(file, spec, WORDS)
            setSource({ file, ...inspected, startRow: String(inspected.startRow) })
            setMapping(matchHeaders(spec, inspected.headers))
        } catch (error) { setProblem(error.message || 'The file could not be read.') }
        finally { setBusy(false); setRound((value) => value + 1) }
    }
    const changeSheet = async (event) => {
        if (!source) return
        setBusy(true)
        setProblem('')
        setRows(null)
        setResults(null)
        try {
            const inspected = await inspectListFile(source.file, spec, WORDS, { sheetName: event.target.value })
            setSource({ file: source.file, ...inspected, startRow: String(inspected.startRow) })
            setMapping(matchHeaders(spec, inspected.headers))
        } catch (error) { setProblem(error.message || 'The sheet could not be read.') }
        finally { setBusy(false) }
    }
    const changeHeaderRow = (event) => {
        if (!source) return
        const selected = source.headerRows.find((candidate) => candidate.row === Number(event.target.value))
        if (!selected) return
        setSource((was) => ({ ...was, headerRow: selected.row, headers: selected.headers, startRow: String(Math.max(Number(was.startRow) || 0, selected.row + 1)) }))
        setMapping(matchHeaders(spec, selected.headers))
        setRows(null)
        setResults(null)
        setProblem('')
    }
    const changeStartRow = (event) => {
        setSource((was) => ({ ...was, startRow: event.target.value }))
        setRows(null)
        setResults(null)
        setProblem('')
    }
    const changeMapping = (name, value) => {
        setMapping((was) => ({ ...was, [name]: value }))
        setRows(null)
        setResults(null)
        setProblem('')
    }
    const readRows = async () => {
        if (!source || busy) return
        setProblem('')
        const selected = Object.values(mapping).filter((value) => value !== '')
        if (!mapping.name) { setProblem('Choose the column that contains each product name.'); return }
        if (new Set(selected).size !== selected.length) { setProblem('Match each file column to only one product field.'); return }
        setBusy(true)
        try {
            const columnMap = Object.fromEntries(Object.entries(mapping).filter(([, value]) => value !== '').map(([name, value]) => [name, Number(value)]))
            const read = await readListFile(source.file, spec, WORDS, {
                sheetName: source.sheetName,
                headerRow: source.headerRow,
                startRow: source.startRow,
                columnMap,
            })
            setRows(read.rows)
        } catch (error) { setProblem(error.message || 'The file could not be read.') }
        finally { setBusy(false) }
    }
    const run = async () => {
        if (busy || !rows?.length) return
        setBusy(true)
        setProblem('')
        try {
            const resp = await ask('inventory/importProducts', { rows: rows.map(({ line, ...row }) => row) })
            if (resp?.err || !resp?.ok) { setProblem(resp?.mess || 'The import could not finish.'); return }
            setResults(resp.results || [])
            onDone()
        } catch (error) { setProblem(error.message || 'The import could not finish.') }
        finally { setBusy(false) }
    }
    const added = (results || []).filter((r) => r.ok)
    const refused = (results || []).filter((r) => !r.ok)
    return (
        <Dialog wide title='Import products from Excel' onClose={onClose} onSubmit={run} footer={<><Button onClick={onClose}>{results ? 'Done' : 'Cancel'}</Button>{source && !rows && !results ? <Button variant='primary' onClick={readRows} disabled={busy}>{busy ? 'Reading...' : 'Read the selected rows'}</Button> : null}{rows && !results ? <Button variant='primary' type='submit' disabled={busy}>{busy ? 'Importing...' : `Import ${countOf(rows.length, 'product', 'products')}`}</Button> : null}</>}>
            {problem ? <div className='ux-message'><Notice tone='warn' title='Not imported'>{problem}</Notice></div> : null}
            <p>Fill in the template, one product to a row, then choose the file. Nothing is saved until you press Import, and every row is checked again on the server.</p>
            <div className='ux-toolbar'>
                <Button onClick={() => downloadTemplate(spec, WORDS)}><IoDownloadOutline /> Download the template</Button>
                <label className='ux-btn'><input key={round} type='file' accept='.xlsx,.csv' hidden onChange={choose} /><IoCloudUploadOutline /> Choose the file</label>
            </div>
            {results ? (
                <>
                    <Notice tone={refused.length ? 'warn' : 'good'} title={`${countOf(added.length, 'product', 'products')} added${refused.length ? `, ${refused.length} left out` : ''}`}>{refused.length ? 'Correct the rows below and import just those again.' : 'They are in the Products list now.'}</Notice>
                    {refused.length ? <TableRoom><table className='ux-table'><thead><tr><th>Row</th><th>Why</th></tr></thead><tbody>{refused.map((r) => <tr key={r.row}><td>{(rows[r.row - 1]?.line) || r.row}</td><td>{r.mess}</td></tr>)}</tbody></table></TableRoom> : null}
                </>
            ) : source ? (
                <>
                    <div className='inv-fields'>
                        <Field label='Worksheet'><select value={source.sheetName} onChange={changeSheet} disabled={busy}>{source.sheetNames.map((name) => <option key={name} value={name}>{name}</option>)}</select></Field>
                        <Field label='Column headings on row'><select value={source.headerRow} onChange={changeHeaderRow} disabled={busy}>{source.headerRows.map((entry) => <option key={entry.row} value={entry.row}>Row {entry.row}</option>)}</select></Field>
                        <Field label='First product row'><input type='number' min={source.headerRow + 1} max={source.lastRow} value={twoDp(source.startRow)} onChange={changeStartRow} disabled={busy} /></Field>
                    </div>
                    <p className='ux-note'>Choose the first row to import and match each product field to a column in the selected worksheet.</p>
                    <div className='inv-fields'>
                        {spec.columns.map((column) => (
                            <Field key={column.name} label={column.name === 'name' ? `${column.heading} (required)` : column.heading}>
                                <select value={mapping[column.name] || ''} onChange={(event) => changeMapping(column.name, event.target.value)} disabled={busy}>
                                    <option value=''>Skip this field</option>
                                    {source.headers.map((header) => <option key={header.index} value={header.index}>{header.label}</option>)}
                                </select>
                            </Field>
                        ))}
                    </div>
                    {rows ? <p className='ux-note'>{countOf(rows.length, 'product row', 'product rows')} read from {source.sheetName}, starting at row {source.startRow}.</p> : null}
                </>
            ) : null}
            {rows && !results ? (
                <TableRoom>
                    <table className='ux-table'>
                        <thead><tr><th>Row</th><th>Name</th><th>Kind</th><th>Category</th><th className='is-number'>Sales price</th><th className='is-number'>Cost price</th></tr></thead>
                        <tbody>{rows.slice(0, 200).map((r) => <tr key={r.line}><td>{r.line}</td><td>{r.name || <Tag tone='bad'>No name</Tag>}</td><td>{r.type || 'goods'}</td><td>{r.category || '-'}</td><td className='is-number'>{r.salesPrice || '-'}</td><td className='is-number'>{r.costPrice || '-'}</td></tr>)}</tbody>
                    </table>
                </TableRoom>
            ) : null}
            {rows && rows.length > 200 && !results ? <p className='ux-note'>The first 200 of {rows.length} rows are shown.</p> : null}
        </Dialog>
    )
}

// The old Products screen sent every workspace to one restaurant's website.
// Each workspace now saves its own menu address, so a code is only drawn once
// there is an address to point it at.
const MenuCodes = ({ menu, product, may, onSettings, onClose }) => (
    <Dialog title={product ? `Menu QR codes for ${product.name || product.i_d} (${product.i_d})` : 'Menu QR codes'} onClose={onClose} footer={<Button onClick={onClose}>Close</Button>}>
        {menu ? (
            <>
                <p>{product ? 'Scanning one opens this product on the public menu.' : 'Scanning one opens the public menu, showing what is in stock.'} Each code downloads as a picture for printing.</p>
                <div className='inv-qrs'>
                    {product ? (
                        <>
                            <QrImage text={`${menu}/menu?productId=${encodeURIComponent(product.i_d)}&priceType=normal`} label={`${product.name} menu`} />
                            {Number(product.vipPrice) > 0 ? <QrImage text={`${menu}/menu?productId=${encodeURIComponent(product.i_d)}&priceType=vip`} label={`${product.name} VIP menu`} /> : null}
                        </>
                    ) : (
                        <>
                            <QrImage text={`${menu}/menu?inStockOnly=true&priceType=normal`} label='Menu' />
                            <QrImage text={`${menu}/menu?inStockOnly=true&priceType=vip`} label='VIP menu' />
                        </>
                    )}
                </div>
                <p className='ux-note'>The codes point at {menu}. Change it in Units and settings.</p>
            </>
        ) : (
            <Notice tone='warn' title='No menu address saved yet'>
                The codes need the address where customers see your menu, such as https://menu.example.com.
                {may.admin ? <div className='inv-gap'><Button small onClick={() => { onClose(); onSettings() }}>Set the menu address</Button></div> : ' Ask someone who manages inventory settings to save it in Units and settings.'}
            </Notice>
        )}
    </Dialog>
)

const ProductsTab = ({ expected, fit, rows, snap, may, kept, ask, onOpen, onNew, onCost, onExport, onPriceList, onSettings, reload }) => {
    const { query, setQuery, filters, setFilters, filtersOpen, setFiltersOpen, sort, setSort, openId } = kept
    const [picked, setPicked] = useState([])
    const [printing, setPrinting] = useState(null)
    const [importing, setImporting] = useState(false)
    const [codes, setCodes] = useState(null)
    const menu = snap.control?.menuAddress || ''
    const shown = useMemo(() => inOrder(rows.filter((r) => matches(r, query)
        && (!filters.category || r.product.category === filters.category)
        && (!filters.type || r.type === filters.type)
        && (!filters.low || r.low > 0)
        && (!filters.place || (r.product.onHand?.[filters.place] || 0) !== 0)
        && (!filters.noBarcode || !String(r.product.barcode || '').trim())), sort, PRODUCT_COLUMNS), [rows, query, filters, sort])
    const filtered = Object.values(filters).some(Boolean)
    const onFilter = (event) => { const { name, value, type, checked } = event.target; setFilters((was) => ({ ...was, [name]: type === 'checkbox' ? (checked ? '1' : '') : value })) }
    const pickedSet = new Set(picked)
    const allOnPage = (page) => page.every((r) => pickedSet.has(r.key))
    const togglePage = (page) => setPicked((was) => (allOnPage(page) ? was.filter((k) => !page.some((r) => r.key === k)) : [...new Set([...was, ...page.map((r) => r.key)])]))
    const goodsShown = shown.filter((r) => r.type === 'goods')
    const lowCount = rows.filter((r) => r.low > 0).length
    const worth = shown.reduce((t, r) => ({ cost: t.cost + (r.value || 0), sales: t.sales + (r.salesValue || 0) }), { cost: 0, sales: 0 })

    return (
        <>
            <div className='ux-toolbar'>
                <SearchBox label='Search products' placeholder='Search by name, ID, category or barcode' value={query} onChange={(event) => setQuery(event.target.value)} />
                <Button onClick={() => setFiltersOpen(!filtersOpen)}><IoFunnelOutline /> Filters{filtered ? ' (on)' : ''}</Button>
                <SortSelect label='Order' columns={productColumns(expected)} sort={sort} onSort={setSort} />
                <span className='ux-muted ux-push'>{shown.length} of {countOf(rows.length, 'product', 'products')}. Stock worth {money(worth.cost)} at cost, {money(worth.sales)} at sales price.</span>
            </div>
            <div className='ux-toolbar'>
                <Button onClick={() => setPrinting({ list: picked.length ? rows.filter((r) => pickedSet.has(r.key)).map((r) => r.product) : goodsShown.map((r) => r.product), scope: picked.length ? `Barcode labels for ${countOf(picked.length, 'chosen product', 'chosen products')}` : `Barcode labels for the ${countOf(goodsShown.length, 'product', 'products')} shown` })} disabled={!rows.length}><IoBarcodeOutline /> {picked.length ? `Print barcodes for ${picked.length} chosen` : 'Print barcodes'}</Button>
                {picked.length ? <Button small onClick={() => setPicked([])}>Clear the choice</Button> : null}
                <Button onClick={onPriceList} disabled={!shown.length}>Price list as PDF</Button>
                {menu || fit.part('product:menu') ? <Button onClick={() => setCodes({ product: null })}><IoQrCodeOutline /> Menu QR codes</Button> : null}
                <Button onClick={onExport} disabled={!rows.length}><IoDownloadOutline /> Export</Button>
                {may.imports ? <Button onClick={() => setImporting(true)}><IoCloudUploadOutline /> Import</Button> : null}
                {may.products ? <Button variant='primary' onClick={onNew}><IoAdd /> New product</Button> : null}
            </div>
            {filtersOpen ? (
                <Card className='inv-filters'>
                    <div className='inv-fields'>
                        <Field label='Category'><select name='category' value={filters.category} onChange={onFilter}><option value=''>Any category</option>{(snap.categories || []).map((c) => <option key={c.code} value={c.code}>{c.name}</option>)}</select></Field>
                        <Field label='Kind'><select name='type' value={filters.type} onChange={onFilter}><option value=''>Goods and services</option><option value='goods'>Goods</option><option value='services'>Services</option></select></Field>
                        <Field label='Has stock at'><select name='place' value={filters.place} onChange={onFilter}><option value=''>Anywhere</option>{(snap.places || []).map((p) => <option key={p.name} value={p.name}>{p.name}</option>)}</select></Field>
                        <label className='ux-check'><input type='checkbox' name='low' checked={!!filters.low} onChange={onFilter} /><span>Running low only ({lowCount})</span></label>
                        <label className='ux-check'><input type='checkbox' name='noBarcode' checked={!!filters.noBarcode} onChange={onFilter} /><span>No barcode typed</span></label>
                    </div>
                    {filtered ? <Button small onClick={() => setFilters({ category: '', type: '', low: '', place: '', noBarcode: '' })}>Clear</Button> : null}
                </Card>
            ) : null}
            {rows.length ? (
                <Card flush>
                    {shown.length ? (
                        <Paged rows={shown} label='products' keepAs='products' resetKey={`${query}|${JSON.stringify(filters)}|${sort.key}${sort.down}`}>{(page) => (
                            <table className='ux-table'>
                                <thead>
                                    <tr>
                                        <th className='inv-pick'><input type='checkbox' aria-label='Choose every product on this page' checked={page.length > 0 && allOnPage(page)} onChange={() => togglePage(page)} /></th>
                                        <th className='inv-pic'>Picture</th>
                                        {productColumns(expected).map((c) => <SortHeading key={c.key} column={c} sort={sort} onSort={setSort} className={c.number ? 'is-number' : undefined} />)}
                                        {menu ? <th>Menu QR</th> : null}
                                    </tr>
                                </thead>
                                <tbody>{page.map((r) => (
                                    <tr key={r.key} className={openId === r.key ? 'is-selected' : undefined}>
                                        <td className='inv-pick'><input type='checkbox' aria-label={`Choose ${r.name}`} checked={pickedSet.has(r.key)} onChange={() => setPicked((was) => (pickedSet.has(r.key) ? was.filter((k) => k !== r.key) : [...was, r.key]))} /></td>
                                        <td className='inv-pic'>{pictureOf(r.product, 96) ? <img className='inv-thumb' src={pictureOf(r.product, 96)} alt='' loading='lazy' /> : <span className='inv-thumb is-empty' aria-hidden='true' />}</td>
                                        <td className='ux-id'><button type='button' className='ux-row-button' onClick={() => onOpen(r.key)}>{r.id}</button></td>
                                        <td><button type='button' className='ux-row-button' data-row-open onClick={() => onOpen(r.key)}>{r.name}</button>{r.product.barcode ? <small className='inv-sub'>{r.product.barcode}</small> : null}</td>
                                        <td>{r.category || '-'}{r.type === 'services' ? <small className='inv-sub'>Service</small> : null}</td>
                                        <td className='is-number'>{r.onHand === null ? '-' : r.out ? <Tag tone='bad'>{qty(r.onHand, r.unit)}</Tag> : r.low ? <Tag tone='warn'>{qty(r.onHand, r.unit)}</Tag> : qty(r.onHand, r.unit)}</td>
                                        <td className='is-number'><button type='button' className='ux-row-button inv-cost' title='See how the cost was worked out' onClick={() => onCost(r.key)}>{money(r.cost)}</button></td>
                                        <td className='is-number'>{money(r.price)}</td>
                                        <td className='is-number'>{r.margin === null ? '-' : r.margin < 0 ? <Tag tone='bad'>{r.margin}%</Tag> : `${r.margin}%`}</td>
                                        <td className='is-number'>{r.onHand === null ? '-' : money(r.value)}</td>
                                        {expected ? <td className='is-number' title={EXPECTED_HELP}>{r.expected ? money(r.expected) : '-'}</td> : null}
                                        <td className='is-number'>{r.onHand === null ? '-' : money(r.salesValue)}</td>
                                        {menu ? <td>{r.type === 'goods' ? <Button small title={`Menu QR codes for ${r.name}`} onClick={() => setCodes({ product: r.product })}><IoQrCodeOutline /> QR</Button> : '-'}</td> : null}
                                    </tr>
                                ))}</tbody>
                            </table>
                        )}</Paged>
                    ) : <Empty title='No product matches'><Button small onClick={() => { setQuery(''); setFilters({ category: '', type: '', low: '', place: '', noBarcode: '' }) }}>Clear the search and filters</Button></Empty>}
                </Card>
            ) : <Empty title='No products yet'>{may.products ? 'Add one with New product, or import a list from Excel.' : 'Someone with Edit product details adds products.'}</Empty>}
            {printing ? <Barcodes products={printing.list} scope={printing.scope} onClose={() => setPrinting(null)} /> : null}
            {codes ? <MenuCodes menu={menu} product={codes.product} may={may} onSettings={onSettings} onClose={() => setCodes(null)} /> : null}
            {importing ? <ImportDialog fit={fit} ask={ask} onDone={reload} onClose={() => setImporting(false)} /> : null}
        </>
    )
}

export default ProductsTab
