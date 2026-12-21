import { useMemo, useState } from 'react'
import { IoPersonAdd } from 'react-icons/io5'
import { Button, Check, Field, Notice, SlideOver } from '../Shared/ui/kit'
import { clashesWith, guestName, money, nightsBetween, priceFor, roomLabel, roomsInUse, today } from './stayFields'

/**
 * A new booking. The price is the room's for the nights chosen, as the
 * server works it out; the person booking is whoever is signed in.
 * start: values to begin with, such as a guest or a room chosen elsewhere.
 */
const BookingForm = ({ start = {}, rooms, guests, bookings, me, mayBackdate, minDay, busy, problem, onAddGuest, onSave, onClose, getDate }) => {
    const day = today()
    const [values, setValues] = useState(() => ({
        customerId: '', roomNo: '', arrivalDate: day, arrivalTime: '', departureDate: '', departureTime: '', postingDate: day, notes: '', ...start,
    }))
    const [tried, setTried] = useState(false)
    const [clashOk, setClashOk] = useState(false)
    const set = (event) => { const { name, value } = event.target; setClashOk(false); setValues((now) => ({ ...now, [name]: value })) }

    const byName = useMemo(() => [...(guests || [])].sort((a, b) => String(a.fullName || '').localeCompare(String(b.fullName || ''))), [guests])
    const busyToday = useMemo(() => roomsInUse(bookings, day), [bookings, day])
    const nights = values.departureDate ? nightsBetween(values.arrivalDate, values.departureDate) : 0
    const amount = priceFor(rooms, values.roomNo, values.arrivalDate, values.departureDate)
    const clashes = clashesWith(bookings, values)
    const guestOf = (id) => (guests || []).find((guest) => guest.i_d === id)

    const problems = []
    if (!values.customerId) problems.push('Choose the guest, or add them first.')
    else if (!guestOf(values.customerId)) problems.push('That guest is not on the list. Choose another, or add them first.')
    if (!values.roomNo) problems.push('Choose the room.')
    if (!values.arrivalDate) problems.push('Enter the arrival date.')
    else if (values.arrivalDate > day) problems.push('The arrival date cannot be after today.')
    if (!values.departureDate) problems.push('Enter the departure date.')
    else if (values.departureDate < values.arrivalDate) problems.push('The departure date is before the arrival date.')
    if (!values.arrivalTime) problems.push('Enter the arrival time.')
    if (!values.departureTime) problems.push('Enter the departure time.')
    if (!values.postingDate || values.postingDate > day) problems.push('The posting date cannot be after today.')
    else if (!mayBackdate && minDay && values.postingDate < minDay) problems.push('Without backlog access a booking is posted for today.')
    if (values.roomNo && !(amount > 0)) problems.push(`${roomLabel(values.roomNo)} has no price. Give it a sales price under Products.`)

    const save = () => {
        setTried(true)
        if (problems.length || (clashes.length && !clashOk)) return
        onSave({ ...values, accommodationAmount: amount, employeeId: me.id })
    }

    return (
        <SlideOver
            wide
            className='stay-panel'
            title='Book a room'
            subtitle={`Booked by ${me.label}`}
            onClose={() => { if (!busy) onClose() }}
            footer={(
                <>
                    <span className='ux-push' />
                    <Button disabled={busy} onClick={onClose}>Cancel</Button>
                    <Button variant='primary' disabled={busy} onClick={save}>{busy ? 'Booking...' : amount ? `Book for ${money(amount)}` : 'Book the room'}</Button>
                </>
            )}
        >
            {problem ? <div className='ux-message'><Notice tone='warn' title='Not booked'><span role='alert'>{problem}</span></Notice></div> : null}
            {tried && problems.length ? <div className='ux-message'><Notice tone='warn' title='Check these first'>{problems.map((line) => <div key={line}>{line}</div>)}</Notice></div> : null}
            {clashes.length ? (
                <div className='ux-message'>
                    <Notice tone='warn' title={`${roomLabel(values.roomNo)} is already booked for some of these nights`}>
                        {clashes.slice(0, 3).map((booking) => (
                            <div key={booking.createdAt}>{guestName(guestOf(booking.customerId), booking.customerId)}, {getDate(booking.arrivalDate)} to {getDate(booking.departureDate)}{booking.documentNo ? `, ${booking.documentNo}` : ''}.</div>
                        ))}
                        <p className='ux-note'>Choose another room or other dates. If that guest left early, the room is free, so book it anyway.</p>
                        <Check label='The room is free. Book it anyway' checked={clashOk} onChange={(event) => setClashOk(event.target.checked)} />
                    </Notice>
                </div>
            ) : null}
            <div className='stay-fields'>
                <Field label='Guest' hint={byName.length ? 'Type in the list to search by name or ID.' : 'There are no guests yet. Add one first.'}>
                    <select name='customerId' value={values.customerId} onChange={set}>
                        <option value=''>Choose the guest</option>
                        {byName.map((guest) => <option key={guest.i_d} value={guest.i_d}>{guestName(guest)}</option>)}
                    </select>
                </Field>
                <div className='stay-inline'>
                    <Button onClick={() => onAddGuest(values)} disabled={busy}><IoPersonAdd /> Add a new guest</Button>
                </div>
                <Field label='Room' hint={values.roomNo && busyToday[values.roomNo] ? `In use today, until ${getDate(busyToday[values.roomNo].departureDate)}.` : Object.keys(rooms).length ? '' : 'No rooms yet. Add products in the Room category.'}>
                    <select name='roomNo' value={values.roomNo} onChange={set}>
                        <option value=''>Choose the room</option>
                        {Object.entries(rooms).map(([key, room]) => (
                            <option key={key} value={key}>{`${roomLabel(key)}, ${money(room.price)}${key === 'SHORT REST' ? '' : ' a night'}${busyToday[key] ? ', in use today' : ''}`}</option>
                        ))}
                    </select>
                </Field>
                <Field label='Posted on' hint={mayBackdate ? 'The day the booking goes in the books.' : 'Without backlog access a booking is posted for today.'}>
                    <input name='postingDate' type='date' value={values.postingDate} max={day} min={mayBackdate ? undefined : minDay} disabled={!mayBackdate} onChange={set} />
                </Field>
                <Field label='Arrives on'>
                    <input name='arrivalDate' type='date' value={values.arrivalDate} max={day} onChange={set} />
                </Field>
                <Field label='Arrival time'>
                    <input name='arrivalTime' type='time' value={values.arrivalTime} onChange={set} />
                </Field>
                <Field label='Leaves on'>
                    <input name='departureDate' type='date' value={values.departureDate} min={values.arrivalDate || undefined} onChange={set} />
                </Field>
                <Field label='Departure time'>
                    <input name='departureTime' type='time' value={values.departureTime} onChange={set} />
                </Field>
                <Field label='Notes (optional)' wide>
                    <textarea name='notes' rows={2} maxLength={500} value={values.notes} onChange={set} />
                </Field>
            </div>
            <div className='ux-stats stay-stats'>
                <div className='stay-sum'><span>Nights</span><strong>{nights || '-'}</strong></div>
                <div className='stay-sum'><span>Price</span><strong>{values.roomNo && rooms[values.roomNo] ? `${money(rooms[values.roomNo].price)}${values.roomNo === 'SHORT REST' ? '' : ' a night'}` : '-'}</strong></div>
                <div className='stay-sum is-total'><span>Amount</span><strong>{amount ? money(amount) : '-'}</strong></div>
            </div>
            <p className='ux-note'>A payment taken with the booking is entered next, on the booking itself.</p>
        </SlideOver>
    )
}

export default BookingForm
