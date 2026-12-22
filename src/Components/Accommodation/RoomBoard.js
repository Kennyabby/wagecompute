import { Button, Card, Empty, Field, Tag } from '../Shared/ui/kit'
import { SHORT_REST, guestName, money, roomLabel, roomsInUse, today } from './stayFields'

/**
 * Every room on one day: who is in it and until when, or that it is free.
 * Worked out from the bookings loaded on the page.
 */
const RoomBoard = ({ rooms, bookings, guests, day, onDay, onOpen, onBook, mayBook, getDate }) => {
    const keys = Object.keys(rooms).filter((key) => key !== SHORT_REST)
    const used = roomsInUse(bookings, day)
    const arriving = (bookings || []).filter((booking) => !booking.reversed && booking.arrivalDate === day).length
    const leaving = (bookings || []).filter((booking) => !booking.reversed && booking.departureDate === day && booking.roomNo !== SHORT_REST).length
    const taken = keys.filter((key) => used[key]).length
    return (
        <Card
            title={`${getDate(day)}${day === today() ? ', today' : ''}`}
            description={keys.length ? `${taken} of ${keys.length} room${keys.length === 1 ? '' : 's'} in use. ${arriving} arriving, ${leaving} leaving.` : ''}
            actions={<Field label='Day'><input type='date' value={day} onChange={(event) => onDay(event.target.value || today())} /></Field>}
        >
            {keys.length ? (
                <div className='stay-board'>
                    {keys.map((key) => {
                        const booking = used[key]
                        const leavesToday = booking && booking.departureDate === day
                        return (
                            <div key={key} className={`stay-room${booking ? ' is-used' : ''}`}>
                                <div className='stay-room-head'>
                                    <strong>{roomLabel(key)}</strong>
                                    <Tag tone={booking ? (leavesToday ? 'warn' : 'bad') : 'good'}>{booking ? (leavesToday ? 'Leaving' : 'In use') : 'Free'}</Tag>
                                </div>
                                <span className='ux-note'>{money(rooms[key].price)} a night</span>
                                {booking ? (
                                    <>
                                        <span>{guestName(guests.get(booking.customerId), booking.customerId)}</span>
                                        <span className='ux-note'>Until {getDate(booking.departureDate)}{booking.departureTime ? ` at ${booking.departureTime}` : ''}</span>
                                        {booking.limited
                                            ? <span className='ux-note'>Booked by someone else</span>
                                            : <Button small onClick={() => onOpen(String(booking.createdAt))}>Open the booking</Button>}
                                    </>
                                ) : mayBook ? <Button small onClick={() => onBook(key)}>Book {roomLabel(key)}</Button> : null}
                            </div>
                        )
                    })}
                </div>
            ) : <Empty title='No rooms yet'>Rooms are products in the Room category. Add them under Products with a sales price.</Empty>}
        </Card>
    )
}

export default RoomBoard
