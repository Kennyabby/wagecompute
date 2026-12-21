import { money, count, pricedBelowCost } from '../DashView/dashboardFigures'

// What is worth telling someone about, worked out from what the app already
// holds. Nothing here is stored: an entry is there while the thing it is
// about is true, and goes by itself once it has been dealt with. Only which
// entries were read is kept (useNotifications.js).
//
// Each entry: { id, value, group, tone, title, detail, at, to, state, action }.
// value is how much of it there is. One already read counts as new again
// when its value rises, so a sixth low item is not hidden by the first five.

export const GROUPS = [
    ['approvals', 'Approvals'], ['stock', 'Stock'], ['sales', 'Sales and POS'],
    ['stays', 'Accommodation'], ['partners', 'Customers and vendors'], ['system', 'Workspace'],
]

// The page each kind of approval is dealt with on, and what it is called.
export const APPROVAL_PAGES = { sales: 'sales', purchase: 'purchase', expense: 'expenses', accommodation: 'accommodations', attendance: 'attendance', inventory: 'inventory' }
const APPROVAL_WORDS = {
    postsales: 'Sales', addsalesproduct: 'Sales products', postrentals: 'Rental', postrecovery: 'Debt recovery', postpurchase: 'Purchase',
    postexpense: 'Expense', postaccommodation: 'Accommodation payment', postattendance: 'Attendance', posttransfer: 'Stock transfer',
}
const plural = (n, one, many = `${one}s`) => `${count(n)} ${n === 1 ? one : many}`
const same = (a, b) => !!a && String(a).trim().toLowerCase() === String(b || '').trim().toLowerCase()
const dayText = (value) => {
    const [y, m, d] = String(value || '').slice(0, 10).split('-').map(Number)
    return d ? new Date(y, m - 1, d).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : 'an unknown date'
}

// Only shapes whose total is certain. A wrong figure is worse than none.
const amountOf = ({ module, section, data }) => {
    if (module === 'expense') return Number(data?.expensesAmount || 0)
    if (module === 'purchase') return Number(data?.purchaseFields?.purchaseAmount || 0)
    if (module === 'accommodation') return Number(data?.paymentAmount || 0)
    if (String(section).toLowerCase() === 'postsales' && Array.isArray(data)) return data.reduce((sum, row) => sum + Number(row?.totalSales || 0), 0)
    return 0
}

/** Approvals this person has to decide on, and what became of their own. */
export const approvalEntries = ({ approvals = [], me, canDecide = () => false, waits = null, opens = () => false, nameOf = (id) => id }) => approvals.flatMap((item) => {
    const word = APPROVAL_WORDS[String(item.section || '').toLowerCase()] || item.module || 'Approval'
    const page = APPROVAL_PAGES[item.module]
    const mine = same(item.handlerId, me)
    const about = { group: 'approvals', value: 1, at: Number(item.createdAt) || 0, ...(page && opens(page) ? { to: `/${page}`, state: { openApproval: { module: item.module, section: item.section, createdAt: item.createdAt } } } : {}) }
    const id = `approval:${item.module}:${item.createdAt}`
    const amount = amountOf(item)
    const dated = `Dated ${dayText(item.postingDate)}${amount > 0 ? `, ${money(amount)}` : ''}`
    if (item.message && !item.approved) {
        return mine ? [{ ...about, id: `${id}:declined`, tone: 'bad', title: `${word} request declined`, detail: `${dated}. Reason given: ${item.message}` }] : []
    }
    if (item.approved) {
        return mine ? [{ ...about, id: `${id}:approved`, tone: 'good', title: `${word} request approved`, detail: `${dated}. It is ready for you to post.` }] : []
    }
    // Someone who has given their part of a ranked approval is waiting too.
    const decided = (item.approvers || []).some((id) => same(id, me))
    // waits (App.js approvalWaitsForMe) also checks rank order and the
    // requester's own requests; canDecide is the plainer test it replaced.
    if (waits ? !waits(item) : (decided || !canDecide(item.module, item.section))) return []
    return [{ ...about, id: `${id}:waiting`, tone: 'warn', title: `${word} waiting for your approval`, detail: `${dated}. Requested by ${nameOf(item.handlerId) || 'an unknown user'}.` }]
}).sort((a, b) => b.at - a.at)

/** One entry for each location, not one for each item. */
export const stockEntries = ({ lowStock = [], products = [], canSeePrices = false, openStock, openPrices }) => {
    const places = new Map()
    lowStock.forEach((row) => { const place = row.location || 'No location'; places.set(place, [...(places.get(place) || []), row]) })
    const out = [...places.entries()].sort((a, b) => b[1].length - a[1].length).map(([place, rows]) => {
        const gone = rows.filter((row) => Number(row.currentStock || 0) <= 0).length
        const names = rows.slice(0, 3).map((row) => row.productName).filter(Boolean).join(', ')
        return {
            id: `stock:${place}`, value: rows.length, group: 'stock', tone: gone ? 'bad' : 'warn',
            title: `${plural(rows.length, 'item')} low on stock at ${place}`,
            detail: `${gone ? `${count(gone)} out of stock. ` : ''}${names}${rows.length > 3 ? ` and ${count(rows.length - 3)} more` : ''}`,
            ...openStock(place),
        }
    })
    const losing = canSeePrices ? pricedBelowCost([], products) : []
    if (losing.length) out.push({ id: 'stock-prices', value: losing.length, group: 'stock', tone: 'warn', title: `${plural(losing.length, 'product')} priced below cost`, detail: `${losing[0].name} loses ${money(losing[0].cost - losing[0].price)} on each one sold.`, ...openPrices() })
    return out
}

/** Sessions left open, the Session Manager, and sales days not yet posted. */
export const salesEntries = ({ sessions = [], me, seesAll = false, endOf, now = Date.now(), managers = [], managerRequired = false, unposted = [], opens = () => false, nameOf = (id) => id }) => {
    const to = opens('pos') ? { to: '/pos' } : {}
    const out = sessions
        .filter((s) => s?.active && s.start && endOf(s.start) <= now && (seesAll || same(s.employee_id, me)))
        .map((s) => ({
            id: `session:${s.start}`, value: 1, group: 'sales', tone: 'warn', at: Number(endOf(s.start)), ...to,
            title: `${same(s.employee_id, me) ? 'Your' : `${nameOf(s.employee_id) || 'A'}${nameOf(s.employee_id) ? "'s" : ''}`} ${s.type === 'delivery' ? 'delivery' : 'POS'} session is still open`,
            detail: `${s.wrh || 'No location'}, started ${dayText(new Date(s.start).toISOString())}. It should have been closed by now.`,
        }))
    const last = [...managers].sort((a, b) => Number(b.start) - Number(a.start))[0]
    if (last && managerRequired) {
        if (last.reconciliation?.status === 'declined') out.unshift({ id: `manager:${last.start}:declined`, value: 1, group: 'sales', tone: 'bad', at: Number(last.reconciliation.at) || 0, title: 'The Session Manager reconciliation was declined', detail: `${last.reconciliation.note ? `${last.reconciliation.note}. ` : ''}No POS session can start until it is approved.`, ...to })
        else if (!last.end && endOf(last.start) <= now) out.push({ id: `manager:${last.start}:late`, value: 1, group: 'sales', tone: 'warn', at: Number(endOf(last.start)), title: 'The Session Manager is still running', detail: 'Its business day is over. Stop it so the day can be reconciled.', ...to })
    }
    if (unposted.length) out.push({ id: 'sales-unposted', value: unposted.length, group: 'sales', tone: 'warn', title: `${plural(unposted.length, 'day')} of POS sales not posted`, detail: `${unposted.slice(0, 4).map(dayText).join(', ')}${unposted.length > 4 ? ` and ${unposted.length - 4} more` : ''}`, ...(opens('sales') ? { to: '/sales' } : {}) })
    return out
}

/** Closed days that had POS sessions but have no posted sales record. */
export const unpostedDays = ({ sessions = [], posted = [], dateOf, today }) => {
    const done = new Set(posted.map((sale) => String(sale.postingDate || '').slice(0, 10)))
    const open = new Set(sessions.filter((s) => s.active).map((s) => dateOf(s.start)))
    return [...new Set(sessions.filter((s) => s.start).map((s) => dateOf(s.start)))].filter((day) => day < today && !done.has(day) && !open.has(day)).sort().reverse()
}

export const stayEntries = ({ stays = [], today, opens = () => false }) => {
    const to = opens('accommodations') ? { to: '/accommodations' } : {}
    const leaving = stays.filter((stay) => String(stay.departureDate || '').slice(0, 10) === today)
    // A limited booking comes without its payment status, so it is not counted as unpaid.
    const unpaid = stays.filter((stay) => !stay.limited && stay.departureDate && String(stay.departureDate).slice(0, 10) < today && stay.paymentStatus !== 'Fully Paid')
    const rooms = (rows) => `Room ${rows.slice(0, 5).map((row) => row.roomNo).filter(Boolean).join(', ')}${rows.length > 5 ? ` and ${count(rows.length - 5)} more` : ''}`
    return [
        ...(leaving.length ? [{ id: `stays-leaving:${today}`, value: leaving.length, group: 'stays', tone: 'info', title: `${plural(leaving.length, 'guest')} leaving today`, detail: rooms(leaving), ...to }] : []),
        ...(unpaid.length ? [{ id: 'stays-unpaid', value: unpaid.length, group: 'stays', tone: 'warn', title: `${plural(unpaid.length, 'stay')} ended without full payment`, detail: `${rooms(unpaid)}, in the last 90 days.`, ...to }] : []),
    ]
}

export const partnerEntries = ({ receivables = [], payables = [], opens = () => false }) => {
    const to = opens('business-partners') ? { to: '/business-partners' } : {}
    const entry = (rows, id, title) => {
        const late = rows.filter((row) => Number(row.daysPastDue || 0) > 0 && Number(row.balance || 0) > 0)
        if (!late.length) return []
        const oldest = [...late].sort((a, b) => b.daysPastDue - a.daysPastDue)[0]
        return [{ id, value: late.length, group: 'partners', tone: 'warn', title: title(late.length), detail: `${money(late.reduce((sum, row) => sum + Number(row.balance), 0))} in all. The oldest is ${oldest.partnerName}, ${plural(oldest.daysPastDue, 'day')} late.`, ...to }]
    }
    return [
        ...entry(receivables, 'partners-receivable', (n) => `${plural(n, 'customer invoice')} past due`),
        ...entry(payables, 'partners-payable', (n) => `${plural(n, 'vendor bill')} past due`),
    ]
}

/** Changes not sent, the plan, unfinished set-up and access about to end. */
export const systemEntries = ({ pending = [], subscription = null, isAdmin = false, isDesktop = false, setup = [], backlogEnds = 0, events = [], opens = () => false, now = Date.now() }) => {
    const out = events.map((event) => ({ ...event, group: event.group || 'system', value: 1 }))
    const refused = pending.filter((change) => change.lastStatus === 'rejected').length
    if (refused) out.push({ id: 'offline-refused', value: refused, group: 'system', tone: 'bad', title: `${plural(refused, 'change')} refused by the server`, detail: 'Made on this device and not saved. Open Offline Sync to see why.', action: 'offline' })
    else if (pending.length) out.push({ id: 'offline-waiting', value: pending.length, group: 'system', tone: 'info', title: `${plural(pending.length, 'change')} on this device not sent yet`, detail: 'They go by themselves once the connection is back.', action: 'offline' })
    if (subscription && isAdmin && !isDesktop) {
        const to = { to: '/settings?view=billing' }
        if (subscription.isSuspended) out.push({ id: 'plan-inactive', value: 1, group: 'system', tone: 'bad', title: 'The subscription is inactive', detail: 'Renew it to open every module again.', ...to })
        else if (subscription.trialActive && !subscription.hasConfiguredSubscription) { if (Number(subscription.trialDaysRemaining) <= 7) out.push({ id: 'plan-trial', value: 8 - Number(subscription.trialDaysRemaining || 0), group: 'system', tone: 'warn', title: `The free trial ends in ${plural(Number(subscription.trialDaysRemaining || 0), 'day')}`, detail: 'Choose a plan to carry on without a break.', ...to }) }
        else if (subscription.warningActive) out.push({ id: 'plan-ending', value: 8 - Number(subscription.daysToExpiry || 0), group: 'system', tone: 'warn', title: `The subscription ends in ${plural(Number(subscription.daysToExpiry || 0), 'day')}`, detail: 'Renew it to carry on without a break.', ...to })
    }
    if (setup.length && isAdmin) out.push({ id: 'setup', value: setup.length, group: 'system', tone: 'info', title: `${plural(setup.length, 'module')} waiting for set-up`, detail: setup.join(', '), ...(opens('settings') ? { to: '/settings?view=accounting' } : {}) })
    const left = Number(backlogEnds) - now
    if (backlogEnds && left > 0 && left < 3 * 86400000) out.push({ id: `backlog:${backlogEnds}`, value: 1, group: 'system', tone: 'info', title: 'Your access to earlier days is ending', detail: `It ends on ${new Date(Number(backlogEnds)).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' })}.` })
    return out
}

export const isUnread = (entry, read) => !(Number(read[entry.id] || 0) >= entry.value)

/**
 * The read marks to keep. One whose entry has gone is dropped, so the same
 * problem coming back is new again, and one whose count fell follows it
 * down. Only for groups already loaded: an empty list while loading would
 * wipe every mark.
 */
export const tidyRead = (read, entries, loaded) => {
    const now = new Map(entries.map((entry) => [entry.id, entry]))
    const groupOf = { approval: 'approvals', stock: 'stock', 'stock-prices': 'prices', session: 'sales', manager: 'sales', 'sales-unposted': 'unposted', 'stays-unpaid': 'stays', 'stays-leaving': 'stays', 'partners-receivable': 'partners', 'partners-payable': 'partners' }
    const next = {}
    Object.entries(read).forEach(([id, value]) => {
        const entry = now.get(id)
        if (entry) next[id] = Math.min(value, entry.value)
        else if (!loaded[groupOf[id.split(':')[0]] || 'system']) next[id] = value
    })
    return next
}
