import { countOf, dayOf, keyOf, money, personName, round2, today, whoIs } from '../Purchase/purchaseFields'

// What the Expenses page knows about an expense, a salary month and an
// expense request. The server decides what may be written (wageserver
// UserModule/Users/spendGuard.js); these only describe and sort.

export { countOf, dayOf, keyOf, money, personName, round2, today, whoIs }

/** Who was paid, with the vendor's number where the expense names a vendor. */
export const payeeShown = (fields = {}) => {
    const name = fields.expensesVendor || fields.vendorName || ''
    return name && fields.vendorNo ? `${name} (${fields.vendorNo})` : name
}

export const MODULE = 'expense'
export const SECTION = 'postexpense'

export const STATES = {
    waiting: { key: 'waiting', label: 'Waiting for approval', tone: 'warn' },
    approved: { key: 'approved', label: 'Approved, not yet posted', tone: 'good' },
    rejected: { key: 'rejected', label: 'Rejected', tone: 'bad' },
}
export const stateOf = (approval) => (approval?.approved ? STATES.approved : approval?.message ? STATES.rejected : STATES.waiting)
export const isExpenseRequest = (approval) => approval?.module === MODULE && keyOf(approval.section) === SECTION

export const KINDS = {
    expense: { key: 'expense', label: 'Expense', tone: '' },
    salary: { key: 'salary', label: 'Salaries from attendance', tone: 'info' },
}

/** Each payment of an expense. Older ones kept a single method only. */
export const legsOf = (record) => (Array.isArray(record?.paymentMethods) && record.paymentMethods.length
    ? record.paymentMethods.filter((leg) => leg && (leg.payPoint || Number(leg.amount)))
    : record?.expensesBank ? [{ payPoint: record.expensesBank, amount: Number(record.expensesAmount) || 0 }] : [])
export const linesOf = (record) => (Array.isArray(record?.expenseLines) ? record.expenseLines : [])
export const lineAmount = (line) => round2((Number(line?.quantity) || 0) * (Number(line?.unitPrice) || 0))
export const linesTotal = (lines) => round2((lines || []).reduce((sum, line) => sum + lineAmount(line), 0))

// The approval time is the server's own since this change. Older expenses
// were recorded at the moment of approval, so that moment stands in.
export const approvedOn = (record) => dayOf(record?.approvedAt) || (record?.approvedBy ? dayOf(record.createdAt) : '')
export const recordedOn = (record) => dayOf(record?.createdAt)

export const DATE_KINDS = [
    { key: 'date', label: 'Expense date' },
    { key: 'approved', label: 'Approved' },
    { key: 'recorded', label: 'Recorded' },
]

export const expenseRow = (record, { employees }) => ({
    key: `e:${record.createdAt}`,
    kind: 'expense',
    id: record.documentNo || '',
    createdAt: Number(record.createdAt) || 0,
    date: record.postingDate || '',
    approved: approvedOn(record),
    recorded: recordedOn(record),
    vendor: payeeShown(record),
    department: record.expensesDepartment || '',
    category: record.expenseCategory || '',
    handler: personName(employees, record.expensesHandler),
    paidFrom: legsOf(record).map((leg) => leg.payPoint).filter(Boolean).join(', '),
    amount: Number(record.expensesAmount) || 0,
    record,
})

// Salaries are worked out from the attendance posts, a month at a time, the
// way this page always showed them. They are not expense records, so they
// cannot be opened for change or deleted here.
const payOf = (payee) => {
    const n = (key) => Number(payee?.[key]) || 0
    return n('Total Pay') + n('adjustment') + n('bonus') - n('penalties') - n('shortages') - n('debtDue') - n('prevDebt')
}
export const salaryRows = (attendance, { from, to, months, monthDays }) => {
    if (!from || !to || !Array.isArray(months) || !months.length) return []
    const [fromYear, fromMonth] = from.split('-').map(Number)
    const [toYear, toMonth] = to.split('-').map(Number)
    const rows = []
    for (let year = fromYear; year <= toYear; year += 1) {
        for (let month = year === fromYear ? fromMonth : 1; month <= (year === toYear ? toMonth : 12); month += 1) {
            const name = months[month - 1]
            const posts = (attendance || []).filter((post) => post.month === name && Number(post.year) === year)
            if (!posts.length) continue
            const amount = round2(posts.reduce((sum, post) => sum + (post.payees || []).reduce((inner, payee) => inner + payOf(payee), 0), 0))
            // Counted by ID where every payee has one, otherwise one each.
            const ids = posts.flatMap((post) => (post.payees || []).map((payee) => payee.i_d || payee.id || payee.name || ''))
            const people = ids.every(Boolean) ? new Set(ids).size : ids.length
            const date = new Date(year, month - 1, (monthDays?.[name] || 28) + 1).toISOString().slice(0, 10)
            rows.push({
                key: `s:${year}-${month}`,
                kind: 'salary',
                id: '',
                createdAt: 0,
                date,
                approved: '',
                recorded: '',
                vendor: 'Employees',
                department: 'Admin',
                category: 'Salary & Wages',
                handler: '',
                paidFrom: '',
                amount,
                month: `${name} ${year}`,
                people,
                record: null,
            })
        }
    }
    return rows
}

export const requestRow = (approval, { employees }) => {
    const data = approval.data || {}
    return {
        key: `r:${approval.createdAt}`,
        createdAt: Number(approval.createdAt) || 0,
        date: approval.postingDate || data.postingDate || '',
        vendor: payeeShown(data),
        category: data.expenseCategory || '',
        handler: personName(employees, data.expensesHandler),
        amount: Number(data.expensesAmount) || 0,
        sentBy: whoIs(employees, approval.handlerId),
        state: stateOf(approval).key,
        approval,
    }
}

export const COLUMNS = [
    { key: 'id', label: 'ID' },
    { key: 'date', label: 'Expense date', date: true },
    { key: 'approved', label: 'Approved', date: true },
    { key: 'recorded', label: 'Recorded', date: true },
    { key: 'vendor', label: 'Paid to' },
    { key: 'category', label: 'Category' },
    { key: 'department', label: 'Department' },
    { key: 'handler', label: 'Handled by' },
    { key: 'paidFrom', label: 'Paid from' },
    { key: 'amount', label: 'Amount', number: true },
]
export const REQUEST_COLUMNS = [
    { key: 'createdAt', label: 'Sent', date: true },
    { key: 'date', label: 'Expense date', date: true },
    { key: 'vendor', label: 'Paid to' },
    { key: 'category', label: 'Category' },
    { key: 'amount', label: 'Amount', number: true },
    { key: 'sentBy', label: 'Sent by' },
    { key: 'state', label: 'State' },
]
// The ID follows the order expenses were recorded in, so it sorts by that.
// Salary months have no ID and go by their date.
export const FIRST_SORT = { key: 'id', down: true }
export const FIRST_REQUEST_SORT = { key: 'createdAt', down: true }
export const NO_FILTERS = { dateBy: 'date', from: '', to: '', kind: '', category: '', department: '', handler: '', paidFrom: '' }

export const inOrder = (rows, { key, down }) => [...rows].sort((a, b) => {
    const x = key === 'id' ? a.createdAt || Date.parse(a.date) || 0 : a[key]
    const y = key === 'id' ? b.createdAt || Date.parse(b.date) || 0 : b[key]
    const order = typeof x === 'number' && typeof y === 'number' ? x - y : String(x ?? '').localeCompare(String(y ?? ''), undefined, { numeric: true, sensitivity: 'base' })
    return (down ? -order : order) || b.createdAt - a.createdAt
})
export const matches = (row, words) => words.every((word) => keyOf(`${row.id} ${row.vendor} ${row.department} ${row.category} ${row.handler} ${row.paidFrom || ''} ${row.sentBy || ''} ${row.month || ''} ${linesOf(row.record || row.approval?.data).map((line) => line.description).join(' ')}`).includes(word))
export const choicesOf = (rows, key) => [...new Set(rows.map((row) => String(row[key] || '').trim()).filter(Boolean))].sort((a, b) => a.localeCompare(b, undefined, { sensitivity: 'base' }))

/** Expense accounts from the chart of accounts: those with a type can be used. */
export const expenseAccounts = (chartOfAccounts) => {
    const ledger = (chartOfAccounts || []).find((section) => section.name === 'Expenses')
    const accounts = Array.isArray(ledger?.accounts) ? ledger.accounts : []
    return {
        code: ledger?.['g/l code'] ?? null,
        all: accounts,
        usable: accounts.filter((account) => account.type !== null && account.type !== undefined && account.type !== ''),
        subHeaders: accounts.filter((account) => account['header-type'] === 'sub-header'),
    }
}

export const blankLine = () => ({ description: '', quantity: '1', unitPrice: '' })
export const blankLeg = () => ({ payPoint: '', amount: '' })
export const countLines = (lines) => countOf((lines || []).length, 'line', 'lines')
export const inFuture = (date) => !!date && date > today()
export const showMoney = (value) => money(value)
