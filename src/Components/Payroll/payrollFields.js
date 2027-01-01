import { countOf, figure, keyOf, money, monthText, peopleText } from '../Attendance/attendanceFields'

// What the Payroll page knows about a month's pay slips. The figures come
// from the server (wageserver UserModule/Payroll/payrollRoutes.js); only the
// totals of a slip being changed are worked out here, with the same sums.

export { countOf, figure, keyOf, money, monthText, peopleText }

const round2 = (value) => Math.round((Number(value) + Number.EPSILON) * 100) / 100 || 0
export const numberOf = (value) => { const number = Number(String(value ?? '').replace(/,/g, '').trim()); return Number.isFinite(number) ? number : 0 }
export const TYPED = ['adjustment', 'bonus', 'shortages', 'penalties']
export const fieldsOf = (line) => Object.fromEntries(TYPED.map((key) => [key, line[key] ? String(line[key]) : '']))

export const totalsOf = ({ pay, adjustment, bonus, prevDebt, debtDue, shortages, penalties }) => {
    const additions = round2(numberOf(adjustment) + numberOf(bonus))
    const deductions = round2(numberOf(prevDebt) + numberOf(debtDue) + numberOf(shortages) + numberOf(penalties))
    const gross = round2(numberOf(pay) + additions)
    return { additions, deductions, gross, net: round2(gross - deductions) }
}

/**
 * What a slip takes off, as [name, amount]. Where staff are not charged for
 * shortages the two debt lines show only on a slip that already took them.
 */
export const deductionsOf = (line, staffDebt = true) => [
    [staffDebt ? 'Previous debt' : 'Carried from last month', line.prevDebt],
    ...[['Debt due', line.debtDue], ['Shortages', line.shortages]].filter(([, amount]) => staffDebt || numberOf(amount)),
    ['Penalties', line.penalties],
]

/** Two decimals, for paper. */
export const exact = (value) => Number(value || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })

const ONES = ['', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve', 'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen']
const TENS = ['', '', 'twenty', 'thirty', 'forty', 'fifty', 'sixty', 'seventy', 'eighty', 'ninety']
const spell = (number) => {
    if (number < 20) return ONES[number]
    if (number < 100) return `${TENS[Math.floor(number / 10)]}${number % 10 ? `-${ONES[number % 10]}` : ''}`
    if (number < 1000) return `${ONES[Math.floor(number / 100)]} hundred${number % 100 ? ` and ${spell(number % 100)}` : ''}`
    const [size, name] = [[1e12, 'trillion'], [1e9, 'billion'], [1e6, 'million'], [1e3, 'thousand']].find(([least]) => number >= least)
    const rest = number % size
    return `${spell(Math.floor(number / size))} ${name}${rest ? `${rest < 100 ? ' and' : ','} ${spell(rest)}` : ''}`
}
/** An amount the way a cheque spells it. */
export const inWords = (value) => {
    const kobo = Math.round(Math.abs(Number(value) || 0) * 100)
    const [naira, part] = [Math.floor(kobo / 100), kobo % 100]
    const text = `${Number(value) < 0 && kobo ? 'minus ' : ''}${naira ? spell(naira) : 'zero'} naira${part ? `, ${spell(part)} kobo` : ''} only`
    return text.charAt(0).toUpperCase() + text.slice(1)
}

export const monthOf = (period) => { const [year, month] = String(period).split('-').map(Number); return { month: ['JANUARY', 'FEBRUARY', 'MARCH', 'APRIL', 'MAY', 'JUNE', 'JULY', 'AUGUST', 'SEPTEMBER', 'OCTOBER', 'NOVEMBER', 'DECEMBER'][month - 1], year: String(year) } }
export const slipNumber = (line) => `${line.documentNo || `ATT-${line.no}`}-${line.id}`

export const COLUMNS = [
    { key: 'id', label: 'ID' },
    { key: 'name', label: 'Employee' },
    { key: 'department', label: 'Department' },
    { key: 'position', label: 'Position' },
    { key: 'days', label: 'Days worked', number: true },
    { key: 'pay', label: 'Pay for days', number: true },
    { key: 'additions', label: 'Additions', number: true },
    { key: 'deductions', label: 'Deductions', number: true },
    { key: 'net', label: 'Net pay', number: true },
    { key: 'saved', label: 'Pay slip', number: true },
]
export const MONTH_COLUMNS = [
    { key: 'period', label: 'Month', date: true },
    { key: 'people', label: 'People', number: true },
    { key: 'saved', label: 'Pay slips saved', number: true },
    { key: 'gross', label: 'Gross pay', number: true },
    { key: 'deductions', label: 'Deductions', number: true },
    { key: 'net', label: 'Net pay', number: true },
]
export const FIRST_SORT = { key: 'id', down: false }
export const NO_FILTERS = { department: '', position: '', bank: '', status: '', post: '' }

/** Why a slip needs a person to look at it, or nothing. */
export const worries = (line) => [
    !line.listed && { key: 'unlisted', text: 'Not on the employee list' },
    line.listed && line.noSalary && { key: 'salary', text: 'No salary on record' },
    line.needsPay && { key: 'pay', text: 'Pay missing in the accounts' },
    // Saving it is the answer: what is left goes to next month.
    line.net < 0 && !line.saved && { key: 'owes', text: 'Owes more than the pay' },
    line.net > 0 && line.listed && !line.accountNo && { key: 'bank', text: 'No bank account' },
    line.days > line.expected && line.expected > 0 && !line.daysChecked && { key: 'days', text: 'More days than expected' },
    line.stock > 0 && !line.saved && { key: 'stock', text: 'Stock shortage to recover' },
].filter(Boolean)

/** The accounts have this slip as it stands: saved, with its pay. A money list
 *  or a pay slip is only handed out then. */
export const inAccounts = (line) => line.saved && !line.needsPay && !(line.listed && line.noSalary)

export const VIEWS = {
    all: ['All', () => true],
    todo: ['Not saved', (line) => !line.saved],
    saved: ['Saved', (line) => line.saved],
    look: ['Needs a look', (line) => worries(line).length > 0],
}

const compare = (one, two) => {
    if (typeof one === 'number' || typeof one === 'boolean') return Number(one) - Number(two)
    return String(one ?? '').localeCompare(String(two ?? ''), undefined, { numeric: true, sensitivity: 'base' })
}
export const inOrder = (rows, { key, down }, then = 'id') => [...rows].sort((a, b) => (down ? -1 : 1) * compare(a[key], b[key]) || compare(a[then], b[then]))

export const matches = (row, query) => {
    const text = keyOf(`${row.id} ${row.name} ${row.department} ${row.position} ${row.bankName || ''} ${row.accountNo || ''}`)
    return keyOf(query).split(/\s+/).filter(Boolean).every((word) => text.includes(word))
}
export const listLines = (lines, { view = 'all', query = '', sort = FIRST_SORT, department = '', position = '', bank = '', status = '', post = '' }) => inOrder(lines.filter((line) => VIEWS[view][1](line)
    && (!department || keyOf(line.department) === keyOf(department))
    && (!position || keyOf(line.position) === keyOf(position))
    && (!bank || (bank === 'none' ? !line.accountNo : keyOf(line.bankName) === keyOf(bank)))
    && (!status || (status === 'left' ? !!line.dismissalDate : !line.dismissalDate))
    && (!post || String(line.no) === String(post))
    && matches(line, query)), sort)

export const sumOf = (lines, key) => round2(lines.reduce((sum, line) => sum + Number(line[key] || 0), 0))
/** The different values a column holds, for a filter. */
export const choicesOf = (lines, key) => [...new Map(lines.filter((line) => keyOf(line[key])).map((line) => [keyOf(line[key]), String(line[key]).trim()])).values()].sort((a, b) => a.localeCompare(b))
