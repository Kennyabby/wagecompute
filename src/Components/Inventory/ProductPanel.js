import { useEffect, useRef, useState } from 'react'
import QRCode from 'qrcode'
import { Button, Empty, LoadFailed, Loading, Notice, Picture, SlideOver, TableRoom, Tag } from '../Shared/ui/kit'
import PurchaseMoves from '../Purchase/PurchaseMoves'
import { EXPECTED_HELP, EXPECTED_LABEL, useExpectedCosts } from '../Shared/expectedCosts'
import { VAT_SHORT } from '../../Resources/vatRules'
import { moveColumns, moveHeading, POLICY_HELP, countOf, money, nameOf, pictureOf, qty, round2, showDate, today, totalOf } from './inventoryFields'

const ageOf = (day) => {
    if (!day) return ''
    const days = Math.round((new Date(`${today()}T00:00:00`) - new Date(`${day}T00:00:00`)) / 86400000)
    return days <= 0 ? 'today' : countOf(days, 'day', 'days')
}

/** A QR code drawn here, so the link never goes to an outside service. */
export const QrImage = ({ text, label }) => {
    const [src, setSrc] = useState('')
    useEffect(() => {
        let live = true
        QRCode.toDataURL(text, { margin: 1, width: 180 }).then((url) => { if (live) setSrc(url) }).catch(() => setSrc(''))
        return () => { live = false }
    }, [text])
    return src ? (
        <figure className='inv-qr'>
            <img src={src} alt={`QR code for ${label}`} width='150' height='150' />
            <figcaption>{label}<a href={src} download={`${label}.png`}>Download</a></figcaption>
        </figure>
    ) : null
}

const monthNow = () => today().slice(0, 7)
const lastDayOf = (month) => { const [y, m] = month.split('-').map(Number); return `${month}-${String(new Date(y, m, 0).getDate()).padStart(2, '0')}` }

/** The old product page's Monthly Overview: what one product sold and bought in a month. */
const MonthTotals = ({ product, ask, expected }) => {
    const [month, setMonth] = useState(monthNow)
    const [data, setData] = useState(null)
    const [failed, setFailed] = useState('')
    const turn = useRef(0)
    const load = async () => {
        if (!/^\d{4}-\d{2}$/.test(month)) return
        const mine = turn.current + 1
        turn.current = mine
        setData(null)
        setFailed('')
        const end = lastDayOf(month)
        const resp = await ask('inventory/ledger', { from: `${month}-01`, to: end < today() ? end : today(), productIds: [product.i_d] })
        if (turn.current !== mine) return
        if (resp?.err || !resp?.ok) setFailed(resp?.mess || 'The month could not be worked out.')
        else setData(resp)
    }
    useEffect(() => { load() }, [month, product.i_d]) // eslint-disable-line react-hooks/exhaustive-deps
    const t = data?.totals || {}
    const soldExpected = (data?.lines || []).filter((l) => l.label === 'Sales' || /sale|pos/i.test(`${l.entryType || ''} ${l.documentType || ''}`)).reduce((n, l) => n + expected.line(l._id), 0)
    return (
        <>
            <div className='inv-month-head'>
                <h3 className='ux-section inv-gap'>Month by month</h3>
                <input className='ux-input' type='month' aria-label='Month' value={month} max={monthNow()} onChange={(event) => setMonth(event.target.value)} />
            </div>
            {failed ? <LoadFailed onRetry={load}>{failed}</LoadFailed> : !data ? <Loading label='Working out the month' rows={2} /> : (
                <>
                    <dl className='ux-facts inv-facts'>
                        <div><dt>Sold</dt><dd>{qty(Math.abs(t.soldQty || 0), product.salesUom)}</dd></div>
                        <div><dt>Sales amount</dt><dd>{money(Math.abs(t.salesValue || 0))}</dd></div>
                        <div><dt>Cost of what was sold</dt><dd>{money(Math.abs(t.costOfGoodsSold || 0))}</dd></div>
                        {soldExpected ? <div title={EXPECTED_HELP}><dt>{EXPECTED_LABEL} in it</dt><dd>{money(soldExpected)}</dd></div> : null}
                        <div><dt>Bought</dt><dd>{qty(Math.abs(t.purchasedQty || 0), product.salesUom)}</dd></div>
                        <div><dt>Purchase cost</dt><dd>{money(Math.abs(t.purchaseCost || 0))}</dd></div>
                    </dl>
                    <p className='ux-note'>{showDate(data.from)} to {showDate(data.to)}, every place.{data.limited ? ' Without backlog access only today is counted.' : ''}</p>
                </>
            )}
        </>
    )
}

const ProductPanel = ({ product, snap, ask, may, vendors, purchaseLink, vendorLink, from, place = '', onAllPlaces, onSales, onBack, onEdit, onDelete, onBom, onRestock, onCost, onClose }) => {
    const expected = useExpectedCosts()
    const [history, setHistory] = useState(null)
    // The receipt whose stock changes are open, as PurchaseMoves shows them on a purchase.
    const [moving, setMoving] = useState(null)
    // Receipts whose reason they cannot be reversed is open under the row.
    const [why, setWhy] = useState({})
    const [failed, setFailed] = useState('')
    const turn = useRef(0)
    const load = async () => {
        const mine = turn.current + 1
        turn.current = mine
        setFailed('')
        const resp = await ask('inventory/productHistory', { productId: product.i_d })
        if (turn.current !== mine) return
        if (resp?.err || !resp?.ok) setFailed(resp?.mess || 'The history could not be loaded.')
        else setHistory(resp)
    }
    useEffect(() => { setHistory(null); load() }, [product.i_d]) // eslint-disable-line react-hooks/exhaustive-deps

    const goods = (product.type || 'goods') === 'goods'
    // Opened from one place on the Stock report: its rows only, until Show every place.
    const atPlace = (location) => !place || (location || '') === place
    const places = history ? history.places.filter((p) => atPlace(p.location)) : []
    const receipts = history ? history.receipts.filter((r) => atPlace(r.location)) : []
    // /purchase/lineMoves is for workspace admins, as on the purchase itself.
    const opensMoves = !!may.admin
    // One column per kind of movement, only for kinds that happened.
    const placeKinds = moveColumns(places.flatMap((p) => p.kinds.map((k) => k.label)))
    const receiptKinds = moveColumns(receipts.flatMap((r) => r.changes.map((c) => c.label)))
    const signed = (value) => `${value > 0 ? '+' : ''}${qty(value)}`
    const loadMoves = async (receipt) => {
        const resp = await ask('purchase/lineMoves', { purchaseCreatedAt: receipt.purchaseCreatedAt, productId: product.i_d })
        if (resp?.err || !resp?.ok) throw new Error(resp?.mess || 'The stock changes could not be loaded. Check the connection and try again.')
        return resp
    }
    const onHand = totalOf(product.onHand)
    const category = (snap.categories || []).find((c) => c.code === product.category)?.name || product.category || 'None'
    const vendor = vendors.find((v) => String(v._id) === String(product.preferredVendorId))
    const bom = (snap.boms || []).find((b) => b.productId === product.i_d)
    const usedIn = (snap.boms || []).filter((b) => (b.components || []).some((c) => c.productId === product.i_d))
    const low = (snap.low || []).filter((l) => l.productId === product.i_d)
    const policy = history?.product?.policyLabel || snap.policies?.[product.stockPolicy || 'average'] || 'Weighted average'
    const menu = snap.control?.menuAddress
    const margin = Number(product.salesPrice) > 0 ? Math.round(((Number(product.salesPrice) - (Number(product.costPrice) || 0)) / Number(product.salesPrice)) * 100) : null

    return (
        <SlideOver
            wide
            title={nameOf(product.name, product.i_d)}
            subtitle={`${goods ? 'Stocked goods' : 'Service'}, ${category}`}
            onClose={onClose}
            footer={(
                <>
                    {from ? <Button onClick={onBack}>Back to {from}</Button> : null}
                    {may.products ? <Button variant='danger' onClick={onDelete}>Delete</Button> : null}
                    <span className='ux-push' />
                    {goods && may.products ? <Button onClick={onBom}>{bom ? 'Bill of materials' : 'Set up a bill of materials'}</Button> : null}
                    {goods && onRestock ? <Button onClick={() => onRestock(low.length ? low : [{ productId: product.i_d, name: product.name, location: product.buyTo || '', qty: onHand, reorderQty: Number(product.reorderQty) || 1, preferredVendorId: product.preferredVendorId || '' }])}>Start a purchase request</Button> : null}
                    {may.products ? <Button variant='primary' onClick={onEdit}>Edit</Button> : null}
                </>
            )}
        >
            {low.length ? <div className='ux-message'><Notice tone={low.some((l) => l.out) ? 'bad' : 'warn'} title={low.some((l) => l.out) ? 'Out of stock' : 'Running low'} action={onRestock ? <Button small onClick={() => onRestock(low)}>Start a purchase request</Button> : null}>{low.map((l) => `${l.location}: ${qty(l.qty)} on hand, restock at ${qty(l.level)}`).join('. ')}.</Notice></div> : null}
            <div className='inv-panel-top'>
                <Picture src={pictureOf(product)} alt={product.name} empty='No picture' />
                <dl className='ux-facts inv-facts'>
                    <div><dt>Cost price</dt><dd><button type='button' className='ux-row-button inv-cost' onClick={onCost} title='See how the cost was worked out'>{money(product.costPrice)}</button><small className='inv-sub'>Press it to see how it was worked out</small></dd></div>
                    {goods && expected.show ? <div title={EXPECTED_HELP}><dt>{EXPECTED_LABEL}</dt><dd>{money(Math.max(0, expected.product(product.i_d).stock))}<small className='inv-sub'>Of what is in stock, {money(expected.product(product.i_d).sales)} in sales</small></dd></div> : null}
                    <div><dt>Sales price</dt><dd>{money(product.salesPrice)}{margin !== null ? <small className='inv-sub'>Margin {margin}%</small> : null}</dd></div>
                    {Number(product.vipPrice) > 0 ? <div><dt>VIP price</dt><dd>{money(product.vipPrice)}</dd></div> : null}
                    {goods ? <div><dt>On hand</dt><dd>{qty(onHand, product.salesUom)}<small className='inv-sub'>Worth {money(Math.max(onHand, 0) * (Number(product.costPrice) || 0))}</small></dd></div> : null}
                    <div><dt>Units</dt><dd>Sold in {product.salesUom || '-'}, bought in {product.purchaseUom || '-'}</dd></div>
                    {goods ? <div><dt>Stock order</dt><dd>{policy}<small className='inv-sub'>{POLICY_HELP[history?.product?.policy || product.stockPolicy || 'average']}</small></dd></div> : null}
                    {goods ? <div><dt>Restock</dt><dd>At {qty(product.restockLevel === '' || product.restockLevel === undefined ? 10 : product.restockLevel)} unless a place has its own level{Number(product.reorderQty) > 0 ? `, order ${qty(product.reorderQty)}` : ''}</dd></div> : null}
                    {goods ? <div><dt>Bought from</dt><dd>{vendor ? (vendorLink(String(vendor._id)) ? <button type='button' className='ux-row-button' onClick={vendorLink(String(vendor._id))}>{nameOf(vendor.name, vendor.vendorNo)}</button> : nameOf(vendor.name, vendor.vendorNo)) : 'No preferred vendor'}</dd></div> : null}
                    {product.barcode ? <div><dt>Barcode</dt><dd>{product.barcode}</dd></div> : null}
                    <div><dt>VAT</dt><dd>{VAT_SHORT[product.vatType] || VAT_SHORT.inclusive}{product.purchaseVatType && product.purchaseVatType !== product.vatType ? <small className='inv-sub'>{VAT_SHORT[product.purchaseVatType]} when bought</small> : null}</dd></div>
                    {bom ? <div><dt>Made from</dt><dd>{(bom.components || []).map((c) => `${qty(c.quantity)} ${c.productName || c.productId}`).join(', ')}<small className='inv-sub'>Makes {qty(bom.yields || 1)} a batch</small></dd></div> : null}
                    {usedIn.length ? <div><dt>Used to make</dt><dd>{usedIn.map((b) => b.productName || b.productId).join(', ')}</dd></div> : null}
                </dl>
            </div>
            <MonthTotals product={product} ask={ask} />

            {!goods ? <p className='ux-note'>Services carry no stock, so there are no places, batches or receipts to show.</p> : failed && !history ? <LoadFailed onRetry={load}>{failed}</LoadFailed> : !history ? <Loading label='Loading its history' rows={4} /> : (
                <>
                    {place ? <div className='ux-message'><Notice title={`Showing ${place} only`} action={onAllPlaces ? <Button small onClick={onAllPlaces}>Show every place</Button> : null}>Opened from that place on the Stock report. Places, batches and receipts elsewhere are hidden.</Notice></div> : null}
                    <h3 className='ux-section inv-gap'>By place</h3>
                    {places.length ? (
                        <TableRoom>
                            <table className='ux-table'>
                                <thead><tr><th>Place</th><th className='is-number'>On hand now</th><th className='is-number'>Restock when at or below</th>{placeKinds.map((label) => <th key={label} className='is-number' title={label}>{moveHeading(label)}</th>)}</tr></thead>
                                <tbody>{places.map((p) => (
                                    <tr key={p.location}>
                                        <td>{p.location || 'No place'}</td>
                                        <td className='is-number'>{p.onHand < 0 ? <Tag tone='bad'>{qty(p.onHand)}</Tag> : p.onHand <= p.restockLevel ? <Tag tone='warn'>{qty(p.onHand)}</Tag> : qty(p.onHand)}</td>
                                        <td className='is-number'>{qty(p.restockLevel)}</td>
                                        {placeKinds.map((label) => { const k = p.kinds.find((one) => one.label === label); return <td key={label} className='is-number'>{k ? signed(k.qty) : '-'}</td> })}
                                    </tr>
                                ))}</tbody>
                            </table>
                        </TableRoom>
                    ) : <Empty>No stock has moved for it yet.</Empty>}

                    <h3 className='ux-section inv-gap'>Batches on hand, {policy.toLowerCase()}</h3>
                    {places.some((p) => p.batches.length) ? (
                        <TableRoom>
                            <table className='ux-table'>
                                <thead><tr><th>Place</th><th>Came in</th><th>From</th><th className='is-number'>Left</th><th className='is-number'>Of</th><th className='is-number'>Each</th><th>Age</th><th>Expires</th></tr></thead>
                                <tbody>{places.flatMap((p) => p.batches.map((b, i) => (
                                    <tr key={`${p.location}-${b.lineId || i}`}>
                                        <td>{p.location}</td>
                                        <td><span className='ux-date'>{showDate(b.day)}</span></td>
                                        <td>{b.reference && b.kind === 'purchases' && purchaseLink(b.reference) ? <button type='button' className='ux-row-button' onClick={purchaseLink(b.reference)}>{b.reference}</button> : b.reference || '-'}{b.batch ? <small className='inv-sub'>Batch {b.batch}</small> : null}</td>
                                        <td className='is-number'>{qty(b.qty)}</td>
                                        <td className='is-number'>{qty(b.received)}</td>
                                        <td className='is-number'>{money(b.unitCost)}</td>
                                        <td>{ageOf(b.day)}</td>
                                        <td>{b.expiry ? (b.expiry < today() ? <Tag tone='bad'>Expired {showDate(b.expiry)}</Tag> : <span className='ux-date'>{showDate(b.expiry)}</span>) : '-'}</td>
                                    </tr>
                                )))}</tbody>
                            </table>
                        </TableRoom>
                    ) : <Empty>Nothing is on hand.</Empty>}

                    <h3 className='ux-section inv-gap'>Purchase receipts</h3>
                    {receipts.length ? (
                        <TableRoom>
                            <table className='ux-table'>
                                <thead><tr><th>Purchase</th><th>Vendor</th><th>Received</th><th>Place</th><th className='is-number'>Quantity received</th><th className='is-number'>Cost</th>{expected.show ? <th className='is-number' title={EXPECTED_HELP}>{EXPECTED_LABEL}</th> : null}<th className='is-number'>Sold to customers since</th>{receiptKinds.map((label) => <th key={label} className='is-number' title={label}>{moveHeading(label)} since</th>)}<th className='is-number'>Left of this receipt</th><th>Can it be reversed</th></tr></thead>
                                <tbody>{receipts.flatMap((r, i) => [
                                    <tr key={`${r.purchaseNo}-${i}`}>
                                        <td className='inv-nowrap'>{r.purchaseNo && purchaseLink(r.purchaseNo) ? <button type='button' className='ux-row-button' onClick={purchaseLink(r.purchaseNo)}>{r.purchaseNo}</button> : r.purchaseNo || '-'}</td>
                                        <td>{r.vendorId && vendorLink(r.vendorId) ? <button type='button' className='ux-row-button' onClick={vendorLink(r.vendorId)}>{nameOf(r.vendor, r.vendorNo)}</button> : nameOf(r.vendor, r.vendorNo) || '-'}</td>
                                        <td><span className='ux-date'>{showDate(r.day)}</span>{r.expiry ? <small className='inv-sub'>Expires {showDate(r.expiry)}</small> : null}</td>
                                        <td>{r.location}</td>
                                        <td className='is-number'>{qty(r.quantity)}</td>
                                        <td className='is-number'>{money(r.cost)}<small className='inv-sub'>{money(r.quantity ? round2(r.cost / r.quantity) : 0)} each</small></td>
                                        {expected.show ? <td className='is-number'>{expected.receipt(product.i_d, r.purchaseNo) ? money(expected.receipt(product.i_d, r.purchaseNo)) : '-'}</td> : null}
                                        <td className='is-number'>{r.sold ? (onSales ? <button type='button' className='ux-row-button' title='Open these sales in Movements' onClick={() => onSales(r.location, r.day)}>{qty(r.sold)}</button> : qty(r.sold)) : '-'}</td>
                                        {receiptKinds.map((label) => {
                                            const c = r.changes.find((one) => one.label === label)
                                            if (!c) return <td key={label} className='is-number'>-</td>
                                            return <td key={label} className='is-number'>{opensMoves && r.purchaseCreatedAt
                                                ? <button type='button' className='ux-row-button' title={`${c.how} Press to see each one, its ledger entries and how it is settled.`} onClick={() => setMoving(r)}>{signed(c.qty)}</button>
                                                : <span title={c.how}>{signed(c.qty)}</span>}</td>
                                        })}
                                        <td className='is-number'>{r.balance !== null ? qty(r.balance) : '-'}</td>
                                        <td>{r.reversible ? <Tag tone='good'>Yes</Tag> : r.reversal ? <span className='inv-nowrap'><Tag>No</Tag> <button type='button' className='ux-row-button' aria-expanded={!!why[i]} onClick={() => setWhy((was) => ({ ...was, [i]: !was[i] }))}>{why[i] ? 'Hide why' : 'Why not'}</button></span> : <Tag>No</Tag>}</td>
                                    </tr>,
                                    why[i] && r.reversal ? <tr key={`${r.purchaseNo}-${i}-why`} className='inv-why-row'><td colSpan={9 + receiptKinds.length}><p className='inv-why-text'><strong>Why it cannot be reversed:</strong> {r.reversal}</p></td></tr> : null,
                                ])}</tbody>
                            </table>
                        </TableRoom>
                    ) : <Empty>No purchase has been received for it yet.</Empty>}
                </>
            )}
            {moving ? <PurchaseMoves line={{ productId: product.i_d, name: product.name, purchaseUom: moving.purchaseUom || product.purchaseUom, next: moving.next, otherKinds: moving.changes }} uoms={snap.units || []} receivedOn={moving.day} loadMoves={() => loadMoves(moving)} onClose={() => setMoving(null)} /> : null}
            {menu && goods ? (
                <>
                    <h3 className='ux-section inv-gap'>Menu QR codes</h3>
                    <div className='inv-qrs'>
                        <QrImage text={`${menu}/menu?productId=${encodeURIComponent(product.i_d)}&priceType=normal`} label={`${product.name} menu`} />
                        {Number(product.vipPrice) > 0 ? <QrImage text={`${menu}/menu?productId=${encodeURIComponent(product.i_d)}&priceType=vip`} label={`${product.name} VIP menu`} /> : null}
                    </div>
                </>
            ) : null}
        </SlideOver>
    )
}

export default ProductPanel
