import { SHORT_REST, clashesWith, guestProblems, bookingRow, guestPayments, guestRow, nightsBetween, owedOf, paymentsOf, priceFor, roomKeyOf, roomsFrom, roomsInUse, statusOf } from './stayFields'

const products = [
    { category: 'room', name: 'ROOM 2', salesPrice: 7000, shortRestPrice: 5000 },
    { category: 'room', name: 'ROOM 12', salesPrice: 9000 },
    { category: 'drink', name: 'Water 1', salesPrice: 200 },
]

test('rooms keep their whole number, so room 12 is not room 2', () => {
    expect(roomKeyOf('ROOM 12')).toBe('12')
    expect(roomKeyOf('ROOM 2')).toBe('2')
    const rooms = roomsFrom(products)
    expect(Object.keys(rooms)).toEqual(['2', '12', SHORT_REST])
    expect(rooms[SHORT_REST].price).toBe(5000)
})

test('the amount is nights times the room price, with at least one night', () => {
    const rooms = roomsFrom(products)
    expect(nightsBetween('2026-12-01', '2026-12-04')).toBe(3)
    expect(nightsBetween('2026-12-01', '2026-12-01')).toBe(1)
    expect(priceFor(rooms, '12', '2026-12-01', '2026-12-03')).toBe(18000)
    expect(priceFor(rooms, '9', '2026-12-01', '2026-12-03')).toBe(0)
})

test('a room is in use from arrival to the morning it is left', () => {
    const stays = [{ createdAt: 1, roomNo: '2', arrivalDate: '2026-12-01', departureDate: '2026-12-03' }]
    expect(roomsInUse(stays, '2026-12-02')['2']).toBeTruthy()
    expect(roomsInUse(stays, '2026-12-03')['2']).toBeUndefined()
    expect(clashesWith(stays, { roomNo: '2', arrivalDate: '2026-12-02', departureDate: '2026-12-05' })).toHaveLength(1)
    expect(clashesWith(stays, { roomNo: '2', arrivalDate: '2026-12-03', departureDate: '2026-12-05' })).toHaveLength(0)
    expect(clashesWith(stays, { roomNo: '2', arrivalDate: '2026-12-02' }, 1)).toHaveLength(0)
})

test('payment state and what is owed', () => {
    const booking = { accommodationAmount: 10000, paymentAmount: 4000, paymentStatus: 'Partially Paid', postingDate: '2026-12-01', createdAt: 5 }
    expect(owedOf(booking)).toBe(6000)
    expect(statusOf(booking).key).toBe('part')
    expect(statusOf(booking, { approved: false }).key).toBe('waiting')
    expect(statusOf(booking, { message: 'No' }).key).toBe('declined')
    // Bookings paid before payment history existed still show their one payment.
    expect(paymentsOf(booking)).toEqual([expect.objectContaining({ paymentAmount: 4000, before: true })])
})

test('a guest needs a name and a phone number nobody else has', () => {
    const guests = [{ createdAt: 1, i_d: 'CO-1', fullName: 'Ada Obi', phoneNo: '0803 111 2222' }]
    expect(guestProblems({ fullName: '', phoneNo: '' }, guests)).toHaveLength(2)
    expect(guestProblems({ fullName: 'Bola', phoneNo: '12' }, guests)[0]).toMatch(/7 to 15 digits/)
    expect(guestProblems({ fullName: 'Bola', phoneNo: '08031112222' }, guests)[0]).toMatch(/Ada Obi \(CO-1\)/)
    expect(guestProblems({ fullName: 'Ada Obi', phoneNo: '08031112222' }, guests, 1)).toHaveLength(0)
})

test('a guest\'s paid figure covers every payment on every stay, and lists them newest first', () => {
    const stays = [
        { createdAt: 1, documentNo: 'ACC-1', paymentHistory: [{ paymentDate: '2025-11-28', paymentAmount: 3000 }, { paymentDate: '2026-12-02', paymentAmount: 2000 }] },
        { createdAt: 2, documentNo: 'ACC-2', postingDate: '2026-12-05', paymentAmount: 4000 },
        { createdAt: 3, documentNo: 'ACC-3', paymentAmount: 0 },
    ]
    expect(guestRow({ i_d: 'CO-1', createdAt: 9 }, stays).paid).toBe(9000)
    const list = guestPayments(stays)
    expect(list.map((payment) => [payment.paymentDate, payment.booking.documentNo])).toEqual([['2026-12-05', 'ACC-2'], ['2026-12-02', 'ACC-1'], ['2025-11-28', 'ACC-1']])
    expect(new Set(list.map((payment) => payment.key)).size).toBe(3)
})

test('a booking row carries the old flags: receipt already used, and checked by a lower rank', () => {
    const booking = { createdAt: 7, documentNo: 'ACC-7', accommodationAmount: 20000, paymentAmount: 0, paymentStatus: 'Make Payment', arrivalTime: '14:00' }
    const used = { voidReceipt: 'R-55', voidReceiptDate: '2026-12-01', voidReceiptPoint: 'opay' }
    const row = bookingRow(booking, { guests: new Map(), approval: { link: 7, approved: false, approvers: ['a@x.test'], data: { paymentAmount: 20000, payPoint: 'opay', paymentReceipt: 'R-55', splitCashAmount: 5000, voidReceipt: used } } })
    expect(row.usedReceipt).toEqual(used)
    expect(row.checked).toBe(true)
    expect(row.flagCount).toBe(2)
    expect(row.request).toEqual({ payPoint: 'opay', receipt: 'R-55', amount: 20000, cash: 5000 })
    expect(row.arriveTime).toBe('14:00')
    // A declined request carries no flags.
    expect(bookingRow(booking, { guests: new Map(), approval: { link: 7, message: 'No', data: { voidReceipt: used } } }).flagCount).toBe(0)
})
