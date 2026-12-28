const two = { minimumFractionDigits: 2, maximumFractionDigits: 2 }
const upToTwo = { minimumFractionDigits: 0, maximumFractionDigits: 2 }

export const formatValue = (value, format) => {
    if (value === null || value === undefined || value === '') return ''
    if (format === 'money') return Number(value).toLocaleString(undefined, two)
    if (format === 'qty' || format === 'number') return Number(value).toLocaleString(undefined, upToTwo)
    if (format === 'percent') return `${Number(value).toLocaleString(undefined, upToTwo)}%`
    return String(value)
}

// Axis ticks and stat tiles: 1,284 / 12.9K / 4.2M.
export const formatCompact = (value) => {
    const number = Number(value) || 0
    const abs = Math.abs(number)
    if (abs >= 1e9) return `${(number / 1e9).toFixed(1).replace(/\.0$/, '')}B`
    if (abs >= 1e6) return `${(number / 1e6).toFixed(1).replace(/\.0$/, '')}M`
    if (abs >= 1e4) return `${(number / 1e3).toFixed(1).replace(/\.0$/, '')}K`
    return number.toLocaleString(undefined, upToTwo)
}

// Stat tiles are for reading at a glance, so large amounts drop their decimals
// and very large ones are shortened. The exact figure stays in the tile's
// tooltip and in the report table.
export const formatKpi = (value, format) => {
    if (format === 'percent') return formatValue(value, 'percent')
    const number = Number(value) || 0
    const abs = Math.abs(number)
    if (abs >= 1e7) return formatCompact(number)
    if (abs >= 1000) return Math.round(number).toLocaleString()
    return formatValue(number, format === 'money' ? 'money' : 'number')
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

// '2026-09-05' -> '5 Sep', '2026-09' -> 'Sep 2026'. Anything else is a
// category label and is returned untouched.
export const formatPeriod = (value) => {
    const text = String(value ?? '')
    const day = text.match(/^(\d{4})-(\d{2})-(\d{2})$/)
    if (day) return `${Number(day[3])} ${MONTHS[Number(day[2]) - 1]}`
    const month = text.match(/^(\d{4})-(\d{2})$/)
    if (month) return `${MONTHS[Number(month[2]) - 1]} ${month[1]}`
    return text
}

export const formatDateTime = (timestamp) => {
    if (!timestamp) return 'Never'
    return new Date(timestamp).toLocaleString(undefined, { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' })
}

export const formatAgo = (timestamp) => {
    if (!timestamp) return 'Never'
    const minutes = Math.round((Date.now() - timestamp) / 60000)
    if (minutes < 1) return 'Just now'
    if (minutes < 60) return `${minutes} min ago`
    const hours = Math.round(minutes / 60)
    if (hours < 24) return `${hours} hr ago`
    const days = Math.round(hours / 24)
    return `${days} day${days === 1 ? '' : 's'} ago`
}

export const formatDuration = (ms) => {
    if (!ms || ms < 0) return ''
    const seconds = Math.round(ms / 1000)
    if (seconds < 60) return `${seconds}s`
    const minutes = Math.floor(seconds / 60)
    return minutes < 60 ? `${minutes}m ${seconds % 60}s` : `${Math.floor(minutes / 60)}h ${minutes % 60}m`
}

export const todayString = () => {
    const now = new Date()
    return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`
}

const toDateString = (date) => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`

// The server prepares the dashboard for each of these periods, and for each
// earlier year in yearPresets, ahead of time (wageserver bcPrepare.js
// presets), so they open at once. Keep the two lists in step.
// Weeks start on Monday. The four quarters are those of the current year;
// Previous quarter is the one before the quarter today is in.
const mondayOf = (date) => new Date(date.getFullYear(), date.getMonth(), date.getDate() - ((date.getDay() + 6) % 7))
const quarterOf = (number) => () => { const year = new Date().getFullYear(); return [new Date(year, (number - 1) * 3, 1), new Date(year, number * 3, 0)] }
export const DATE_PRESETS = [
    { key: 'today', label: 'Today', range: () => { const now = new Date(); return [now, now] } },
    { key: 'yesterday', label: 'Yesterday', range: () => { const now = new Date(); const day = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1); return [day, day] } },
    { key: 'thisWeek', label: 'This week', range: () => { const now = new Date(); return [mondayOf(now), now] } },
    { key: 'lastWeek', label: 'Last week', range: () => { const monday = mondayOf(new Date()); return [new Date(monday.getFullYear(), monday.getMonth(), monday.getDate() - 7), new Date(monday.getFullYear(), monday.getMonth(), monday.getDate() - 1)] } },
    { key: 'last7', label: 'Last 7 days', range: () => { const now = new Date(); return [new Date(now.getFullYear(), now.getMonth(), now.getDate() - 6), now] } },
    { key: 'thisMonth', label: 'This month', range: () => { const now = new Date(); return [new Date(now.getFullYear(), now.getMonth(), 1), now] } },
    { key: 'lastMonth', label: 'Last month', range: () => { const now = new Date(); return [new Date(now.getFullYear(), now.getMonth() - 1, 1), new Date(now.getFullYear(), now.getMonth(), 0)] } },
    { key: 'last30', label: 'Last 30 days', range: () => { const now = new Date(); return [new Date(now.getFullYear(), now.getMonth(), now.getDate() - 29), now] } },
    { key: 'thisQuarter', label: 'This quarter', range: () => { const now = new Date(); return [new Date(now.getFullYear(), Math.floor(now.getMonth() / 3) * 3, 1), now] } },
    { key: 'previousQuarter', label: 'Previous quarter', range: () => { const now = new Date(); const first = Math.floor(now.getMonth() / 3) * 3; return [new Date(now.getFullYear(), first - 3, 1), new Date(now.getFullYear(), first, 0)] } },
    { key: 'q1', label: 'First quarter (Jan to Mar)', range: quarterOf(1) },
    { key: 'q2', label: 'Second quarter (Apr to Jun)', range: quarterOf(2) },
    { key: 'q3', label: 'Third quarter (Jul to Sep)', range: quarterOf(3) },
    { key: 'q4', label: 'Last quarter (Oct to Dec)', range: quarterOf(4) },
    { key: 'thisYear', label: 'Year to date', range: () => { const now = new Date(); return [new Date(now.getFullYear(), 0, 1), now] } },
    { key: 'lastYear', label: 'Last year', range: () => { const year = new Date().getFullYear() - 1; return [new Date(year, 0, 1), new Date(year, 11, 31)] } },
].map((preset) => ({ ...preset, resolve: () => { const [from, to] = preset.range(); return { from: toDateString(from), to: toDateString(to) } } }))

// Pages open on this month.
export const defaultRange = () => DATE_PRESETS.find((preset) => preset.key === 'thisMonth').resolve()

// Each year before last that has data, as a whole year. `years` is the
// dashboard's list, newest first, as text.
export const yearPresets = (years) => {
    const before = new Date().getFullYear() - 1
    return (Array.isArray(years) ? years : [])
        .filter((year) => /^\d{4}$/.test(String(year)) && Number(year) < before)
        .map((year) => ({ key: `year:${year}`, label: `Year ${year}`, resolve: () => ({ from: `${year}-01-01`, to: `${year}-12-31` }) }))
}

// What a company is called on screen: BC's Display Name when it has one,
// which can be changed in BC without renaming the company, otherwise its
// Name. A connection's own label is used when someone gave it one.
export const companyLabel = (entry) => entry?.companyDisplayName || entry?.company || ''
export const connectionLabel = (entry) => (entry?.name && entry.name !== entry.company ? entry.name : companyLabel(entry) || entry?.name || '')
