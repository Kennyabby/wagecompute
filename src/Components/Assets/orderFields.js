// Shared by the Orders tab of Assets (wageserver Assets/assetOrders.js).
import { round2 } from './assetFields'

export const newKey = () => `ao-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`

export const STATES = {
    requested: { label: 'Waiting for approval', tone: 'warn' },
    'turned down': { label: 'Turned down', tone: 'danger' },
    withdrawn: { label: 'Withdrawn', tone: '' },
    approved: { label: 'Approved, not ordered', tone: 'info' },
    ordered: { label: 'Ordered', tone: 'info' },
    received: { label: 'Received', tone: 'good' },
    closed: { label: 'Closed', tone: '' },
}

/** One order with what came in for it, what is invoiced and what is paid. */
export const orderRow = (order, { assets = [], bills = [] } = {}) => {
    const id = String(order._id)
    const mine = assets.filter((asset) => asset.orderId === id)
    const held = mine.filter((asset) => asset.status !== 'returned')
    const own = bills.filter((bill) => (bill.assetOrders || []).some((entry) => entry.id === id))
    const live = own.filter((bill) => bill.status !== 'cancelled')
    const wanted = (order.lines || []).reduce((n, line) => n + line.quantity, 0)
    const came = (order.lines || []).reduce((n, line) => n + (line.received || 0), 0)
    const waiting = held.filter((asset) => Number(asset.notInvoiced?.cost) > 0)
    const owed = round2(live.reduce((n, bill) => n + bill.owed, 0))
    const paid = round2(live.reduce((n, bill) => n + bill.paid, 0))
    const state = STATES[order.status] || { label: order.status, tone: '' }
    return {
        key: id, order, id: order.orderNo, what: (order.lines || []).map((line) => (line.quantity > 1 ? `${line.quantity} ${line.name}` : line.name)).join(', '), vendor: order.vendorName || '', by: order.requestedBy || '', asked: order.requestedAt || order.createdAt,
        state: order.status, stateLabel: order.status === 'ordered' && came ? `Received ${came} of ${wanted}` : state.label, tone: state.tone,
        wanted, came, assets: mine, bills: own, waiting, idle: held.filter((asset) => asset.status === 'received'),
        expected: round2(waiting.reduce((n, asset) => n + Number(asset.notInvoiced.cost), 0)), total: round2(order.totals?.charge), paid, owed,
        invoice: !held.length ? 'Not received' : !waiting.length ? 'Invoiced' : waiting.length < held.length ? `${held.length - waiting.length} of ${held.length} invoiced` : 'Waiting for the invoice',
        payment: !live.length ? '-' : owed <= 0 ? 'Paid' : paid > 0 ? 'Part paid' : 'Not paid',
    }
}

export const SHOW = [
    ['open', 'Still open'], ['requested', 'Waiting for approval'], ['approved', 'To be ordered'], ['ordered', 'To be received'], ['invoice', 'Waiting for an invoice'], ['owed', 'Not paid in full'], ['idle', 'Received, not in use'], ['all', 'All orders'],
]
export const inView = (row, show) => ({
    open: !['closed', 'withdrawn'].includes(row.state) && !(row.state === 'received' && !row.waiting.length && !row.owed && !row.idle.length),
    invoice: row.waiting.length > 0, owed: row.owed > 0, idle: row.idle.length > 0, all: true,
}[show] ?? row.state === show)
