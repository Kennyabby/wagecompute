import jsPDF from 'jspdf'
import autoTable from 'jspdf-autotable'
import { loadPdfImage } from '../../utils/pdfLogo'
import { letterheadFor } from '../../utils/exportAddress'
import { drawFacts, drawFigures, drawHeading, drawSection, drawSignature, drawTotals, exact, fileName, numberPages, penFor, printedOn, SOFT, tableLook } from '../../utils/pdfStyle'
import { nightsBetween, owedOf, paidOf, paymentsOf, payPointLabel, roomLabel, staffPaidOf } from './stayFields'

// The papers of the Accommodation page, in the same design as every other
// PDF (utils/pdfStyle.js): the registration form a guest signs, a receipt of
// what they paid, and the report of stays over a period.

const reachOf = (companyRecord = {}) => ({ address: '', phone: companyRecord.phone || companyRecord.mobile || '', email: companyRecord.email || '' })
const start = async ({ companyRecord, centralCompany, title, orientation = 'portrait', lines = [], filters = [] }) => {
    const letterhead = await letterheadFor(reachOf(companyRecord), {}, title)
    if (!letterhead) return null
    const doc = new jsPDF({ orientation, unit: 'mm', format: 'a4' })
    const logo = await loadPdfImage(centralCompany?.logoUrl || companyRecord?.logoUrl)
    const y = drawHeading(doc, { company: { ...letterhead, name: companyRecord?.name || '' }, logo, title, lines: [...lines, printedOn()], filters })
    return { doc, y }
}
const time = (value) => value || '-'

// The house rules the registration form has always carried.
const RULES = [
    'Smoking cigarettes or any kind of drugs in the rooms is not allowed. Cigarettes may only be smoked outside the green area. No weapons of any kind are allowed here.',
    'Guests may not bring food or drinks into the premises, for safety and security reasons. CCTV is installed all over the premises.',
    'Clean air: to keep the hotel smoke-free, a cleaning fee of 10,000 is charged if signs of smoking are found in the room, and the management will check the guest out without a refund.',
    'Check-in time is 12 noon and check-out time is 12 noon. A late check-out is charged 50%.',
    'By signing this registration form, I agree that the owner is not responsible for valuables left in the rooms or public areas of the hotel at any time by me or any visitor. Food and beverages from outside are not allowed into the hotel. This stay is subject to the rules and regulations on display.',
]

/** The guest registration form for one booking. */
export const registrationPdf = async ({ booking, guest, companyRecord, centralCompany, getDate = (day) => day }) => {
    const opened = await start({ companyRecord, centralCompany, title: 'Guest Registration Form', lines: [booking.documentNo ? `No. ${booking.documentNo}` : '', roomLabel(booking.roomNo)] })
    if (!opened) return false
    const { doc } = opened
    const write = penFor(doc)
    const width = doc.internal.pageSize.getWidth()
    let y = drawFacts(doc, [
        ['Full name', guest?.fullName || booking.customerId],
        ['Guest ID', booking.customerId],
        ['Phone', guest?.phoneNo],
        ['Email', guest?.email],
        ['Address', guest?.address],
        ['State of origin', guest?.stateOfOrigin],
        ['L.G.A.', guest?.localGovernmentArea],
        ['Nationality', guest?.nationality],
        ['ID document', [guest?.idType, guest?.idNumber].filter(Boolean).join(', ')],
        ['Room', roomLabel(booking.roomNo)],
        ['Arrival', `${getDate(booking.arrivalDate)} at ${time(booking.arrivalTime)}`],
        ['Departure', `${getDate(booking.departureDate)} at ${time(booking.departureTime)}`],
        ['Nights', String(nightsBetween(booking.arrivalDate, booking.departureDate))],
        ['Amount', exact(booking.accommodationAmount)],
        ['Date', getDate(booking.postingDate)],
    ], opened.y)
    y = drawSection(doc, 'House rules', y + 2)
    RULES.forEach((rule) => {
        const lines = write(`- ${rule}`, 12, y + 4, { size: 8.5, width: width - 24, most: 6 })
        y += lines * 4 + 2
    })
    y += 26
    if (y > doc.internal.pageSize.getHeight() - 30) { doc.addPage(); y = 34 }
    drawSignature(doc, 12, y, 80, `GUEST: ${String(guest?.fullName || '').toUpperCase()}`)
    drawSignature(doc, width - 92, y, 80, 'FOR THE MANAGEMENT')
    write('Thank you for staying with us.', 12, y + 18, { size: 9, color: SOFT })
    numberPages(doc, [companyRecord?.name, 'Guest registration form', booking.documentNo].filter(Boolean).join(', '))
    doc.save(`${fileName(`Registration ${booking.documentNo || booking.createdAt} ${guest?.fullName || ''}`).replace(/\s/g, '_')}.pdf`)
    return true
}

/** What a guest has paid on one booking, payment by payment. */
export const receiptPdf = async ({ booking, guest, companyRecord, centralCompany, points = [], who = (login) => login, getDate = (day) => day }) => {
    const opened = await start({ companyRecord, centralCompany, title: 'Payment Receipt', lines: [booking.documentNo ? `Booking ${booking.documentNo}` : '', `Date ${getDate(new Date().toLocaleDateString('en-CA'))}`] })
    if (!opened) return false
    const { doc } = opened
    let y = drawFacts(doc, [
        ['Guest', guest ? `${guest.fullName} (${guest.i_d})` : booking.customerId],
        ['Phone', guest?.phoneNo],
        ['Room', roomLabel(booking.roomNo)],
        ['Stay', `${getDate(booking.arrivalDate)} to ${getDate(booking.departureDate)}, ${nightsBetween(booking.arrivalDate, booking.departureDate)} night(s)`],
        ['Status', booking.paymentStatus === 'Fully Paid' ? 'Paid in full' : booking.paymentStatus === 'Partially Paid' ? 'Part paid' : 'Not paid'],
    ], opened.y)
    const payments = paymentsOf(booking)
    autoTable(doc, {
        ...tableLook({ numeric: [false, false, false, false, true] }),
        head: [['Paid on', 'Paid into', 'Receipt no.', 'Taken by', 'Amount']],
        body: payments.length
            ? payments.map((payment) => [getDate(payment.paymentDate), payPointLabel(points, payment.payPoint), payment.paymentReceipt || '-', payment.postedBy ? who(payment.postedBy) : '-', exact(payment.paymentAmount)])
            : [[{ content: 'Nothing has been paid on this booking yet.', colSpan: 5 }]],
        startY: y,
    })
    y = doc.lastAutoTable.finalY + 5
    y = drawTotals(doc, [['Amount', exact(booking.accommodationAmount)], ['Paid', exact(paidOf(booking))], ...(staffPaidOf(booking) > 0 ? [['Of it paid back by staff', exact(staffPaidOf(booking))]] : []), ['Still owed (Naira)', exact(owedOf(booking))]], y)
    drawSignature(doc, 12, y + 18, 78, 'RECEIVED BY')
    numberPages(doc, [companyRecord?.name, 'Payment receipt', booking.documentNo].filter(Boolean).join(', '))
    doc.save(`${fileName(`Receipt ${booking.documentNo || booking.createdAt} ${guest?.fullName || ''}`).replace(/\s/g, '_')}.pdf`)
    return true
}

/**
 * The stays report. With one guest: each of their bookings. Otherwise one
 * line a guest, with the nights in each room.
 */
export const reportPdf = async ({ summary, oneGuest, rooms, fromDate, toDate, companyRecord, centralCompany, getDate = (day) => day }) => {
    const roomKeys = Object.keys(rooms || {})
    const opened = await start({
        companyRecord, centralCompany,
        title: 'Accommodation Report',
        orientation: oneGuest ? 'portrait' : 'landscape',
        lines: [`${getDate(fromDate)} to ${getDate(toDate)}`],
        filters: [['Guest', oneGuest ? `${oneGuest.fullName} (${oneGuest.i_d})` : '']],
    })
    if (!opened) return false
    const { doc } = opened
    const total = (key) => summary.reduce((sum, row) => sum + Number(row[key] || 0), 0)
    let y = drawFigures(doc, [['Nights', total('nights').toLocaleString('en-NG')], ['Charged', exact(total('amount'))], ['Paid', exact(total('paid'))], ['Owed (Naira)', exact(total('amount') - total('paid'))]], opened.y, { across: 4 })
    if (oneGuest) {
        autoTable(doc, {
            ...tableLook({ numeric: [false, false, false, true, true, true, false, false], totals: 1, rows: summary.length + 1 }),
            head: [['Posted', 'Booking', 'Room', 'Nights', 'Amount', 'Paid', 'Paid into, receipt', 'Booked by']],
            body: [
                ...summary.map((row) => [getDate(row.posted), row.id, row.room, String(row.nights), exact(row.amount), exact(row.paid), row.payment, row.by]),
                ['Total', '', '', String(total('nights')), exact(total('amount')), exact(total('paid')), '', ''],
            ],
            startY: y,
        })
    } else {
        autoTable(doc, {
            ...tableLook({ numeric: [false, false, ...roomKeys.map(() => true), true, true, true, true], totals: 1, rows: summary.length + 1, fontSize: 7.5 }),
            head: [['Guest', 'Phone', ...roomKeys.map(roomLabel), 'Nights', 'Amount', 'Paid', 'Owed']],
            body: [
                ...summary.map((row) => [row.guest, row.phone, ...roomKeys.map((key) => String(row.byRoom[key] || 0)), String(row.nights), exact(row.amount), exact(row.paid), exact(row.amount - row.paid)]),
                ['Total', '', ...roomKeys.map((key) => String(summary.reduce((sum, row) => sum + (row.byRoom[key] || 0), 0))), String(total('nights')), exact(total('amount')), exact(total('paid')), exact(total('amount') - total('paid'))],
            ],
            startY: y,
        })
    }
    y = doc.lastAutoTable.finalY
    numberPages(doc, [companyRecord?.name, 'Accommodation report', `${fromDate} to ${toDate}`].filter(Boolean).join(', '))
    doc.save(`${fileName(`Accommodation report ${fromDate} to ${toDate}`).replace(/\s/g, '_')}.pdf`)
    return y > 0
}
