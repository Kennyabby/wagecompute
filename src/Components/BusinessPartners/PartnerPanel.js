import { useEffect, useState } from 'react'
import { IoArrowBack } from 'react-icons/io5'
import { Button, Empty, LoadFailed, Loading, Notice, Paged, SlideOver, Stat, Tag } from '../Shared/ui/kit'
import { showDate } from '../Employees/employeeFields'
import { VAT_SHORT } from '../../Resources/vatRules'
import { DOCS, PARTNERS, STATUS, billRow, countOf, money, paidByDocument, paymentRow, round2, salesRow } from './partnerFields'

const PURCHASE_STATE = {
    receipt: { label: 'Waiting for goods', tone: 'warn' },
    PAID: { label: 'Paid', tone: 'good' },
    'PARTIALLY PAID': { label: 'Part paid', tone: 'warn' },
    UNPAID: { label: 'Unpaid', tone: 'warn' },
}

/**
 * One customer or vendor: who they are, where the money stands, and every
 * record with them however old, read from the server when the panel opens.
 * Records kept here open in their own panel; purchases and expenses open in
 * their own module, and Back returns here.
 *
 * credit is set for a customer only while the workspace funds check is on:
 * { on, limit, waiting, final, mayAsk }. A final-rank approver sets the limit
 * at once; anyone else sends a request for the approvers.
 */
const PartnerPanel = ({
    kind, row, loadActivity, admin, busy, problem, from, onBack, onEdit, onNewDoc, onPayment, onOpenDoc, purchaseLink, expenseLink, assetLink,
    onStatement, onToggleUse, onDelete, onClose, credit, onCredit,
}) => {
    const words = PARTNERS[kind]
    const partner = row.partner
    const [activity, setActivity] = useState(null)
    const [failed, setFailed] = useState('')
    const load = async () => {
        setFailed('')
        try { setActivity(await loadActivity(kind, partner._id)) } catch (error) { setFailed(error.message) }
    }
    useEffect(() => { load() }, [partner._id, partner.updatedAt]) // eslint-disable-line react-hooks/exhaustive-deps

    const records = (() => {
        if (!activity) return []
        if (kind === 'vendor') {
            const ctx = { billPaid: paidByDocument(activity.payments, 'billNo'), purchases: activity.purchases }
            return [
                ...(activity.purchases || []).map((purchase) => {
                    const state = purchase.stage === 'receipt' ? PURCHASE_STATE.receipt
                        // What is owed on these is on their invoices, listed here as bills.
                        : purchase.separate ? (purchase.invoiceState === 'full' ? { label: 'Invoiced', tone: 'good' } : { label: purchase.invoiceState === 'part' ? 'Part invoiced' : 'Waiting for its invoice', tone: 'warn' }) : PURCHASE_STATE[purchase.paymentStatus] || { label: 'Received', tone: 'good' }
                    const open = purchaseLink?.(purchase)
                    return { key: `p:${purchase._id}`, what: 'Purchase', id: purchase.documentNo || '', date: purchase.postingDate, amount: round2(purchase.purchaseAmount), state, open, away: true }
                }),
                ...(activity.bills || []).map((bill) => { const one = billRow(bill, ctx); return { key: one.key, what: DOCS.bill.label, id: one.id, date: one.date, amount: one.amount, state: { label: one.stateLabel, tone: one.tone }, open: () => onOpenDoc('bill', bill) } }),
                ...(activity.payments || []).map((payment) => { const one = paymentRow('paid', payment, ctx); return { key: one.key, what: 'Payment', id: one.id, date: one.date, amount: one.amount, state: { label: one.against, tone: '' }, open: () => onOpenDoc('paid', payment) } }),
                ...(activity.assets || []).map((asset) => {
                    const owed = round2((Number(asset.acquisitionCost) || 0) - (Number(asset.paidAmount) || 0))
                    return { key: `a:${asset._id}`, what: 'Asset', id: asset.assetNo || '', date: asset.postingDate, amount: round2(asset.acquisitionCost), state: { label: asset.status === 'disposed' ? 'Disposed of' : owed > 0 ? 'Bought on credit' : 'Paid when bought', tone: '' }, open: assetLink?.(asset), away: true }
                }),
                ...(activity.expenses || []).map((expense) => ({ key: `e:${expense._id}`, what: 'Expense', id: expense.documentNo || '', date: expense.postingDate, amount: round2(expense.expensesAmount), state: { label: expense.expenseCategory || 'Paid at once', tone: '' }, open: expenseLink?.(expense), away: true })),
            ]
        }
        const ctx = { invoicePaid: paidByDocument(activity.payments, 'invoiceNo'), shipments: activity.shipments, invoices: activity.invoices }
        const doc = (docKind) => (entry) => { const one = salesRow(docKind, entry, ctx); return { key: one.key, what: DOCS[docKind].label, id: one.id, date: one.date, amount: one.amount, state: { label: one.stateLabel, tone: one.tone }, open: () => onOpenDoc(docKind, entry) } }
        return [
            ...(activity.quotes || []).map(doc('quote')),
            ...(activity.orders || []).map(doc('order')),
            ...(activity.invoices || []).map(doc('invoice')),
            ...(activity.shipments || []).map(doc('shipment')),
            ...(activity.payments || []).map((payment) => { const one = paymentRow('received', payment, ctx); return { key: one.key, what: 'Payment', id: one.id, date: one.date, amount: one.amount, state: { label: one.against, tone: '' }, open: () => onOpenDoc('received', payment) } }),
        ]
    })().sort((a, b) => String(b.date).localeCompare(String(a.date)) || String(b.id).localeCompare(String(a.id), undefined, { numeric: true }))

    const status = STATUS[row.status]
    const facts = [
        ['Number', row.id || '-'],
        ['Status', <Tag tone={status.tone}>{status.label}</Tag>],
        ['Type', row.type || '-'],
        ['Contact person', row.contact || '-'],
        ['Phone', row.phone || '-'],
        ['Email', row.email || '-'],
        ['Address', partner.address || '-'],
        ['Tax ID', partner.taxId || '-'],
        ['VAT', `${VAT_SHORT[partner.vatType] || (kind === 'vendor' ? 'As each product or bill is set' : 'As each product is set')}${partner.withholdsVat ? (kind === 'vendor' ? '. Their VAT is kept back' : '. They keep back the VAT') : ''}`],
        ['Payment terms', `${row.terms} ${row.terms === 1 ? 'day' : 'days'}`],
        ['Added', `${showDate(partner.createdAt) || '-'}${partner.createdBy ? ` by ${partner.createdBy}` : ''}`],
        ...(partner.updatedAt && partner.updatedAt !== partner.createdAt ? [['Last changed', `${showDate(partner.updatedAt)}${partner.updatedBy ? ` by ${partner.updatedBy}` : ''}`]] : []),
    ]
    const vendor = kind === 'vendor'
    const using = row.status === 'active'

    return (
        <SlideOver
            wide
            className='bpx-panel'
            title={row.name || `This ${words.noun}`}
            subtitle={`${words.title}${row.id ? ` ${row.id}` : ''}${using ? '' : ', no longer used'}`}
            onClose={() => { if (!busy) onClose() }}
            footer={(
                <>
                    {from ? <Button onClick={onBack}><IoArrowBack /> Back to {from}</Button> : null}
                    {admin ? <Button variant='danger' disabled={busy} onClick={onDelete}>Delete</Button> : null}
                    <Button disabled={busy} onClick={onToggleUse}>{using ? 'Mark as no longer used' : 'Use again'}</Button>
                    <Button className='ux-push' disabled={busy} onClick={onStatement}>Download statement</Button>
                    <Button variant='primary' disabled={busy} onClick={onEdit}>Change details</Button>
                </>
            )}
        >
            {problem ? <div className='ux-message'><Notice tone='warn' title='This needs your attention'><span role='alert'>{problem}</span></Notice></div> : null}
            {!using ? <div className='ux-message'><Notice title={`Not offered for new ${vendor ? 'purchases, expenses or bills' : 'quotes, orders or invoices'}`} action={<Button small disabled={busy} onClick={onToggleUse}>Use again</Button>}>What is still owed can be settled as usual.</Notice></div> : null}

            <div className='ux-stats is-headline bpx-stats'>
                <Stat label={words.total} value={money(row.total)} note={vendor ? 'Received purchases and bills' : 'Posted invoices'} />
                <Stat label='Paid' value={money(row.paid)} />
                <Stat label={words.owes} value={money(row.balance)} tone={row.balance > 0.005 ? 'warn' : ''} />
            </div>

            {credit ? (
                <div className='ux-message'>
                    <Notice
                        tone={credit.waiting ? 'warn' : credit.on ? 'good' : ''}
                        title={credit.on ? `Credit limit ${money(credit.limit)}` : 'No credit limit'}
                        action={credit.mayAsk && !credit.waiting ? <Button small className='bpx-credit-ask' disabled={busy} onClick={onCredit}>{credit.final ? (credit.on ? 'Change the credit limit' : 'Set a credit limit') : (credit.on ? 'Ask to change the limit' : 'Ask for a credit limit')}</Button> : null}
                    >
                        {credit.waiting
                            ? `${credit.waiting} is waiting for approval. The limit changes once it is fully approved.`
                            : credit.on
                                ? 'Sales orders, shipments and invoices may go beyond what they have paid by up to this amount.'
                                : 'Sales orders, shipments and invoices are refused when they have not paid in enough to cover them.'}
                    </Notice>
                </div>
            ) : null}

            <div className='bpx-buttons'>
                {using && vendor ? <Button small onClick={() => onNewDoc('bill')}>New bill</Button> : null}
                {using && !vendor ? <Button small onClick={() => onNewDoc('quote')}>New quote</Button> : null}
                {using && !vendor ? <Button small onClick={() => onNewDoc('order')}>New sales order</Button> : null}
                {using && !vendor ? <Button small onClick={() => onNewDoc('invoice')}>New invoice</Button> : null}
                <Button small onClick={onPayment}>{vendor ? 'Pay this vendor' : 'Record a payment from them'}</Button>
            </div>

            <dl className='ux-facts bpx-facts'>
                {facts.map(([name, value]) => <div key={name}><dt>{name}</dt><dd>{value}</dd></div>)}
            </dl>
            {partner.notes ? <><h3 className='bpx-heading'>Notes</h3><p className='bpx-said'>{partner.notes}</p></> : null}

            <h3 className='bpx-heading'>Records</h3>
            {failed ? <LoadFailed onRetry={load}>{failed}</LoadFailed>
                : !activity ? <Loading label='Loading their records' rows={3} />
                    : !records.length ? <Empty title='Nothing recorded yet'>{vendor ? 'Purchases, expenses, assets, bills and payments with this vendor show here.' : 'Quotes, orders, invoices, shipments and payments with this customer show here.'}</Empty> : (
                        <div className='ux-card'>
                            <Paged rows={records} label='records' size={10}>{(page) => (
                                <table className='ux-table'>
                                    <thead><tr><th>Date</th><th>Kind</th><th>ID</th><th className='is-number'>Amount</th><th>State</th></tr></thead>
                                    <tbody>
                                        {page.map((entry) => (
                                            <tr key={entry.key} className={entry.open ? 'is-link' : undefined} onClick={entry.open}>
                                                <td data-label='Date' className='ux-date'>{showDate(entry.date) || '-'}</td>
                                                <td data-label='Kind'>{entry.open ? <button type='button' className='ux-row-button' title={entry.away ? `Open it in ${entry.what === 'Expense' ? 'Expenses' : 'Purchases'}` : 'Open it'}>{entry.what}</button> : entry.what}</td>
                                                <td data-label='ID' className='ux-id'>{entry.id || '-'}</td>
                                                <td data-label='Amount' className='is-number'>{money(entry.amount)}</td>
                                                <td data-label='State'>{entry.state.tone ? <Tag tone={entry.state.tone}>{entry.state.label}</Tag> : entry.state.label}</td>
                                            </tr>
                                        ))}
                                    </tbody>
                                </table>
                            )}</Paged>
                        </div>
                    )}
            {activity && vendor && activity.expenses === null ? <p className='ux-note bpx-note'>Expenses paid to them are shown to people with access to Expenses.</p> : null}
            {activity ? <p className='ux-note bpx-note'>{countOf(records.length, 'record', 'records')} in all.</p> : null}
        </SlideOver>
    )
}

export default PartnerPanel
