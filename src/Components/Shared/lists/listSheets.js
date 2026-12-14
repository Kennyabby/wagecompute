// A list in and out of Excel: the template, reading a filled one, and the
// export. Files are opened here in the browser and only their rows go to the
// server, which checks every value again (wageserver
// UserModule/Users/employeeFiles.js and orgLists.js).
//
// `words` says what the list is of: sheet (its name, also the file's), one
// and many ('person', 'people'), and for the guide, leftOut, a last line.

export const MAX_FILE_BYTES = 2 * 1024 * 1024
// What the file may unpack to. A small zip can hold gigabytes of nothing.
const MAX_UNPACKED_BYTES = 80 * 1024 * 1024

// Large, and only needed once someone imports or exports.
const sheets = () => import('xlsx')

const plain = (text) => String(text ?? '').toLowerCase().replace(/[^a-z0-9]/g, '')
const two = (number) => String(number).padStart(2, '0')
const stop = (message) => { throw new Error(message) }

const save = (XLSX, book, name) => {
    const bytes = XLSX.write(book, { type: 'array', bookType: 'xlsx', bookSST: true })
    const address = URL.createObjectURL(new Blob([bytes], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }))
    const link = document.createElement('a')
    link.href = address
    link.download = name
    document.body.appendChild(link)
    link.click()
    link.remove()
    setTimeout(() => URL.revokeObjectURL(address), 10000)
}

const widths = (columns) => columns.map(({ heading, type }) => ({ wch: Math.max(heading.length + 2, type === 'date' ? 14 : 18) }))

/** An empty sheet to fill in, with a guide and the workspace's own lists. */
export const makeTemplate = (XLSX, { columns, maxRows }, words) => {
    const sheet = XLSX.utils.aoa_to_sheet([columns.map((column) => column.heading)])
    // Blank cells set to Text. Otherwise Excel drops the first zero of a phone
    // or account number and may turn 3/4/2026 into the 4th of March.
    const rows = Math.min(maxRows, 500)
    for (let row = 1; row <= rows; row += 1) {
        columns.forEach((column, index) => { if (column.type !== 'number') sheet[XLSX.utils.encode_cell({ r: row, c: index })] = { t: 's', v: '', z: '@' } })
    }
    sheet['!ref'] = XLSX.utils.encode_range({ s: { r: 0, c: 0 }, e: { r: rows, c: columns.length - 1 } })
    sheet['!cols'] = widths(columns)

    const what = { date: 'A date, day first, like 31/12/2026', number: 'A number', digits: 'Numbers only', phone: 'A phone number', email: 'An email address' }
    const guide = XLSX.utils.aoa_to_sheet([
        ['How to fill this in'],
        [`Put one ${words.one} on each row of the ${words.sheet} sheet, under the headings. Keep the headings as they are.`],
        ['Leave a cell blank when you do not have the detail. A blank never removes something already on a record.'],
        [`One file can have up to ${maxRows.toLocaleString('en-GB')} ${words.many}. ${words.leftOut || ''}`.trim()],
        [],
        ['Column', 'What to enter', 'Notes'],
        ...columns.map((column) => [
            column.heading,
            column.from ? `One of your ${column.from.toLowerCase()}, as on the Lists sheet` : column.options ? column.options.join(' or ') : (what[column.type] || 'Text'),
            column.note || '',
        ]),
    ])
    guide['!cols'] = [{ wch: 32 }, { wch: 48 }, { wch: 90 }]
    const lists = columns.filter((column) => column.from)
    const longest = Math.max(0, ...lists.map((column) => column.options?.length || 0))
    const choices = XLSX.utils.aoa_to_sheet([lists.map((column) => column.from), ...Array.from({ length: longest }, (_, row) => lists.map((column) => column.options?.[row] ?? ''))])
    choices['!cols'] = lists.map(() => ({ wch: 32 }))

    const book = XLSX.utils.book_new()
    XLSX.utils.book_append_sheet(book, sheet, words.sheet)
    XLSX.utils.book_append_sheet(book, guide, 'Guide')
    if (lists.length) XLSX.utils.book_append_sheet(book, choices, 'Lists')
    return book
}

export const downloadTemplate = async (spec, words) => {
    const XLSX = await sheets()
    save(XLSX, makeTemplate(XLSX, spec, words), `${words.sheet} import template.xlsx`)
}

// Reads the zip's own list of its parts, without unpacking any of them.
const checkZip = (bytes) => {
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
    let end = -1
    for (let at = bytes.length - 22; at >= Math.max(0, bytes.length - 65557); at -= 1) if (view.getUint32(at, true) === 0x06054b50) { end = at; break }
    if (end < 0) stop('This file is damaged, so it could not be opened. Save it again in Excel and retry.')
    let at = view.getUint32(end + 16, true)
    let unpacked = 0
    for (let left = view.getUint16(end + 10, true); left > 0; left -= 1) {
        if (at + 46 > bytes.length || view.getUint32(at, true) !== 0x02014b50) stop('This file is damaged, so it could not be opened. Save it again in Excel and retry.')
        const length = view.getUint16(at + 28, true)
        unpacked += view.getUint32(at + 24, true)
        if (/vbaproject|macrosheets/i.test(String.fromCharCode(...bytes.subarray(at + 46, at + 46 + length)))) stop('This file contains macros. Save it as a normal Excel workbook (.xlsx) and choose that.')
        at += 46 + length + view.getUint16(at + 30, true) + view.getUint16(at + 32, true)
    }
    if (unpacked > MAX_UNPACKED_BYTES) stop('This file is far larger inside than a list like this should be. Copy the rows into a new template and choose that.')
}

/** The cell as text. Excel keeps dates and typed numbers as numbers. */
const cellText = (XLSX, cell, column, date1904, where) => {
    if (!cell || cell.v === undefined || cell.v === null) return ''
    if (cell.t === 'e') stop(`Cell ${where} shows an error (${cell.w || 'in Excel'}). Correct it and choose the file again.`)
    if (cell.t !== 'n') return String(cell.v)
    if (column.type === 'date') {
        const date = XLSX.SSF.parse_date_code(cell.v, { date1904 })
        return date && date.y ? `${date.y}-${two(date.m)}-${two(date.d)}` : String(cell.v)
    }
    const text = Number.isInteger(cell.v) ? cell.v.toFixed(0) : String(cell.v)
    // Typed as numbers, these lost their first zero.
    if (column.type === 'phone' && /^[789]\d{9}$/.test(text)) return `0${text}`
    if (column.name === 'accountNo' && text.length < 10) return text.padStart(10, '0')
    return text
}

/**
 * The rows of a chosen file: { rows, ignored }. A row is keyed by field
 * name and carries `line`, its row number in the sheet. `ignored` lists the
 * headings that are not columns of the list. Throws a sentence to show when the
 * file cannot be used.
 */
export const readListFile = async (file, { columns, maxRows }, words) => {
    const name = String(file?.name || '')
    const csv = /\.csv$/i.test(name)
    if (!csv && !/\.xlsx$/i.test(name)) stop('Choose an Excel (.xlsx) or CSV file. Other kinds, including .xls and .xlsm, are not accepted.')
    if (!file.size) stop('This file is empty.')
    if (file.size > MAX_FILE_BYTES) stop('This file is larger than 2 MB. A list like this is much smaller, so check that it is the right file.')
    const bytes = new Uint8Array(await file.arrayBuffer())
    const zip = bytes[0] === 0x50 && bytes[1] === 0x4b
    if (!csv && bytes[0] === 0xd0 && bytes[1] === 0xcf) stop('This workbook is protected with a password or saved in an old format. Remove the password, save it as .xlsx and choose it again.')
    if (csv ? (zip || bytes.includes(0)) : !zip) stop('What is inside this file does not match its name, so it was not opened.')
    if (zip) checkZip(bytes)

    const XLSX = await sheets()
    const options = { cellFormula: false, cellHTML: false, cellDates: false, cellNF: false, sheetRows: maxRows + 60 }
    let book
    try {
        book = csv ? XLSX.read(new TextDecoder().decode(bytes), { ...options, type: 'string', raw: true }) : XLSX.read(bytes, { ...options, type: 'array' })
    } catch (error) {
        stop('This file could not be read. Save it again in Excel and retry.')
    }
    const sheet = book.Sheets[book.SheetNames.find((entry) => plain(entry) === plain(words.sheet)) || book.SheetNames[0]]
    if (!sheet?.['!ref']) stop('This file has no rows in it.')
    const range = XLSX.utils.decode_range(sheet['!ref'])
    range.e.c = Math.min(range.e.c, 200)
    const at = (r, c) => sheet[XLSX.utils.encode_cell({ r, c })]
    const byHeading = new Map(columns.flatMap((column) => [[plain(column.heading), column], [plain(column.name), column]]))

    // A title or two above the headings is allowed.
    let top = -1
    let found = new Map()
    let ignored = []
    for (let r = range.s.r; r <= Math.min(range.e.r, range.s.r + 15) && top < 0; r += 1) {
        const here = new Map()
        const other = []
        for (let c = range.s.c; c <= range.e.c; c += 1) {
            const text = String(at(r, c)?.v ?? '').trim()
            const column = byHeading.get(plain(text))
            if (column && [...here.values()].includes(column)) stop(`The heading "${column.heading}" is there twice. Keep one and choose the file again.`)
            if (column) here.set(c, column)
            else if (text) other.push(text.slice(0, 60))
        }
        // One heading is enough for a short list: a file of names alone is fine.
        if (here.size >= Math.min(2, columns.length - 2)) { top = r; found = here; ignored = other }
    }
    if (top < 0) stop('The headings were not recognised. Download the template, copy the rows into it and choose that file.')

    const rows = []
    for (let r = top + 1; r <= range.e.r; r += 1) {
        const row = {}
        found.forEach((column, c) => {
            const text = cellText(XLSX, at(r, c), column, !!book.Workbook?.WBProps?.date1904, XLSX.utils.encode_cell({ r, c })).trim()
            if (text) row[column.name] = text.slice(0, 2000)
        })
        if (Object.keys(row).length) rows.push({ ...row, line: r + 1 })
    }
    if (!rows.length) stop(`There are no ${words.many} under the headings in this file.`)
    if (rows.length > maxRows) stop(`This file has more than ${maxRows.toLocaleString('en-GB')} ${words.many}. Split it and import the parts one at a time.`)
    return { rows, ignored }
}

const dayFirst = (value) => {
    const found = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(value || ''))
    return found ? `${found[3]}/${found[2]}/${found[1]}` : String(value || '')
}

/** The same headings as the template, so an exported file can be changed and imported. */
export const makeExport = (XLSX, { columns, rows }, words) => {
    const sheet = XLSX.utils.aoa_to_sheet([columns.map((column) => column.heading)])
    rows.forEach((row, index) => columns.forEach((column, c) => {
        const value = row[column.name]
        if (value === undefined || value === null || value === '') return
        const number = column.type === 'number' && Number.isFinite(Number(value))
        // Always a text cell, so a value starting with = stays words.
        sheet[XLSX.utils.encode_cell({ r: index + 1, c })] = number
            ? { t: 'n', v: Number(value), z: '#,##0.##' }
            : { t: 's', v: (column.type === 'date' ? dayFirst(value) : String(value)).slice(0, 2000), z: '@' }
    }))
    sheet['!ref'] = XLSX.utils.encode_range({ s: { r: 0, c: 0 }, e: { r: rows.length, c: columns.length - 1 } })
    sheet['!cols'] = widths(columns)
    sheet['!autofilter'] = { ref: sheet['!ref'] }
    const book = XLSX.utils.book_new()
    XLSX.utils.book_append_sheet(book, sheet, words.sheet)
    return book
}

export const downloadList = async (answer, day, words) => {
    const XLSX = await sheets()
    save(XLSX, makeExport(XLSX, answer, words), `${words.sheet} ${day}.xlsx`)
}
