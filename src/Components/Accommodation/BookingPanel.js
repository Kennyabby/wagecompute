import { IoArrowBack } from 'react-icons/io5'
import { Button, Empty, Notice, Paged, Picture, SlideOver, Stat, Tag } from '../Shared/ui/kit'
import { money, nightsBetween, owedOf, paymentsOf, payPointLabel, roomLabel } from './stayFields'

/**
 * One booking: the stay, what it costs, every payment on it, and a payment
 * waiting for approval if there is one. Payments are taken in PaymentForm.
 */
const BookingPanel = ({
    booking, row, guest, approval, points, may, who, busy, problem, progress, fileSrc, from, onBack,
    onOpenGuest, onOpenPerson, onPay, onOpenApproval, onDelete, onRegistration, onReceipt, onShowReceipts, onClose, getDate,
}) => {
    const owed = owedOf(booking)
    const payments = paymentsOf(booking)
    const nights = nightsBetween(booking.arrivalDate, booking.departureDate)
    const stamp = (at) => (at ? getDate(new Date(at).toLocaleDateString('en-CA')) : '')
    const facts = [
        ['Booking', booking.documentNo || 'Not numbered'],
        ['Payment', <Tag tone={row.tone}>{row.stateLabel}</Tag>],
        ['Guest', guest ? <button type='button' className='ux-row-button' title='Open the guest' onClick={onOpenGuest}>{row.guest}</button> : row.guest],
        ['Room', roomLabel(booking.roomNo)],
        ['Arrives', `${getDate(booking.arrivalDate)}${booking.arrivalTime ? ` at ${booking.arrivalTime}` : ''}`],
        ['Leaves', `${getDate(booking.departureDate)}${booking.departureTime ? ` at ${booking.departureTime}` : ''}`],
        ['Posted on', getDate(booking.postingDate)],
        ['Booked by', onOpenPerson ? <button type='button' className='ux-row-button' title='Open their employee record' onClick={onOpenPerson}>{row.by}</button> : row.by],
        ...(booking.notes ? [['Notes', booking.notes]] : []),
        ...(booking.receiptLastUploadedBy ? [['Receipt added by', who(booking.receiptLastUploadedBy)]] : []),
        ...(booking.receiptLastDeletedBy ? [['Receipt removed by', who(booking.receiptLastDeletedBy)]] : []),
    ]
    const sent = approval?.data || {}

    let payLabel = ''
    if (approval?.approved) payLabel = 'Post the approved payment'
    else if (approval?.message) payLabel = 'See why it was declined'
    else if (approval) payLabel = may.approve ? 'Approve or decline the payment' : 'See the payment sent'
    else if (owed > 0 && may.pay) payLabel = 'Take a payment'

    return (
        <SlideOver
            wide
            className='stay-panel'
            title={`${booking.documentNo || 'Booking'}, ${roomLabel(booking.roomNo)}`}
            subtitle={`${row.guest}, ${nights} night${nights === 1 ? '' : 's'}`}
            onClose={() => { if (!busy) onClose() }}
            footer={(
                <>
                    {from ? <Button onClick={onBack}><IoArrowBack /> Back to {from}</Button> : null}
                    {may.delete ? <Button variant='danger' className='ux-push' disabled={busy} onClick={onDelete}>Delete booking</Button> : <span className='ux-push' />}
                    <Button disabled={busy} onClick={onRegistration}>Registration form</Button>
                    {payments.length ? <Button disabled={busy} onClick={onReceipt}>Payment receipt</Button> : null}
                    {payLabel ? <Button variant='primary' disabled={busy} onClick={approval ? onOpenApproval : onPay}>{payLabel}</Button> : null}
                </>
            )}
        >
            {problem ? <div className='ux-message'><Notice tone='warn' title='This needs your attention'><span role='alert'>{problem}</span></Notice></div> : null}
            {progress ? <p className='ux-note' role='status'>{progress}</p> : null}
            {approval ? (
                <div className='ux-message'>
                    <Notice
                        tone={approval.approved ? 'good' : 'warn'}
                        title={approval.approved ? 'A payment is approved and waiting to be posted' : approval.message ? 'A payment was declined' : `A payment of ${money(sent.paymentAmount)} is waiting for approval`}
                        action={<Button small onClick={onOpenApproval}>{approval.approved ? 'Post it' : 'Open it'}</Button>}
                    >
                        {approval.message ? `${approval.message} ` : ''}
                        {approval.approvers?.length ? <strong>Payment checked. </strong> : null}
                        {may.seeRequest ? (
                            <>
                                {money(sent.paymentAmount)} into {payPointLabel(points, sent.payPoint)}, receipt {sent.paymentReceipt || '-'}.
                                {Number(sent.splitCashAmount) > 0 ? ` Also in cash: ${money(sent.splitCashAmount)}.` : ''}
                                {sent.voidReceipt && may.approve ? <> Receipt {sent.voidReceipt.voidReceipt} was already used on {sent.voidReceipt.voidReceiptDate} for {payPointLabel(points, sent.voidReceipt.voidReceiptPoint)}. <Button small variant='quiet' onClick={onShowReceipts}>See the receipts report</Button></> : null}
                            </>
                        ) : null}
                    </Notice>
                </div>
            ) : null}
            <div className='ux-stats stay-stats'>
                <Stat label='Amount' value={money(booking.accommodationAmount)} note={`${nights} night${nights === 1 ? '' : 's'}`} />
                <Stat label='Paid' value={money(booking.paymentAmount)} note={`${payments.length} payment${payments.length === 1 ? '' : 's'}`} />
                <Stat label='Owed' value={money(owed)} tone={owed > 0 ? 'warn' : ''} note={owed > 0 ? 'Not yet paid' : 'Nothing owed'} />
            </div>
            <dl className='ux-facts stay-facts'>
                {facts.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}
            </dl>

            <h3 className='stay-heading'>Payments</h3>
            {payments.length ? (
                <div className='ux-card stay-scroll'>
                    <Paged rows={payments} label='payments' size={10}>{(shown) => (
                        <table className='ux-table'>
                            <thead><tr><th>Paid on</th><th>Paid into</th><th>Receipt no.</th><th>Receipt</th><th>Taken by</th><th className='is-number'>Amount</th></tr></thead>
                            <tbody>{shown.map((payment, index) => (
                                <tr key={payment.id || index}>
                                    <td data-label='Paid on'><span className='ux-date'>{getDate(payment.paymentDate)}</span>{payment.before ? <small className='stay-sub'>Recorded before payments were listed one by one</small> : null}</td>
                                    <td data-label='Paid into'>{payPointLabel(points, payment.payPoint)}</td>
                                    <td data-label='Receipt no.'>{payment.paymentReceipt || '-'}</td>
                                    <td data-label='Receipt'>{payment.imgId ? <a href={fileSrc(payment.imgId)} target='_blank' rel='noopener noreferrer'>Open</a> : '-'}</td>
                                    <td data-label='Taken by'>{payment.postedBy ? `${who(payment.postedBy)}${payment.createdAt ? `, ${stamp(payment.createdAt)}` : ''}` : '-'}</td>
                                    <td data-label='Amount' className='is-number'>{money(payment.paymentAmount)}</td>
                                </tr>
                            ))}</tbody>
                        </table>
                    )}</Paged>
                </div>
            ) : <Empty title='Nothing paid yet'>{may.pay ? 'Take a payment from the button below.' : 'Someone who may take payments records them here.'}</Empty>}

            <h3 className='stay-heading'>Latest receipt picture</h3>
            <Picture src={booking.imgId ? fileSrc(booking.imgId) : ''} alt={`Receipt for ${booking.documentNo || 'this booking'}`} empty='No receipt picture' />
            {booking.imgId ? <a className='stay-open' href={fileSrc(booking.imgId)} target='_blank' rel='noopener noreferrer'>Open the receipt in full</a> : null}
        </SlideOver>
    )
}

export default BookingPanel
