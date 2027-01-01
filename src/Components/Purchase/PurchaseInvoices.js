import { useState } from 'react'
import { Button, Dialog, Empty, Field, LoadFailed, Loading, Notice, TableRoom, Tag } from '../Shared/ui/kit'
import { showDate } from '../Employees/employeeFields'
import { GOODS, figure, money, stageOf } from './purchaseFields'

/**
 * The invoices on a purchase, what of it is still an expected cost, and the
 * other parts of its order.
 */
const PurchaseInvoices = ({ detail, failed, onRetry, separate, mayInvoice, whoIs, billLink, onOpenPart, onPay, onReverse, busy }) => {
    const [asking, setAsking] = useState(null)
    const [reason, setReason] = useState('')
    if (failed) return <LoadFailed onRetry={onRetry}>{failed}</LoadFailed>
    if (!detail) return separate ? <Loading label='Loading the invoices' rows={2} /> : null
    const { bills, held, parts, costs } = detail
    return (
        <>
            {separate ? (
                <>
                    <h3 className='pur-heading'>Invoices</h3>
                    {held.map((one) => <div className='ux-message' key={one._id}><Notice tone='warn' title={`${one.matchNo} waits for approval`}>Invoice {one.vendorInvoiceNo}, recorded by {whoIs(one.requestedBy)}, does not match the order. It is decided under Landed cost, Vendor invoices.</Notice></div>)}
                    <div className='ux-card'>
                        {!bills.length ? <Empty title='No invoice yet'>Nothing is owed on these goods until their invoice is recorded.</Empty> : (
                            <TableRoom>
                                <table className='ux-table'>
                                    <thead><tr><th>Bill</th><th>Vendor's number</th><th>Posted</th><th>Due</th><th className='is-number'>Total</th><th className='is-number'>VAT</th><th className='is-number'>Paid</th><th className='is-number'>Still owed</th><th>Recorded by</th><th>State</th><th aria-label='Actions' /></tr></thead>
                                    <tbody>
                                        {bills.map((bill) => {
                                            const gone = bill.status === 'cancelled'
                                            return (
                                                <tr key={bill._id}>
                                                    <td data-label='Bill' className='ux-id'>{billLink?.(bill.billNo) ? <button type='button' className='ux-row-button' title='Open the bill under Customers and Vendors' onClick={billLink(bill.billNo)}>{bill.billNo}</button> : bill.billNo}</td>
                                                    <td data-label="Vendor's number">{bill.vendorInvoiceNo || '-'}</td>
                                                    <td data-label='Posted' className='ux-date'>{showDate(bill.postingDate)}</td>
                                                    <td data-label='Due' className='ux-date'>{showDate(bill.dueDate) || '-'}</td>
                                                    <td data-label='Total' className='is-number'>{money(bill.total)}</td>
                                                    <td data-label='VAT' className='is-number'>{bill.vat ? money(bill.vat.tax) : '-'}</td>
                                                    <td data-label='Paid' className='is-number'>{money(bill.paid)}</td>
                                                    <td data-label='Still owed' className='is-number'>{gone ? '-' : money(bill.owed)}</td>
                                                    <td data-label='Recorded by'>{whoIs(bill.createdBy) || '-'}</td>
                                                    <td data-label='State'>{gone ? <><Tag>Reversed</Tag><span className='pur-sub'>{bill.cancelledReason}</span></> : bill.owed <= 0 ? <Tag tone='good'>Paid</Tag> : bill.paid > 0 ? <Tag tone='warn'>Part paid</Tag> : <Tag tone='bad'>Not paid</Tag>}</td>
                                                    <td>
                                                        {gone ? null : (
                                                            <span className='pur-tags'>
                                                                {bill.owed > 0 ? <Button small disabled={busy} onClick={() => onPay(bill)}>Pay invoice</Button> : null}
                                                                {mayInvoice && !bill.paid ? <Button small variant='danger' disabled={busy} onClick={() => { setReason(''); setAsking(bill) }}>Reverse invoice</Button> : null}
                                                            </span>
                                                        )}
                                                    </td>
                                                </tr>
                                            )
                                        })}
                                    </tbody>
                                </table>
                            </TableRoom>
                        )}
                    </div>
                    <h3 className='pur-heading'>Cost of the goods</h3>
                    <p className='ux-note'>Expected cost is for what has no invoice yet. Actual cost is what the invoices say, without the VAT claimed back.</p>
                    <div className='ux-card'><TableRoom>
                        <table className='ux-table'>
                            <thead><tr><th>Product</th><th className='is-number'>Received</th><th className='is-number'>Waiting for an invoice</th><th className='is-number'>Expected cost</th><th className='is-number'>Actual cost</th></tr></thead>
                            <tbody>{costs.map((line) => (
                                <tr key={line.id}>
                                    <td data-label='Product'>{line.name}<span className='pur-sub'>{line.productId}</span></td>
                                    <td data-label='Received' className='is-number'>{figure(line.quantity)} {line.uom}</td>
                                    <td data-label='Waiting for an invoice' className='is-number'>{line.waiting ? `${figure(line.waiting)} ${line.uom}` : 'None'}</td>
                                    <td data-label='Expected cost' className='is-number'>{money(line.expected)}</td>
                                    <td data-label='Actual cost' className='is-number'>{money(line.actual)}</td>
                                </tr>
                            ))}</tbody>
                        </table>
                    </TableRoom></div>
                </>
            ) : null}
            {parts.length ? (
                <>
                    <h3 className='pur-heading'>Parts of this order</h3>
                    <div className='ux-card'><TableRoom>
                        <table className='ux-table'>
                            <thead><tr><th>Number</th><th>Goods</th><th>Received</th><th className='is-number'>Amount</th></tr></thead>
                            <tbody>{parts.map((part) => (
                                <tr key={part._id}>
                                    <td data-label='Number' className='ux-id'><button type='button' className='ux-row-button' onClick={() => onOpenPart(part)}>{part.documentNo}</button></td>
                                    <td data-label='Goods'><Tag tone={GOODS[stageOf(part)].tone}>{GOODS[stageOf(part)].label}</Tag></td>
                                    <td data-label='Received' className='ux-date'>{part.stage === 'posted' ? showDate(part.receivedDate) : '-'}</td>
                                    <td data-label='Amount' className='is-number'>{money(part.purchaseAmount)}</td>
                                </tr>
                            ))}</tbody>
                        </table>
                    </TableRoom></div>
                </>
            ) : null}
            {asking ? (
                <Dialog
                    title={`Reverse invoice ${asking.billNo}?`}
                    onClose={() => setAsking(null)}
                    onSubmit={() => { if (!reason.trim()) return; const bill = asking; setAsking(null); onReverse(bill, reason.trim()) }}
                    footer={<><Button onClick={() => setAsking(null)}>Keep it</Button><Button variant='danger' type='submit' disabled={!reason.trim()}>Reverse invoice</Button></>}
                >
                    <p>The bill stays on record as reversed, its VAT comes off, and the goods go back to their expected cost until another invoice is recorded.</p>
                    <Field label='Why' wide><textarea rows={2} maxLength={300} value={reason} onChange={(event) => setReason(event.target.value)} /></Field>
                </Dialog>
            ) : null}
        </>
    )
}

export default PurchaseInvoices
