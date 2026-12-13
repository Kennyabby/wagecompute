// Sales figures of a session that is still open.
//
// Whoever closes a session counts without being told what the system expects
// (PointOfSales/SessionCount.js). The reports would tell them anyway, so for
// an open session they keep the orders and lose the money, until it is
// closed and the figures can no longer shape the count. Orders still to be
// paid or delivered keep their amount: those have to be found and finished
// before the session can close.

export const OPEN_SALES_PERMISSION = 'see_open_session_sales'
export const HIDDEN_AMOUNT = 'Hidden until closed'

export const seesOpenSessionSales = (record) => record?.status === 'admin'
    || ['all', OPEN_SALES_PERMISSION].some((permission) => (record?.permissions || []).includes(permission))

export const isUnfinishedOrder = (order) => !!order && order.status !== 'cancelled'
    && (order.status === 'pending' || order.delivery === 'pending')

// What is kept is listed, so a field added to orders later stays hidden
// until someone decides it is safe to show here.
const ORDER_FIELDS = ['_id', 'orderNumber', 'createdAt', 'sessionId', 'handlerId', 'agent', 'tableName', 'tableId', 'wrh', 'status',
    'delivery', 'lastDeliveredBy', 'lastDeliveredAt', 'deliveredOvernight', 'overnight', 'businessDate', 'deliveryBusinessDate', 'cancelledBy', 'notes']
const ITEM_FIELDS = ['i_d', 'name', 'category', 'quantity', 'deliveredQuantity', 'salesUom', 'delivery', 'notes']
const SESSION_FIELDS = ['_id', 'i_d', 'type', 'wrh', 'start', 'end', 'active', 'employee_id', 'startedBy', 'endedby', 'startDate', 'endDate', 'isActive', 'totalItems']
const pick = (source, fields) => fields.reduce((kept, field) => {
    if (source?.[field] !== undefined) kept[field] = source[field]
    return kept
}, {})

const maskOrder = (order) => {
    const unfinished = isUnfinishedOrder(order)
    return {
        ...pick(order, ORDER_FIELDS),
        ...(unfinished ? pick(order, ['totalSales', 'totalAmount', 'salesVat']) : { amountHidden: true }),
        paymentHidden: true,
        items: (order.items || []).map((item) => pick(item, unfinished ? [...ITEM_FIELDS, 'salesPrice', 'vipPrice'] : ITEM_FIELDS)),
    }
}

/** Report sessions with their orders, as this person may see them. */
export const sessionsForViewer = (sessions, record) => {
    if (seesOpenSessionSales(record)) return sessions
    return (sessions || []).map((session) => (session.end ? session : {
        ...pick(session, SESSION_FIELDS),
        salesHidden: true,
        orders: (session.orders || []).map(maskOrder),
    }))
}

/**
 * Payment receipt rows without those of sessions still open. A row whose
 * session was not loaded cannot say; it is left out only when it is from the
 * current business day, the only day a session is normally open.
 */
export const receiptsForViewer = (rows, record, currentDay) => {
    if (seesOpenSessionSales(record)) return rows
    return (rows || []).filter((row) => {
        if (!String(row.paymentModule || '').startsWith('POS Order')) return true
        if (row.sessionOpen === true) return false
        if (row.sessionOpen === false) return true
        return row.paymentApprover !== 'Active Session' || String(row.paymentDate || '').slice(0, 10) < currentDay
    })
}
