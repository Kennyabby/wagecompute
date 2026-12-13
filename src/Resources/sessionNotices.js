import { isUnfinishedOrder } from './openSessionSales'

// The messages shown when a session cannot be opened or closed, each with
// what is needed to put it right: which orders, whose sessions, which device.
// People used to be told only that something was wrong and had to look for it
// in View Reports. Shown by Components/Shared/SessionNotice.

const naira = (value) => `₦${Number(value || 0).toLocaleString(undefined, { maximumFractionDigits: 2 })}`
export const whenText = (value) => {
    const date = new Date(Number(value) || value)
    return !value || Number.isNaN(date.getTime()) ? '' : date.toLocaleString(undefined, { weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })
}
const count = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`

/**
 * Looks people up in the employee list: nameOf(id) is their name with the ID
 * in brackets, nameOf.person(id) the two apart.
 */
export const namesFrom = (employees) => {
    const person = (id) => {
        if (id === undefined || id === null || id === '') return { name: '', id: '' }
        const found = (employees || []).find((employee) => String(employee.i_d).toLowerCase() === String(id).toLowerCase())
        return { name: found ? `${found.firstName || ''} ${found.lastName || ''}`.trim() : '', id: String(id) }
    }
    const nameOf = (id) => {
        const { name, id: known } = person(id)
        if (!known) return 'someone'
        return name ? `${name} (${known})` : known
    }
    nameOf.person = person
    return nameOf
}

// What a line says, as label and value. Empty ones are left out; a list
// takes the full width of the card.
const fieldsOf = (pairs) => pairs
    .filter(([, value]) => (Array.isArray(value) ? value.length : value !== undefined && value !== null && value !== ''))
    .map(([label, value]) => ({ label, value }))

const staffFields = (id, nameOf, label = 'Staff') => {
    const { name, id: known } = nameOf.person(id)
    return known ? [[`${label} name`, name || 'Not in the employee list'], [`${label} ID`, known]] : []
}

const tableText = (order) => {
    if (!order.tableName) return order.tableId ? `Table ${order.tableId}` : ''
    return order.tableId && !/\d/.test(order.tableName) ? `${order.tableName} (number ${order.tableId})` : order.tableName
}

const itemsOf = (order, onlyLeft) => (order.items || [])
    .map((item) => ({ name: item.name || item.i_d, quantity: Number(item.quantity || 0) - (onlyLeft ? Number(item.deliveredQuantity || 0) : 0), done: onlyLeft && item.delivery === 'completed' }))
    .filter((item) => !item.done && item.quantity > 0)
    .map((item) => `${item.quantity} x ${item.name}`)

export const orderNeed = (order) => {
    if (order.status !== 'pending') return 'Paid, waiting to be delivered'
    return order.delivery === 'completed' ? 'Delivered, not paid' : 'Not paid and not delivered'
}

/** One line per order: where it is, what it is worth, what it needs. */
export const orderLines = (orders, nameOf) => [...(orders || [])]
    .sort((a, b) => Number(a.createdAt || 0) - Number(b.createdAt || 0))
    .map((order) => {
        const needsDelivery = order.delivery !== 'completed'
        return {
            key: order.orderNumber || order._id,
            main: tableText(order) || 'No table',
            sub: `Order ${order.orderNumber || 'without a number'}`,
            amount: naira(order.totalSales),
            need: orderNeed(order),
            fields: fieldsOf([
                ['Location', order.wrh],
                ['Placed', whenText(order.createdAt)],
                ...staffFields(order.handlerId, nameOf),
                [needsDelivery ? 'Still to deliver' : 'Items', itemsOf(order, needsDelivery)],
            ]),
        }
    })

export const sessionLines = (sessions, nameOf, orders = []) => [...(sessions || [])]
    .sort((a, b) => Number(a.start || 0) - Number(b.start || 0))
    .map((session) => {
        const left = orders.filter((order) => (order.sessionId === session.i_d || order.sessionId === session.start) && order.handlerId === session.employee_id && isUnfinishedOrder(order))
        return {
            key: `${session.employee_id}-${session.start}`,
            main: nameOf.person(session.employee_id).name || String(session.employee_id ?? ''),
            need: session.type === 'delivery' ? 'Delivery session, still open' : 'Sales session, still open',
            fields: fieldsOf([
                ['Staff ID', session.employee_id],
                ['Location', session.wrh],
                ['Started', whenText(session.start)],
                ['Unfinished orders', left.map((order) => `Order ${order.orderNumber} (${[tableText(order), naira(order.totalSales)].filter(Boolean).join(', ')})`)],
            ]),
        }
    })

/** Orders that hold a session open: neither paid nor delivered, or paid and not delivered. */
export const unfinishedOrdersNotice = (orders, who, nameOf) => {
    const unattended = orders.filter((order) => order.status === 'pending' && order.delivery !== 'completed')
    const undelivered = orders.filter((order) => order.status !== 'pending' && order.status !== 'cancelled' && order.delivery === 'pending')
    if (!unattended.length && !undelivered.length) return null
    const lists = []
    if (unattended.length) lists.push({ title: `${count(unattended.length, 'order')} not paid and not delivered`, next: 'Take the payment and deliver the items, or cancel the order.', lines: orderLines(unattended, nameOf) })
    if (undelivered.length) lists.push({ title: `${count(undelivered.length, 'paid order')} waiting to be delivered`, next: 'Deliver the remaining items. If they will not be served, ask for the order to be edited or cancelled.', lines: orderLines(undelivered, nameOf) })
    return {
        title: `${who}'s session cannot be ended yet`,
        message: `${count(unattended.length + undelivered.length, 'order')} must be finished first.`,
        lists,
        next: 'Open each order from POS Tables, finish it, then press End Session again.',
    }
}

const ENTITY = { order: 'Order', inventory: 'Stock for order', session: 'Session', sessionManagers: 'Session Manager', table: 'Table' }

/** Why closing waits for a device to sync. check is checkReadyToClose's answer. */
export const notSyncedNotice = (check, what, nameOf) => {
    if (check.offline) return {
        title: `The ${what} was not ended`,
        message: check.message || 'The server could not be reached to check that every sale has arrived.',
        next: 'Check the internet connection on this device and try again.',
    }
    const lists = []
    const local = new Map()
    ;(check.localLeft || []).forEach((change) => {
        const key = change.payload?.orderNumber || change.snapshot?.orderNumber || change.payload?.transactions?.[0]?.orderNumber || change.clientId || change.id
        const row = local.get(key) || { key: String(key), main: `${ENTITY[change.entityType] || 'Change'} ${key}`, need: 'Not sent yet' }
        if (change.lastError) row.fields = fieldsOf([['Last try', change.lastError]])
        local.set(key, row)
    })
    if (local.size) lists.push({ title: 'Still on this device', next: 'Stay connected and press Sync on the POS Tables page.', lines: [...local.values()] })
    ;(check.tills || []).forEach((till) => {
        const device = [till.device?.kind, till.device?.browser || till.device?.app, till.device?.os].filter(Boolean).join(', ')
        const lines = (till.orders || []).map((order) => ({
            key: order.orderNumber,
            main: `Order ${order.orderNumber}`,
            need: Object.keys(order.changes || {}).join(', ') || 'Changes waiting',
            fields: fieldsOf([['Waiting since', order.oldestAt ? whenText(order.oldestAt) : ''], ['On the server', order.onServer ? 'Yes, an older copy' : 'Not yet']]),
        }))
        Object.entries(till.other || {}).forEach(([label, n]) => lines.push({ key: label, main: `${n} x ${label}`, need: 'Not sent yet' }))
        if (!lines.length) lines.push({ key: till.terminalId, main: count(till.count || 0, 'change'), need: 'Not sent yet' })
        lists.push({
            title: `Still on device ${till.terminalId}`,
            fields: fieldsOf([...staffFields(till.user, nameOf), ['Device', device], ['Last online', till.lastSeenAt ? whenText(till.lastSeenAt) : '']]),
            next: `Open the POS on that device while it is online and wait for it to sync.`,
            lines,
        })
    })
    if (check.stuck?.length) lists.push({
        title: 'Changes the server has not accepted',
        next: 'An admin can see these on the All Sessions page, under devices with changes to sync.',
        lines: check.stuck.slice(0, 20).map((row) => ({
            key: row.opId,
            main: `${ENTITY[row.entityType] || 'Change'} ${row.key || ''}`.trim(),
            need: row.status === 'rejected' ? 'Refused' : 'Waiting',
            fields: fieldsOf([['Reason', row.message], ...staffFields(row.user, nameOf), ['Device', row.terminalId]]),
        })),
    })
    return {
        title: `The ${what} was not ended`,
        message: 'Some sales have not reached the server, so its totals would be short.',
        lists,
        next: 'Once everything has synced, try again. An admin can end it without waiting if a device is lost.',
    }
}

/** Messages the server wrote, with people named and times as this device shows them. */
export const humanise = (message, nameOf) => String(message || '')
    .replace(/(\d{4}-\d{2}-\d{2}) (\d{2}:\d{2}) UTC/g, (_, day, time) => whenText(`${day}T${time}:00Z`))
    .replace(/^(\S+) already has/, (_, id) => `${nameOf(id)} already has`)
    .replace(/[\w.+-]+@[\w-]+(\.[\w-]+)+/g, (email) => nameOf(email))
