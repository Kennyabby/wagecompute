import { useContext, useState } from 'react'
import ContextProvider from '../../Resources/ContextProvider'
import { IoArrowBack } from 'react-icons/io5'
import { Button, Dialog, Field, Notice, Picture, SlideOver, Stat, Tag } from '../Shared/ui/kit'
import { useCostLines } from '../Shared/costLines'
import { showDate } from '../Employees/employeeFields'
import { DOCS, hasProducts, money, nameOf, today } from './partnerFields'
import { twoDp } from '../../Resources/twoDp'
import { VatFigures, vatWords } from '../Shared/vat'
import CreditNoteForm, { mayCredit } from './CreditNoteForm'

const SALES = ['quote', 'order', 'invoice', 'shipment']

/**
 * One document and what can be done with it next. The server refuses
 * anything this panel does not offer, so a stale page cannot ship an order
 * twice or change an invoice.
 */
const DocPanel = ({
    row, ctx, mayPrint, minDate = '', busy, problem, from, fileSrc, onBack, onOpenPartner, onOpenRef, onOpenPricing, onEdit, onMake, onShip, onCancel, onPay, onPrint, onCredited, onClose,
}) => {
    const { kind, doc } = row
    const { companyRecord } = useContext(ContextProvider) || {}
    const credit = doc.creditNote || null
    const [asking, setAsking] = useState('')
    const costs = useCostLines()
    const [shipDate, setShipDate] = useState(today())
    const sales = SALES.includes(kind) || kind === 'received'
    const partnerName = sales ? nameOf(doc.customerName, doc.customerNo) : nameOf(doc.vendorName, doc.vendorNo)
    const partnerId = sales ? doc.customerId : doc.vendorId
    const cancelled = row.state === 'cancelled'
    const payments = kind === 'invoice' ? (ctx.receipts || []).filter((entry) => entry.invoiceNo === doc.invoiceNo)
        : kind === 'bill' ? (ctx.vendorPayments || []).filter((entry) => entry.billNo === doc.billNo) : []

    // What came before and after, so each can be opened from here.
    const links = []
    if (doc.sourceQuoteNo) links.push(['Made from', 'quote', doc.sourceQuoteNo])
    if (doc.sourceOrderNo) links.push(['Made from', 'order', doc.sourceOrderNo])
    if (kind === 'quote' && doc.convertedTo) links.push(['Became', 'order', doc.convertedTo])
    if (kind === 'order') {
        const invoice = doc.invoiceNo || (ctx.invoices || []).find((entry) => entry.sourceOrderNo === doc.orderNo)?.invoiceNo
        const shipment = doc.lastShipmentNo || (ctx.shipments || []).find((entry) => entry.sourceOrderNo === doc.orderNo)?.shipmentNo
        if (invoice) links.push(['Invoiced as', 'invoice', invoice])
        if (shipment) links.push(['Shipped as', 'shipment', shipment])
    }
    if (kind === 'received' && doc.invoiceNo) links.push(['Against', 'invoice', doc.invoiceNo])
    if (kind === 'paid' && doc.billNo) links.push(['Against', 'bill', doc.billNo])
    payments.forEach((entry) => links.push(['Payment', kind === 'invoice' ? 'received' : 'paid', entry[kind === 'invoice' ? 'receiptNo' : 'paymentNo']]))

    const open = !cancelled && (kind === 'quote' ? !doc.convertedTo : kind === 'order' ? row.state === 'open' : false)
    // An order priced below the floor waits for pricing approval before it
    // ships or is invoiced. The server refuses both too; this only explains why.
    const pricing = (kind === 'quote' || kind === 'order') && doc.priceApproval?.status ? doc.priceApproval : null
    const pricingHeld = kind === 'order' && !!pricing && pricing.status !== 'approved'
    const shippable = kind === 'order' && !cancelled && !pricingHeld && hasProducts(doc) && !['toInvoice', 'done'].includes(row.state)
    const invoiceable = kind === 'order' && !cancelled && !pricingHeld && !['toShip', 'invoiced', 'done'].includes(row.state)
    // Retention, folio, school and clinic invoices are corrected where they were raised; the server says where.
    const creditable = kind === 'invoice' && !cancelled && !!onCredited && mayCredit(companyRecord) && Number(doc.total) > 0
    const owing = (kind === 'invoice' || kind === 'bill') && row.owed > 0.005
    const proof = doc.proofImgId ? fileSrc(doc.proofImgId) : ''

    const facts = [
        [sales ? 'Customer' : 'Vendor', partnerId ? <button type='button' className='ux-row-button' onClick={() => onOpenPartner(sales ? 'customer' : 'vendor', partnerId)} title='Open their page'>{partnerName || '-'}</button> : partnerName || '-'],
        ['Date', showDate(doc.postingDate) || '-'],
        ...(doc.vat && (doc.customerTaxId || doc.vendorTaxId) ? [['Their tax ID', doc.customerTaxId || doc.vendorTaxId]] : []),
        ...(doc.vat?.taxId && sales ? [['Our tax ID', doc.vat.taxId]] : []),
        ...(credit?.invoiceNo && credit.invoiceNo !== doc.invoiceNo ? [['Credits', <button type='button' className='ux-row-button' onClick={() => onOpenRef('invoice', credit.invoiceNo)} title='Open it'>{credit.invoiceNo}</button>]] : []),
        ...(kind !== 'shipment' && doc.dueDate && kind !== 'received' && kind !== 'paid' ? [['Due', showDate(doc.dueDate)]] : []),
        ...(kind === 'bill' ? [['Their invoice number', doc.vendorInvoiceNo || '-']] : []),
        ...(kind === 'received' || kind === 'paid' ? [
            ['Method', doc.payPoint || '-'],
            ['Reference', (kind === 'paid' ? doc.receiptNo : doc.reference) || '-'],
            ...(kind === 'paid' && doc.sourceCollection === 'Purchase' ? [['For', row.against]] : []),
        ] : []),
        ...links.map(([name, linkKind, number]) => [name, <button type='button' className='ux-row-button' onClick={() => onOpenRef(linkKind, number)} title='Open it'>{number}</button>]),
        ['Recorded', `${showDate(doc.createdAt) || '-'}${doc.createdBy ? ` by ${doc.createdBy}` : ''}`],
        ...(doc.updatedAt && doc.updatedAt !== doc.createdAt ? [['Last changed', `${showDate(doc.updatedAt)}${doc.updatedBy ? ` by ${doc.updatedBy}` : ''}`]] : []),
        ...(cancelled ? [['Cancelled', `${showDate(doc.cancelledAt) || '-'}${doc.cancelledBy ? ` by ${doc.cancelledBy}` : ''}`]] : []),
    ]
    const label = credit ? 'Credit note' : DOCS[kind].label
    const number = row.id || label

    return (
        <>
            <SlideOver
                wide
                className='bpx-panel'
                title={`${label} ${row.id}`.trim()}
                subtitle={partnerName}
                onClose={() => { if (!busy) onClose() }}
                footer={(
                    <>
                        {from ? <Button onClick={onBack}><IoArrowBack /> Back to {from}</Button> : null}
                        {open ? <Button variant='danger' disabled={busy} onClick={() => setAsking('cancel')}>Cancel {kind === 'quote' ? 'quote' : 'order'}</Button> : null}
                        {mayPrint ? <Button className='ux-push' disabled={busy} onClick={onPrint}>Download PDF</Button> : <span className='ux-push' />}
                        {open ? <Button disabled={busy} onClick={onEdit}>Change</Button> : null}
                        {kind === 'quote' && open ? <Button variant='primary' disabled={busy} onClick={() => onMake('order')}>Make a sales order</Button> : null}
                        {invoiceable ? <Button variant={shippable ? 'secondary' : 'primary'} disabled={busy} onClick={() => onMake('invoice')}>Make the invoice</Button> : null}
                        {shippable ? <Button variant='primary' disabled={busy} onClick={() => setAsking('ship')}>Ship the goods</Button> : null}
                        {creditable ? <Button disabled={busy} onClick={() => setAsking('credit')}>Credit note</Button> : null}
                        {owing ? <Button variant='primary' disabled={busy} onClick={onPay}>{kind === 'invoice' ? 'Record a payment' : 'Pay this bill'}</Button> : null}
                    </>
                )}
            >
                {problem ? <div className='ux-message'><Notice tone='warn' title='This needs your attention'><span role='alert'>{problem}</span></Notice></div> : null}
                {pricing && !cancelled ? (() => {
                    const go = onOpenPricing ? onOpenPricing(pricing.requestNo) : null
                    const request = go ? <button type='button' className='ux-row-button bpx-inline' onClick={go}>{pricing.requestNo}</button> : pricing.requestNo
                    const words = {
                        approved: ['', 'Prices below the floor approved', 'The prices below the floor on this document are approved under '],
                        waiting: ['warn', 'Waiting for pricing approval', `Some prices are below the floor, so ${kind === 'order' ? 'it cannot be shipped or invoiced' : 'an order made from it waits too'} until it is approved. Request `],
                        rejected: ['warn', 'Pricing turned down', 'The prices below the floor were turned down. Change them and save again. Request '],
                        withdrawn: ['warn', 'Pricing request withdrawn', 'The request for the prices below the floor was withdrawn. Change them, or save again to ask once more. Request '],
                    }[pricing.status] || ['warn', 'Pricing approval', 'Request ']
                    return <div className='ux-message'><Notice tone={words[0]} title={words[1]}>{words[2]}{request}.</Notice></div>
                })() : null}
                {kind === 'invoice' || kind === 'bill' ? <div className='ux-message'><Notice title='In the accounts'>Posted {kind === 'invoice' ? 'invoices' : 'bills'} cannot be changed or cancelled. {kind === 'invoice' ? 'A credit note takes money off one, for goods returned or a mistake.' : 'A mistake is put right with a journal in Journals.'}</Notice></div> : null}

                <div className='ux-stats bpx-stats'>
                    <Stat label={kind === 'received' || kind === 'paid' ? 'Amount' : 'Total'} value={money(row.amount)} />
                    {kind === 'invoice' || kind === 'bill' ? <Stat label='Still owed' value={money(row.owed)} tone={row.owed > 0.005 ? 'warn' : ''} /> : null}
                    {row.stateLabel ? <div className='bpx-state'><Tag tone={row.tone}>{row.stateLabel}</Tag></div> : null}
                </div>

                <dl className='ux-facts bpx-facts'>
                    {facts.map(([name, value]) => <div key={name + String(typeof value === 'string' ? value : '')}><dt>{name}</dt><dd>{value}</dd></div>)}
                </dl>

                {(doc.lines || []).length ? (
                    <>
                        <h3 className='bpx-heading'>Lines</h3>
                        <div className='ux-card'>
                            <div className='bpx-scroll'>
                                <table className='ux-table'>
                                    <thead><tr><th>Description</th><th>Sold from</th><th className='is-number'>Qty</th><th className='is-number'>Unit price</th><th className='is-number'>Discount</th><th className='is-number'>{doc.vat ? 'VAT' : 'Tax'}</th><th className='is-number'>Amount</th></tr></thead>
                                    <tbody>
                                        {doc.lines.map((line, index) => (
                                            <tr key={index}>
                                                <td data-label='Description'>{line.description || line.productName}{line.productId ? <span className='ux-note bpx-sub'>{nameOf(line.productName, line.productId)}</span> : null}{line.costLines?.length && costs.on ? <span className='ux-note bpx-sub'>{costs.words(line.costLines)}</span> : null}</td>
                                                <td data-label='Sold from'>{line.location || '-'}</td>
                                                <td data-label='Qty' className='is-number'>{twoDp(line.quantity)}</td>
                                                <td data-label='Unit price' className='is-number'>{money(line.unitPrice)}</td>
                                                <td data-label='Discount' className='is-number'>{money(line.discount)}</td>
                                                <td data-label={doc.vat ? 'VAT' : 'Tax'} className='is-number'>{line.vat ? <>{money(line.vat.tax)}<span className='ux-note bpx-sub'>{vatWords(line.vat)}</span></> : money(line.tax)}</td>
                                                <td data-label='Amount' className='is-number'>{money(line.lineTotal)}</td>
                                            </tr>
                                        ))}
                                    </tbody>
                                </table>
                            </div>
                        </div>
                    </>
                ) : null}
                {doc.vat ? <VatFigures vat={doc.vat} total={doc.grossTotal || doc.total} withheld={doc.vatWithheld} className='bpx-facts' /> : null}
                {doc.vatWithheld && kind === 'received' ? <p className='ux-note'>{money(doc.vatWithheld)} of it is VAT the customer kept back and pays to the tax office for you.</p> : null}
                {credit?.of?.length ? (
                    <>
                        <h3 className='bpx-heading'>What was credited</h3>
                        <div className='ux-card'><div className='bpx-scroll'><table className='ux-table'>
                            <thead><tr><th>Line</th><th className='is-number'>Qty</th><th className='is-number'>Back into stock</th><th className='is-number'>Amount</th></tr></thead>
                            <tbody>{credit.of.map((line) => <tr key={line.at}><td data-label='Line'>{line.description}</td><td data-label='Qty' className='is-number'>{line.quantity ? twoDp(line.quantity) : '-'}</td><td data-label='Back into stock' className='is-number'>{line.back ? `${twoDp(line.back)} at ${line.location}` : '-'}</td><td data-label='Amount' className='is-number'>{money(line.amount)}</td></tr>)}</tbody>
                        </table></div></div>
                    </>
                ) : null}
                {doc.deductions?.length ? (
                    <>
                        <h3 className='bpx-heading'>From the work to what is due</h3>
                        <dl className='ux-facts bpx-facts'>
                            {[['Before deductions', doc.grossTotal], ...doc.deductions.map((d) => [d.words || 'Held back', -d.amount]), ['Due now', doc.total]].map(([name, value]) => <div key={name}><dt>{name}</dt><dd>{money(value)}</dd></div>)}
                        </dl>
                    </>
                ) : null}
                {doc.notes ? <><h3 className='bpx-heading'>Notes</h3><p className='bpx-said'>{doc.notes}</p></> : null}

                {(kind === 'received' || kind === 'paid') && !credit ? (
                    <>
                        <h3 className='bpx-heading'>Proof of payment</h3>
                        <Picture src={proof} alt={`Proof of ${number}`} empty='No proof was added' />
                        {proof ? <a className='bpx-open' href={proof} target='_blank' rel='noopener noreferrer'>Open the proof in full</a> : null}
                    </>
                ) : null}
            </SlideOver>

            {asking === 'credit' ? <CreditNoteForm invoiceNo={doc.invoiceNo} minDate={minDate} onClose={() => setAsking('')} onDone={(resp) => { setAsking(''); onCredited(resp) }} /> : null}
            {asking === 'cancel' ? (
                <Dialog
                    title={`Cancel ${number}?`}
                    onClose={() => setAsking('')}
                    onSubmit={() => { setAsking(''); onCancel() }}
                    footer={<><Button onClick={() => setAsking('')}>Keep it</Button><Button variant='danger' type='submit'>Cancel {kind === 'quote' ? 'quote' : 'order'}</Button></>}
                >
                    <p>Nothing was posted from it, so no stock or accounts change. It stays on the list as cancelled and cannot be used again.</p>
                </Dialog>
            ) : null}
            {asking === 'ship' ? (
                <Dialog
                    title={`Ship the goods on ${number}?`}
                    onClose={() => setAsking('')}
                    onSubmit={() => { if (shipDate > today() || (minDate && shipDate < minDate)) return; setAsking(''); onShip(shipDate) }}
                    footer={<><Button onClick={() => setAsking('')}>Not yet</Button><Button variant='primary' type='submit'>Ship the goods</Button></>}
                >
                    <p>The products leave stock at the places shown on each line, and their cost is posted. This cannot be undone from here.</p>
                    <div className='bpx-fields'>
                        <Field label='Date shipped' hint={shipDate > today() ? 'A date in the future cannot be used.' : minDate && shipDate < minDate ? 'Without backlog access only today can be used.' : undefined}>
                            <input type='date' value={shipDate} min={minDate || undefined} max={today()} onChange={(event) => setShipDate(event.target.value)} />
                        </Field>
                    </div>
                </Dialog>
            ) : null}
        </>
    )
}

export default DocPanel
