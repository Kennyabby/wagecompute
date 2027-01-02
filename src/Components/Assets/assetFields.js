// Shared by the Assets page, its panels and forms.

export const round2 = (value) => Math.round(((Number(value) || 0) + Number.EPSILON) * 100) / 100
export const money = (value) => `₦${round2(value).toLocaleString('en-NG', { maximumFractionDigits: 2 })}`
export const today = () => new Date().toISOString().slice(0, 10)
export const nameOf = (name, id) => (id ? (name ? `${name} (${id})` : id) : name || '-')
export const countOf = (count, one, many) => `${count} ${count === 1 ? one : many}`

export const METHODS = [
    { key: 'straight-line', label: 'Straight line', note: 'The same amount every month over its useful life.' },
    { key: 'reducing-balance', label: 'Reducing balance', note: 'A yearly rate on what is left, so the amounts fall each month.' },
    { key: 'manual', label: 'Manual only', note: 'Nothing is worked out. Each month is posted with an amount you enter.' },
    { key: 'none', label: 'No depreciation', note: 'For land and anything else that does not lose value.' },
]
export const methodLabel = (key) => METHODS.find((method) => method.key === key)?.label || 'Straight line'

// 'posted' is how some older assets were saved. It means in use.
export const STATUS = {
    draft: { key: 'draft', label: 'Draft', tone: 'info' },
    received: { key: 'received', label: 'Received, not in use', tone: 'info' },
    active: { key: 'active', label: 'In use', tone: 'good' },
    written: { key: 'written', label: 'Written down', tone: '' },
    disposed: { key: 'disposed', label: 'Disposed of', tone: '' },
    returned: { key: 'returned', label: 'Receipt taken back', tone: '' },
}
export const stateOf = (asset) => {
    if (asset.status === 'draft') return STATUS.draft
    if (['disposed', 'received', 'returned'].includes(asset.status)) return STATUS[asset.status]
    if (asset.fullyDepreciated) return STATUS.written
    return STATUS.active
}
export const inUse = (asset) => asset.status === 'active' || asset.status === 'posted'

/** The server's month calculation, so the form and panel show what will be posted. */
export const monthlyOf = (asset, depreciated = 0) => {
    const method = String(asset.depreciationMethod || 'straight-line')
    if (method === 'none' || method === 'manual') return 0
    const cost = Number(asset.acquisitionCost) || 0
    const residual = Number(asset.residualValue) || 0
    const left = Math.max(cost - depreciated - residual, 0)
    if (method === 'reducing-balance') {
        const carrying = Math.max(cost - depreciated, residual)
        return round2(Math.min(carrying * (Math.max(0, Number(asset.annualDepreciationRate) || 20) / 100 / 12), left))
    }
    return round2(Math.min(Math.max(cost - residual, 0) / Math.max(1, Number(asset.usefulLifeMonths) || 1), left))
}

const addMonths = (day, months) => {
    const date = new Date(`${day}T00:00:00Z`)
    date.setUTCMonth(date.getUTCMonth() + months)
    return date.toISOString().slice(0, 10)
}

/** The next months as they would be posted, until it reaches its residual value. */
export const plannedMonths = (asset, count = 12) => {
    if (!inUse(asset) || !asset.nextDepreciationDate) return []
    const planned = []
    let depreciated = Number(asset.depreciated) || 0
    for (let at = 0; at < count; at += 1) {
        const amount = monthlyOf(asset, depreciated)
        if (!(amount > 0)) break
        depreciated = round2(depreciated + amount)
        planned.push({ date: addMonths(asset.nextDepreciationDate, at), amount, bookValue: round2((Number(asset.acquisitionCost) || 0) - depreciated) })
    }
    return planned
}

export const personName = (employees, id) => {
    const person = (employees || []).find((entry) => String(entry.i_d) === String(id))
    return person ? nameOf(`${person.firstName || ''} ${person.lastName || ''}`.trim(), person.i_d) : id || ''
}

export const assetRow = (asset, { employees = [] } = {}) => {
    const state = stateOf(asset)
    return {
        key: String(asset._id),
        asset,
        id: asset.assetNo || '',
        name: asset.name || '',
        group: asset.groupName || '',
        location: asset.location || '',
        custodian: asset.custodian ? personName(employees, asset.custodian) || nameOf(asset.custodianName, asset.custodian) : '',
        vendor: asset.vendorId ? nameOf(asset.supplier, asset.vendorNo) : asset.supplier || '',
        bought: asset.purchaseDate || '',
        booked: asset.postingDate || '',
        cost: round2(asset.acquisitionCost),
        expected: round2(asset.notInvoiced?.cost),
        orderNo: asset.orderNo || '',
        depreciated: round2(asset.depreciated),
        bookValue: round2(asset.bookValue),
        owed: round2(asset.owed),
        next: inUse(asset) ? asset.nextDepreciationDate || '' : '',
        due: round2(asset.dueThisMonth),
        state: state.key,
        stateLabel: state.label,
        tone: state.tone,
        serial: asset.serialNo || '',
    }
}

export const COLUMNS = [
    { key: 'id', label: 'ID' },
    { key: 'name', label: 'Asset' },
    { key: 'group', label: 'Group' },
    { key: 'location', label: 'Where it is' },
    { key: 'custodian', label: 'Looked after by' },
    { key: 'bought', label: 'Bought', date: true },
    { key: 'cost', label: 'Cost', number: true },
    { key: 'depreciated', label: 'Depreciated', number: true },
    { key: 'bookValue', label: 'Book value', number: true },
    { key: 'next', label: 'Next depreciation', date: true },
    { key: 'stateLabel', label: 'State' },
]
// The part of the cost with no vendor invoice yet, next to the cost.
const EXPECTED = { key: 'expected', label: 'Expected cost', number: true }
export const withExpected = (columns, after, wanted) => (wanted ? columns.flatMap((column) => (column.key === after ? [column, EXPECTED] : [column])) : columns)
export const FIRST_SORT = { key: 'id', down: true }

export const DEPRECIATION_COLUMNS = [
    { key: 'id', label: 'Reference' },
    { key: 'asset', label: 'Asset' },
    { key: 'period', label: 'Month' },
    { key: 'date', label: 'Posted for', date: true },
    { key: 'amount', label: 'Amount', number: true },
    { key: 'how', label: 'How' },
    { key: 'by', label: 'Posted by' },
    { key: 'approvedBy', label: 'Approved by' },
]
export const depreciationRow = (row, waiting = new Set()) => ({
    // Depreciation of a cost that is still expected is expected itself.
    expected: waiting.has(String(row.assetId)) ? round2(row.amount) : 0,
    key: String(row._id),
    row,
    assetId: row.assetId,
    id: row.referenceNo || '',
    asset: nameOf(row.assetName, row.assetNo),
    period: row.period || '',
    date: row.postingDate || '',
    amount: round2(row.amount),
    how: row.type === 'correction' ? 'Corrected by the invoice' : row.type === 'automatic' ? 'Worked out' : 'Entered by hand',
    by: row.createdBy || '',
    approvedBy: row.approvedBy || '',
    approvedAt: row.approvedAt || '',
    notes: row.notes || '',
})

export const DISPOSAL_COLUMNS = [
    { key: 'id', label: 'ID' },
    { key: 'asset', label: 'Asset' },
    { key: 'date', label: 'Date', date: true },
    { key: 'proceeds', label: 'Sold for', number: true },
    { key: 'bookValue', label: 'Book value then', number: true },
    { key: 'result', label: 'Gain or loss', number: true },
    { key: 'method', label: 'Paid into' },
    { key: 'approvedBy', label: 'Approved by' },
]
export const disposalRow = (row, waiting = new Map()) => ({
    expected: round2(waiting.get(String(row.assetId))),
    key: String(row._id),
    row,
    assetId: row.assetId,
    id: row.documentNo || '',
    asset: nameOf(row.assetName, row.assetNo),
    date: row.postingDate || '',
    proceeds: round2(row.saleProceeds),
    // An invoice that came after the sale changes what the sale made.
    bookValue: round2((row.corrected || row).carryingAmount),
    result: round2((row.corrected || row).gainLoss),
    method: row.paymentMethod || '-',
    approvedBy: row.approvedBy || '',
    approvedAt: row.approvedAt || '',
    buyer: row.buyer || '',
    notes: row.notes || '',
})

export const inOrder = (rows, sort, columns) => {
    const column = columns.find((entry) => entry.key === sort.key) || columns[0]
    const sorted = [...rows].sort((a, b) => {
        const x = a[column.key]
        const y = b[column.key]
        if (column.number) return (Number(x) || 0) - (Number(y) || 0)
        return String(x || '').localeCompare(String(y || ''), undefined, { numeric: true })
    })
    return sort.down ? sorted.reverse() : sorted
}

export const matches = (row, query) => {
    const wanted = String(query || '').trim().toLowerCase()
    if (!wanted) return true
    return Object.values(row).some((value) => (typeof value === 'string' || typeof value === 'number') && String(value).toLowerCase().includes(wanted))
}

export const NO_FILTERS = { state: '', group: '', location: '', due: '' }
