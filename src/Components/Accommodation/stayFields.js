// Bookings, guests and rooms as the Accommodation page shows them. The
// server works prices out the same way (wageserver UserModule/Accommodations/
// stayRules.js), so what the page shows is what it accepts.

export const SHORT_REST = 'SHORT REST'
const DAY_MS = 24 * 60 * 60 * 1000
// The page loads this much by default; an earlier start date loads the rest.
export const RECENT_DAYS = 60

const held = (value) => String(value ?? '').trim()
export const round2 = (value) => { const num = Number(value); return Number.isFinite(num) ? Math.round((num + Number.EPSILON) * 100) / 100 : 0 }
export const money = (value) => `₦${round2(value).toLocaleString('en-NG', { maximumFractionDigits: 2 })}`
export const countOf = (count, one, many) => `${count.toLocaleString('en-NG')} ${count === 1 ? one : many}`
// The day on this device, not in UTC, so late evening is still today.
export const today = () => new Date().toLocaleDateString('en-CA')
export const addDays = (day, days) => new Date(new Date(`${day}T00:00:00`).getTime() + days * DAY_MS).toLocaleDateString('en-CA')
export const daysAgo = (days) => addDays(today(), -days)

// A booking stores its room as the number at the end of the room product's
// name ("ROOM 3" is stored as "3"). The page used to take the last letter,
// the same for rooms 1 to 9 and wrong from Room 10 on.
export const roomKeyOf = (name) => {
    const text = held(name)
    const number = text.match(/(\d+)\s*$/)
    return number ? number[1] : text.slice(-1)
}
export const roomLabel = (key) => (key === SHORT_REST ? 'Short rest' : `Room ${key}`)

/** { key: { price, name } } from the products, with the short rest last. */
export const roomsFrom = (products) => {
    const rooms = {}
    let rest = null
    ;(products || []).forEach((product) => {
        if (product?.category !== 'room') return
        rooms[roomKeyOf(product.name)] = { price: round2(product.salesPrice), name: held(product.name) }
        if (Number(product.shortRestPrice)) rest = { price: round2(product.shortRestPrice), name: 'Short rest' }
    })
    const ordered = Object.fromEntries(Object.entries(rooms).sort(([a], [b]) => a.localeCompare(b, undefined, { numeric: true })))
    return rest ? { ...ordered, [SHORT_REST]: rest } : ordered
}

/** Nights between two days. A same-day stay counts as one, as it is charged. */
export const nightsBetween = (arrival, departure) => {
    if (!arrival || !departure) return 0
    const nights = Math.round((new Date(departure).getTime() - new Date(arrival).getTime()) / DAY_MS)
    return nights > 0 ? nights : 1
}
export const priceFor = (rooms, roomNo, arrival, departure) => {
    const room = rooms?.[roomNo]
    if (!room || !arrival) return 0
    return round2((departure ? nightsBetween(arrival, departure) : 1) * room.price)
}

// What the booking clerk paid back for this stay after it was charged to them
// as debt on the day's sales. The guest's own payments are in paymentAmount.
export const staffPaidOf = (booking) => round2((Array.isArray(booking?.staffRecoveries) ? booking.staffRecoveries : [])
    .filter((entry) => entry.kind === 'staff').reduce((sum, entry) => sum + Number(entry.amount || 0), 0))
export const paidOf = (booking) => round2(Number(booking?.paymentAmount || 0) + staffPaidOf(booking))
export const owedOf = (booking) => Math.max(round2(Number(booking?.accommodationAmount || 0) - paidOf(booking)), 0)

/**
 * The stay's debt as charged to staff, oldest first: what was charged, and
 * each settlement, by the clerk or by the guest's own payment.
 */
export const staffDebtOf = (booking) => {
    const lines = []
    ;(Array.isArray(booking?.staffDebt) ? booking.staffDebt : []).forEach((entry) => lines.push({ kind: 'charged', date: entry.postingDate, amount: Number(entry.amount || 0), who: entry.employeeId, documentNo: entry.documentNo, at: entry.at || 0 }))
    ;(Array.isArray(booking?.staffRecoveries) ? booking.staffRecoveries : []).forEach((entry) => lines.push({ kind: entry.kind, date: entry.date, amount: Number(entry.amount || 0), who: entry.employeeId, payPoint: entry.payPoint, receipt: entry.receipt, at: entry.at || 0 }))
    return lines.sort((a, b) => String(a.date || '').localeCompare(String(b.date || '')) || a.at - b.at)
}
export const guestName = (guest, id) => (guest ? `${held(guest.fullName) || 'A guest'} (${guest.i_d})` : id ? `Not on the guest list (${id})` : '-')

// The day a stay ends for the room. A same-day stay holds it for that day.
const lastDayOf = (booking) => (booking.departureDate > booking.arrivalDate ? booking.departureDate : addDays(booking.arrivalDate, 1))
const isRoom = (roomNo) => roomNo && roomNo !== SHORT_REST

/** The booking holding each room on a day: { roomKey: booking }. */
export const roomsInUse = (bookings, day) => {
    const held = {}
    ;(bookings || []).forEach((booking) => {
        // A reversed booking no longer holds its room.
        if (booking.reversed || !isRoom(booking.roomNo) || !booking.arrivalDate) return
        if (booking.arrivalDate <= day && day < lastDayOf(booking)) {
            const before = held[booking.roomNo]
            if (!before || before.createdAt < booking.createdAt) held[booking.roomNo] = booking
        }
    })
    return held
}

/** Other bookings of the same room for any of these nights. */
export const clashesWith = (bookings, { roomNo, arrivalDate, departureDate }, except = null) => {
    if (!isRoom(roomNo) || !arrivalDate) return []
    const mine = { arrivalDate, departureDate: departureDate || arrivalDate }
    return (bookings || []).filter((booking) => !booking.reversed && booking.createdAt !== except && booking.roomNo === roomNo && booking.arrivalDate
        && booking.arrivalDate < lastDayOf(mine) && mine.arrivalDate < lastDayOf(booking))
}

/**
 * Every payment on a booking, oldest first. Bookings from before payments
 * were listed one by one show what they hold as one payment.
 */
export const paymentsOf = (booking) => {
    const history = Array.isArray(booking?.paymentHistory) ? booking.paymentHistory.filter((event) => Number(event?.paymentAmount) > 0) : []
    if (history.length) return [...history].sort((a, b) => String(a.paymentDate || '').localeCompare(String(b.paymentDate || '')) || (a.createdAt || 0) - (b.createdAt || 0))
    if (Number(booking?.paymentAmount) > 0) {
        return [{
            id: `${booking.createdAt}-before`, paymentDate: booking.postingDate, paymentAmount: Number(booking.paymentAmount), payPoint: booking.payPoint,
            paymentReceipt: booking.paymentReceipt, imgId: booking.imgId, viewLink: booking.viewLink, before: true,
        }]
    }
    return []
}

/** The newest payment request on a booking that is still open. */
export const approvalFor = (approvals, booking) => (approvals || [])
    .filter((approval) => approval.link === booking.createdAt)
    .sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0))[0] || null

export const STATUS = {
    unpaid: { key: 'unpaid', label: 'Unpaid', tone: 'bad' },
    part: { key: 'part', label: 'Part paid', tone: 'warn' },
    paid: { key: 'paid', label: 'Paid', tone: 'good' },
    waiting: { key: 'waiting', label: 'Payment waiting for approval', tone: 'warn' },
    approved: { key: 'approved', label: 'Payment approved, not posted', tone: 'good' },
    declined: { key: 'declined', label: 'Payment declined', tone: 'bad' },
    reversed: { key: 'reversed', label: 'Reversed', tone: '' },
}
export const statusOf = (booking, approval) => {
    if (booking?.reversed) return STATUS.reversed
    if (approval?.approved) return STATUS.approved
    if (approval?.message) return STATUS.declined
    if (approval) return STATUS.waiting
    if (booking?.paymentStatus === 'Fully Paid') return STATUS.paid
    if (booking?.paymentStatus === 'Partially Paid') return STATUS.part
    return STATUS.unpaid
}

// `sort` names the value a column is ordered by when it is not what is shown.
export const BOOKING_COLUMNS = [
    { key: 'id', label: 'Booking', sort: 'at' },
    { key: 'posted', label: 'Posted', date: true },
    { key: 'room', label: 'Room', sort: 'roomSort' },
    { key: 'guest', label: 'Guest' },
    { key: 'arrive', label: 'Arrives', date: true },
    { key: 'leave', label: 'Leaves', date: true },
    { key: 'nights', label: 'Nights', number: true },
    { key: 'amount', label: 'Amount', number: true },
    { key: 'paid', label: 'Paid', number: true },
    { key: 'owed', label: 'Owed', number: true },
    { key: 'state', label: 'Payment', sort: 'stateLabel' },
    { key: 'flags', label: 'Flags', sort: 'flagCount' },
    { key: 'by', label: 'Booked by' },
]
export const FIRST_SORT = { key: 'id', down: true }

export const bookingRow = (booking, { guests, who = (login) => login, approval = null }) => {
    const state = statusOf(booking, approval)
    const open = approval && !approval.message ? approval : null
    // The two flags the old booking cards carried: a receipt number already
    // used for that pay point, and a payment a lower rank has checked that
    // still waits for the next one.
    const usedReceipt = open?.data?.voidReceipt || null
    const checked = !!(open && !open.approved && open.approvers?.length)
    const flags = [usedReceipt ? 'Receipt already used' : '', checked ? 'Checked, waiting for the next approver' : ''].filter(Boolean)
    return {
        key: String(booking.createdAt),
        id: booking.documentNo || '-',
        at: booking.createdAt || 0,
        posted: booking.postingDate || '',
        room: roomLabel(booking.roomNo),
        roomSort: booking.roomNo === SHORT_REST ? 'zzz' : String(booking.roomNo || ''),
        guest: guestName(guests.get(booking.customerId), booking.customerId),
        guestId: booking.customerId || '',
        arrive: booking.arrivalDate || '',
        arriveTime: booking.arrivalTime || '',
        leave: booking.departureDate || '',
        leaveTime: booking.departureTime || '',
        nights: booking.arrivalDate ? nightsBetween(booking.arrivalDate, booking.departureDate || booking.arrivalDate) : 0,
        amount: round2(booking.accommodationAmount),
        paid: paidOf(booking),
        owed: owedOf(booking),
        state: state.key,
        stateLabel: state.label,
        tone: state.tone,
        by: booking.employeeId ? who(booking.employeeId) : '-',
        employeeId: booking.employeeId || '',
        roomNo: booking.roomNo || '',
        usedReceipt,
        checked,
        flags: flags.join('; '),
        flagCount: flags.length,
        request: open ? { payPoint: open.data?.payPoint, receipt: open.data?.paymentReceipt, amount: Number(open.data?.paymentAmount || 0), cash: Number(open.data?.splitCashAmount || 0) } : null,
    }
}

export const GUEST_COLUMNS = [
    { key: 'id', label: 'Guest ID', sort: 'idSort' },
    { key: 'name', label: 'Name' },
    { key: 'phone', label: 'Phone' },
    { key: 'email', label: 'Email' },
    { key: 'stays', label: 'Stays', number: true },
    { key: 'paid', label: 'Paid', number: true },
    { key: 'owed', label: 'Owed', number: true },
    { key: 'last', label: 'Last stay', date: true },
]
export const FIRST_GUEST_SORT = { key: 'id', down: true }

/**
 * Every payment a guest made, newest first, with the booking it was for.
 * The Paid column adds up the same list, so the two always agree.
 */
export const guestPayments = (stays = []) => stays
    .flatMap((booking) => paymentsOf(booking).map((payment, index) => ({ ...payment, booking, key: `${booking.createdAt}-${payment.id || payment.createdAt || index}` })))
    .sort((a, b) => String(b.paymentDate || '').localeCompare(String(a.paymentDate || '')) || (b.createdAt || 0) - (a.createdAt || 0))
export const paidByGuest = (stays = []) => round2(guestPayments(stays).reduce((sum, payment) => sum + Number(payment.paymentAmount || 0), 0))

/** stays: every booking the guest has. */
export const guestRow = (guest, stays = []) => ({
    key: String(guest.createdAt ?? guest.i_d),
    id: guest.i_d || '-',
    idSort: Number(String(guest.i_d || '').replace(/\D/g, '')) || 0,
    name: held(guest.fullName) || '-',
    phone: held(guest.phoneNo),
    email: held(guest.email),
    stays: stays.length,
    paid: paidByGuest(stays),
    owed: round2(stays.reduce((sum, booking) => sum + owedOf(booking), 0)),
    last: stays.reduce((latest, booking) => (booking.arrivalDate > latest ? booking.arrivalDate : latest), ''),
})

export const inOrder = (rows, sort, columns) => {
    const column = columns.find((entry) => entry.key === sort.key) || columns[0]
    const by = column.sort || column.key
    const sorted = [...rows].sort((a, b) => {
        const x = a[by]
        const y = b[by]
        if (column.number || typeof x === 'number') return (Number(x) || 0) - (Number(y) || 0)
        return String(x || '').localeCompare(String(y || ''), undefined, { numeric: true })
    })
    return sort.down ? sorted.reverse() : sorted
}

export const matches = (row, query) => {
    const wanted = held(query).toLowerCase()
    if (!wanted) return true
    return Object.values(row).some((value) => (typeof value === 'string' || typeof value === 'number') && String(value).toLowerCase().includes(wanted))
}

/** Pay points offered for accommodation, labelled by name and account. */
export const payPointsFrom = (paymentMethods) => {
    const points = (paymentMethods || [])
        .filter((method) => !Array.isArray(method.modules) || method.modules.includes('accommodationSales'))
        .map((method) => ({
            key: method.name,
            label: method.name === 'cash' ? 'Cash' : `${String(method.name || '').toUpperCase()}${method.account ? ` (${method.account})` : ''}`,
            code: method.name === 'cash' ? `${method.i_d}` : `${method.i_d}-${method.account}`,
        }))
    return [...points, { key: 'Employee', label: 'Paid by an employee', code: 'EMPLOYEE' }]
}
export const payPointLabel = (points, key) => points.find((point) => point.key === key)?.label || String(key || '-').toUpperCase()

export const GUEST_FIELDS = [
    { name: 'fullName', label: 'Full name', required: true },
    { name: 'phoneNo', label: 'Phone number', required: true, type: 'tel' },
    { name: 'email', label: 'Email', type: 'email' },
    { name: 'address', label: 'Address', wide: true },
    { name: 'stateOfOrigin', label: 'State of origin' },
    { name: 'localGovernmentArea', label: 'Local government area' },
    { name: 'nationality', label: 'Nationality' },
    { name: 'idType', label: 'ID document', hint: 'Such as a passport, driver\'s licence or NIN slip.' },
    { name: 'idNumber', label: 'ID number' },
    { name: 'notes', label: 'Notes', wide: true, long: true },
]
export const phoneKey = (value) => held(value).replace(/[^\d+]/g, '')
export const guestProblems = (values, guests, except = null) => {
    const problems = []
    if (!held(values.fullName)) problems.push('Enter the guest\'s full name.')
    const phone = phoneKey(values.phoneNo)
    if (!phone) problems.push('Enter the guest\'s phone number.')
    else if (!/^\+?\d{7,15}$/.test(phone)) problems.push('The phone number should be 7 to 15 digits.')
    else {
        const twin = (guests || []).find((guest) => guest.createdAt !== except && phoneKey(guest.phoneNo) === phone)
        if (twin) problems.push(`${guestName(twin)} already has this phone number. Open that guest instead of adding them again.`)
    }
    if (held(values.email) && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(held(values.email))) problems.push('The email address is not complete.')
    return problems
}
