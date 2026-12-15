import { openBook } from '../Shared/lists/listSheets'

// What the Attendance page knows about a clock's file and a posted month.
// Days and pay are worked out by the server (wageserver
// UserModule/Payroll/payrollMath.js).

export const MONTHS = ['JANUARY', 'FEBRUARY', 'MARCH', 'APRIL', 'MAY', 'JUNE', 'JULY', 'AUGUST', 'SEPTEMBER', 'OCTOBER', 'NOVEMBER', 'DECEMBER']
export const FORMATS = [
    ['times', 'From the check-in and check-out times'],
    ['fmt2', 'Hours, such as 8 or 8 Hour(s)'],
    ['fmt1', 'Hours and minutes, such as 08:30'],
    ['minutes', 'Minutes, such as 510'],
]
export const MAX_FILE_BYTES = 5 * 1024 * 1024

export const keyOf = (value) => String(value ?? '').trim().toLowerCase()
export const proper = (month) => { const text = String(month || ''); return text.charAt(0).toUpperCase() + text.slice(1).toLowerCase() }
export const monthText = ({ month, year } = {}) => `${proper(month)} ${year || ''}`.trim()
export const countOf = (number, one, many) => `${Number(number || 0).toLocaleString()} ${Number(number) === 1 ? one : many}`
export const peopleText = (number) => countOf(number, 'person', 'people')
export const figure = (number) => Number(number || 0).toLocaleString('en-NG', { maximumFractionDigits: 2 })
export const money = (value) => { const number = Number(value || 0); return `${number < 0 ? '-' : ''}₦${figure(Math.abs(number))}` }

// ---------- the list of months ----------

export const COLUMNS = [
    { key: 'id', label: 'ID' },
    { key: 'period', label: 'Month', date: true },
    { key: 'people', label: 'People', number: true },
    { key: 'days', label: 'Days worked', number: true },
    { key: 'hours', label: 'Hours', number: true },
    { key: 'pay', label: 'Pay', number: true, needsPay: true },
    { key: 'saved', label: 'Pay slips saved', number: true },
    { key: 'postedAt', label: 'Posted', date: true },
]
export const FIRST_SORT = { key: 'id', down: true }
export const NO_FILTERS = { year: '', by: '', look: '' }
export const LOOKS = {
    unlisted: ['With IDs not on the employee list', (post) => post.unlisted > 0],
    noPay: ['With pay missing', (post) => post.noPay > 0],
    unsaved: ['With pay slips not saved', (post) => post.saved < post.people],
    repeat: ['Months posted more than once', (post, twice) => twice.has(post.period)],
}

export const listPosts = (posts, { query = '', year = '', by = '', look = '', sort = FIRST_SORT }) => {
    const words = keyOf(query).split(/\s+/).filter(Boolean)
    const seen = new Set()
    const twice = new Set()
    posts.forEach((post) => { if (seen.has(post.period)) twice.add(post.period); seen.add(post.period) })
    const value = (post) => ({ id: Number(post.no) || 0, postedAt: new Date(post.postedAt || 0).getTime() || 0 }[sort.key] ?? post[sort.key] ?? 0)
    return posts
        .filter((post) => !year || post.year === year)
        .filter((post) => !by || keyOf(post.postedBy) === keyOf(by))
        .filter((post) => !look || LOOKS[look][1](post, twice))
        .filter((post) => { const text = keyOf(`${post.documentNo} ${post.no} ${post.month} ${post.year} ${post.postedBy} ${post.names}`); return words.every((word) => text.includes(word)) })
        .sort((a, b) => {
            const [one, two] = [value(a), value(b)]
            const order = typeof one === 'string' ? one.localeCompare(String(two)) : one - two
            return (sort.down ? -order : order) || Number(b.no) - Number(a.no)
        })
}

// ---------- a clock's file ----------

const plain = (text) => String(text ?? '').toLowerCase().replace(/[^a-z0-9]/g, '')
const stop = (message) => { throw new Error(message) }
const two = (number) => String(number).padStart(2, '0')

const LIKELY = {
    id: [/^(person|employee|emp|staff|user|worker|personnel)(id|no|number|code)$/, /^(acno|badgeno|badgenumber|enrollno|enrollnumber|enno|pin)$/, /^id(no|number)?$/],
    duration: [/^(work|worked|working|total|actual)?(hours|hrs|hour)(worked)?$/, /^(work|worked)(time|ed|ing|duration)?$/, /^(total|actual)?(duration|time|worktime|working)$/, /^(work|working|total)(minutes|mins)$/, /hours|duration/],
    in: [/^(check|clock|time|punch|sign)?in(time)?$/, /^(first|start|arrival)(in|time|punch)?$/],
    out: [/^(check|clock|time|punch|sign)?out(time)?$/, /^(last|end|leaving|departure)(out|time|punch)?$/],
    name: [/^(full|person|employee|emp|staff|user)?names?$/, /^names?/],
    date: [/^(work|attendance|punch)?date$/, /^day$/, /date/],
}

/** Which heading holds what: the ones used last time, then the labels chosen
 *  in Settings, then the names clocks usually give them. */
export const guessColumns = (headings, { labels = [], last = null } = {}) => Object.fromEntries(Object.entries(LIKELY).map(([key, shapes]) => {
    if (last?.[key] && headings.includes(last[key])) return [key, last[key]]
    const find = (shape) => headings.find((heading) => shape.test(plain(heading)))
    const chosen = headings.filter((heading) => labels.some((label) => plain(label) === plain(heading)))
    for (const shape of shapes) { const hit = chosen.find((heading) => shape.test(plain(heading))); if (hit) return [key, hit] }
    for (const shape of shapes) { const hit = find(shape); if (hit) return [key, hit] }
    return [key, '']
}))

/** How the hours are written, judged by the cells themselves. */
export const guessFormat = (values) => {
    const cells = values.map((value) => String(value ?? '').trim()).filter(Boolean)
    if (cells.some((cell) => /^\d{1,4}:\d{2}/.test(cell))) return 'fmt1'
    const numbers = cells.map(Number).filter((number) => number > 0).sort((a, b) => a - b)
    // Nobody works over 24 hours a day, so a file mostly above that is in minutes.
    return numbers.length && numbers[Math.floor(numbers.length / 2)] > 24 ? 'minutes' : 'fmt2'
}

const HAS_TIME = /\d{1,2}:\d{2}/
/** The surest way to read a file's hours. The times come first: the column of
 *  hours in a clock's report has been in minutes one month and the length of
 *  the timetable the next. */
export const guessHow = (rows, columns) => {
    const timed = columns.in && columns.out ? rows.filter((row) => HAS_TIME.test(row[columns.in]) && HAS_TIME.test(row[columns.out])).length : 0
    const written = columns.duration ? rows.filter((row) => Number.parseFloat(row[columns.duration]) > 0).length : 0
    return timed && timed >= written / 2 ? 'times' : guessFormat(rows.map((row) => row[columns.duration]))
}
export const canCount = (columns, format) => !!(columns.id && (format === 'times' ? columns.in && columns.out : columns.duration))

/** '2026-11-05' from the ways clocks write it, or the text as it is. */
export const isoDate = (value) => {
    const text = String(value ?? '').trim()
    const year = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/.exec(text)
    return year && Number(year[2]) <= 12 ? `${year[1]}-${two(year[2])}-${two(year[3])}` : text
}

/** The month most of the rows are dated in, or the month before today. */
export const guessPeriod = (dates, today = new Date()) => {
    const counts = new Map()
    dates.map(isoDate).forEach((date) => { if (/^\d{4}-\d{2}-\d{2}$/.test(date)) counts.set(date.slice(0, 7), (counts.get(date.slice(0, 7)) || 0) + 1) })
    const [most] = [...counts.entries()].sort((a, b) => b[1] - a[1])
    const before = new Date(today.getFullYear(), today.getMonth() - 1, 1)
    const [year, month] = most ? most[0].split('-').map(Number) : [before.getFullYear(), before.getMonth() + 1]
    return { month: MONTHS[month - 1], year: String(year) }
}

/**
 * The rows of a clock's file: { name, headings, rows }, each row an object by
 * heading. Clocks put titles above the headings, so the row of headings is
 * looked for: the one with a label chosen in Settings, or one that names an
 * employee ID.
 */
export const readClockFile = async (file, { labels = [], maxRows = 10000 } = {}) => {
    const { XLSX, book } = await openBook(file, { old: true, maxBytes: MAX_FILE_BYTES, cellNF: true, sheetRows: maxRows + 60 })
    const sheet = book.Sheets[book.SheetNames[0]]
    if (!sheet?.['!ref']) stop('This file has no rows in it.')
    const range = XLSX.utils.decode_range(sheet['!ref'])
    range.e.c = Math.min(range.e.c, range.s.c + 59)
    const text = (r, c) => {
        const cell = sheet[XLSX.utils.encode_cell({ r, c })]
        if (!cell || cell.v === undefined || cell.v === null || cell.t === 'e') return ''
        // A date or a time is a number underneath, so it is read as it is shown.
        // Other numbers are not: one shown as 8 may be 8.25.
        if (cell.t === 'n' && cell.z && XLSX.SSF.is_date(cell.z)) {
            const date = XLSX.SSF.parse_date_code(cell.v)
            if (date && cell.v < 1) return `${two(date.H)}:${two(date.M)}`
            if (date && date.y > 1950) return `${date.y}-${two(date.m)}-${two(date.d)}${date.H || date.M ? ` ${two(date.H)}:${two(date.M)}` : ''}`
            return String(cell.w ?? cell.v)
        }
        return String(cell.v).trim().slice(0, 300)
    }
    const across = Array.from({ length: range.e.c - range.s.c + 1 }, (_, i) => range.s.c + i)
    const wanted = labels.map(plain).filter(Boolean)
    const until = Math.min(range.e.r, range.s.r + 40)
    const find = (good) => { for (let r = range.s.r; r <= until; r += 1) { const cells = across.map((c) => plain(text(r, c))); if (good(cells)) return r } return -1 }
    let top = find((cells) => cells.some((cell) => wanted.includes(cell)) && cells.filter(Boolean).length > 1)
    if (top < 0) top = find((cells) => cells.some((cell) => LIKELY.id.some((shape) => shape.test(cell))) && cells.filter(Boolean).length > 1)
    if (top < 0) stop(`No row of headings was found. The file needs a row with a heading for the employee ID and one for the hours or the check-in and check-out times${labels.length ? `, such as ${labels.join(' and ')}` : ''}.`)

    const used = new Map()
    const columns = across.map((c) => {
        const heading = text(top, c).replace(/\s+/g, ' ').slice(0, 70)
        if (!heading) return null
        const times = (used.get(heading) || 0) + 1
        used.set(heading, times)
        return [c, times > 1 ? `${heading} (${times})` : heading]
    }).filter(Boolean)
    const rows = []
    for (let r = top + 1; r <= range.e.r; r += 1) {
        const row = Object.fromEntries(columns.map(([c, heading]) => [heading, text(r, c)]))
        if (Object.values(row).some(Boolean)) rows.push(row)
    }
    if (!rows.length) stop('There are no rows under the headings in this file.')
    if (rows.length > maxRows) stop(`This file has more than ${maxRows.toLocaleString()} rows. Split it and post the parts one at a time.`)
    return { name: file.name, headings: columns.map(([, heading]) => heading), rows }
}

/** What the server counts: the chosen columns of each row, and nothing else. */
export const rowsToCount = (rows, columns) => rows.map((row) => ({ id: row[columns.id] ?? '', duration: row[columns.duration] ?? '', name: columns.name ? row[columns.name] : '', date: columns.date ? isoDate(row[columns.date]) : '', in: columns.in ? row[columns.in] : '', out: columns.out ? row[columns.out] : '' }))

export const TEMPLATE = {
    maxRows: 10000,
    columns: [
        { name: 'id', heading: 'Person ID', note: 'The employee ID, as on the Employees page.' },
        { name: 'name', heading: 'Name', note: 'Only to help you read the file. The ID decides who it is.' },
        { name: 'date', heading: 'Date', type: 'date', note: 'One row for each person and day.' },
        { name: 'duration', heading: 'Work', note: 'Hours worked that day, such as 8 or 08:30. 5 hours or more is a full day and 1 to 5 hours is half a day.' },
    ],
}
export const TEMPLATE_WORDS = { sheet: 'Attendance', one: 'person and day', many: 'rows' }
