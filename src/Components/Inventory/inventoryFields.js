// Shared figures and wording for the Inventory pages. The server works out
// every quantity and cost (wageserver UserModule/Inventory); these only show them.

export const round2 = (value) => Math.round(((Number(value) || 0) + Number.EPSILON) * 100) / 100
export const round4 = (value) => Math.round(((Number(value) || 0) + Number.EPSILON) * 10000) / 10000
// The server keeps restock levels under encoded place names (stockRules
// placeKey), since a stored key cannot hold a dot. This reads them back.
export const placeOfKey = (key) => String(key).replace(/%2E/g, '.').replace(/^%24/, '$').replace(/%25/g, '%')
// Column headings for each kind of stock movement, keyed by the label the
// server gives it (stockRules movementLabel, purchaseStock KINDS). Listed in
// the order the columns appear: what comes in, then what goes out.
export const MOVE_HEADINGS = [
    ['Opening balance', 'Opening stock'],
    ['Bought', 'Received from vendors'],
    ['Transfer in', 'Transferred in from other places'],
    ['Made in production', 'Made in production'],
    ['Adjustment up', 'Added by adjustment'],
    ['Stock count surplus', 'Found extra in a stock count'],
    ['Sale returned', 'Returned by customers'],
    ['Sold', 'Sold to customers'],
    ['Transfer out', 'Transferred out to other places'],
    ['Used in production', 'Used to make other products'],
    ['Production variance', 'Production difference'],
    ['Adjustment down', 'Removed by adjustment'],
    ['Stock count shortage', 'Missing in a stock count'],
    ['Shortage charged to staff', 'Missing, charged to staff'],
    ['Damage or loss', 'Written off as damaged or lost'],
    ['Purchase reversed', 'Purchase receipts reversed'],
    ['Purchase receipt reversed', 'Purchase receipts reversed'],
    ['Received, then reversed', 'Received, then reversed'],
    ['Other change', 'Other change'],
]
const HEADING_OF = new Map(MOVE_HEADINGS)
const ORDER_OF = new Map(MOVE_HEADINGS.map(([label], at) => [label, at]))
export const moveHeading = (label) => HEADING_OF.get(label) || label
/** The movement labels found in a set of rows, in column order. */
export const moveColumns = (labels) => [...new Set(labels)].sort((a, b) => (ORDER_OF.get(a) ?? 99) - (ORDER_OF.get(b) ?? 99) || String(a).localeCompare(String(b)))
export const levelsByPlace = (levels) => Object.fromEntries(Object.entries(levels && typeof levels === 'object' ? levels : {}).map(([key, level]) => [placeOfKey(key), level]))
export const money = (value) => `₦${round2(value).toLocaleString('en-NG', { maximumFractionDigits: 2 })}`
export const shortMoney = (value) => {
    const n = Number(value) || 0
    const abs = Math.abs(n)
    if (abs >= 1e9) return `₦${round2(n / 1e9)}bn`
    if (abs >= 1e6) return `₦${round2(n / 1e6)}m`
    if (abs >= 1e3) return `₦${Math.round(n / 1e3)}k`
    return `₦${Math.round(n)}`
}
export const qty = (value, unit = '') => `${round4(value).toLocaleString('en-GB', { maximumFractionDigits: 4 })}${unit ? ` ${unit}` : ''}`
export const countOf = (n, one, many) => `${Number(n || 0).toLocaleString('en-GB')} ${n === 1 ? one : many}`
// Pictures are stored on Google Drive. viewLink opens Drive's viewer page, which
// an <img> cannot show; the thumbnail link by file id is an image, as POS uses.
export const pictureOf = (product, size = 600) => (product?.imgId ? `https://drive.google.com/thumbnail?id=${encodeURIComponent(product.imgId)}&sz=w${size}` : product?.downloadLink || '')
export const nameOf = (name, id) => (id && name && name !== id ? `${name} (${id})` : name || id || '')
export const today = () => {
    const now = new Date()
    return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`
}
export const daysAgo = (n) => {
    const at = new Date()
    at.setDate(at.getDate() - n)
    return `${at.getFullYear()}-${String(at.getMonth() + 1).padStart(2, '0')}-${String(at.getDate()).padStart(2, '0')}`
}
export const showDate = (value) => {
    if (!value) return ''
    const date = new Date(/^\d{4}-\d{2}-\d{2}$/.test(value) ? `${value}T00:00:00` : value)
    return Number.isNaN(date.getTime()) ? String(value) : date.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })
}
export const showWhen = (value) => {
    if (!value) return ''
    const date = new Date(value)
    return Number.isNaN(date.getTime()) ? String(value) : date.toLocaleString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' })
}
export const keyOf = (text) => String(text ?? '').toLowerCase()
export const matches = (row, query) => {
    const words = keyOf(query).split(/\s+/).filter(Boolean)
    if (!words.length) return true
    const hay = keyOf(row.search || Object.values(row).filter((v) => typeof v === 'string' || typeof v === 'number').join(' '))
    return words.every((word) => hay.includes(word))
}

/** Sorts rows by a column of { key, number, date }. */
export const inOrder = (rows, sort, columns) => {
    const column = columns.find((c) => c.key === sort.key) || columns[0]
    const sign = sort.down ? -1 : 1
    const valueOf = (row) => (column.sortBy ? column.sortBy(row) : row[column.key])
    return [...rows].sort((a, b) => {
        const x = valueOf(a)
        const y = valueOf(b)
        if (column.number) return ((Number(x) || 0) - (Number(y) || 0)) * sign
        return String(x ?? '').localeCompare(String(y ?? ''), undefined, { numeric: true }) * sign
    })
}

export const totalOf = (onHand) => round4(Object.values(onHand || {}).reduce((sum, n) => sum + (Number(n) || 0), 0))

export const POLICY_HELP = {
    average: 'Stock is valued at one average cost. Batches are not tracked for order.',
    fifo: 'The oldest stock received goes out first.',
    fefo: 'The stock that expires first goes out first. Needs expiry tracking on.',
}

export const KIND_OPTIONS = [
    ['', 'Every kind'],
    ['sales', 'Sales'],
    ['purchases', 'Purchases'],
    ['transfers', 'Transfers'],
    ['adjustments', 'Counts and adjustments'],
    ['damage', 'Damage and loss'],
    ['production', 'Production'],
]

export const TRANSFER_STATUS = {
    draft: { label: 'Draft', tone: '' },
    requested: { label: 'Waiting for approval', tone: 'warn' },
    rejected: { label: 'Turned down', tone: 'bad' },
    posted: { label: 'Posted', tone: 'good' },
    withdrawn: { label: 'Withdrawn', tone: '' },
}
export const TRANSFER_ACTIONS = {
    drafted: 'Wrote the order',
    changed: 'Changed the order',
    requested: 'Sent it for approval',
    'sent again': 'Sent it for approval again',
    approved: 'Approved it',
    'turned down': 'Turned it down',
    posted: 'Posted it, stock moved',
    withdrawn: 'Withdrew it',
}
export const isRequest = (step) => step.action === 'requested' || step.action === 'sent again'

export const ORDER_TYPES = {
    production: { label: 'Production', made: 'Makes', from: 'Components come from', to: 'Finished goods go to' },
    assembly: { label: 'Assembly', made: 'Assembles', from: 'Parts come from', to: 'Assembled goods go to' },
    disassembly: { label: 'Disassembly', made: 'Takes apart', from: 'Product is taken from', to: 'Parts go to' },
}

/** One row per product for the Products list. */
export const productRow = (product, { categories = [], low = [] } = {}) => {
    const onHand = totalOf(product.onHand)
    const category = categories.find((c) => c.code === product.category)?.name || product.category || ''
    const short = low.filter((l) => l.productId === product.i_d)
    return {
        key: product.i_d,
        id: product.i_d,
        name: product.name || product.i_d,
        type: product.type || 'goods',
        category,
        unit: product.salesUom || '',
        onHand: product.type === 'services' ? null : onHand,
        cost: round2(product.costPrice),
        price: round2(product.salesPrice),
        value: product.type === 'services' ? 0 : round2(Math.max(onHand, 0) * (Number(product.costPrice) || 0)),
        salesValue: product.type === 'services' ? 0 : round2(Math.max(onHand, 0) * (Number(product.salesPrice) || 0)),
        margin: Number(product.salesPrice) > 0 ? round2(((Number(product.salesPrice) - (Number(product.costPrice) || 0)) / Number(product.salesPrice)) * 100) : null,
        low: short.length,
        out: short.some((l) => l.out),
        product,
        search: `${product.i_d} ${product.name} ${category} ${product.barcode || ''}`,
    }
}

export const productColumns = (expected) => PRODUCT_COLUMNS.filter((c) => c.key !== 'expected' || expected)
export const PRODUCT_COLUMNS = [
    { key: 'id', label: 'ID' },
    { key: 'name', label: 'Product' },
    { key: 'category', label: 'Category' },
    { key: 'onHand', label: 'On hand', number: true },
    { key: 'cost', label: 'Cost price', number: true },
    { key: 'price', label: 'Sales price', number: true },
    { key: 'margin', label: 'Margin', number: true },
    { key: 'value', label: 'Stock value at cost', number: true },
    { key: 'expected', label: 'Expected cost', number: true },
    { key: 'salesValue', label: 'Stock value at sales price', number: true },
]

export const MOVE_COLUMNS = [
    { key: 'documentNo', label: 'Line' },
    { key: 'postingDate', label: 'Date', date: true },
    { key: 'name', label: 'Product' },
    { key: 'location', label: 'Place' },
    { key: 'label', label: 'What happened' },
    { key: 'reference', label: 'Reference' },
    { key: 'baseQuantity', label: 'Quantity', number: true },
    { key: 'totalCost', label: 'Cost', number: true },
    { key: 'by', label: 'By' },
]

export const STOCK_COLUMNS = [
    { key: 'name', label: 'Product' },
    { key: 'location', label: 'Place' },
    { key: 'openingQty', label: 'Opening', number: true },
    { key: 'purchasedQty', label: 'Bought', number: true },
    { key: 'soldQty', label: 'Sold', number: true },
    { key: 'transferInQty', label: 'Moved in', number: true },
    { key: 'transferOutQty', label: 'Moved out', number: true },
    { key: 'adjusted', label: 'Counts', number: true, sortBy: (r) => (r.positiveAdjustmentQty || 0) + (r.negativeAdjustmentQty || 0) },
    { key: 'damagedQty', label: 'Damage and loss', number: true },
    { key: 'made', label: 'Production', number: true, sortBy: (r) => (r.productionOutputQty || 0) + (r.productionConsumptionQty || 0) + (r.productionVarianceQty || 0) },
    { key: 'unsortedQty', label: 'Other', number: true },
    { key: 'systemClosingQty', label: 'Closing', number: true },
    { key: 'closingValue', label: 'Closing value', number: true },
]

/** What a server answer says went wrong, or '' when it worked. */
export const answer = (resp, fallback) => (resp?.err || !resp?.ok ? resp?.mess || fallback : '')
