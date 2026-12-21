import { useMemo, useState } from 'react'
import { IoArrowBack } from 'react-icons/io5'
import { Button, Field, Notice, Picture, SlideOver } from '../Shared/ui/kit'
import { findUsedReceipt, usedReceiptDetails } from '../../Resources/receiptMatch'
import { money, owedOf, paymentsOf, payPointLabel, roomLabel, round2, today } from './stayFields'
import { twoDp } from '../../Resources/twoDp'

// Two pay points the page has never offered for a new payment, only shown
// on payments already made with them.
const NOT_FOR_NEW = ['moniepoint1', 'moniepoint3']
const RECEIPT_TYPES = 'image/*,.heic,.pdf'

/**
 * A payment on one booking: a new one, or the request already sent for it.
 * approval: that request, when there is one. It is shown as it was sent;
 * only a declined one can be changed and sent again.
 */
const PaymentForm = ({
    booking, guestLabel, approval, points, otherUnpaid, may, postsNow, isApprover, paymentReceipts, minDay, mayBackdate,
    busy, problem, progress, fileSrc, onUpload, onRemoveReceipt, onShowReceipts, onSubmit, onApprove, onBack, onClose, getDate,
}) => {
    const sent = approval?.data || null
    const locked = !!approval && !approval.message
    const owed = owedOf(booking)
    const before = paymentsOf(booking)
    const [values, setValues] = useState(() => ({
        paymentDate: (approval && approval.postingDate) || today(),
        paymentAmount: sent ? String(sent.paymentAmount ?? '') : String(owed || ''),
        payPoint: sent?.payPoint || '',
        splitCashAmount: Number(sent?.splitCashAmount) > 0 ? String(sent.splitCashAmount) : '',
        paymentReceipt: sent?.paymentReceipt || '',
    }))
    // The receipt picture of this payment. One already on a booking that has
    // payments belongs to an earlier one, so a new payment needs its own.
    const [uploaded, setUploaded] = useState(() => (sent?.imgId ? { imgId: sent.imgId, viewLink: sent.viewLink, downloadLink: sent.downloadLink }
        : !before.length && booking.imgId ? { imgId: booking.imgId, viewLink: booking.viewLink, downloadLink: booking.downloadLink } : null))
    const [file, setFile] = useState(null)
    const [preview, setPreview] = useState('')
    const [group, setGroup] = useState([])
    const [pick, setPick] = useState({ createdAt: '', amount: '' })
    const [tried, setTried] = useState(false)

    const cash = values.payPoint === 'cash'
    const set = (event) => {
        const { name, value } = event.target
        setValues((now) => ({ ...now, [name]: value, ...(name === 'payPoint' && value === 'cash' ? { paymentReceipt: 'CASH', splitCashAmount: '' } : {}), ...(name === 'payPoint' && value !== 'cash' && now.paymentReceipt === 'CASH' ? { paymentReceipt: '' } : {}) }))
    }
    const offered = points.filter((point) => locked || !NOT_FOR_NEW.includes(point.key))
    const total = round2(Number(values.paymentAmount || 0) + (cash ? 0 : Number(values.splitCashAmount || 0)))
    const used = useMemo(() => (values.paymentReceipt && !cash ? findUsedReceipt(paymentReceipts, values.paymentReceipt, values.payPoint) : null), [paymentReceipts, values.paymentReceipt, values.payPoint, cash])
    const usedNote = used ? usedReceiptDetails(used) : null
    // Posted at once: a receipt used before cannot go through. Anyone else
    // sends it with a note for the approver, as before.
    const postsAtOnce = !approval && (postsNow || may.admin)
    const mayGroupNow = may.group && !approval && booking.paymentStatus === 'Make Payment'

    const problems = []
    if (!locked) {
        if (!(Number(values.paymentAmount) > 0)) problems.push('Enter the amount paid.')
        if (owed > 0 && total > owed) problems.push(`That is more than the ${money(owed)} still owed. Enter ${money(owed)} or less.`)
        if (!values.payPoint) problems.push('Choose where it was paid into.')
        if (!values.paymentReceipt) problems.push('Enter the receipt number.')
        if (!cash && !uploaded) problems.push(file ? 'Upload the receipt picture you chose.' : 'Add a picture of the receipt.')
        if (!values.paymentDate || values.paymentDate > today()) problems.push('The payment date cannot be after today.')
        else if (!mayBackdate && minDay && values.paymentDate < minDay) problems.push('Without backlog access a payment is dated today.')
        if (used && postsAtOnce) problems.push('This receipt number was already used for that pay point. Check the receipt and enter the right number.')
    }

    const choose = (event) => {
        const chosen = event.target.files?.[0] || null
        event.target.value = ''
        setFile(chosen)
        setPreview(chosen && /^image\/(png|jpe?g|webp|gif)$/i.test(chosen.type) ? URL.createObjectURL(chosen) : '')
    }
    const upload = async () => {
        const stored = await onUpload(file)
        if (stored?.imgId) { setUploaded(stored); setFile(null); setPreview('') }
    }
    const remove = async () => {
        if (await onRemoveReceipt(uploaded.imgId)) setUploaded(null)
    }

    const submit = () => {
        setTried(true)
        if (problems.length) return
        onSubmit({
            paymentDate: values.paymentDate,
            paymentAmount: round2(values.paymentAmount),
            payPoint: values.payPoint,
            paymentReceipt: values.paymentReceipt,
            ...(!cash && Number(values.splitCashAmount) > 0 ? { splitCashAmount: round2(values.splitCashAmount) } : {}),
            ...(uploaded && !cash ? uploaded : {}),
            ...(usedNote ? { voidReceipt: usedNote } : {}),
        }, group)
    }

    const addOther = () => {
        const other = otherUnpaid.find((entry) => String(entry.createdAt) === String(pick.createdAt))
        if (!other || !(Number(pick.amount) > 0) || Number(pick.amount) > Number(other.accommodationAmount)) return
        setGroup((now) => [{ booking: other, paymentAmount: round2(pick.amount) }, ...now])
        setPick({ createdAt: '', amount: '' })
    }

    let action = null
    if (approval?.approved) action = may.postApproved ? { label: 'Post the approved payment', run: submit } : null
    else if (approval?.message) action = { label: 'Send it again', run: submit }
    else if (approval) action = isApprover ? { label: 'Approve or decline', run: onApprove } : null
    else action = { label: postsNow ? 'Post payment' : 'Send for approval', run: submit }

    return (
        <SlideOver
            wide
            className='stay-panel'
            title={approval ? (approval.approved ? 'Approved payment' : approval.message ? 'Declined payment' : 'Payment waiting for approval') : 'Take a payment'}
            subtitle={`${booking.documentNo || 'Booking'}, ${roomLabel(booking.roomNo)}, ${guestLabel}. ${owed > 0 ? `${money(owed)} still owed.` : 'Nothing is owed.'}`}
            onClose={() => { if (!busy) onClose() }}
            footer={(
                <>
                    <Button disabled={busy} onClick={onBack}><IoArrowBack /> Back to the booking</Button>
                    <span className='ux-push' />
                    {action ? <Button variant='primary' disabled={busy} onClick={action.run}>{busy ? 'Working...' : action.label}</Button> : null}
                </>
            )}
        >
            {problem ? <div className='ux-message'><Notice tone='warn' title='Not done'><span role='alert'>{problem}</span></Notice></div> : null}
            {progress ? <p className='ux-note' role='status'>{progress}</p> : null}
            {approval?.message ? <div className='ux-message'><Notice tone='warn' title='Declined'>{approval.message} Change what is needed and send it again.</Notice></div> : null}
            {approval && !approval.approved && !approval.message ? (
                <div className='ux-message'>
                    <Notice tone='warn' title={`Sent for approval${approval.postingDate ? ` on ${getDate(approval.postingDate)}` : ''}`}>
                        {isApprover ? 'You approve these. Check the figures and the receipt, then approve or decline it.' : 'It is posted once the approvers agree. Nothing more is needed from you.'}
                        {approval.approvers?.length ? ' It has been checked once already.' : ''}
                    </Notice>
                </div>
            ) : null}
            {approval?.approved && !may.postApproved ? <div className='ux-message'><Notice title='Approved'>Whoever sent it, or someone allowed to post accommodation payments, posts it.</Notice></div> : null}
            {sent?.voidReceipt ? (
                <div className='ux-message'>
                    <Notice tone='warn' title='The receipt number was used before' action={<Button small onClick={onShowReceipts}>See the receipts report</Button>}>
                        Receipt {sent.voidReceipt.voidReceipt} was already used on {sent.voidReceipt.voidReceiptDate} for {payPointLabel(points, sent.voidReceipt.voidReceiptPoint)}.
                    </Notice>
                </div>
            ) : null}
            {tried && problems.length ? <div className='ux-message'><Notice tone='warn' title='Check these first'>{problems.map((line) => <div key={line}>{line}</div>)}</Notice></div> : null}
            {used && !locked ? (
                <div className='ux-message'>
                    <Notice tone='warn' title='This receipt number was used before' action={<Button small onClick={onShowReceipts}>See the receipts report</Button>}>
                        Receipt {usedNote.voidReceipt} was used on {usedNote.voidReceiptDate} for {payPointLabel(points, usedNote.voidReceiptPoint)}. {postsAtOnce ? 'Enter the right receipt number to post it.' : 'Correct it if it is a mistake. If you send it as it is, the approver sees this note.'}
                    </Notice>
                </div>
            ) : null}

            <div className='stay-fields'>
                <Field label='Paid on' hint={mayBackdate ? '' : 'Without backlog access a payment is dated today.'}>
                    <input name='paymentDate' type='date' value={values.paymentDate} max={today()} min={mayBackdate ? undefined : minDay} disabled={locked || !mayBackdate} onChange={set} />
                </Field>
                <Field label='Amount' hint={owed > 0 && !locked ? `Up to ${money(owed)}, with any cash part below.` : ''}>
                    <input name='paymentAmount' type='number' min='0' step='0.01' inputMode='decimal' value={twoDp(values.paymentAmount)} disabled={locked} onChange={set} />
                </Field>
                <Field label='Paid into'>
                    <select name='payPoint' value={values.payPoint} disabled={locked || group.length > 0} onChange={set}>
                        <option value=''>Choose where it was paid</option>
                        {offered.map((point) => <option key={point.key} value={point.key}>{point.label}</option>)}
                    </select>
                </Field>
                <Field label='Receipt number' hint={cash ? 'Cash needs no receipt number.' : ''}>
                    <input name='paymentReceipt' type='text' maxLength={80} value={values.paymentReceipt} disabled={locked || cash || group.length > 0} onChange={set} />
                </Field>
                {values.payPoint && !cash ? (
                    <Field label='Also paid in cash (optional)' hint='The cash part of a split payment. It is approved and posted with the rest.'>
                        <input name='splitCashAmount' type='number' min='0' step='0.01' inputMode='decimal' value={twoDp(values.splitCashAmount)} disabled={locked} onChange={set} />
                    </Field>
                ) : null}
            </div>
            {!locked && total > 0 ? <p className='ux-note'>In all, {money(total)}{owed > 0 ? `, leaving ${money(Math.max(owed - total, 0))} owed` : ''}.</p> : null}

            {values.payPoint && !cash ? (
                <section className='stay-receipt'>
                    <h3 className='stay-heading'>Receipt picture</h3>
                    {file ? (preview ? <Picture src={preview} alt='The receipt chosen' note='Not uploaded yet' /> : <div className='ux-picture is-empty'>{file.name}, not uploaded yet</div>)
                        : <Picture src={uploaded?.imgId ? fileSrc(uploaded.imgId) : ''} alt={`Receipt for ${booking.documentNo || 'this booking'}`} empty='No receipt picture yet' />}
                    {!file && uploaded?.imgId ? <a className='stay-open' href={fileSrc(uploaded.imgId)} target='_blank' rel='noopener noreferrer'>Open the receipt in full</a> : null}
                    {!locked ? (
                        <div className='stay-buttons'>
                            {file ? (
                                <>
                                    <Button small variant='primary' disabled={busy} onClick={upload}>{busy ? 'Uploading...' : 'Upload receipt'}</Button>
                                    <Button small disabled={busy} onClick={() => { setFile(null); setPreview('') }}>Choose another</Button>
                                </>
                            ) : (
                                <label className={`ux-btn is-small${busy ? ' is-disabled' : ''}`}>
                                    {uploaded ? 'Replace the picture' : 'Choose a receipt picture'}
                                    <input className='stay-file' type='file' accept={RECEIPT_TYPES} disabled={busy} onChange={choose} />
                                </label>
                            )}
                            {uploaded && !file && may.removeReceipt ? <Button small variant='danger' disabled={busy} onClick={remove}>Remove picture</Button> : null}
                        </div>
                    ) : null}
                    <p className='ux-note'>A photo or a PDF. Photos from an iPhone are turned into JPEG first.</p>
                </section>
            ) : null}

            {mayGroupNow ? (
                <section className='stay-group'>
                    <h3 className='stay-heading'>Pay other bookings with the same receipt</h3>
                    <p className='ux-note'>For one transfer or receipt that covers several bookings. Fill in where it was paid and the receipt number first.</p>
                    <div className='stay-fields'>
                        <Field label='Other unpaid booking'>
                            <select value={pick.createdAt} disabled={!values.payPoint || !values.paymentReceipt} onChange={(event) => setPick({ ...pick, createdAt: event.target.value })}>
                                <option value=''>Choose a booking</option>
                                {otherUnpaid.filter((entry) => !group.some((item) => item.booking.createdAt === entry.createdAt)).map((entry) => (
                                    <option key={entry.createdAt} value={entry.createdAt}>{`${entry.documentNo || 'Booking'}, ${roomLabel(entry.roomNo)}, ${getDate(entry.postingDate)}, ${entry.guestLabel}, ${money(entry.accommodationAmount)}`}</option>
                                ))}
                            </select>
                        </Field>
                        <Field label='Amount for it'>
                            <input type='number' min='0' step='0.01' value={twoDp(pick.amount)} disabled={!pick.createdAt} onChange={(event) => setPick({ ...pick, amount: event.target.value })} />
                        </Field>
                    </div>
                    <Button small disabled={!pick.createdAt || !(Number(pick.amount) > 0)} onClick={addOther}>Add this booking</Button>
                    {group.length ? (
                        <div className='ux-card stay-scroll'>
                            <table className='ux-table'>
                                <thead><tr><th>Booking</th><th>Room</th><th>Guest</th><th className='is-number'>Amount</th><th className='is-number'>Left owed</th><th><span className='stay-sr'>Remove</span></th></tr></thead>
                                <tbody>{group.map((item) => (
                                    <tr key={item.booking.createdAt}>
                                        <td data-label='Booking'>{item.booking.documentNo || '-'}</td>
                                        <td data-label='Room'>{roomLabel(item.booking.roomNo)}</td>
                                        <td data-label='Guest'>{item.booking.guestLabel}</td>
                                        <td data-label='Amount' className='is-number'>{money(item.paymentAmount)}</td>
                                        <td data-label='Left owed' className='is-number'>{money(Number(item.booking.accommodationAmount) - item.paymentAmount)}</td>
                                        <td data-label=''><Button small variant='quiet' onClick={() => setGroup((now) => now.filter((other) => other !== item))}>Remove</Button></td>
                                    </tr>
                                ))}</tbody>
                            </table>
                        </div>
                    ) : null}
                </section>
            ) : null}
        </SlideOver>
    )
}

export default PaymentForm
