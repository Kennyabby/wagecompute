import { countOf, figure, keyOf, money } from '../Attendance/attendanceFields'

// What the Purchase page knows about a purchase and a purchase request. The
// server decides what may be written (wageserver UserModule/Users/spendGuard.js
// and UserModule/Purchase/purchase.js); these only describe and sort.

export { countOf, figure, keyOf, money }

/** A vendor as the record names it, with their number where it has one. */
export const vendorShown = (fields = {}) => {
    const name = fields.vendorName || fields.purchaseVendor || ''
    return name && fields.vendorNo ? `${name} (${fields.vendorNo})` : name
}

export const MODULE = 'purchase'
export const SECTION = 'postpurchase'
export const round2 = (value) => Math.round((Number(value) + Number.EPSILON) * 100) / 100 || 0
export const today = () => new Date().toISOString().slice(0, 10)

// Purchases received before payments were tracked were settled in cash by the
// old receipt code, with no payment record. updatedAt is when the receipt ran;
// createdAt, for very old records without it. The server uses the same date.
export const PAYMENT_TRACKING_CUTOVER = Date.parse('2026-08-23T12:00:28.000Z')
export const paidBeforeTracking = (record) => record?.stage === 'posted' && (Number(record.updatedAt) || Number(record.createdAt) || 0) < PAYMENT_TRACKING_CUTOVER

export const stageOf = (record) => (['receipt', 'closed'].includes(record?.stage) ? record.stage : 'posted')
export const GOODS = {
    receipt: { label: 'Waiting for goods', tone: 'warn' },
    posted: { label: 'Received', tone: 'good' },
    closed: { label: 'Closed, not coming', tone: '' },
}

/**
 * Where a purchase is with its vendor's invoice. Received in one step, it was
 * invoiced by the same person at the same moment.
 */
export const invoiceOf = (record) => (stageOf(record) !== 'posted' ? 'later' : !record.separate ? 'together' : record.invoiceState === 'full' ? 'full' : record.invoiceState === 'part' ? 'part' : 'none')
export const INVOICES = {
    later: { label: 'After the goods', tone: '' },
    together: { label: 'With the goods', tone: 'good' },
    none: { label: 'Waiting for invoice', tone: 'warn' },
    part: { label: 'Part invoiced', tone: 'warn' },
    full: { label: 'Invoiced', tone: 'good' },
}

/** What has been paid, from the figure kept on the purchase, or from the payment records for older ones. */
export const paidOf = (record, paidTotals = {}) => {
    if (paidBeforeTracking(record)) return Number(record.purchaseAmount) || 0
    if (record?.paymentStatus !== undefined) return Number(record.paidAmount) || 0
    return Number(paidTotals[record?.createdAt]) || 0
}
// Bought in two steps, a purchase owes what its invoices say. A closed order owes nothing.
export const owedOf = (record, paidTotals = {}) => (record?.stage === 'closed' ? 0 : record?.separate ? Math.max(0, round2((Number(record.invoicedAmount) || 0) - (Number(record.paidAmount) || 0))) : paidBeforeTracking(record) ? 0 : Math.max(0, round2((Number(record?.purchaseAmount) || 0) - paidOf(record, paidTotals))))
export const paymentOf = (record, paidTotals = {}) => {
    if (!record?.vendorId) return 'none'
    if (record.stage === 'closed' || (record.separate && !Number(record.invoicedAmount))) return 'later'
    if (paidBeforeTracking(record)) return 'paid'
    const paid = paidOf(record, paidTotals)
    if (paid <= 0) return 'unpaid'
    return owedOf(record, paidTotals) <= 0 ? 'paid' : 'part'
}
export const PAYMENTS = {
    paid: { label: 'Paid', tone: 'good' },
    part: { label: 'Part paid', tone: 'warn' },
    unpaid: { label: 'Not paid', tone: 'bad' },
    later: { label: 'Nothing owed yet', tone: '' },
    none: { label: 'No vendor on record', tone: '' },
}

export const STATES = {
    waiting: { key: 'waiting', label: 'Waiting for approval', tone: 'warn' },
    approved: { key: 'approved', label: 'Approved, not yet posted', tone: 'good' },
    rejected: { key: 'rejected', label: 'Rejected', tone: 'bad' },
}
export const stateOf = (approval) => (approval?.approved ? STATES.approved : approval?.message ? STATES.rejected : STATES.waiting)
export const isPurchaseRequest = (approval) => approval?.module === MODULE && keyOf(approval.section) === SECTION

// A name with the ID or login beside it, since an ID alone is hard to place
// and two people can share a name.
const fullName = (person) => `${person.firstName || ''} ${person.lastName || ''}`.trim()
export const personName = (employees, id) => {
    const person = (employees || []).find((entry) => String(entry.i_d) === String(id))
    const name = person ? fullName(person) : ''
    return name ? `${name} (${id})` : (id ? String(id) : '')
}
/** Whoever signed in as this login, matched on the employee's ID or email. */
export const whoIs = (employees, login) => {
    const key = String(login || '').trim().toLowerCase()
    if (!key) return ''
    const person = (employees || []).find((entry) => [entry.i_d, entry.email, entry.emailid].some((value) => value && String(value).trim().toLowerCase() === key))
    const name = person ? fullName(person) : ''
    return name ? `${name} (${login})` : String(login)
}
export const categoryName = (categories, code) => {
    const found = (categories || []).find((entry) => keyOf(entry.code) === keyOf(code))
    return found?.name || code || ''
}

/** A time kept in milliseconds as a local yyyy-mm-dd, the form the date filters use. */
export const dayOf = (ms) => {
    const at = new Date(Number(ms))
    if (!Number(ms) || Number.isNaN(at.getTime())) return ''
    return `${at.getFullYear()}-${String(at.getMonth() + 1).padStart(2, '0')}-${String(at.getDate()).padStart(2, '0')}`
}

// Receiving moves postingDate to the day the goods came in, because that is
// when the stock and the payable are booked. Receipts since then keep the
// order date apart. For older received ones the order date is the day the
// purchase was recorded, the closest thing kept.
export const orderedOn = (record) => record?.orderDate || (stageOf(record) === 'receipt' ? record?.postingDate : dayOf(record?.createdAt)) || ''
export const receivedOn = (record) => (stageOf(record) === 'posted' ? record?.receivedDate || record?.postingDate || '' : '')
// Recorded straight away by an approver means approved when recorded.
export const approvedOn = (record) => dayOf(record?.approvedAt) || (record?.approvedBy ? dayOf(record.createdAt) : '')
// Old purchases were settled in cash on receipt, with no payment record.
export const paidOn = (record, paidLast = {}) => record?.invoicePaidOn || paidLast[record?.createdAt] || (paidBeforeTracking(record) ? receivedOn(record) : '')

export const DATE_KINDS = [
    { key: 'date', label: 'Ordered' },
    { key: 'approved', label: 'Approved' },
    { key: 'received', label: 'Received' },
    { key: 'paidOn', label: 'Last paid' },
]

/** One purchase as a row of the list. */
export const purchaseRow = (record, { paidTotals, paidLast, employees, categories }) => ({
    key: `p:${record.createdAt}`,
    createdAt: Number(record.createdAt) || 0,
    id: record.documentNo || '',
    date: orderedOn(record),
    approved: approvedOn(record),
    received: receivedOn(record),
    paidOn: paidOn(record, paidLast),
    vendor: vendorShown(record),
    department: record.purchaseDepartment || '',
    category: categoryName(categories, record.itemCategory),
    handler: personName(employees, record.purchaseHandler),
    location: record.receivedLocation || record.location || '',
    amount: Number(record.purchaseAmount) || 0,
    paid: paidOf(record, paidTotals),
    owed: owedOf(record, paidTotals),
    goods: stageOf(record),
    invoice: invoiceOf(record),
    payment: paymentOf(record, paidTotals),
    waybill: !!record.waybillImgId,
    record,
})

/** One request as a row of the Requests tab. */
export const requestRow = (approval, { employees, categories }) => {
    const fields = approval.data?.purchaseFields || {}
    return {
        key: `r:${approval.createdAt}`,
        createdAt: Number(approval.createdAt) || 0,
        date: approval.postingDate || '',
        vendor: vendorShown(fields),
        department: fields.purchaseDepartment || '',
        category: categoryName(categories, fields.itemCategory),
        handler: personName(employees, fields.purchaseHandler),
        amount: Number(fields.purchaseAmount) || 0,
        lines: (approval.data?.validEntries || []).length,
        sentBy: approval.handlerId || '',
        state: stateOf(approval).key,
        approval,
    }
}

export const COLUMNS = [
    { key: 'id', label: 'ID' },
    { key: 'date', label: 'Ordered', date: true },
    { key: 'approved', label: 'Approved', date: true },
    { key: 'received', label: 'Received', date: true },
    { key: 'paidOn', label: 'Last paid', date: true },
    { key: 'vendor', label: 'Vendor' },
    { key: 'department', label: 'Department' },
    { key: 'category', label: 'Category' },
    { key: 'handler', label: 'Handled by' },
    { key: 'amount', label: 'Amount', number: true },
    { key: 'owed', label: 'Still owed to vendor', number: true },
    { key: 'goods', label: 'Goods' },
    { key: 'invoice', label: 'Invoice' },
    { key: 'payment', label: 'Payment' },
]
export const REQUEST_COLUMNS = [
    { key: 'createdAt', label: 'Sent', date: true },
    { key: 'date', label: 'Date', date: true },
    { key: 'vendor', label: 'Vendor' },
    { key: 'department', label: 'Department' },
    { key: 'amount', label: 'Amount', number: true },
    { key: 'sentBy', label: 'Sent by' },
    { key: 'state', label: 'State' },
]
// The ID follows the order purchases were recorded in, so it sorts by that.
export const FIRST_SORT = { key: 'id', down: true }
export const FIRST_REQUEST_SORT = { key: 'createdAt', down: true }
export const NO_FILTERS = { dateBy: 'date', from: '', to: '', vendor: '', department: '', category: '', handler: '', goods: '', invoice: '', payment: '' }

export const inOrder = (rows, { key, down }) => [...rows].sort((a, b) => {
    const x = key === 'id' ? a.createdAt : a[key]
    const y = key === 'id' ? b.createdAt : b[key]
    const order = typeof x === 'number' && typeof y === 'number' ? x - y : String(x ?? '').localeCompare(String(y ?? ''), undefined, { numeric: true, sensitivity: 'base' })
    return (down ? -order : order) || b.createdAt - a.createdAt
})

export const matches = (row, words) => words.every((word) => keyOf(`${row.id} ${row.vendor} ${row.department} ${row.category} ${row.handler} ${row.sentBy || ''} ${row.location || ''}`).includes(word))

export const choicesOf = (rows, key) => [...new Set(rows.map((row) => String(row[key] || '').trim()).filter(Boolean))].sort((a, b) => a.localeCompare(b, undefined, { sensitivity: 'base' }))

/** The lines a purchase form sends: only those with both a quantity and an amount. */
export const filledLines = (lines) => (lines || []).filter((line) => Number(line.baseQuantity) && Number(line.totalCost))
/** Lines with a quantity and no amount, or an amount and no quantity. */
export const halfLines = (lines) => (lines || []).filter((line) => (Number(line.quantity) > 0) !== (Number(line.totalCost) > 0))
export const sumOf = (lines, key) => round2((lines || []).reduce((sum, line) => sum + (Number(line[key]) || 0), 0))

/** Purchase lines for every product of a category, each starting empty. */
export const blankLines = (products, category, uoms) => (products || [])
    .filter((product) => product.type === 'goods' && (category ? keyOf(product.category) === keyOf(category) : !!product.category))
    .map((product) => {
        const purchaseUom = keyOf(product.purchaseUom)
        const uom = (uoms || []).find((entry) => keyOf(entry.code) === purchaseUom)
        return {
            productId: product.i_d, name: product.name, quantity: '', baseQuantity: 0, purchaseUom, baseUom: uom?.base,
            totalCost: '', totalSales: '', entryType: 'Purchase', documentType: 'Receipt',
        }
    })
    .sort((a, b) => String(a.productId).localeCompare(String(b.productId), undefined, { numeric: true }))

/** A line after its quantity changes: the base quantity follows the unit's size. */
export const withQuantity = (line, value, uoms) => {
    const uom = (uoms || []).find((entry) => keyOf(entry.code) === keyOf(line.purchaseUom))
    const quantity = value === '' ? '' : Number(value)
    return { ...line, quantity, baseQuantity: round2((Number(quantity) || 0) * (Number(uom?.multiple) || 1)) }
}

export const salesValueOf = (lines, products) => round2((lines || []).reduce((sum, line) => {
    const product = (products || []).find((entry) => entry.i_d === line.productId)
    return sum + (Number(product?.salesPrice) || 0) * (Number(line.baseQuantity) || 0)
}, 0))

/** What a product has in stock, as the Products page counts it. */
export const stockNow = (product) => {
    if (!product) return undefined
    if (product.totalStock !== undefined) return Number(product.totalStock) || 0
    return product.stockSummary?.closingQty
}

/**
 * A base quantity in the product's purchase unit, with the base count beside
 * it when the unit holds more than one: "12 crt (288 pcs)".
 */
export const inUnit = (quantity, purchaseUom, uoms) => {
    if (quantity === null || quantity === undefined || quantity === '') return '-'
    const number = Number(quantity) || 0
    const unit = (uoms || []).find((entry) => keyOf(entry.code) === keyOf(purchaseUom))
    const multiple = Number(unit?.multiple) || 1
    const base = (uoms || []).find((entry) => keyOf(entry.code) === keyOf(unit?.base))
    const baseName = base?.code || unit?.base || 'units'
    if (!unit || multiple === 1) return `${figure(number)} ${unit?.code || purchaseUom || 'units'}`
    return `${figure(round2(number / multiple))} ${unit.code} (${figure(number)} ${baseName})`
}
