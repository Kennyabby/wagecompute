import { useEffect, useRef, useState } from 'react'
import QRCode from 'qrcode'
import { Button, Empty, LoadFailed, Loading, Notice, Picture, SlideOver, TableRoom, Tag } from '../Shared/ui/kit'
import { POLICY_HELP, countOf, money, nameOf, pictureOf, qty, round2, showDate, today, totalOf } from './inventoryFields'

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
const MonthTotals = ({ product, ask }) => {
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
                        <div><dt>Bought</dt><dd>{qty(Math.abs(t.purchasedQty || 0), product.salesUom)}</dd></div>
                        <div><dt>Purchase cost</dt><dd>{money(Math.abs(t.purchaseCost || 0))}</dd></div>
                    </dl>
                    <p className='ux-note'>{showDate(data.from)} to {showDate(data.to)}, every place.{data.limited ? ' Without backlog access only today is counted.' : ''}</p>
                </>
            )}
        </>
    )
}

const ProductPanel = ({ product, snap, ask, may, vendors, purchaseLink, vendorLink, from, onBack, onEdit, onDelete, onBom, onRestock, onCost, onClose }) => {
    const [history, setHistory] = useState(null)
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
                    <div><dt>Sales price</dt><dd>{money(product.salesPrice)}{margin !== null ? <small className='inv-sub'>Margin {margin}%</small> : null}</dd></div>
                    {Number(product.vipPrice) > 0 ? <div><dt>VIP price</dt><dd>{money(product.vipPrice)}</dd></div> : null}
                    {goods ? <div><dt>On hand</dt><dd>{qty(onHand, product.salesUom)}<small className='inv-sub'>Worth {money(Math.max(onHand, 0) * (Number(product.costPrice) || 0))}</small></dd></div> : null}
                    <div><dt>Units</dt><dd>Sold in {product.salesUom || '-'}, bought in {product.purchaseUom || '-'}</dd></div>
                    {goods ? <div><dt>Stock order</dt><dd>{policy}<small className='inv-sub'>{POLICY_HELP[history?.product?.policy || product.stockPolicy || 'average']}</small></dd></div> : null}
                    {goods ? <div><dt>Restock</dt><dd>At {qty(product.restockLevel === '' || product.restockLevel === undefined ? 10 : product.restockLevel)} unless a place has its own level{Number(product.reorderQty) > 0 ? `, order ${qty(product.reorderQty)}` : ''}</dd></div> : null}
                    {goods ? <div><dt>Bought from</dt><dd>{vendor ? (vendorLink(String(vendor._id)) ? <button type='button' className='ux-row-button' onClick={vendorLink(String(vendor._id))}>{nameOf(vendor.name, vendor.vendorNo)}</button> : nameOf(vendor.name, vendor.vendorNo)) : 'No preferred vendor'}</dd></div> : null}
                    {product.barcode ? <div><dt>Barcode</dt><dd>{product.barcode}</dd></div> : null}
                    {Number(product.salesVat) > 0 || Number(product.purchaseVat) > 0 ? <div><dt>VAT</dt><dd>{Number(product.salesVat) || 0}% on sales, {Number(product.purchaseVat) || 0}% on purchases</dd></div> : null}
                    {bom ? <div><dt>Made from</dt><dd>{(bom.components || []).map((c) => `${qty(c.quantity)} ${c.productName || c.productId}`).join(', ')}<small className='inv-sub'>Makes {qty(bom.yields || 1)} a batch</small></dd></div> : null}
                    {usedIn.length ? <div><dt>Used to make</dt><dd>{usedIn.map((b) => b.productName || b.productId).join(', ')}</dd></div> : null}
                </dl>
            </div>
            <MonthTotals product={product} ask={ask} />

            {!goods ? <p className='ux-note'>Services carry no stock, so there are no places, batches or receipts to show.</p> : failed && !history ? <LoadFailed onRetry={load}>{failed}</LoadFailed> : !history ? <Loading label='Loading its history' rows={4} /> : (
                <>
                    <h3 className='ux-section inv-gap'>By place</h3>
                    {history.places.length ? (
                        <TableRoom>
                            <table className='ux-table'>
                                <thead><tr><th>Place</th><th className='is-number'>On hand</th><th className='is-number'>Restock at</th><th>Movements</th></tr></thead>
                                <tbody>{history.places.map((p) => (
                                    <tr key={p.location}>
                                        <td>{p.location || 'No place'}</td>
                                        <td className='is-number'>{p.onHand < 0 ? <Tag tone='bad'>{qty(p.onHand)}</Tag> : p.onHand <= p.restockLevel ? <Tag tone='warn'>{qty(p.onHand)}</Tag> : qty(p.onHand)}</td>
                                        <td className='is-number'>{qty(p.restockLevel)}</td>
                                        <td className='inv-kinds'>{p.kinds.map((k) => <span key={k.label}>{k.label} {k.qty > 0 ? '+' : ''}{qty(k.qty)}</span>)}</td>
                                    </tr>
                                ))}</tbody>
                            </table>
                        </TableRoom>
                    ) : <Empty>No stock has moved for it yet.</Empty>}

                    <h3 className='ux-section inv-gap'>Batches on hand, {policy.toLowerCase()}</h3>
                    {history.places.some((p) => p.batches.length) ? (
                        <TableRoom>
                            <table className='ux-table'>
                                <thead><tr><th>Place</th><th>Came in</th><th>From</th><th className='is-number'>Left</th><th className='is-number'>Of</th><th className='is-number'>Each</th><th>Age</th><th>Expires</th></tr></thead>
                                <tbody>{history.places.flatMap((p) => p.batches.map((b, i) => (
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
                    {history.receipts.length ? (
                        <TableRoom>
                            <table className='ux-table'>
                                <thead><tr><th>Purchase</th><th>Vendor</th><th>Received</th><th>Place</th><th className='is-number'>Quantity</th><th className='is-number'>Cost</th><th>Since then</th><th>Can it be reversed</th></tr></thead>
                                <tbody>{history.receipts.map((r, i) => (
                                    <tr key={`${r.purchaseNo}-${i}`}>
                                        <td>{r.purchaseNo && purchaseLink(r.purchaseNo) ? <button type='button' className='ux-row-button' onClick={purchaseLink(r.purchaseNo)}>{r.purchaseNo}</button> : r.purchaseNo || '-'}</td>
                                        <td>{r.vendorId && vendorLink(r.vendorId) ? <button type='button' className='ux-row-button' onClick={vendorLink(r.vendorId)}>{nameOf(r.vendor, r.vendorNo)}</button> : nameOf(r.vendor, r.vendorNo) || '-'}</td>
                                        <td><span className='ux-date'>{showDate(r.day)}</span>{r.expiry ? <small className='inv-sub'>Expires {showDate(r.expiry)}</small> : null}</td>
                                        <td>{r.location}</td>
                                        <td className='is-number'>{qty(r.quantity)}</td>
                                        <td className='is-number'>{money(r.cost)}<small className='inv-sub'>{money(r.quantity ? round2(r.cost / r.quantity) : 0)} each</small></td>
                                        <td className='inv-kinds'>
                                            {r.sold ? <span>Sold {qty(r.sold)}</span> : null}
                                            {r.changes.map((c) => <span key={c.kind} title={c.how}>{c.label} {qty(c.qty)}</span>)}
                                            {r.balance !== null ? <span>Left {qty(r.balance)}</span> : null}
                                        </td>
                                        <td>{r.reversible ? <Tag tone='good'>Yes</Tag> : r.reversal ? <span className='inv-why'>{r.reversal}</span> : <Tag>No</Tag>}</td>
                                    </tr>
                                ))}</tbody>
                            </table>
                        </TableRoom>
                    ) : <Empty>No purchase has been received for it yet.</Empty>}
                </>
            )}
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
