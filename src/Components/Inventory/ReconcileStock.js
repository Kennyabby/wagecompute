import { useContext, useEffect, useMemo, useState } from 'react'
import ContextProvider from '../../Resources/ContextProvider'
import { uploadFile, UPLOAD_ACCEPT } from '../../Resources/ClientServerAPIConn/API/fileCrudApi'
import { generateClientTxnId } from '../../Resources/clientTxnId'
import { exportReconciliationExcel, exportReconciliationPDF } from '../../utils/reconciliationExport'
import { twoDp } from '../../Resources/twoDp'
import { Button, Card, Empty, Field, LoadFailed, Loading, Notice, Paged, SearchBox, SectionHead, Tag } from '../Shared/ui/kit'
import { countOf, matches, money, nameOf, showDate, today } from './inventoryFields'
import './InventoryPage.css'

const idNumber = (id) => parseInt(String(id || '').replace(/\D/g, ''), 10) || 0
const isImage = (file) => /^image\//.test(file?.mimeType || '') || /\.(png|jpe?g|gif|webp)$/i.test(file?.fileName || '')

// The closing stock count for POS places, moved here from Delivery. It reads
// only inventoryReconciliation/countSheet, so someone who holds
// reconcile_inventory and nothing else in Inventory can still use it
// (wageserver Inventory/inventoryReconciliation.js).
const ReconcileStock = ({ standalone = false }) => {
    const { fetchServer, server, company, centralCompany, companyRecord, fileSrc } = useContext(ContextProvider)
    const [date, setDate] = useState(today())
    const [sheet, setSheet] = useState(null)
    const [loadState, setLoadState] = useState({ loading: true, failed: '' })
    const [tries, setTries] = useState(0)
    const [place, setPlace] = useState('')
    const [category, setCategory] = useState('')
    const [query, setQuery] = useState('')
    const [figures, setFigures] = useState({})
    const [pending, setPending] = useState({})
    const [uploading, setUploading] = useState(false)
    const [saving, setSaving] = useState(false)
    const [exporting, setExporting] = useState(false)
    const [message, setMessage] = useState(null)

    useEffect(() => {
        let cancelled = false
        setLoadState({ loading: true, failed: '' })
        fetchServer('POST', { postingDate: date }, 'inventoryReconciliation/countSheet', server)
            .then((resp) => {
                if (cancelled) return
                if (!resp?.ok) {
                    setLoadState({ loading: false, failed: resp?.mess || 'The count sheet could not be loaded.' })
                    return
                }
                setSheet(resp)
                setFigures({})
                setPending({})
                setLoadState({ loading: false, failed: '' })
                setPlace((was) => (resp.places.some((p) => p.name === was) ? was : resp.places[0]?.name || ''))
            })
            .catch(() => { if (!cancelled) setLoadState({ loading: false, failed: 'The count sheet could not be loaded. Check the connection.' }) })
        return () => { cancelled = true }
        // fetchServer is remade on every render; the date and Try again are the triggers.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [date, tries])

    const units = useMemo(() => new Map((sheet?.units || []).map((u) => [u.code, u])), [sheet])
    const multipleOf = (code) => Number(units.get(code)?.multiple) || 1
    const unitName = (code) => units.get(code)?.name || code || '-'
    const here = (sheet?.places || []).find((p) => p.name === place) || null
    const saved = sheet?.record?.locations?.find((loc) => loc.location === place) || null
    const locked = !!saved?.locked
    const readOnly = !!saved && !sheet?.isAdmin
    const entryClosed = locked || readOnly
    const priceOf = (row) => (place === 'vip' ? (Number(row.vipPrice) || Number(row.salesPrice) || 0) : (Number(row.salesPrice) || 0))

    // A saved place shows the lines as saved; otherwise every product sold
    // there, as Delivery listed them.
    const rows = useMemo(() => {
        if (!sheet || !place) return []
        const base = saved
            ? (saved.lines || []).map((line) => ({
                productId: line.productId, name: line.name, category: line.category, salesUom: line.salesUom,
                salesPrice: line.salesPrice, vipPrice: line.vipPrice,
                savedQty: line.countedQuantity !== null && line.countedQuantity !== undefined ? Math.round((line.countedQuantity / multipleOf(line.salesUom)) * 100) / 100 : '',
            }))
            : (sheet.products || []).map((p) => ({ productId: p.i_d, name: p.name, category: p.category, salesUom: p.salesUom, salesPrice: p.salesPrice, vipPrice: p.vipPrice, savedQty: '' }))
        return base
            .filter((row) => (Number(row.salesPrice) || Number(row.vipPrice)))
            .filter((row) => (category ? row.category === category : (here?.productCategories || []).includes(row.category)))
            .map((row) => {
                const raw = figures[row.productId] !== undefined ? figures[row.productId] : row.savedQty
                const entered = raw !== '' && raw !== undefined && raw !== null
                const baseQty = entered ? Number(raw) * multipleOf(row.salesUom) : 0
                return { ...row, key: row.productId, raw: raw ?? '', entered, baseQty, value: entered ? baseQty * priceOf(row) : 0, search: `${row.productId} ${row.name} ${row.category || ''}` }
            })
            .sort((a, b) => idNumber(a.productId) - idNumber(b.productId))
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [sheet, place, saved, category, figures, units])
    const shown = rows.filter((row) => matches(row, query))
    const entered = rows.filter((row) => row.entered)
    const totalValue = entered.reduce((sum, row) => sum + Math.abs(row.value), 0)
    const savedFiles = saved?.images || []
    const pendingFiles = pending[place] || []
    const placeCategories = (sheet?.categories || []).filter((c) => (here?.productCategories || []).includes(c.code))

    const say = (tone, title, text) => setMessage({ tone, title, text })

    const addFiles = async (fileList) => {
        if (!fileList?.length || entryClosed) return
        setUploading(true)
        setMessage(null)
        try {
            const added = []
            const failed = []
            for (const file of Array.from(fileList)) {
                const folderPath = `${company}/Inventory Reconciliation/${date}/${place}`
                const marker = `reconciliation-${date}-${place}-${Date.now()}-${Math.random().toString(36).slice(2)}`
                // eslint-disable-next-line no-await-in-loop
                const res = await uploadFile(file, folderPath, marker, company, 'InventoryReconciliations', server)
                if (res?.err || (!res?.imgId && !res?.downloadLink)) { failed.push(`${file.name}: ${res?.mess || 'not uploaded'}`); continue }
                added.push({
                    imgId: res.imgId || '', downloadLink: res.downloadLink || '', viewLink: res.viewLink || '', webViewLink: res.webViewLink || '',
                    fileName: file.name, mimeType: file.type, uploadedBy: companyRecord?.emailid || '', uploadedAt: Date.now(),
                })
            }
            if (added.length) setPending((was) => ({ ...was, [place]: [...(was[place] || []), ...added] }))
            if (failed.length) say('warn', 'Some files were not added', `${failed.join('; ')}. Choose them again, or use a photo or PDF.`)
        } finally {
            setUploading(false)
        }
    }

    const save = async () => {
        if (saving || entryClosed) return
        if (!savedFiles.length && !pendingFiles.length) { say('warn', 'Add a photo first', 'Add at least one photo or file of the counted stock, then save.'); return }
        if (!entered.length) { say('warn', 'Nothing counted yet', 'Enter at least one counted quantity, then save.'); return }
        setSaving(true)
        setMessage(null)
        try {
            const resp = await fetchServer('POST', {
                postingDate: date,
                location: place,
                newImages: pendingFiles,
                countedLines: entered.map((row) => ({ productId: row.productId, countedQuantity: row.baseQty })),
                clientTxnId: generateClientTxnId(),
            }, 'inventoryReconciliation/save', server)
            if (resp?.err || !resp?.record) { say('warn', 'The count was not saved', resp?.mess || 'Try again in a moment.'); return }
            setSheet((was) => ({ ...was, record: resp.record }))
            setPending((was) => ({ ...was, [place]: [] }))
            setFigures({})
            // Someone who only counts is not told how the count compares with
            // the records, so the count cannot be bent to match them.
            if (!resp.totals) { say('good', `Count saved for ${place}`, 'Someone who reviews counts compares it with the records.'); return }
            const totals = resp.totals
            say('good', `Count saved for ${place}`, `Over by ${Number(totals.positiveDifferenceQty || 0)}, short by ${Math.abs(Number(totals.negativeDifferenceQty || 0))}, against the records at the end of ${showDate(date)}.`)
        } catch (e) {
            say('warn', 'The count was not saved', 'The connection dropped. Check it and save again.')
        } finally {
            setSaving(false)
        }
    }

    const exportAs = async (format) => {
        if (!saved) return
        setExporting(true)
        try {
            const make = format === 'excel' ? exportReconciliationExcel : exportReconciliationPDF
            await make({ companyInfo: { name: company, logoUrl: centralCompany?.logoUrl || null }, postingDate: date, location: place, lines: saved.lines || [] })
        } finally {
            setExporting(false)
        }
    }

    const head = standalone ? <SectionHead title='Reconcile stock' description='Count the closing stock at each POS place, add a photo of the count, and save. The records are compared at the end of the day.' /> : null
    const wrap = (content) => (standalone ? <main className='ux invx'>{head}{content}</main> : <>{content}</>)

    if (loadState.loading && !sheet) return wrap(<Loading label='Loading the count sheet' rows={6} />)
    if (loadState.failed && !sheet) return wrap(<LoadFailed onRetry={() => setTries((n) => n + 1)}>{loadState.failed}</LoadFailed>)
    if (!sheet) return wrap(null)

    return wrap(
        <>
            <Card>
                <div className='inv-fields'>
                    <Field label='Date' hint={sheet.mayBackdate ? 'The count is compared with the records at the end of this day.' : 'Without backlog access only today can be counted.'}>
                        <input type='date' value={date} max={sheet.today} min={sheet.mayBackdate ? undefined : sheet.today} disabled={!sheet.mayBackdate || saving} onChange={(event) => event.target.value && setDate(event.target.value)} />
                    </Field>
                    <Field label='Place'>
                        <select value={place} disabled={saving} onChange={(event) => { setPlace(event.target.value); setCategory(''); setQuery(''); setMessage(null) }}>
                            {sheet.places.length ? null : <option value=''>No place to count</option>}
                            {sheet.places.map((p) => <option key={p.name} value={p.name}>{p.name}</option>)}
                        </select>
                    </Field>
                    <Field label='Category'>
                        <select value={category} onChange={(event) => setCategory(event.target.value)}>
                            <option value=''>Every category sold here</option>
                            {placeCategories.map((c) => <option key={c.code} value={c.code}>{nameOf(c.name, c.code)}</option>)}
                        </select>
                    </Field>
                </div>
                {loadState.loading ? <p className='ux-note'>Loading {showDate(date)}...</p> : null}
                {loadState.failed ? <Notice tone='warn' title='That day did not load' action={<Button small onClick={() => setTries((n) => n + 1)}>Try again</Button>}>{loadState.failed}</Notice> : null}
            </Card>

            {!sheet.places.length ? (
                <Empty title='No place is set up for counting'>Places that sell are counted. An admin can choose them in Settings, General Config, POS Reconciliation.</Empty>
            ) : (
                <>
                    {locked ? <Notice tone='warn' title={`${place} is locked for ${showDate(date)}`}>{saved?.lockedReason || 'Its differences have been posted.'} The count can be read and exported but not changed.</Notice> : null}
                    {!locked && readOnly ? <Notice tone='plain' title={`${place} was counted for ${showDate(date)}`}>Only an admin can change a saved count. You can read and export it.</Notice> : null}

                    <Card title='Photos of the count' description={entryClosed ? undefined : 'At least one photo or file is needed before the count is saved.'}>
                        {savedFiles.length || pendingFiles.length ? (
                            <div className='inv-photos'>
                                {savedFiles.map((file, i) => {
                                    const src = (file.imgId && fileSrc(file.imgId)) || file.viewLink || file.downloadLink
                                    return (
                                        <a key={`s${i}`} className='inv-photo' href={src} target='_blank' rel='noreferrer' title={file.fileName || 'File'}>
                                            {isImage(file) ? <img src={src} alt={file.fileName || 'Count photo'} loading='lazy' /> : <span className='inv-photo-file'>{file.fileName || 'File'}</span>}
                                        </a>
                                    )
                                })}
                                {pendingFiles.map((file, i) => {
                                    const src = (file.imgId && fileSrc(file.imgId)) || file.viewLink || file.downloadLink
                                    return (
                                        <span key={`p${i}`} className='inv-photo is-pending' title={`${file.fileName || 'File'}, not saved yet`}>
                                            {isImage(file) && src ? <img src={src} alt={file.fileName || 'Count photo'} loading='lazy' /> : <span className='inv-photo-file'>{file.fileName || 'File'}</span>}
                                            <Tag tone='warn'>Not saved yet</Tag>
                                        </span>
                                    )
                                })}
                            </div>
                        ) : <p className='ux-muted'>No photo added yet.</p>}
                        {!entryClosed ? (
                            <label className='ux-btn'>
                                <input type='file' accept={UPLOAD_ACCEPT} multiple hidden disabled={uploading} onChange={(event) => { addFiles(event.target.files); event.target.value = '' }} />
                                {uploading ? 'Adding the files...' : 'Add photos or files of the count'}
                            </label>
                        ) : null}
                    </Card>

                    <div className='ux-toolbar'>
                        <SearchBox label='Find a product' placeholder='Search by name or ID' value={query} onChange={(event) => setQuery(event.target.value)} />
                        <span className='ux-muted ux-push'>{countOf(entered.length, 'product', 'products')} counted, worth {money(totalValue)} at sales price</span>
                        {!entryClosed ? <Button disabled={saving || !Object.keys(figures).length} onClick={() => setFigures({})}>Clear what I typed</Button> : null}
                        {saved && sheet?.seesStock ? <Button disabled={exporting} onClick={() => exportAs('excel')}>Export to Excel</Button> : null}
                        {saved && sheet?.seesStock ? <Button disabled={exporting} onClick={() => exportAs('pdf')}>Export to PDF</Button> : null}
                        {!entryClosed ? <Button variant='primary' disabled={saving || uploading || loadState.loading} onClick={save}>{saving ? 'Saving the count...' : `Save the count for ${place}`}</Button> : null}
                    </div>
                    {message ? <div className='ux-message'><Notice tone={message.tone} title={message.title} action={<Button small onClick={() => setMessage(null)}>Done</Button>}>{message.text}</Notice></div> : null}

                    <Card flush>
                        {shown.length ? (
                            <Paged rows={shown} label='products' size={50} resetKey={`${query}|${place}|${category}|${date}`}>{(page) => (
                                <table className='ux-table inv-grid'>
                                    <thead><tr><th>Product</th><th>Category</th><th className='is-number'>Counted</th><th>Sales unit</th><th className='is-number'>Counted sales value</th></tr></thead>
                                    <tbody>{page.map((row) => (
                                        <tr key={row.key} className={row.entered ? 'is-changed' : undefined}>
                                            <td>{nameOf(row.name, row.productId)}</td>
                                            <td>{(sheet.categories || []).find((c) => c.code === row.category)?.name || row.category || '-'}</td>
                                            <td className='is-number'>
                                                <input className='inv-num' type='number' step='any' min='0' inputMode='decimal' aria-label={`Counted ${row.name}`} value={twoDp(row.raw)} disabled={entryClosed}
                                                    onChange={(event) => setFigures((was) => ({ ...was, [row.productId]: event.target.value === '' ? '' : event.target.value }))} />
                                            </td>
                                            <td>{unitName(row.salesUom)}</td>
                                            <td className='is-number'>{row.entered ? money(row.value) : '-'}</td>
                                        </tr>
                                    ))}</tbody>
                                </table>
                            )}</Paged>
                        ) : <Empty>{rows.length ? 'No product matches the search.' : `No product with a sales price is sold at ${place}${category ? ' in that category' : ''}.`}</Empty>}
                    </Card>
                    <p className='ux-note'>Counts are entered in each product's sales unit. Once saved, the differences are worked out against the records at the end of {showDate(date)} and reviewed in Delivery, Review Reconciliations.</p>
                </>
            )}
        </>
    )
}

export default ReconcileStock
