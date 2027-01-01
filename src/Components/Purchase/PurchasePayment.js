import { useState } from 'react'
import { Button, Dialog, Field, Notice } from '../Shared/ui/kit'
import { money, round2, today } from './purchaseFields'
import { twoDp } from '../../Resources/twoDp'

/**
 * Pays a vendor for one purchase, split across payment methods if need be.
 * Each method is its own vendor payment; the server refuses anything past
 * what is still owed, so the total is held to that here as well. Without
 * backlog access the server takes today's date only, and so does this.
 */
const PurchasePayment = ({ record, bill = null, owed, methods, minDate = '', busy, problem, onPay, onClose }) => {
    const [rows, setRows] = useState([{ amount: owed > 0 ? String(owed) : '', payPoint: methods.length === 1 ? methods[0].name : '' }])
    const [date, setDate] = useState(today())
    const [receiptNo, setReceiptNo] = useState('')
    const [notes, setNotes] = useState('')
    const [tried, setTried] = useState(false)

    const total = round2(rows.reduce((sum, row) => sum + (Number(row.amount) || 0), 0))
    const over = total > owed + 0.005
    const blank = rows.some((row) => !(Number(row.amount) > 0) || !row.payPoint)
    const future = date > today()
    const early = !!minDate && date < minDate
    const ready = !over && !blank && !future && !early && total > 0
    const setRow = (at, name, value) => setRows((was) => was.map((row, index) => (index === at ? { ...row, [name]: value } : row)))
    const vendor = record.vendorName || record.purchaseVendor || 'the vendor'

    return (
        <Dialog
            title={`Pay ${vendor}`}
            onClose={() => { if (!busy) onClose() }}
            onSubmit={() => { setTried(true); if (ready && !busy) onPay({ rows: rows.map((row) => ({ amount: round2(row.amount), payPoint: row.payPoint })), date, receiptNo: receiptNo.trim(), notes: notes.trim() }) }}
            footer={<><Button disabled={busy} onClick={onClose}>Cancel</Button><Button variant='primary' type='submit' disabled={busy}>{busy ? 'Paying...' : `Pay ${money(total)}`}</Button></>}
        >
            <p className='ux-note'>{bill ? `Invoice ${bill.billNo}` : record.documentNo || 'This purchase'} still owes {money(owed)} of {money(bill ? bill.total : record.purchaseAmount)}.</p>
            {problem ? <div className='ux-message'><Notice tone='warn' title='Not paid'><span role='alert'>{problem}</span></Notice></div> : null}
            {!methods.length ? <div className='ux-message'><Notice tone='warn' title='No payment methods for purchases'>Settings has no payment method offered for purchases. Ask a workspace admin to add one under Payment Methods.</Notice></div> : null}
            {rows.map((row, index) => (
                <div className='pur-pay-row' key={index}>
                    <Field label={rows.length > 1 ? `Amount ${index + 1}` : 'Amount'}>
                        <input type='number' min='0' step='any' inputMode='decimal' value={twoDp(row.amount)} disabled={busy} onChange={(event) => setRow(index, 'amount', event.target.value)} />
                    </Field>
                    <Field label='Paid from'>
                        <select value={row.payPoint} disabled={busy} onChange={(event) => setRow(index, 'payPoint', event.target.value)}>
                            <option value=''>Choose a payment method</option>
                            {methods.map((method) => <option key={method.i_d || method.name} value={method.name}>{method.name}</option>)}
                        </select>
                    </Field>
                    {rows.length > 1 ? <Button variant='quiet' small aria-label={`Remove payment ${index + 1}`} disabled={busy} onClick={() => setRows((was) => was.filter((_, at) => at !== index))}>Remove</Button> : null}
                </div>
            ))}
            <div className='pur-more'><Button small disabled={busy || methods.length < 2} onClick={() => setRows((was) => [...was, { amount: '', payPoint: '' }])}>Split across another method</Button></div>
            {over ? (
                <div className='ux-message'><Notice tone='warn' title={`${money(total - owed)} more than is owed`} action={<Button small onClick={() => setRows((was) => (was.length === 1 ? [{ ...was[0], amount: String(owed) }] : was))} disabled={rows.length > 1}>Pay {money(owed)}</Button>}>{rows.length > 1 ? `Lower the amounts so they come to ${money(owed)} or less.` : 'A purchase cannot be paid past what it cost.'}</Notice></div>
            ) : null}
            {tried && blank ? <p className='pur-error' role='alert'>Enter an amount and a payment method on every line.</p> : null}
            <div className='pur-pay-facts'>
                <Field label='Date paid' hint={future ? 'A date in the future cannot be used.' : early ? 'Without backlog access only today can be used.' : undefined}><input type='date' value={date} min={minDate || undefined} max={today()} disabled={busy} onChange={(event) => setDate(event.target.value)} /></Field>
                <Field label='Reference' hint='Optional, such as a transfer or receipt number.'><input value={receiptNo} maxLength={80} disabled={busy} onChange={(event) => setReceiptNo(event.target.value)} /></Field>
                <Field label='Notes' wide hint='Optional.'><input value={notes} maxLength={300} disabled={busy} onChange={(event) => setNotes(event.target.value)} /></Field>
            </div>
        </Dialog>
    )
}

export default PurchasePayment
