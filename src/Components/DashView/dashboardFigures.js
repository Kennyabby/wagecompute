import { localDate } from '../../Resources/businessDay'

// The dashboard's sums and sentences, apart from the page so they can be
// tested. Dates are YYYY-MM-DD on the viewer's own clock: toISOString gives
// the UTC day, which in Lagos turned the first of a month into the last day
// of the month before.

const dayOf = (year, month, day) => localDate(new Date(year, month, day).getTime())
const read = (iso) => { const [y, m, d] = String(iso).split('-').map(Number); return new Date(y, m - 1, d) }

export const money = (value) => {
    const amount = Number(value || 0)
    return `${amount < 0 ? '-' : ''}₦${Math.abs(amount).toLocaleString('en-NG', { maximumFractionDigits: 2 })}`
}
export const count = (value) => Number(value || 0).toLocaleString('en-NG', { maximumFractionDigits: 2 })
/** For chart axes, where a full figure would not fit. */
export const shortMoney = (value) => `₦${Number(value || 0).toLocaleString('en', { notation: 'compact', maximumFractionDigits: 1 })}`

export const QUARTERS = [['Q1', 'Q1 (Jan to Mar)'], ['Q2', 'Q2 (Apr to Jun)'], ['Q3', 'Q3 (Jul to Sep)'], ['Q4', 'Q4 (Oct to Dec)']]

export const PERIODS = [
    ['today', 'Today'], ['yesterday', 'Yesterday'], ['week', 'Last 7 days'], ['month', 'This month'],
    ['lastMonth', 'Last month'], ['quarter', 'This quarter'], ['year', 'This year'],
]

export const periodDates = (key, now = new Date()) => {
    const [y, m, d] = [now.getFullYear(), now.getMonth(), now.getDate()]
    const today = dayOf(y, m, d)
    switch (key) {
        case 'today': return { from: today, to: today }
        case 'yesterday': return { from: dayOf(y, m, d - 1), to: dayOf(y, m, d - 1) }
        case 'week': return { from: dayOf(y, m, d - 6), to: today }
        case 'lastMonth': return { from: dayOf(y, m - 1, 1), to: dayOf(y, m, 0) }
        case 'quarter': return { from: dayOf(y, Math.floor(m / 3) * 3, 1), to: today }
        case 'year': return { from: dayOf(y, 0, 1), to: today }
        case 'Q1': case 'Q2': case 'Q3': case 'Q4': {
            const first = (Number(key[1]) - 1) * 3
            return { from: dayOf(y, first, 1), to: dayOf(y, first + 3, 0) }
        }
        default: return { from: dayOf(y, m, 1), to: today }
    }
}

const backMonths = (iso, months) => {
    const date = read(iso)
    const [y, m, d] = [date.getFullYear(), date.getMonth(), date.getDate()]
    const ownLast = new Date(y, m + 1, 0).getDate()
    const last = new Date(y, m - months + 1, 0).getDate()
    return dayOf(y, m - months, d === ownLast ? last : Math.min(d, last))
}

/** What a period is compared with: the same days of the month, quarter or year
 *  before when it starts one, otherwise the same number of days before it. */
export const previousPeriod = (from, to) => {
    const [a, b] = [read(from), read(to)]
    if (a.getDate() === 1 && from !== to && a.getFullYear() === b.getFullYear()) {
        const [first, last] = [a.getMonth(), b.getMonth()]
        const months = first === last ? 1 : first % 3 === 0 && last < first + 3 ? 3 : first === 0 ? 12 : 0
        if (months) return { from: backMonths(from, months), to: backMonths(to, months) }
    }
    const days = Math.round((b - a) / 86400000) + 1
    return {
        from: dayOf(a.getFullYear(), a.getMonth(), a.getDate() - days),
        to: dayOf(a.getFullYear(), a.getMonth(), a.getDate() - 1),
    }
}

export const dayText = (iso, options = { day: 'numeric', month: 'short', year: 'numeric' }) => {
    const date = read(iso)
    return Number.isNaN(date.getTime()) ? String(iso) : date.toLocaleDateString('en-GB', options)
}
export const rangeText = (from, to) => {
    if (from === to) return dayText(from)
    const sameYear = String(from).slice(0, 4) === String(to).slice(0, 4)
    return `${dayText(from, sameYear ? { day: 'numeric', month: 'short' } : undefined)} to ${dayText(to)}`
}

/** Percentage change, or null when there was nothing to compare with. */
export const changeOf = (now, before) => {
    const [a, b] = [Number(now || 0), Number(before || 0)]
    return b === 0 ? null : Math.round(((a - b) / Math.abs(b)) * 1000) / 10
}

export const revenueOf = (kpis = {}) => Number(kpis.salesAmount || 0) + Number(kpis.accommodationsAmount || 0) + Number(kpis.rentalsAmount || 0) + Number(kpis.otherRevenueAmount || 0)
/** What the revenue is made of, in words. Only a workspace with an industry is sent the last part. */
export const revenueParts = (kpis = {}) => {
    if (kpis.otherRevenueAmount === undefined) return 'sales, accommodation and rentals'
    const parts = [['salesAmount', 'sales'], ['accommodationsAmount', 'accommodation'], ['rentalsAmount', 'rentals']].filter(([key]) => Number(kpis[key] || 0)).map(([, word]) => word)
    return [...parts, 'invoices and accounts'].join(', ')
}

/** Products priced below what they cost, biggest gap first. */
export const pricedBelowCost = (catalog = [], products = []) => {
    const rows = catalog.length
        ? catalog.map((p) => ({ id: p.value, name: p.label, cost: Number(p.costPrice || 0), price: Number(p.salesPrice || 0) }))
        : (products || []).map((p) => ({ id: p.i_d || p.productId, name: p.name || p.productName || 'Unnamed product', cost: Number(p.costPrice || 0), price: Number(p.salesPrice || 0) }))
    return rows.filter((p) => p.cost > 0 && p.price > 0 && p.cost > p.price).sort((a, b) => (b.cost - b.price) - (a.cost - a.price))
}

/** Approvals this person can act on, by module: the same test the menu uses. */
export const approvalsWaiting = (approvals = [], record = {}) => {
    const held = record?.permissions || []
    const everything = record?.access === 'admin' || held.includes('all')
    const counts = {}
    ;(approvals || []).forEach((item) => {
        if (item.approved || item.message) return
        const needed = item.module === 'inventory' && item.section === 'posttransfer' ? 'approve_posttransfer' : `approve_post${item.module}`
        if (everything || held.includes(needed)) counts[item.module] = (counts[item.module] || 0) + 1
    })
    return counts
}

const withRevenue = (row) => {
    const [sales, accommodations, rentals] = [Number(row.sales || 0), Number(row.accommodations || 0), Number(row.rentals || 0)]
    const other = Number(row.other || 0)
    return { date: row.date, sales, accommodations, rentals, ...(row.other === undefined ? {} : { other }), expenses: Number(row.expenses || 0), revenue: sales + accommodations + rentals + other }
}
const longDay = (iso) => dayText(iso, { weekday: 'long', day: 'numeric', month: 'short', year: 'numeric' })
const isWeekend = (iso) => [0, 6].includes(read(iso).getDay())
const listed = (names) => (names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`)

const pointsText = (points) => `${Math.abs(points).toFixed(1)} points`
const percentOf = (part, whole) => (whole > 0 ? Math.round((part / whole) * 1000) / 10 : null)

/**
 * The server counts stock adjustments (counts, write-offs and production
 * variances) inside cost of goods sold, as the profit and loss report does.
 * Here the two stand apart: what sales cost, and what stock counts changed.
 */
export const soldCost = (cost, adjustments) => Math.round((Number(cost || 0) - Number(adjustments || 0)) * 100) / 100

/**
 * Splits the cost (soldCost above) and adds revenue, net and margin to days or months, and how far the margin moved
 * from the last row that had one, in percentage points.
 *
 * Net is revenue less cost of goods sold, stock adjustments and expenses, the
 * same sum as the headline net profit. Purchases stay out of it: stock bought is an asset until
 * it is sold, and is then counted as cost of goods sold. net is null while the
 * server has not worked out the row's cost of goods sold, because without it
 * every row would look like a profit.
 */
export const withNet = (rows = []) => {
    let last = null
    return rows.map((row) => {
        const revenue = Number(row.sales || 0) + Number(row.accommodations || 0) + Number(row.rentals || 0) + Number(row.other || 0)
        const known = row.cogs !== undefined && row.cogs !== null
        const net = known ? Math.round((revenue - Number(row.cogs) - Number(row.expenses || 0)) * 100) / 100 : null
        const margin = known ? percentOf(net, revenue) : null
        const moved = margin === null || last === null ? null : Math.round((margin - last) * 10) / 10
        if (margin !== null) last = margin
        return { ...row, cogs: known ? soldCost(row.cogs, row.adjustments) : null, revenue, net, margin, moved }
    })
}
/** One row for the whole table. Its net waits until every row has one. */
export const totalOf = (rows = [], keys = []) => {
    const sum = (key) => rows.reduce((total, row) => total + Number(row[key] || 0), 0)
    const known = rows.every((row) => row.net !== null)
    const revenue = sum('revenue')
    return {
        ...Object.fromEntries(keys.map((key) => [key, sum(key)])),
        ...(known ? {} : { cogs: null }),
        ...(rows.some((row) => row.adjustments !== undefined) ? {} : { adjustments: undefined }),
        revenue, net: known ? sum('net') : null, margin: known ? percentOf(sum('net'), revenue) : null, moved: null,
    }
}
/**
 * The months up to the end of the chosen dates. The server works nothing out
 * past them, so later months would read as empty or unknown.
 */
export const monthsThrough = (rows, fromDate, toDate) => (toDate.slice(0, 4) === fromDate.slice(0, 4) ? rows.slice(0, Number(toDate.slice(5, 7))) : rows)
export const outcome = (net) => (net === null ? 'Not known yet' : net > 0 ? 'Profit' : net < 0 ? 'Loss' : 'Even')
export const marginText = (margin) => (margin === null ? '-' : `${margin.toFixed(1)}%`)
export const movedText = (moved) => (moved === null ? '-' : moved === 0 ? 'No change' : `${moved > 0 ? 'Up' : 'Down'} ${pointsText(moved)}`)

/** What the figures say, as sentences: [{ tone, text }]. tone is '', good or warn. */
export const insightsFor = ({ kpis = {}, series = [], monthlySeries = [], productSales = [], topLocations = [], topEmployeesSales = [], topEmployeesServices = [], employeeName = (id) => id, staffDebt = true }) => {
    const out = []
    const say = (text, tone = '') => out.push({ text, tone })
    const revenue = revenueOf(kpis)
    // A workspace with an industry also earns through invoices, so its days and
    // months are judged on all of its revenue, and nothing is said about stays
    // or rentals it does not sell. One without reads as it always has.
    const whole = kpis.otherRevenueAmount !== undefined
    const taken = (row) => (whole ? withRevenue(row).revenue : row.sales)
    const noun = whole ? 'revenue' : 'sales'
    const sells = (key) => !whole || Number(kpis[key] || 0) !== 0
    const days = series.filter((row) => row.date && !Number.isNaN(read(row.date).getTime())).map(withRevenue)

    say(`Revenue from ${revenueParts(kpis)} is ${money(revenue)}. Cost of goods sold is ${money(soldCost(kpis.cogs, kpis.stockAdjustments))}${Number(kpis.stockAdjustments || 0) ? ` and stock adjustments come to ${money(kpis.stockAdjustments)}` : ''}, which leaves a gross profit of ${money(kpis.grossProfit)}. After expenses of ${money(kpis.expensesAmount)}, net profit is ${money(kpis.netProfit)}.`)
    if (revenue > 0) say(`Gross margin is ${((Number(kpis.grossProfit || 0) / revenue) * 100).toFixed(1)}% and net margin is ${((Number(kpis.netProfit || 0) / revenue) * 100).toFixed(1)}%.`)
    if (productSales[0]?.totalAmount > 0) say(`Top product by sales amount: ${productSales[0].name} (${money(productSales[0].totalAmount)}).`)

    if (days.length) {
        const byRevenue = [...days].sort((a, b) => b.revenue - a.revenue)
        const bySales = [...days].sort((a, b) => b.sales - a.sales)
        const [best, worst] = [byRevenue[0], byRevenue[byRevenue.length - 1]]
        const part = (row) => (isWeekend(row.date) ? 'a weekend' : 'a weekday')
        if (best.revenue > 0) {
            const notes = [part(best)]
            if (best.accommodations / best.revenue > 0.5) notes.push('mostly accommodation')
            if (best.rentals / best.revenue > 0.3) notes.push('high rentals')
            if (best.expenses > best.revenue * 0.5) notes.push('expenses above half of revenue')
            say(`Best day: ${longDay(best.date)} (${money(best.revenue)}), ${notes.join(', ')}.`, 'good')
        }
        if (days.length > 1 && worst.revenue > 0) {
            const notes = [part(worst)]
            if (worst.accommodations === 0 && sells('accommodationsAmount')) notes.push('no accommodation sales')
            if (worst.rentals === 0 && sells('rentalsAmount')) notes.push('no rentals')
            if (worst.expenses === 0) notes.push('no expenses recorded')
            say(`Lowest day: ${longDay(worst.date)} (${money(worst.revenue)}), ${notes.join(', ')}.`)
        }
        if (bySales[0].sales > 0) say(`Highest sales day: ${longDay(bySales[0].date)} (${money(bySales[0].sales)} in sales).`)
        const none = whole ? worst : bySales[bySales.length - 1]
        if (taken(none) === 0) say(`No ${noun} recorded on ${longDay(none.date)}.`, 'warn')
        if (days.length > 2) {
            const [last, before] = [days[days.length - 1], days[days.length - 2]]
            if (last.sales > before.sales * 2) say(`Sales on ${dayText(last.date)} were more than double those of ${dayText(before.date)}. Check for a promotion or a wrong entry.`, 'warn')
            if (before.sales > last.sales * 2) say(`Sales on ${dayText(last.date)} were less than half of those of ${dayText(before.date)}. Check for stock that ran out or short staffing.`, 'warn')
        }
    }

    const losses = withNet(days.map((row) => ({ ...row, cogs: series.find((day) => day.date === row.date)?.cogs }))).filter((row) => row.net < 0)
    if (losses.length) {
        const worst = losses.reduce((a, b) => (b.net < a.net ? b : a))
        say(losses.length === 1 ? `${longDay(worst.date)} closed at a loss of ${money(-worst.net)}.` : `${losses.length} of ${days.length} days closed at a loss. The largest was ${longDay(worst.date)} (${money(-worst.net)}).`, 'warn')
    }

    if (topLocations[0]) say(`Best location: ${topLocations[0].location} (${money(topLocations[0].amount)}).`)
    else if (!whole) say('No sales by location in this period.')
    if (topEmployeesSales[0]) say(`Top sales employee: ${employeeName(topEmployeesSales[0].employeeId)} (${money(topEmployeesSales[0].amount)}).`)
    else if (!whole) say('No sales by employee in this period.')
    if (topEmployeesSales[1]) say(`Second top sales employee: ${employeeName(topEmployeesSales[1].employeeId)} (${money(topEmployeesSales[1].amount)}).`)
    if (topEmployeesServices[0]) say(`Top employee for accommodation and rentals: ${employeeName(topEmployeesServices[0].employeeId)} (${money(topEmployeesServices[0].amount)}).`)

    const owed = Number(kpis.debtTotal || 0) - Number(kpis.debtRecovered || 0)
    if (staffDebt && Number(kpis.debtTotal || 0) > 0) say(owed > 0 ? `Debts still to be recovered: ${money(owed)}.` : 'Every debt in this period has been recovered.', owed > 0 ? 'warn' : 'good')
    if (Number(kpis.netProfit || 0) < 0) say('This period made a loss. Review expenses, prices against cost, and stock that is not selling.', 'warn')
    else if (revenue > 0) say(whole && !productSales[0] ? 'This period made a profit.' : 'This period made a profit. Keep at least 14 days of stock of the best sellers.', 'good')

    const moves = withNet(monthlySeries)
    const latest = moves[moves.length - 1]
    if (latest?.moved) {
        const prior = moves.slice(0, -1).reverse().find((row) => row.margin !== null)
        say(`Net margin in ${latest.month} is ${marginText(latest.margin)}, ${latest.moved > 0 ? 'up' : 'down'} ${pointsText(latest.moved)} from ${prior.month}.`, latest.moved > 0 ? 'good' : 'warn')
    }
    // Enough to change what the month seems to say about trading.
    const swung = moves.filter((row) => row.revenue > 0 && Math.abs(Number(row.adjustments || 0)) > row.revenue * 0.1)
    swung.slice(-2).forEach((row) => say(`Stock adjustments in ${row.month} ${row.adjustments < 0 ? 'added' : 'took'} ${money(Math.abs(row.adjustments))} ${row.adjustments < 0 ? 'to' : 'off'} that month's net total. Without them it would be ${money(row.net + row.adjustments)}.`, 'warn'))
    const costly = monthlySeries.filter((m) => m.expenses > taken(m)).map((m) => m.month)
    if (costly.length) say(`Expenses were higher than ${noun} in ${listed(costly)}.`, 'warn')
    const quiet = monthlySeries.filter((m) => taken(m) === 0 && (m.purchases > 0 || m.expenses > 0)).map((m) => m.month)
    if (quiet.length) say(`Money was spent but no ${noun} ${whole ? 'was' : 'were'} recorded in ${listed(quiet)}.`, 'warn')
    return out
}
