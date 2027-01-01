import { countOf, keyOf, money } from '../Attendance/attendanceFields'

// What the Customers and Vendors page knows about partners and their
// documents. The server decides what may be written
// (wageserver UserModule/BusinessPartners/businessPartners.js); these only
// describe, filter and sort.

export { countOf, keyOf, money }

export const round2 = (value) => Math.round((Number(value) + Number.EPSILON) * 100) / 100 || 0
export const today = () => new Date().toISOString().slice(0, 10)

export const PARTNERS = {
    customer: { key: 'customer', noun: 'customer', nouns: 'customers', title: 'Customer', number: 'customerNo', route: 'business-partners/upsertCustomer', owes: 'They owe', total: 'Invoiced' },
    vendor: { key: 'vendor', noun: 'vendor', nouns: 'vendors', title: 'Vendor', number: 'vendorNo', route: 'business-partners/upsertVendor', owes: 'We owe', total: 'Bought' },
}

/** "Name (ID)", as every page shows a partner. */
export const nameOf = (name, number) => (name ? `${name}${number ? ` (${number})` : ''}` : number || '')
export const partnerName = (kind, partner) => (partner ? nameOf(partner.name, partner[PARTNERS[kind].number]) : '')
export const inUse = (partner) => partner?.status !== 'inactive'
export const STATUS = {
    active: { key: 'active', label: 'In use', tone: 'good' },
    inactive: { key: 'inactive', label: 'No longer used', tone: '' },
}

export const partnerRow = (kind, partner, summary = {}) => ({
    key: `${kind}:${partner._id}`,
    kind,
    id: partner[PARTNERS[kind].number] || '',
    name: partner.name || '',
    type: partner.type || '',
    contact: partner.contactPerson || '',
    phone: partner.phone || '',
    email: partner.email || '',
    terms: Number(partner.paymentTermsDays ?? 30),
    total: round2(summary.total),
    paid: round2(summary.paid),
    balance: round2(summary.balance),
    status: inUse(partner) ? 'active' : 'inactive',
    createdAt: Number(partner.createdAt) || 0,
    partner,
})

export const partnerColumns = (kind) => [
    { key: 'id', label: 'ID' },
    { key: 'name', label: 'Name' },
    { key: 'type', label: 'Type' },
    { key: 'contact', label: 'Contact person' },
    { key: 'phone', label: 'Phone' },
    { key: 'terms', label: 'Pays within', number: true },
    { key: 'total', label: PARTNERS[kind].total, number: true },
    { key: 'paid', label: 'Paid', number: true },
    { key: 'balance', label: PARTNERS[kind].owes, number: true },
    { key: 'status', label: 'Status' },
]
export const NO_PARTNER_FILTERS = { status: '', owing: '' }

// ---------- documents ----------

export const DOCS = {
    quote: { key: 'quote', label: 'Quote', field: 'quoteNo' },
    order: { key: 'order', label: 'Sales order', field: 'orderNo' },
    invoice: { key: 'invoice', label: 'Invoice', field: 'invoiceNo' },
    shipment: { key: 'shipment', label: 'Shipment', field: 'shipmentNo' },
    bill: { key: 'bill', label: 'Bill', field: 'billNo' },
    received: { key: 'received', label: 'Received from a customer', field: 'receiptNo' },
    paid: { key: 'paid', label: 'Paid to a vendor', field: 'paymentNo' },
}

const STATES = {
    open: { key: 'open', label: 'Open', tone: 'info' },
    converted: { key: 'converted', label: 'Became an order', tone: 'good' },
    cancelled: { key: 'cancelled', label: 'Cancelled', tone: '' },
    toShip: { key: 'toShip', label: 'Invoiced, not shipped', tone: 'warn' },
    toInvoice: { key: 'toInvoice', label: 'Shipped, not invoiced', tone: 'warn' },
    done: { key: 'done', label: 'Shipped and invoiced', tone: 'good' },
    invoiced: { key: 'invoiced', label: 'Invoiced', tone: 'good' },
    shipped: { key: 'shipped', label: 'Shipped', tone: 'good' },
    paid: { key: 'paid', label: 'Paid', tone: 'good' },
    part: { key: 'part', label: 'Part paid', tone: 'warn' },
    unpaid: { key: 'unpaid', label: 'Unpaid', tone: 'warn' },
    overdue: { key: 'overdue', label: 'Overdue', tone: 'bad' },
    posted: { key: 'posted', label: 'Recorded', tone: 'good' },
}
export const STATE_CHOICES = {
    sales: ['open', 'converted', 'toShip', 'toInvoice', 'done', 'invoiced', 'shipped', 'paid', 'part', 'unpaid', 'overdue', 'cancelled'].map((key) => STATES[key]),
    bills: ['paid', 'part', 'unpaid', 'overdue'].map((key) => STATES[key]),
}

const live = (doc) => String(doc?.status || '').toLowerCase() !== 'cancelled'
export const hasProducts = (doc) => (doc?.lines || []).some((line) => line.productId && line.location)

/** Paid so far on each invoice and each bill, by its number. */
export const paidByDocument = (payments = [], field) => {
    const paid = {}
    payments.filter(live).forEach((payment) => {
        const no = payment[field]
        if (no) paid[no] = round2((paid[no] || 0) + (Number(payment.amount) || 0))
    })
    return paid
}

const owedState = (amount, paid, due) => {
    const owed = round2(amount - paid)
    if (owed <= 0.005) return STATES.paid
    if (due && due < today()) return STATES.overdue
    return paid > 0 ? STATES.part : STATES.unpaid
}

/**
 * Where a document stands. ctx holds what the page has loaded: shipments and
 * invoices (to tell whether an order went on) and what was paid on each
 * invoice and bill.
 */
export const stateOf = (kind, doc, ctx = {}) => {
    if (!live(doc)) return STATES.cancelled
    if (kind === 'quote') return doc.convertedTo ? { ...STATES.converted, label: `Became ${doc.convertedTo}` } : STATES.open
    if (kind === 'order') {
        const shipped = doc.shipmentStatus === 'posted' || !!doc.lastShipmentNo || (ctx.shipments || []).some((entry) => entry.sourceOrderNo === doc.orderNo)
        const invoiced = !!doc.invoiceNo || (ctx.invoices || []).some((entry) => entry.sourceOrderNo === doc.orderNo)
        if (shipped && invoiced) return STATES.done
        if (shipped) return STATES.toInvoice
        if (invoiced) return hasProducts(doc) ? STATES.toShip : STATES.invoiced
        return STATES.open
    }
    if (kind === 'invoice') return owedState(Number(doc.total) || 0, (ctx.invoicePaid || {})[doc.invoiceNo] || 0, doc.dueDate)
    if (kind === 'bill') return owedState(Number(doc.total) || 0, (ctx.billPaid || {})[doc.billNo] || 0, doc.dueDate)
    if (kind === 'shipment') return STATES.shipped
    return STATES.posted
}

export const salesRow = (kind, doc, ctx = {}) => {
    const amount = round2(doc.total)
    const paid = kind === 'invoice' ? (ctx.invoicePaid || {})[doc.invoiceNo] || 0 : 0
    const state = stateOf(kind, doc, ctx)
    return {
        key: `${kind}:${doc._id}`,
        kind,
        id: doc[DOCS[kind].field] || '',
        date: doc.postingDate || '',
        due: kind === 'shipment' ? '' : doc.dueDate || '',
        partner: nameOf(doc.customerName, doc.customerNo),
        partnerId: doc.customerId || '',
        amount,
        owed: kind === 'invoice' && state.key !== 'cancelled' ? Math.max(0, round2(amount - paid)) : 0,
        state: state.key,
        stateLabel: state.label,
        tone: state.tone,
        from: doc.sourceOrderNo || doc.sourceQuoteNo || '',
        createdAt: Number(doc.createdAt) || 0,
        doc,
    }
}

export const billRow = (doc, ctx = {}) => {
    const amount = round2(doc.total)
    const state = stateOf('bill', doc, ctx)
    return {
        key: `bill:${doc._id}`,
        kind: 'bill',
        id: doc.billNo || '',
        date: doc.postingDate || '',
        due: doc.dueDate || '',
        partner: nameOf(doc.vendorName, doc.vendorNo),
        partnerId: doc.vendorId || '',
        theirs: doc.vendorInvoiceNo || '',
        amount,
        owed: Math.max(0, round2(amount - ((ctx.billPaid || {})[doc.billNo] || 0))),
        state: state.key,
        stateLabel: state.label,
        tone: state.tone,
        createdAt: Number(doc.createdAt) || 0,
        doc,
    }
}

/** What a payment was against, in words. */
export const appliedTo = (payment, purchases = []) => {
    if (payment.invoiceNo) return payment.invoiceNo
    if (payment.sourceCollection === 'FixedAssets') return `Asset ${payment.billNo || ''}`.trim()
    if (payment.billNo) return payment.billNo
    if (payment.sourceCollection === 'Purchase') {
        const purchase = purchases.find((entry) => String(entry.createdAt) === String(payment.sourceId))
        return `Purchase ${purchase?.documentNo || ''}`.trim()
    }
    return 'On account'
}

export const paymentRow = (kind, doc, ctx = {}) => ({
    key: `${kind}:${doc._id}`,
    kind,
    id: doc[DOCS[kind].field] || '',
    date: doc.postingDate || '',
    partner: kind === 'received' ? nameOf(doc.customerName, doc.customerNo) : nameOf(doc.vendorName, doc.vendorNo),
    partnerId: (kind === 'received' ? doc.customerId : doc.vendorId) || '',
    against: appliedTo(doc, ctx.purchases),
    method: doc.payPoint || '',
    amount: round2(doc.amount),
    proof: !!(doc.proofViewLink || doc.proofDownloadLink),
    createdAt: Number(doc.createdAt) || 0,
    doc,
})

export const SALES_COLUMNS = [
    { key: 'id', label: 'ID' },
    { key: 'kind', label: 'Kind' },
    { key: 'date', label: 'Date', date: true },
    { key: 'partner', label: 'Customer' },
    { key: 'due', label: 'Due', date: true },
    { key: 'amount', label: 'Amount', number: true },
    { key: 'owed', label: 'Still owed', number: true },
    { key: 'stateLabel', label: 'State' },
]
export const BILL_COLUMNS = [
    { key: 'id', label: 'ID' },
    { key: 'date', label: 'Date', date: true },
    { key: 'partner', label: 'Vendor' },
    { key: 'theirs', label: 'Their invoice no.' },
    { key: 'due', label: 'Due', date: true },
    { key: 'amount', label: 'Amount', number: true },
    { key: 'owed', label: 'Still owed', number: true },
    { key: 'stateLabel', label: 'State' },
]
export const PAYMENT_COLUMNS = [
    { key: 'id', label: 'ID' },
    { key: 'kind', label: 'Kind' },
    { key: 'date', label: 'Date', date: true },
    { key: 'partner', label: 'Customer or vendor' },
    { key: 'against', label: 'Against' },
    { key: 'method', label: 'Method' },
    { key: 'amount', label: 'Amount', number: true },
]
export const NO_DOC_FILTERS = { kind: '', state: '', partner: '', method: '', from: '', to: '' }
export const FIRST_SORT = { key: 'id', down: true }

/** Newest first by ID unless a heading says otherwise; ties go newest first. */
export const inOrder = (rows, sort = FIRST_SORT) => {
    const { key, down } = sort
    return [...rows].sort((a, b) => {
        const order = typeof a[key] === 'number' && typeof b[key] === 'number' ? a[key] - b[key] : String(a[key] ?? '').localeCompare(String(b[key] ?? ''), undefined, { numeric: true })
        return (down ? -order : order) || b.createdAt - a.createdAt
    })
}

export const matches = (row, words) => {
    if (!words.length) return true
    const text = keyOf(Object.values(row).filter((value) => typeof value === 'string' || typeof value === 'number').join(' '))
    return words.every((word) => text.includes(word))
}

export const choicesOf = (rows, key) => [...new Set(rows.map((row) => row[key]).filter(Boolean))].sort((a, b) => String(a).localeCompare(String(b)))

// ---------- lines in a form ----------

export const blankLine = () => ({ productId: '', location: '', description: '', quantity: '1', unitPrice: '', discount: '', tax: '', vatType: '', vatCode: '', account: '', costLines: [] })
export const lineAmount = (line) => round2((Number(line.quantity) || 0) * (Number(line.unitPrice) || 0) - (Number(line.discount) || 0) + (Number(line.tax) || 0))
export const linesTotal = (lines) => round2(lines.reduce((sum, line) => sum + lineAmount(line), 0))
export const usedLines = (lines) => lines.filter((line) => line.productId || String(line.description || '').trim() || Number(line.unitPrice))
/** A saved line back in a form, for a quote made into an order or an order changed. */
export const formLine = (line = {}) => ({
    productId: line.productId || '',
    location: line.location || '',
    description: line.description || line.productName || '',
    quantity: String(line.quantity ?? '1'),
    unitPrice: String(line.unitPrice ?? ''),
    discount: line.discount ? String(line.discount) : '',
    tax: line.tax ? String(line.tax) : '',
    vatType: line.productId ? '' : line.vatType || line.vat?.type || '',
    vatCode: line.vatCode || '',
    account: String(line.revenueAccount || line.expenseAccount || ''),
    costLines: line.costLines || [],
})

/** Accounts a line may post to, from the named parts of the chart. */
export const accountsIn = (chartOfAccounts, sections) => (chartOfAccounts || [])
    .filter((section) => sections.includes(section.name))
    .flatMap((section) => (section.accounts || []).filter((account) => account.type !== null && account.type !== undefined && account.type !== '' && account['header-type'] !== 'sub-header'))

// ---------- proof of payment ----------

export const PROOF_TYPES = 'image/*,.heic,.heif,.pdf'
const PROOF_NAME = /\.(heic|heif|pdf|jpe?g|png|webp|gif)$/i
/** Only a photo or a PDF may be sent as proof. The server checks the file again. */
// An SVG is a picture that can carry script, so it is never taken.
export const proofAllowed = (file) => !!file && !/svg/i.test(String(file.type) + String(file.name || '').slice(-4))
    && (String(file.type).startsWith('image/') || file.type === 'application/pdf' || PROOF_NAME.test(file.name || '')) && file.size <= 10 * 1024 * 1024

// ---------- reports ----------

// Each report: which route answers it and with what, and how its rows read.
export const REPORTS = [
    { key: 'receivables', label: 'Aged receivables', side: 'customer', note: 'What each customer still owes, by how long past due.', route: 'getReport', body: { mode: 'receivables' }, aging: true },
    { key: 'payables', label: 'Aged payables', side: 'vendor', note: 'What we still owe each vendor, purchases included, by how long past due.', route: 'getReport', body: { mode: 'payables' }, aging: true },
    { key: 'customer-ledger', label: 'Customer ledger', side: 'customer', note: 'Every invoice and payment in the dates, with a running balance.', route: 'getLedger', body: { mode: 'customers', kind: 'ledger' } },
    { key: 'vendor-ledger', label: 'Vendor ledger', side: 'vendor', note: 'Every purchase, bill and payment in the dates, with a running balance.', route: 'getLedger', body: { mode: 'vendors', kind: 'ledger' } },
    { key: 'customer-balances', label: 'Customer balances', side: 'customer', note: 'One line per customer: invoiced, paid and still owed in the dates.', route: 'getLedger', body: { mode: 'customers', kind: 'trial' }, balances: true },
    { key: 'vendor-balances', label: 'Vendor balances', side: 'vendor', note: 'One line per vendor: bought, paid and still owed in the dates.', route: 'getLedger', body: { mode: 'vendors', kind: 'trial' }, balances: true },
]

export const reportColumns = (report) => {
    const who = report.side === 'customer' ? 'Customer' : 'Vendor'
    if (report.aging) {
        return [
            { key: 'partner', label: who }, { key: 'documentNo', label: 'Document' }, { key: 'postingDate', label: 'Date', date: true },
            { key: 'dueDate', label: 'Due', date: true }, { key: 'daysPastDue', label: 'Days past due', number: true },
            { key: 'amount', label: 'Amount', number: true, money: true }, { key: 'balance', label: 'Still owed', number: true, money: true },
        ]
    }
    if (report.balances) {
        return [
            { key: 'partner', label: who }, { key: 'debit', label: report.side === 'customer' ? 'Invoiced' : 'Paid', number: true, money: true },
            { key: 'credit', label: report.side === 'customer' ? 'Paid' : 'Bought', number: true, money: true }, { key: 'balance', label: 'Still owed', number: true, money: true },
        ]
    }
    return [
        { key: 'date', label: 'Date', date: true }, { key: 'partner', label: who }, { key: 'source', label: 'Kind' }, { key: 'documentNo', label: 'Document' },
        { key: 'debit', label: 'Debit', number: true, money: true }, { key: 'credit', label: 'Credit', number: true, money: true }, { key: 'balance', label: 'Balance', number: true, money: true },
    ]
}
/** The rows a report shows, partners as Name (ID). */
export const reportRows = (report, answer) => (report.balances ? answer.trialBalance || [] : answer.rows || [])
    .map((row, index) => ({ ...row, key: `${index}`, partner: nameOf(row.partnerName, row.partnerNo) }))
