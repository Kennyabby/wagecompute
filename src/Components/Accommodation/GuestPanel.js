import { useState } from 'react'
import { IoArrowBack } from 'react-icons/io5'
import { Button, Empty, Field, Notice, Paged, SlideOver, Stat, Tag } from '../Shared/ui/kit'
import { GUEST_FIELDS, countOf, guestProblems, money, payPointLabel, roomLabel, round2 } from './stayFields'

const blank = Object.fromEntries(GUEST_FIELDS.map(({ name }) => [name, '']))

/**
 * One guest: their details and every stay loaded on the page. Opens straight
 * into the form for a new guest, or for a change when `editing` is set.
 * rows: the guest's bookings as bookingRow makes them.
 * payments: every payment on those bookings, from guestPayments.
 * complete: false while only the recent bookings are loaded.
 */
const GuestPanel = ({ guest, guests, rows = [], payments = [], points = [], complete = true, may, busy, problem, backLabel, onBack, onSave, onDelete, onBook, onOpenBooking, onClose, getDate }) => {
    const [editing, setEditing] = useState(!guest)
    const [values, setValues] = useState(() => ({ ...blank, ...(guest || {}) }))
    const [tried, setTried] = useState(false)
    const problems = guestProblems(values, guests, guest?.createdAt ?? null)
    const set = (event) => setValues((now) => ({ ...now, [event.target.name]: event.target.value }))
    const save = () => {
        setTried(true)
        if (problems.length) return
        onSave(Object.fromEntries(GUEST_FIELDS.map(({ name }) => [name, String(values[name] ?? '').trim()])))
    }
    const owed = round2(rows.reduce((sum, row) => sum + row.owed, 0))
    const paid = round2(payments.reduce((sum, payment) => sum + Number(payment.paymentAmount || 0), 0))
    const title = guest ? `${guest.fullName} (${guest.i_d})` : 'Add a guest'

    if (editing) {
        return (
            <SlideOver
                wide
                className='stay-panel'
                title={guest ? `Change ${guest.fullName}` : 'Add a guest'}
                subtitle={guest ? `Guest ID ${guest.i_d}. The ID stays the same.` : 'The guest ID is given when they are saved.'}
                onClose={() => { if (!busy) onClose() }}
                footer={(
                    <>
                        {backLabel ? <Button disabled={busy} onClick={onBack}><IoArrowBack /> {backLabel}</Button> : null}
                        <span className='ux-push' />
                        <Button disabled={busy} onClick={() => (guest ? setEditing(false) : onClose())}>Cancel</Button>
                        <Button variant='primary' disabled={busy} onClick={save}>{busy ? 'Saving...' : guest ? 'Save changes' : 'Add guest'}</Button>
                    </>
                )}
            >
                {problem ? <div className='ux-message'><Notice tone='warn' title='Not saved'><span role='alert'>{problem}</span></Notice></div> : null}
                {tried && problems.length ? <div className='ux-message'><Notice tone='warn' title='Check these first'>{problems.map((line) => <div key={line}>{line}</div>)}</Notice></div> : null}
                <div className='stay-fields'>
                    {GUEST_FIELDS.map((field) => (
                        <Field key={field.name} label={`${field.label}${field.required ? '' : ' (optional)'}`} hint={field.hint} wide={field.wide}>
                            {field.long
                                ? <textarea name={field.name} rows={3} maxLength={500} value={values[field.name] || ''} onChange={set} />
                                : <input name={field.name} type={field.type || 'text'} maxLength={field.name === 'address' ? 300 : 120} value={values[field.name] || ''} onChange={set} />}
                        </Field>
                    ))}
                </div>
            </SlideOver>
        )
    }

    const facts = [
        ['Guest ID', guest.i_d],
        ['Phone', guest.phoneNo || '-'],
        ['Email', guest.email || '-'],
        ['Address', guest.address || '-'],
        ['State of origin', guest.stateOfOrigin || '-'],
        ['L.G.A.', guest.localGovernmentArea || '-'],
        ['Nationality', guest.nationality || '-'],
        ['ID document', [guest.idType, guest.idNumber].filter(Boolean).join(', ') || '-'],
        ...(guest.notes ? [['Notes', guest.notes]] : []),
    ]
    return (
        <SlideOver
            wide
            className='stay-panel'
            title={title}
            subtitle={complete ? (rows.length ? `${countOf(rows.length, 'stay', 'stays')} in all` : 'No stays yet') : 'Loading every stay...'}
            onClose={() => { if (!busy) onClose() }}
            footer={(
                <>
                    {backLabel ? <Button disabled={busy} onClick={onBack}><IoArrowBack /> {backLabel}</Button> : null}
                    {may.delete ? <Button variant='danger' className='ux-push' disabled={busy} onClick={onDelete}>Delete guest</Button> : <span className='ux-push' />}
                    {may.edit ? <Button disabled={busy} onClick={() => { setValues({ ...blank, ...guest }); setTried(false); setEditing(true) }}>Change details</Button> : null}
                    {may.book ? <Button variant='primary' disabled={busy} onClick={onBook}>Book a room</Button> : null}
                </>
            )}
        >
            {problem ? <div className='ux-message'><Notice tone='warn' title='This needs your attention'><span role='alert'>{problem}</span></Notice></div> : null}
            <div className='ux-stats stay-stats'>
                <Stat label='Stays' value={rows.length} />
                <Stat label='Nights' value={rows.reduce((sum, row) => sum + row.nights, 0)} />
                <Stat label='Charged' value={money(rows.reduce((sum, row) => sum + row.amount, 0))} />
                <Stat label='Paid' value={money(paid)} note={countOf(payments.length, 'payment', 'payments')} />
                <Stat label='Owed' value={money(owed)} tone={owed > 0 ? 'warn' : ''} />
            </div>
            <dl className='ux-facts stay-facts'>
                {facts.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}
            </dl>
            <h3 className='stay-heading'>Stays</h3>
            {rows.length ? (
                <div className='ux-card stay-scroll'>
                    <Paged rows={rows} label='stays' size={10}>{(shown) => (
                        <table className='ux-table'>
                            <thead><tr><th>Booking</th><th>Room</th><th>Arrives</th><th>Leaves</th><th className='is-number'>Amount</th><th className='is-number'>Owed</th><th>Payment</th></tr></thead>
                            <tbody>{shown.map((row) => (
                                <tr key={row.key}>
                                    <td data-label='Booking'><button type='button' className='ux-row-button' onClick={() => onOpenBooking(row.key)}>{row.id}</button></td>
                                    <td data-label='Room'>{row.room}</td>
                                    <td data-label='Arrives'><span className='ux-date'>{getDate(row.arrive)}</span></td>
                                    <td data-label='Leaves'><span className='ux-date'>{getDate(row.leave)}</span></td>
                                    <td data-label='Amount' className='is-number'>{money(row.amount)}</td>
                                    <td data-label='Owed' className='is-number'>{money(row.owed)}</td>
                                    <td data-label='Payment'><Tag tone={row.tone}>{row.stateLabel}</Tag></td>
                                </tr>
                            ))}</tbody>
                        </table>
                    )}</Paged>
                </div>
            ) : <Empty title={complete ? 'No stays yet' : 'Loading stays'}>{complete ? 'Book a room for this guest and the stay shows here.' : 'Every booking is being loaded so the whole history shows.'}</Empty>}
            <h3 className='stay-heading'>Payments</h3>
            {payments.length ? (
                <div className='ux-card stay-scroll'>
                    <Paged rows={payments} label='payments' size={10}>{(shown) => (
                        <table className='ux-table'>
                            <thead><tr><th>Paid on</th><th>Booking</th><th>Room</th><th className='is-number'>Amount</th><th>Paid into</th><th>Receipt no.</th></tr></thead>
                            <tbody>{shown.map((payment) => (
                                <tr key={payment.key}>
                                    <td data-label='Paid on'><span className='ux-date'>{getDate(payment.paymentDate)}</span></td>
                                    <td data-label='Booking'><button type='button' className='ux-row-button' onClick={() => onOpenBooking(String(payment.booking.createdAt))}>{payment.booking.documentNo || '-'}</button></td>
                                    <td data-label='Room'>{roomLabel(payment.booking.roomNo)}</td>
                                    <td data-label='Amount' className='is-number'>{money(payment.paymentAmount)}</td>
                                    <td data-label='Paid into'>{payPointLabel(points, payment.payPoint)}</td>
                                    <td data-label='Receipt no.'>{payment.paymentReceipt || '-'}</td>
                                </tr>
                            ))}</tbody>
                        </table>
                    )}</Paged>
                </div>
            ) : <Empty title={complete ? 'No payments yet' : 'Loading payments'}>{complete ? 'Payments on this guest\'s bookings show here once posted.' : 'Every booking is being loaded so all payments show.'}</Empty>}
        </SlideOver>
    )
}

export default GuestPanel
