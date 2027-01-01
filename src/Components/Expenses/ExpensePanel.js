import { useState } from 'react'
import { IoArrowBack } from 'react-icons/io5'
import { Button, Dialog, Empty, Field, Notice, Paged, SlideOver, Tag } from '../Shared/ui/kit'
import { CostLineWords } from '../Shared/costLines'
import { OverBudget } from '../Shared/budgetCheck'
import { vatWords } from '../Shared/vat'
import { showDate } from '../Employees/employeeFields'
import { KINDS, legsOf, lineAmount, linesOf, linesTotal, money, stateOf } from './expenseFields'

const Lines = ({ lines }) => {
    if (!lines.length) return <Empty title='No lines on it'>It was recorded before expenses had lines. The description is above.</Empty>
    return (
        <Paged rows={lines} label='lines'>{(shown) => (
            <table className='ux-table exp-lines'>
                <thead><tr><th>Description</th><th className='is-number'>Quantity</th><th className='is-number'>Unit price</th><th className='is-number'>Amount</th></tr></thead>
                <tbody>
                    {shown.map((line, index) => (
                        <tr key={index}>
                            <td data-label='Description'>{line.description || '-'}</td>
                            <td data-label='Quantity' className='is-number'>{Number(line.quantity) || 0}</td>
                            <td data-label='Unit price' className='is-number'>{money(line.unitPrice)}</td>
                            <td data-label='Amount' className='is-number'>{money(lineAmount(line))}</td>
                        </tr>
                    ))}
                </tbody>
            </table>
        )}</Paged>
    )
}

/**
 * One expense, one salary month worked out from attendance, or one request.
 * Each stage shows its own date: the expense date, when it was asked for,
 * when it was approved and when it was recorded.
 */
const ExpensePanel = ({
    row, whoIs = (login) => login, handlerLink, vendorLink, admin, approver, mine, mayPrint, busy, problem, progress, from, onBack,
    onReverse, onPrint, onApprove, onPost, onResend, onRemoveRequest, onOpenAttendance, onClose,
}) => {
    const [asking, setAsking] = useState('')
    const [reason, setReason] = useState('')
    const reversed = row.record?.reversed || null
    const approval = row.approval || null
    const record = row.record || null
    const salary = row.kind === 'salary'
    const state = approval ? stateOf(approval) : null
    const fields = approval ? approval.data || {} : record || {}
    const lines = linesOf(fields)
    const legs = legsOf(fields)
    const handler = handlerLink && fields.expensesHandler ? handlerLink(fields.expensesHandler) : undefined
    const handled = handler ? <button type='button' className='ux-row-button' title='Open their employee record' onClick={handler}>{row.handler}</button> : row.handler || '-'
    const vendorOpen = vendorLink && fields.vendorId ? vendorLink(fields.vendorId) : undefined
    const paidTo = vendorOpen ? <button type='button' className='ux-row-button' title='Open the vendor under Customers and Vendors' onClick={vendorOpen}>{row.vendor}</button> : row.vendor || '-'
    const paidFrom = legs.length ? legs.map((leg) => `${leg.payPoint || 'Not named'} ${money(leg.amount)}`).join(', ') : '-'
    const autoFailed = approval?.autoPost?.status === 'failed'
    const title = salary ? `Salaries and wages, ${row.month}` : approval ? `Expense request, ${row.vendor || 'no payee'}` : `Expense ${row.id || ''}`.trim()

    const facts = salary ? [
        ['Kind', <Tag tone={KINDS.salary.tone}>{KINDS.salary.label}</Tag>],
        ['Month', row.month],
        ['Dated', showDate(row.date)],
        ['People paid', String(row.people)],
        ['Amount', money(row.amount)],
    ] : approval ? [
        ['State', <Tag tone={state.tone}>{state.label}</Tag>],
        ['Sent by', whoIs(approval.handlerId) || '-'],
        ['Sent on', showDate(approval.createdAt) || '-'],
        ['Expense date', showDate(approval.postingDate) || '-'],
        ...(approval.approvers?.length ? [['Approved by', `${approval.approvers.map(whoIs).join(', ')}${approval.approvedAt ? `, ${showDate(approval.approvedAt)}` : ''}`]] : []),
        ['Paid to', paidTo],
        ['Category', row.category || '-'],
        ['Department', fields.expensesDepartment || '-'],
        ['Handled by', handled],
        ['Amount', money(row.amount)],
        ['Paid from', paidFrom],
        ...(state.key === 'rejected' ? [['Reason', approval.message]] : []),
    ] : [
        ['Expense date', showDate(row.date) || '-'],
        ...(record.requestedAt ? [['Asked for', `${showDate(record.requestedAt)}${record.requestedBy ? ` by ${whoIs(record.requestedBy)}` : ''}`]] : []),
        ['Approved', row.approved ? `${showDate(row.approved)}${record.approvedBy ? ` by ${whoIs(record.approvedBy)}` : ''}${record.autoPostedFromApproval ? ', from a request' : ''}` : 'Not recorded'],
        ['Recorded', showDate(row.recorded) || '-'],
        ['Paid to', paidTo],
        ['Category', row.category || '-'],
        ['Department', row.department || '-'],
        ['Handled by', handled],
        ['Amount', money(row.amount)],
        ['Paid from', paidFrom],
    ]

    if (!salary && fields.costLines?.length) facts.push(['Cost lines', <CostLineWords ids={fields.costLines} />])
    if (!salary && fields.vat) facts.push(['VAT', `${vatWords(fields.vat)}${fields.vat.tax ? `: ${money(fields.vat.tax)}, ${money(fields.vat.claimed)} claimed back` : ''}`])
    const linesSum = linesTotal(lines)
    const offBy = lines.length && Math.abs(linesSum - row.amount) >= 0.01

    return (
        <>
            <SlideOver
                wide
                className='exp-panel'
                title={title}
                subtitle={salary ? 'Worked out from the attendance posts' : approval ? state.label : `Paid ${money(row.amount)} to ${row.vendor || 'the payee'}`}
                onClose={() => { if (!busy) onClose() }}
                footer={salary ? (
                    <>
                        {from ? <Button onClick={onBack}><IoArrowBack /> Back to {from}</Button> : null}
                        <span className='ux-push' />
                        {onOpenAttendance ? <Button onClick={onOpenAttendance}>Open Attendance</Button> : null}
                        <Button variant='primary' onClick={onClose}>Close</Button>
                    </>
                ) : approval ? (
                    <>
                        {from ? <Button onClick={onBack}><IoArrowBack /> Back to {from}</Button> : null}
                        {(mine || approver || admin) ? <Button variant='danger' className='ux-push' disabled={busy} onClick={() => setAsking('remove')}>Remove request</Button> : <span className='ux-push' />}
                        {state.key === 'rejected' && mine ? <Button disabled={busy} onClick={onResend}>Change and send again</Button> : null}
                        {state.key === 'waiting' && approver ? <Button variant='primary' disabled={busy} onClick={onApprove}>Approve or reject</Button> : null}
                        {state.key === 'approved' && (mine || approver) ? <Button variant='primary' disabled={busy} onClick={onPost}>{busy ? 'Posting...' : 'Post expense'}</Button> : null}
                        {(state.key === 'waiting' && !approver) || (state.key === 'approved' && !(mine || approver)) || (state.key === 'rejected' && !mine) ? <Button variant='primary' onClick={onClose}>Close</Button> : null}
                    </>
                ) : (
                    <>
                        {from ? <Button onClick={onBack}><IoArrowBack /> Back to {from}</Button> : null}
                        {admin && !reversed ? <Button variant='danger' className='ux-push' disabled={busy} onClick={() => setAsking('reverse')}>Reverse expense</Button> : <span className='ux-push' />}
                        <Button variant='primary' onClick={onClose}>Close</Button>
                    </>
                )}
            >
                {reversed ? <div className='ux-message'><Notice title='Reversed'>{`Reversed ${new Date(reversed.at).toLocaleString()} by ${whoIs(reversed.by) || reversed.by || 'an admin'}: ${reversed.reason || 'no reason given'}. It was ${money(row.record?.reversedRecord?.expensesAmount)}. Its entries were reversed, so it no longer counts anywhere.`}</Notice></div> : null}
                {problem ? <div className='ux-message'><Notice tone='warn' title='This needs your attention'><span role='alert'>{problem}</span></Notice></div> : null}
                {progress ? <div className='ux-message'><Notice title={progress.kind === 'removeDoc_reversal' ? 'Reversing the ledger entries' : 'Posting the ledger entries'}>{progress.completed || 0} of {progress.total || 0} done. Keep this open until it finishes.</Notice></div> : null}
                {approval && state.key === 'rejected' ? <div className='ux-message'><Notice tone='warn' title='Rejected' action={mine ? <Button small onClick={onResend}>Change and send again</Button> : null}>{approval.message}</Notice></div> : null}
                {autoFailed ? <div className='ux-message'><Notice tone='warn' title='It was approved, and could not be posted on its own' action={mine || approver ? <Button small disabled={busy} onClick={onPost}>Post expense</Button> : null}>{approval.autoPost.error}</Notice></div> : null}
                {approval && state.key === 'approved' && !autoFailed ? <div className='ux-message'><Notice tone='good' title='Approved'>{mine || approver ? 'Post it to record the expense and book its payment. The figures are the ones approved, shown below.' : 'The person who sent it, or an approver, posts it.'}</Notice></div> : null}
                {salary ? <div className='ux-message'><Notice title='Not an expense record'>This is the pay on the attendance posts for {row.month}, after bonuses, adjustments, penalties, shortages and debts. It changes when those posts change, so it cannot be changed or deleted here.</Notice></div> : null}

                {approval ? <OverBudget words={fields.overBudget} /> : null}

                <dl className='ux-facts exp-facts'>
                    {facts.map(([name, value]) => <div key={name}><dt>{name}</dt><dd>{value}</dd></div>)}
                </dl>

                {!salary ? (
                    <>
                        <h3 className='exp-heading'>What it was for</h3>
                        {!lines.length && fields.expensesDescription ? <p className='exp-said'>{fields.expensesDescription}</p> : null}
                        <div className='ux-card'><Lines lines={lines} /></div>
                        {offBy ? <div className='ux-message'><Notice tone='warn' title={`The lines come to ${money(linesSum)}, not ${money(row.amount)}`}>It was recorded before the two had to match. The amount booked is {money(row.amount)}.</Notice></div> : null}
                    </>
                ) : null}

                {!salary && mayPrint ? (
                    <div className='exp-docs'>
                        <h3 className='exp-heading'>Documents</h3>
                        <div className='exp-buttons'>
                            <Button small disabled={busy} onClick={() => onPrint('expensePO')}>Download purchase order</Button>
                            {record ? <Button small disabled={busy} onClick={() => onPrint('expenseInvoice')}>Download payment invoice</Button> : null}
                        </div>
                    </div>
                ) : null}
            </SlideOver>

            {asking === 'reverse' ? (
                <Dialog title={`Reverse ${row.id || 'this expense'}?`} onClose={() => setAsking('')} onSubmit={() => { const why = reason.trim(); if (why.length < 3) return; setAsking(''); onReverse(why) }} footer={<><Button onClick={() => setAsking('')}>Keep</Button><Button variant='danger' type='submit' disabled={reason.trim().length < 3}>Reverse expense</Button></>}>
                    <p>Reversing entries are posted, so the {money(row.amount)} goes back to {legs.map((leg) => leg.payPoint).filter(Boolean).join(' and ') || 'where it was paid from'}. The record stays, marked Reversed, with what it held. Record the expense again if it was entered wrongly.</p>
                    <Field label='Why it is reversed'>
                        <textarea className='ux-input' rows={3} maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)} placeholder='For example: wrong vendor' />
                    </Field>
                </Dialog>
            ) : null}
            {asking === 'remove' ? (
                <Dialog title='Remove this request?' onClose={() => setAsking('')} onSubmit={() => { setAsking(''); onRemoveRequest() }} footer={<><Button onClick={() => setAsking('')}>Keep</Button><Button variant='danger' type='submit'>Remove request</Button></>}>
                    <p>Nothing was recorded from it. {mine ? 'You can send a new request at any time.' : 'The person who sent it can send a new one.'}</p>
                </Dialog>
            ) : null}
        </>
    )
}

export default ExpensePanel
