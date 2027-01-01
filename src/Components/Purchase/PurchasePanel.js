import { useEffect, useMemo, useState } from 'react'
import { IoArrowBack } from 'react-icons/io5'
import { Button, Dialog, Empty, Field, LoadFailed, Loading, Notice, Paged, Picture, SlideOver, Stat, Tag } from '../Shared/ui/kit'
import { showDate } from '../Employees/employeeFields'
import { CostLineWords } from '../Shared/costLines'
import { OverBudget } from '../Shared/budgetCheck'
import PurchaseMoves from './PurchaseMoves'
import PurchaseInvoices from './PurchaseInvoices'
import { GOODS, INVOICES, PAYMENTS, countOf, figure, inUnit, keyOf, money, round2, salesValueOf, stageOf, stateOf, stockNow, sumOf } from './purchaseFields'

const WAYBILL_TYPES = 'image/*,.heic,.pdf'

/**
 * The products of a purchase or a request. `atApproval` is the stock the
 * server took when it was approved; `showNow` adds the stock of this moment.
 */
const Lines = ({ lines, products, uoms, admin, atApproval, showNow, productLink }) => {
    const unitName = (code) => uoms.find((entry) => keyOf(entry.code) === keyOf(code))?.name || code || '-'
    if (!lines.length) return <Empty title='No products on it' />
    return (
        <Paged rows={lines} label='products'>{(shown) => (
            <table className='ux-table pur-lines'>
                <thead>
                    <tr>
                        <th>Product</th><th>ID</th>
                        {atApproval ? <th className='is-number'>Stock at approval</th> : null}
                        {showNow ? <th className='is-number'>In stock now</th> : null}
                        <th className='is-number'>Quantity</th><th>Unit</th><th className='is-number'>Base units</th><th className='is-number'>Amount</th>
                        {admin ? <th className='is-number'>Sales value</th> : null}
                    </tr>
                </thead>
                <tbody>
                    {shown.map((line, index) => {
                        const product = products.find((entry) => entry.i_d === line.productId)
                        return (
                            <tr key={`${line.productId}-${index}`}>
                                <td data-label='Product'>{line.name || product?.name || '-'}</td>
                                <td data-label='ID' className='ux-id'>{productLink?.(line.productId) ? <button type='button' className='ux-row-button' title='Open the product in Inventory' onClick={productLink(line.productId)}>{line.productId}</button> : line.productId}</td>
                                {atApproval ? <td data-label='Stock at approval' className='is-number'>{inUnit(atApproval[line.productId], line.purchaseUom, uoms)}</td> : null}
                                {showNow ? <td data-label='In stock now' className='is-number'>{inUnit(stockNow(product), line.purchaseUom, uoms)}</td> : null}
                                <td data-label='Quantity' className='is-number'>{figure(line.quantity || line.baseQuantity)}</td>
                                <td data-label='Unit'>{line.quantity ? unitName(line.purchaseUom) : unitName(line.baseUom) || 'units'}</td>
                                <td data-label='Base units' className='is-number'>{figure(line.baseQuantity)}</td>
                                <td data-label='Amount' className='is-number'>{money(line.totalCost)}</td>
                                {admin ? <td data-label='Sales value' className='is-number'>{money((Number(product?.salesPrice) || 0) * (Number(line.baseQuantity) || 0))}</td> : null}
                            </tr>
                        )
                    })}
                </tbody>
            </table>
        )}</Paged>
    )
}

/**
 * Each received product followed from its receipt to the next receipt of the
 * same product: the opening stock, what came in, what was sold and what else
 * moved, and the balance. The balance is the next receipt's opening stock.
 */
const Since = ({ lines, uoms, values, onMoves }) => (
    <Paged rows={lines} label='products'>{(shown) => (
        <table className='ux-table pur-lines pur-since'>
            <thead>
                <tr>
                    <th>Product</th>
                    <th className='is-number'>At approval</th>
                    <th className='is-number'>Opening</th>
                    <th className='is-number'>Received</th>
                    <th className='is-number'>Sold</th>
                    <th className='is-number'>Other changes</th>
                    <th className='is-number'>Balance</th>
                    {values ? <th className='is-number'>Expected sales</th> : null}
                    {values ? <th className='is-number'>Sold for</th> : null}
                    <th>Until</th>
                </tr>
            </thead>
            <tbody>
                {shown.map((line) => (
                    <tr key={line.productId}>
                        <td data-label='Product'>{line.name || line.productId}<span className='pur-sub'>{line.productId}</span></td>
                        <td data-label='At approval' className='is-number'>{line.atApproval === null ? '-' : inUnit(line.atApproval, line.purchaseUom, uoms)}</td>
                        <td data-label='Opening' className='is-number'>
                            {line.opening < 0 ? <span className='pur-tags'><Tag tone='bad'>Below zero</Tag></span> : null}
                            {inUnit(line.opening, line.purchaseUom, uoms)}
                            {line.changedSince ? <span className='pur-sub'>{inUnit(line.atReceipt, line.purchaseUom, uoms)} when received; lines dated earlier were entered or removed since</span> : line.openingWorkedOut ? <span className='pur-sub'>worked out from the stock lines</span> : null}
                        </td>
                        <td data-label='Received' className='is-number'>{inUnit(line.received, line.purchaseUom, uoms)}</td>
                        <td data-label='Sold' className='is-number'>{inUnit(line.sold, line.purchaseUom, uoms)}{line.received > 0 ? <span className='pur-sub'>{figure(round2((line.sold / line.received) * 100))}% of what came in</span> : null}</td>
                        <td data-label='Other changes' className='is-number'>
                            {(line.otherKinds || []).length ? (
                                <button type='button' className='ux-row-button' title='See each change, its ledger entries and how it is settled' onClick={() => onMoves(line)}>
                                    {line.other ? `${line.other > 0 ? '+' : ''}${inUnit(line.other, line.purchaseUom, uoms)}` : 'None in all'}
                                    <span className='pur-sub'>{line.otherKinds.slice(0, 2).map((kind) => `${kind.label} ${kind.qty > 0 ? '+' : ''}${figure(kind.qty)}`).join(', ')}{line.otherKinds.length > 2 ? `, ${line.otherKinds.length - 2} more` : ''}</span>
                                </button>
                            ) : '-'}
                        </td>
                        <td data-label='Balance' className='is-number'><b>{inUnit(line.balance, line.purchaseUom, uoms)}</b></td>
                        {values ? <td data-label='Expected sales' className='is-number'>{money(line.expected)}</td> : null}
                        {values ? <td data-label='Sold for' className='is-number'>{money(line.soldValue)}</td> : null}
                        <td data-label='Until'>
                            {line.next
                                ? <span className='pur-tags'><Tag>Bought again</Tag><span className='pur-sub'>{line.next.documentNo || 'Next receipt'}{line.next.date ? `, ${showDate(line.next.date)}` : ''}</span></span>
                                : <Tag tone='good'>Still selling</Tag>}
                        </td>
                    </tr>
                ))}
            </tbody>
        </table>
    )}</Paged>
)

/**
 * One purchase, or one request for a purchase. `row` is a row of the list;
 * request rows carry `approval`, purchase rows `record`.
 */
const PurchasePanel = ({
    row, loadLines, loadTrack, loadMoves, onReconcile, products, uoms, fileSrc, admin, approver, mine, seesStock, mayPrint, methodsLabel, handlerLink, vendorLink, productLink, whoIs = (login) => login, from, onBack,
    steps = null, loadDetail, billLink, onInvoice, onReverseInvoice, onCloseOrder, onOpenPart,
    busy, problem, onReceive, onPay, onReverse, onDelete, onPrint, onUpload, onRemoveWaybill,
    onApprove, onPost, onResend, onRemoveRequest, onClose,
}) => {
    const approval = row.approval || null
    const record = row.record || null
    const [lines, setLines] = useState(null)
    const [failed, setFailed] = useState('')
    const [track, setTrack] = useState(null)
    const [trackFailed, setTrackFailed] = useState('')
    const [moving, setMoving] = useState(null)
    const [asking, setAsking] = useState('')
    const [file, setFile] = useState(null)
    const [preview, setPreview] = useState('')
    const [detail, setDetail] = useState(null)
    const [detailFailed, setDetailFailed] = useState('')
    const [reason, setReason] = useState('')
    const closed = record && stageOf(record) === 'closed'
    const receipt = record && ['receipt', 'closed'].includes(stageOf(record))
    const separate = !!record?.separate && !receipt
    const toInvoice = separate && row.invoice !== 'full'
    const mayInvoice = !!steps?.may?.invoice
    const follows = !!record && !receipt && seesStock

    const load = async () => {
        setFailed('')
        try { setLines(await loadLines(row)) } catch (error) { setFailed(error.message || 'The products could not be loaded. Check the connection and try again.') }
    }
    const loadSince = async () => {
        setTrackFailed('')
        try { setTrack(await loadTrack(row)) } catch (error) { setTrackFailed(error.message || 'The stock could not be worked out. Check the connection and try again.') }
    }
    const loadInvoices = async () => {
        if (!record || !(record.separate || record.orderRoot)) return
        setDetailFailed('')
        try { setDetail(await loadDetail(row)) } catch (error) { setDetailFailed(error.message || 'The invoices could not be loaded. Check the connection and try again.') }
    }
    useEffect(() => { loadInvoices() }, [row.key, record?.stage, record?.invoiceState, record?.invoicedAmount, record?.paidAmount, record?.orderRoot]) // eslint-disable-line react-hooks/exhaustive-deps
    useEffect(() => { setLines(null); load() }, [row.key, record?.stage, record?.productsRef]) // eslint-disable-line react-hooks/exhaustive-deps
    useEffect(() => { setTrack(null); if (follows) loadSince() }, [row.key, record?.stage, record?.productsRef, follows]) // eslint-disable-line react-hooks/exhaustive-deps
    useEffect(() => {
        if (!file || !String(file.type).startsWith('image/')) { setPreview(''); return undefined }
        const url = URL.createObjectURL(file)
        setPreview(url)
        return () => URL.revokeObjectURL(url)
    }, [file])

    const fields = approval ? approval.data?.purchaseFields || {} : record
    const state = approval ? stateOf(approval) : null
    const goods = record ? GOODS[stageOf(record)] : null
    const payment = record ? PAYMENTS[row.payment] : null
    const total = lines ? sumOf(lines, 'totalCost') : 0
    const handler = handlerLink(fields.purchaseHandler)
    const vendorOpen = vendorLink && fields.vendorId ? vendorLink(fields.vendorId) : undefined
    const vendorShown = vendorOpen ? <button type='button' className='ux-row-button' title='Open the vendor under Customers and Vendors' onClick={vendorOpen}>{row.vendor}</button> : row.vendor || '-'
    const title = approval ? `Purchase request, ${row.vendor || 'no vendor'}` : `Purchase ${row.id || ''}`.trim()
    const receivedLines = useMemo(() => (lines || []).length, [lines])
    // Where the goods went, as kept when they came in. Settings changed
    // since then do not move an old purchase.
    const wentTo = record?.receivedLocation || [...new Set((lines || []).map((line) => line.location).filter(Boolean))].join(', ') || record?.location || ''
    const atApproval = approval ? approval.stockAtDecision || null : record?.stockAtApproval || null

    // Expected sales: the selling prices when the goods came in, where the
    // server kept them, otherwise those of today.
    const amount = Number(fields.purchaseAmount) || total
    const expected = track?.values ? round2(track.lines.reduce((sum, line) => sum + line.expected, 0))
        : Number(fields.salesAmount) || (lines ? salesValueOf(lines, products) : 0)
    const soldFor = track?.values ? round2(track.lines.reduce((sum, line) => sum + line.soldValue, 0)) : null

    const facts = approval ? [
        ['State', <Tag tone={state.tone}>{state.label}</Tag>],
        ['Sent by', whoIs(approval.handlerId) || '-'],
        ['Sent on', showDate(approval.createdAt) || '-'],
        ['Ordered', showDate(approval.postingDate) || '-'],
        ['Vendor', vendorShown],
        ['Department', row.department || '-'],
        ['Category', row.category || 'Every category'],
        ['Handled by', handler ? <button type='button' className='ux-row-button' title='Open their employee record' onClick={handler}>{row.handler}</button> : row.handler || '-'],
        ['Goods go to', fields.location || 'The purchase location'],
        ['Amount', money(row.amount)],
        ...(approval.approvers?.length ? [['Approved by', `${approval.approvers.map(whoIs).join(', ')}${approval.approvedAt ? `, ${showDate(approval.approvedAt)}` : ''}`]] : []),
        ...(state.key === 'rejected' ? [['Reason', approval.message]] : []),
    ] : [
        ['Goods', <Tag tone={goods.tone}>{goods.label}</Tag>],
        ['Invoice', <Tag tone={INVOICES[row.invoice].tone}>{INVOICES[row.invoice].label}</Tag>],
        ['Payment', <Tag tone={payment.tone}>{payment.label}</Tag>],
        ['Ordered', showDate(row.date) || '-'],
        ['Approved', row.approved ? `${showDate(row.approved)}${record.approvedBy ? ` by ${whoIs(record.approvedBy)}` : ''}${record.autoPostedFromApproval ? ', from a request' : ''}` : 'Not recorded'],
        ...(closed ? [['Closed', `${showDate(record.closedAt)} by ${whoIs(record.closedBy)}: ${record.closedReason || 'no reason kept'}`]] : []),
        ['Received', receipt ? 'Not yet' : `${showDate(row.received) || '-'}${record.receivedBy || record.updatedBy ? ` by ${whoIs(record.receivedBy || record.updatedBy)}` : ''}`],
        ...(receipt ? [] : [['Invoiced', separate ? (record.invoicedOn && row.invoice !== 'none' ? `${showDate(record.invoicedOn)} by ${whoIs(record.invoicedBy)}` : 'Not yet') : `With the goods, by ${whoIs(record.receivedBy || record.updatedBy) || 'whoever received them'}`]]),
        ['Last paid', !record.vendorId ? '-' : row.paidOn ? showDate(row.paidOn) : 'Not yet'],
        ['Vendor', vendorShown],
        ['Department', row.department || '-'],
        ['Category', row.category || 'Every category'],
        ['Handled by', handler ? <button type='button' className='ux-row-button' title='Open their employee record' onClick={handler}>{row.handler}</button> : row.handler || '-'],
        ['Goods went to', receipt ? record.location || 'The purchase location' : wentTo || '-'],
        [separate ? 'Expected when received' : 'Amount', money(record.purchaseAmount)],
        ...(separate ? [['Invoiced so far', money(record.invoicedAmount)]] : []),
        ...(Number(record.orderedAmount) > Number(record.purchaseAmount) ? [['Ordered in all', money(record.orderedAmount)]] : []),
        ['Paid', record.vendorId ? `${money(row.paid)}${methodsLabel ? `, ${methodsLabel}` : ''}` : '-'],
        ['Still owed to vendor', record.vendorId ? money(row.owed) : '-'],
    ]

    const autoFailed = approval?.autoPost?.status === 'failed'
    const moves = moving && loadMoves ? <PurchaseMoves line={moving} uoms={uoms} receivedOn={record?.receivedDate || record?.postingDate} loadMoves={(productId) => loadMoves(row, productId)} onClose={() => setMoving(null)} /> : null

    return (
        <>
            <SlideOver
                wide
                className='pur-panel'
                title={title}
                subtitle={approval ? state.label : `${goods.label}, ${payment.label.toLowerCase()}`}
                onClose={() => { if (!busy) onClose() }}
                footer={approval ? (
                    <>
                        {from ? <Button onClick={onBack}><IoArrowBack /> Back to {from}</Button> : null}
                        {(mine || approver || admin) ? <Button variant='danger' className='ux-push' disabled={busy} onClick={() => setAsking('remove')}>Remove request</Button> : <span className='ux-push' />}
                        {state.key === 'rejected' && mine ? <Button disabled={busy} onClick={onResend}>Change and send again</Button> : null}
                        {state.key === 'waiting' && approver ? <Button variant='primary' disabled={busy} onClick={onApprove}>Approve or reject</Button> : null}
                        {state.key === 'approved' && (mine || approver) ? <Button variant='primary' disabled={busy} onClick={onPost}>{busy ? 'Posting...' : 'Post purchase'}</Button> : null}
                        {state.key === 'waiting' && !approver ? <Button variant='primary' onClick={onClose}>Close</Button> : null}
                    </>
                ) : (
                    <>
                        {from ? <Button onClick={onBack}><IoArrowBack /> Back to {from}</Button> : null}
                        {receipt && !closed && (admin || approver) ? <Button variant='danger' className='ux-push' disabled={busy} onClick={() => setAsking('delete')}>Delete order</Button> : null}
                        {receipt && !closed && (admin || approver) ? <Button disabled={busy} onClick={() => { setReason(''); setAsking('close') }}>Close order</Button> : null}
                        {closed && (admin || approver) ? <Button className='ux-push' disabled={busy} onClick={() => onCloseOrder('', true)}>Open order again</Button> : null}
                        {!receipt && admin ? <Button variant='danger' className='ux-push' disabled={busy || !!track?.reversal} title={track?.reversal ? 'The goods from this receipt have already gone out. See the note above.' : undefined} onClick={() => setAsking('reverse')}>Reverse receipt</Button> : null}
                        {!(receipt && (admin || approver)) && !(!receipt && admin) ? <span className='ux-push' /> : null}
                        {record.vendorId && row.owed > 0 && !separate ? <Button variant={receipt ? 'secondary' : 'primary'} disabled={busy} onClick={onPay}>Pay vendor</Button> : null}
                        {receipt && !closed && steps?.may?.receive !== false ? <Button variant='primary' disabled={busy} onClick={onReceive}>Receive goods</Button> : null}
                        {toInvoice && mayInvoice ? <Button variant='primary' disabled={busy} onClick={onInvoice}>Record invoice</Button> : null}
                        {closed || (!receipt && !(toInvoice && mayInvoice) && (separate || !(record.vendorId && row.owed > 0))) ? <Button variant='primary' onClick={onClose}>Close</Button> : null}
                    </>
                )}
            >
                {problem ? <div className='ux-message'><Notice tone='warn' title='This needs your attention'><span role='alert'>{problem}</span></Notice></div> : null}
                {approval && state.key === 'rejected' ? <div className='ux-message'><Notice tone='warn' title='Rejected' action={mine ? <Button small onClick={onResend}>Change and send again</Button> : null}>{approval.message}</Notice></div> : null}
                {autoFailed ? <div className='ux-message'><Notice tone='warn' title='It was approved, and could not be posted on its own' action={mine || approver ? <Button small disabled={busy} onClick={onPost}>Post purchase</Button> : null}>{approval.autoPost.error}</Notice></div> : null}
                {approval && state.key === 'approved' && !autoFailed ? <div className='ux-message'><Notice tone='good' title='Approved'>{mine || approver ? 'Post it to record the order. The figures are the ones approved, shown below.' : 'The person who sent it, or an approver, posts it.'}</Notice></div> : null}
                {!receipt && admin && track?.reversal ? <div className='ux-message'><Notice title='This receipt can no longer be reversed' action={onReconcile ? <Button small onClick={onReconcile}>Open Reconcile Inventory</Button> : null}>{track.reversal}</Notice></div> : null}
                {record && !record.vendorId ? <div className='ux-message'><Notice title='No registered vendor on this purchase'>It was recorded with the vendor typed in as {record.purchaseVendor ? `"${record.purchaseVendor}"` : 'free text'}, so what is owed cannot be tracked or paid from here. Record the payment in Customers and Vendors.</Notice></div> : null}

                {admin ? (
                    <div className='ux-stats pur-totals'>
                        <Stat label='Amount' value={money(amount)} />
                        <Stat label='Expected sales' value={money(expected)} loading={follows && !track && !trackFailed} note={track?.values ? 'At the selling prices when it came in' : "At today's selling prices"} />
                        <Stat label='Projected profit' value={money(expected - amount)} loading={follows && !track && !trackFailed} tone={expected - amount < 0 ? 'bad' : ''} />
                        {soldFor !== null ? <Stat label='Sold so far' value={money(soldFor)} note={expected ? `${figure(round2((soldFor / expected) * 100))}% of what was expected` : undefined} /> : null}
                    </div>
                ) : null}

                {approval ? <OverBudget words={fields.overBudget || approval.data?.overBudget} /> : null}

                <dl className='ux-facts pur-facts'>
                    {[...facts, ...((record || fields).costLines?.length ? [['Cost lines', <CostLineWords ids={(record || fields).costLines} />]] : [])].map(([name, value]) => <div key={name}><dt>{name}</dt><dd>{value}</dd></div>)}
                </dl>

                <h3 className='pur-heading'>{approval || receipt ? 'Ordered' : 'Received'}{lines ? ` (${countOf(receivedLines, 'product', 'products')}, ${money(total)})` : ''}</h3>
                <div className='ux-card'>
                    {failed ? <LoadFailed onRetry={load}>{failed}</LoadFailed> : !lines ? <Loading label='Loading the products' rows={4} /> : (
                        <Lines lines={lines} products={products} uoms={uoms} admin={admin} atApproval={seesStock ? atApproval : null} showNow={seesStock && (!!approval || receipt)} productLink={productLink} />
                    )}
                </div>

                {record && (separate || record.orderRoot) ? <PurchaseInvoices detail={detail} failed={detailFailed} onRetry={loadInvoices} separate={separate} mayInvoice={mayInvoice} whoIs={whoIs} billLink={billLink} onOpenPart={onOpenPart} onPay={onPay} onReverse={onReverseInvoice} busy={busy} /> : null}
                {follows ? (
                    <div className='pur-since-wrap'>
                        <h3 className='pur-heading'>Since it was received</h3>
                        <p className='ux-note'>Each product, across all locations, from this receipt until it is bought again. The balance is the stock the next purchase of it opens with. Open Other changes to see what added or took away stock besides sales.</p>
                        {track?.lines?.some((line) => line.opening < 0) ? (
                            <Notice tone='warn' title='Stock was below zero when this came in' action={onReconcile ? <Button small onClick={onReconcile}>Count the stock</Button> : null}>
                                {`${countOf(track.lines.filter((line) => line.opening < 0).length, 'product', 'products')} on this purchase had more sold or moved out than the records show coming in before it. Some goods arrived without being received in the system, or were sold under another product. Count the stock at each location and post the difference from Reconcile Inventory.`}
                            </Notice>
                        ) : null}
                        <div className='ux-card'>
                            {trackFailed ? <LoadFailed onRetry={loadSince}>{trackFailed}</LoadFailed> : !track ? <Loading label='Working out the stock' rows={3} /> : !track.lines.length ? <Empty title='No stock lines found for this receipt' /> : <Since lines={track.lines} uoms={uoms} values={track.values} onMoves={setMoving} />}
                        </div>
                    </div>
                ) : null}

                {mayPrint ? (
                    <div className='pur-docs'>
                        <h3 className='pur-heading'>Documents</h3>
                        <div className='pur-buttons'>
                            <Button small disabled={!lines || busy} onClick={() => onPrint('purchaseOrder', lines)}>Download purchase order</Button>
                            {record && !receipt ? <Button small disabled={!lines || busy} onClick={() => onPrint('grn', lines)}>Download goods received note</Button> : null}
                            {record && row.paid > 0 ? <Button small disabled={!lines || busy} onClick={() => onPrint('purchaseInvoice', lines)}>Download invoice</Button> : null}
                        </div>
                    </div>
                ) : null}

                {record ? (
                    <div className='pur-waybill'>
                        <h3 className='pur-heading'>Waybill</h3>
                        {file ? (
                            preview ? <Picture src={preview} alt='The waybill chosen' note='Not uploaded yet' /> : <div className='ux-picture is-empty'>{file.name}, not uploaded yet</div>
                        ) : <Picture src={record.waybillImgId ? fileSrc(record.waybillImgId) : ''} alt={`Waybill of ${row.id || 'this purchase'}`} empty='No waybill yet' />}
                        {!file && record.waybillImgId ? <a className='pur-open' href={fileSrc(record.waybillImgId)} target='_blank' rel='noopener noreferrer'>Open the waybill in full</a> : null}
                        <div className='pur-buttons'>
                            {file ? (
                                <>
                                    <Button small variant='primary' disabled={busy} onClick={async () => { if (await onUpload(file)) setFile(null) }}>{busy ? 'Uploading...' : 'Upload waybill'}</Button>
                                    <Button small disabled={busy} onClick={() => setFile(null)}>Choose another</Button>
                                </>
                            ) : (
                                <label className={`ux-btn is-small${busy ? ' is-disabled' : ''}`}>
                                    {record.waybillImgId ? 'Replace the waybill' : 'Choose a waybill picture'}
                                    <input className='pur-file' type='file' accept={WAYBILL_TYPES} disabled={busy} onChange={(event) => { setFile(event.target.files?.[0] || null); event.target.value = '' }} />
                                </label>
                            )}
                            {admin && record.waybillImgId && !file ? <Button small variant='danger' disabled={busy} onClick={() => setAsking('waybill')}>Remove waybill</Button> : null}
                        </div>
                        <p className='ux-note'>A photo or a PDF. Photos from an iPhone are turned into JPEG first.</p>
                    </div>
                ) : null}
            </SlideOver>

            {asking === 'delete' ? (
                <Dialog title={`Delete ${row.id || 'this order'}?`} onClose={() => setAsking('')} onSubmit={() => { setAsking(''); onDelete() }} footer={<><Button onClick={() => setAsking('')}>Keep</Button><Button variant='danger' type='submit'>Delete order</Button></>}>
                    <p>No goods were received on it, so no stock or accounts change. It cannot be brought back.</p>
                </Dialog>
            ) : null}
            {asking === 'close' ? (
                <Dialog title={`Close ${row.id || 'this order'}?`} onClose={() => setAsking('')} onSubmit={() => { if (!reason.trim()) return; setAsking(''); onCloseOrder(reason.trim(), false) }} footer={<><Button onClick={() => setAsking('')}>Keep it open</Button><Button variant='primary' type='submit' disabled={!reason.trim()}>Close order</Button></>}>
                    <p>Nothing more is expected on it. It stays on record, and can be opened again.</p>
                    <Field label='Why the goods are not coming' wide><textarea rows={2} maxLength={300} value={reason} onChange={(event) => setReason(event.target.value)} /></Field>
                </Dialog>
            ) : null}
            {asking === 'reverse' ? (
                <Dialog title={`Reverse the receipt of ${row.id || 'this purchase'}?`} onClose={() => setAsking('')} onSubmit={() => { setAsking(''); onReverse() }} footer={<><Button onClick={() => setAsking('')}>Keep</Button><Button variant='danger' type='submit'>Reverse receipt</Button></>}>
                    <p>The {countOf(receivedLines, 'product', 'products')} received go back out of stock, and the purchase waits for its goods again. It can then be received again. It stays on record with its stock history, so it cannot be deleted afterwards.{row.paid > 0 ? ` The ${money(row.paid)} already paid stays recorded against it.` : ''}</p>
                </Dialog>
            ) : null}
            {asking === 'waybill' ? (
                <Dialog title='Remove the waybill?' onClose={() => setAsking('')} onSubmit={() => { setAsking(''); onRemoveWaybill() }} footer={<><Button onClick={() => setAsking('')}>Keep</Button><Button variant='danger' type='submit'>Remove waybill</Button></>}>
                    <p>The picture is deleted from storage. A new one can be uploaded afterwards.</p>
                </Dialog>
            ) : null}
            {asking === 'remove' ? (
                <Dialog title='Remove this request?' onClose={() => setAsking('')} onSubmit={() => { setAsking(''); onRemoveRequest() }} footer={<><Button onClick={() => setAsking('')}>Keep</Button><Button variant='danger' type='submit'>Remove request</Button></>}>
                    <p>Nothing was recorded from it. {mine ? 'You can send a new request at any time.' : 'The person who sent it can send a new one.'}</p>
                </Dialog>
            ) : null}
            {moves}
        </>
    )
}

export default PurchasePanel
