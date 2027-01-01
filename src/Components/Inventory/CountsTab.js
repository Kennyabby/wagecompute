import { useMemo, useState } from 'react'
import { Button, Card, Check, Dialog, Empty, Field, Notice, Paged, SearchBox, Tag } from '../Shared/ui/kit'
import { downloadList, readListFile } from '../Shared/lists/listSheets'
import { countOf, matches, money, nameOf, qty, round2, round4, showDate, today } from './inventoryFields'
import { EXPECTED_HELP, EXPECTED_LABEL, useExpectedCosts } from '../Shared/expectedCosts'
import { CostLinePicker, useCostLines } from '../Shared/costLines'
import { twoDp } from '../../Resources/twoDp'

const REASONS = ['Stock count', 'Found stock', 'Correction', 'Expired', 'Other']

// A filled-in sheet comes back through readListFile, which checks the file
// itself; the figures then go through the same confirm step and server checks
// as typed ones.
const sheetSpec = (mode) => ({ maxRows: 5000, columns: [{ name: 'productId', heading: 'Product ID' }, { name: 'name', heading: 'Product' }, { name: 'quantity', heading: mode === 'count' ? 'Counted' : 'Add or take away' }] })
const SHEET_WORDS = { sheet: 'Count', one: 'product', many: 'products' }

const CountsTab = ({ fit, snap, may, minDate, kept, act, busy, problem, setProblem, onMovements, onSent }) => {
    // Nobody posts a count directly. A final-rank approver's own count posts
    // at once; anyone else's waits under Requests.
    const finalRank = !!may.ranks?.adjustment && may.ranks.adjustment.level >= may.ranks.adjustment.final
    const sendWord = finalRank ? 'Approve and post' : 'Send for approval'
    const places = (snap.places || []).map((p) => p.name)
    const { countPlace: place, setCountPlace: setPlace } = kept
    const [mode, setMode] = useState('count')
    const [date, setDate] = useState(today())
    const [reason, setReason] = useState('Stock count')
    const [notes, setNotes] = useState('')
    const costs = useCostLines()
    const expected = useExpectedCosts()
    const [costLines, setCostLines] = useState([])
    const [figures, setFigures] = useState({})
    const [query, setQuery] = useState('')
    const [onlyHere, setOnlyHere] = useState(false)
    const [confirming, setConfirming] = useState(false)
    const [category, setCategory] = useState('')
    const [fileNote, setFileNote] = useState(null)
    const goods = useMemo(() => (snap.products || []).filter((p) => (p.type || 'goods') === 'goods'), [snap])
    const rows = useMemo(() => goods.map((p) => {
        const system = round4(p.onHand?.[place] || 0)
        const raw = figures[p.i_d]
        const entered = raw !== undefined && raw !== ''
        const diff = !entered ? 0 : mode === 'count' ? round4(Number(raw) - system) : round4(Number(raw))
        return { key: p.i_d, product: p, system, raw: raw ?? '', entered, diff, value: round2(diff * (Number(p.costPrice) || 0)), search: `${p.i_d} ${p.name} ${p.category || ''} ${p.barcode || ''}` }
    }), [goods, place, figures, mode])
    const shown = rows.filter((r) => matches(r, query) && (!onlyHere || r.system !== 0 || r.entered) && (!category || r.product.category === category))
    const changed = rows.filter((r) => r.entered && Math.abs(r.diff) > 0.0001)
    const entered = rows.filter((r) => r.entered)
    const net = round2(changed.reduce((sum, r) => sum + r.value, 0))
    const negative = rows.find((r) => r.entered && (Number(r.raw) < 0 && mode === 'count'))
    const below = mode === 'change' ? rows.find((r) => r.entered && r.system + r.diff < -0.0001) : null
    const wrong = !place ? 'Choose the place being counted.' : !entered.length ? (mode === 'count' ? 'Enter at least one counted quantity.' : 'Enter at least one quantity to add or take away.') : negative ? `${negative.product.name}: a count cannot be below zero.` : below ? `${below.product.name} would go below zero at ${place}.` : ''

    const downloadSheet = () => downloadList({
        columns: [{ name: 'productId', heading: 'Product ID' }, { name: 'name', heading: 'Product' }, { name: 'unit', heading: 'Unit' }, { name: 'system', heading: 'Records show', type: 'number' }, { name: 'quantity', heading: mode === 'count' ? 'Counted' : 'Add or take away', type: 'number' }],
        rows: shown.map((r) => ({ productId: r.key, name: r.product.name, unit: r.product.salesUom || '', system: r.system, quantity: r.raw })),
    }, `${place} count ${date}`, SHEET_WORDS)
    const fillFromFile = async (event) => {
        const file = event.target.files?.[0]
        event.target.value = ''
        if (!file) return
        setFileNote(null)
        try {
            const read = await readListFile(file, sheetSpec(mode), SHEET_WORDS)
            const byId = new Map(goods.map((p) => [String(p.i_d).toLowerCase(), p]))
            const byName = new Map(goods.map((p) => [String(p.name || '').trim().toLowerCase(), p]))
            const next = {}
            const skipped = []
            read.rows.forEach((row) => {
                if (row.quantity === undefined || row.quantity === '') return
                const product = byId.get(String(row.productId || '').trim().toLowerCase()) || (!row.productId ? byName.get(String(row.name || '').trim().toLowerCase()) : null)
                const value = Number(String(row.quantity).replace(/,/g, ''))
                if (!product) { skipped.push(`Row ${row.line}: ${row.productId || row.name || 'no product'} is not a stocked product`); return }
                if (!Number.isFinite(value) || (mode === 'count' && value < 0)) { skipped.push(`Row ${row.line}: ${product.name} has ${row.quantity}, which is not a ${mode === 'count' ? 'count' : 'quantity'}`); return }
                next[product.i_d] = String(value)
            })
            setFigures((was) => ({ ...was, ...next }))
            setFileNote({ filled: Object.keys(next).length, skipped })
        } catch (error) {
            setFileNote({ filled: 0, skipped: [], problem: error.message || 'The file could not be read.' })
        }
    }

    if (!may.count) return <Empty title='Stock counts need the Adjustments permission'>Ask a workspace admin to tick Adjustments for you in Settings, Team Access.{fit.part('inventory:reconcile') ? ' Closing counts for POS places are done under Reconciliation.' : ''}</Empty>
    const post = () => act('inventory/postAdjustment', { mode, location: place, postingDate: date, reason, notes, ...(costLines.length ? { costLines } : {}), lines: entered.map((r) => (mode === 'count' ? { productId: r.key, counted: Number(r.raw) } : { productId: r.key, change: Number(r.raw) })) }, 'The count could not be sent.', (resp) => { setConfirming(false); setFigures({}); setNotes(''); if (resp?.requested && onSent) onSent() })

    return (
        <>
            <Card>
                <div className='inv-fields'>
                    <Field label='Place'><select value={place} onChange={(event) => { setPlace(event.target.value); setFigures({}) }}><option value=''>Choose a place</option>{places.map((p) => <option key={p} value={p}>{p}</option>)}</select></Field>
                    <Field label='What you are entering'>
                        <select value={mode} onChange={(event) => { setMode(event.target.value); setFigures({}); setReason(event.target.value === 'count' ? 'Stock count' : 'Correction') }}>
                            <option value='count'>What was counted on the shelf</option>
                            <option value='change'>A quantity to add or take away</option>
                        </select>
                    </Field>
                    <Field label='Date' hint={minDate ? 'Without backlog access only today can be used.' : 'The records are compared at the end of this day.'}><input type='date' value={date} min={minDate || undefined} max={today()} onChange={(event) => setDate(event.target.value)} /></Field>
                    <Field label='Reason'><select value={reason} onChange={(event) => setReason(event.target.value)}>{REASONS.map((r) => <option key={r} value={r}>{r}</option>)}</select></Field>
                    <Field label='Category'><select value={category} onChange={(event) => setCategory(event.target.value)}><option value=''>Every category</option>{(snap.categories || []).filter((c) => (c.type || 'goods') === 'goods').map((c) => <option key={c.code} value={c.code}>{c.name}</option>)}</select></Field>
                    <Field label='Notes' wide><input value={notes} maxLength={500} onChange={(event) => setNotes(event.target.value)} placeholder='Who counted, anything found' /></Field>
                    <CostLinePicker costs={costs} value={costLines} onChange={setCostLines} disabled={busy} />
                </div>
            </Card>
            {place ? (
                <>
                    <div className='ux-toolbar'>
                        <SearchBox label='Find a product' placeholder='Search by name, ID or barcode' value={query} onChange={(event) => setQuery(event.target.value)} />
                        <Check label={`Only products with stock at ${place}`} checked={onlyHere} onChange={(event) => setOnlyHere(event.target.checked)} />
                        <span className='ux-muted ux-push'>{countOf(entered.length, 'figure', 'figures')} entered, {countOf(changed.length, 'difference', 'differences')}, {net >= 0 ? 'adds' : 'takes off'} {money(Math.abs(net))}</span>
                        <Button onClick={downloadSheet} disabled={!shown.length}>Download the sheet</Button>
                        <label className='ux-btn'><input type='file' accept='.xlsx,.csv' hidden onChange={fillFromFile} />Fill from a file</label>
                        <Button variant='primary' disabled={busy || !!wrong} onClick={() => { setProblem(''); setConfirming(true) }}>{finalRank ? 'Approve and post' : 'Send'} the {mode === 'count' ? 'count' : 'adjustment'}</Button>
                    </div>
                    {fileNote ? <div className='ux-message'><Notice tone={fileNote.problem || fileNote.skipped.length ? 'warn' : 'good'} title={fileNote.problem ? 'The file was not used' : `${countOf(fileNote.filled, 'figure', 'figures')} filled in from the file`} action={<Button small onClick={() => setFileNote(null)}>Done</Button>}>{fileNote.problem || (fileNote.skipped.length ? <>Left out: {fileNote.skipped.slice(0, 8).join('; ')}{fileNote.skipped.length > 8 ? `; and ${fileNote.skipped.length - 8} more` : ''}. Correct those rows and choose the file again, or type them in.</> : 'Check them below, then post.')}</Notice></div> : null}
                    {problem && !confirming ? <div className='ux-message'><Notice tone='warn' title='Not sent'>{problem}</Notice></div> : null}
                    {wrong && entered.length ? <p className='inv-error' role='alert'>{wrong}</p> : null}
                    <Card flush>
                        {shown.length ? (
                            <Paged rows={shown} label='products' size={50} keepAs='count' resetKey={`${query}|${onlyHere}|${place}|${category}`}>{(page) => (
                                <table className='ux-table inv-grid'>
                                    <thead><tr><th>Product</th><th>Unit</th><th className='is-number'>Records show</th><th className='is-number'>{mode === 'count' ? 'Counted' : 'Add or take away'}</th><th className='is-number'>Difference</th><th className='is-number'>Value</th>{expected.show ? <th className='is-number' title={EXPECTED_HELP}>{EXPECTED_LABEL}</th> : null}</tr></thead>
                                    <tbody>{page.map((r) => (
                                        <tr key={r.key} className={r.entered && Math.abs(r.diff) > 0.0001 ? 'is-changed' : undefined}>
                                            <td>{nameOf(r.product.name, r.key)}</td>
                                            <td>{r.product.salesUom || '-'}</td>
                                            <td className='is-number'>{r.system < 0 ? <Tag tone='bad'>{qty(r.system)}</Tag> : qty(r.system)}</td>
                                            <td className='is-number'><input className='inv-num' type='number' step='any' inputMode='decimal' min={mode === 'count' ? '0' : undefined} aria-label={`${mode === 'count' ? 'Counted' : 'Change'} for ${r.product.name}`} value={twoDp(r.raw)} placeholder={mode === 'count' ? String(Math.max(r.system, 0)) : '0'} onChange={(event) => setFigures((was) => ({ ...was, [r.key]: event.target.value }))} /></td>
                                            <td className='is-number'>{r.entered ? (Math.abs(r.diff) < 0.0001 ? 'Matches' : <Tag tone={r.diff < 0 ? 'warn' : 'good'}>{r.diff > 0 ? '+' : ''}{qty(r.diff)}</Tag>) : '-'}</td>
                                            <td className='is-number'>{r.entered && r.diff ? money(r.value) : '-'}</td>
                                            {expected.show ? <td className='is-number'>{r.entered && r.diff ? money(expected.part(r.key, r.value)) : '-'}</td> : null}
                                        </tr>
                                    ))}</tbody>
                                </table>
                            )}</Paged>
                        ) : <Empty>{goods.length ? 'No product matches.' : 'There are no stocked products to count yet.'}</Empty>}
                    </Card>
                    <p className='ux-note'>Records show what is on hand now. The posting compares with the end of {showDate(date)}, so a sale made meanwhile is counted. Each difference is valued at the product’s cost price.</p>
                </>
            ) : <Empty title='Choose a place to count'>The sheet lists every stocked product with what the records show there.</Empty>}
            {confirming ? (
                <Dialog wide title={`${finalRank ? 'Approve and post' : 'Send'} ${mode === 'count' ? 'the count' : 'the adjustment'} at ${place}${finalRank ? '' : ' for approval'}?`} onClose={() => setConfirming(false)} onSubmit={post} footer={<><Button onClick={() => setConfirming(false)}>Go back</Button><Button variant='primary' type='submit' disabled={busy}>{busy ? 'Sending...' : `${sendWord}, ${countOf(changed.length, 'difference', 'differences')}`}</Button></>}>
                    {problem ? <div className='ux-message'><Notice tone='warn' title='Not sent'>{problem}</Notice></div> : null}
                    {!finalRank ? <p className='ux-note'>{may.ranks?.adjustment ? `Your approval at rank ${may.ranks.adjustment.level} goes on it, and it waits for an approver above your rank.` : 'It waits for someone on the approval rules.'} Nothing changes in stock until it is fully approved, and a count is then compared with the records at the end of its own date.</p> : null}
                    <p>Dated {showDate(date)}, reason {reason.toLowerCase()}. Stock value {net >= 0 ? 'goes up' : 'goes down'} by {money(Math.abs(net))}, posted to the ledger.</p>
                    <ul className='inv-list'>{changed.slice(0, 30).map((r) => <li key={r.key}>{r.product.name}: {r.diff > 0 ? '+' : ''}{qty(r.diff)}, {money(r.value)}</li>)}</ul>
                    {changed.length > 30 ? <p className='ux-note'>And {changed.length - 30} more.</p> : null}
                    {entered.length > changed.length ? <p className='ux-note'>{countOf(entered.length - changed.length, 'figure matches', 'figures match')} the records and posts nothing.</p> : null}
                </Dialog>
            ) : null}
        </>
    )
}

export default CountsTab
