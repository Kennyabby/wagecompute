import { countOf, keyOf, money } from '../Attendance/attendanceFields'

// What the Sales page shows in its lists. Posting, approving and reversing
// stay in Sales.js and on the server; these only describe, filter and sort.

export { countOf, keyOf, money }

export const today = () => new Date().toISOString().slice(0, 10)
const num = (value) => Number(value || 0)
/** Money to the cent, so split payments do not leave 2916.6666666666665 behind. */
export const round2 = (value) => Math.round(((Number(value) || 0) + Number.EPSILON) * 100) / 100
/** A stored figure shown to the cent. Text being typed is a string and is left alone. */
export const cents = (value) => (typeof value === 'number' && Number.isFinite(value) ? round2(value) : value)

/** "Ada Obi (EMP12)", or the bare ID when the person is not on the list. */
export const personLabel = (employees, id) => {
    if (!id) return ''
    const person = (employees || []).find((employee) => employee.i_d === id)
    if (!person) return String(id)
    return `${`${person.firstName || ''} ${person.lastName || ''}`.trim()} (${id})`
}

export const STATES = {
    waiting: { key: 'waiting', label: 'Waiting for approval', tone: 'warn' },
    approved: { key: 'approved', label: 'Approved, not posted', tone: 'info' },
    rejected: { key: 'rejected', label: 'Sent back', tone: 'bad' },
    posted: { key: 'posted', label: 'Posted', tone: 'good' },
    reversed: { key: 'reversed', label: 'Reversed', tone: '' },
}

/** Where a request stands. A message means an approver sent it back. */
export const requestState = (request) => (request?.message ? 'rejected' : request?.approved ? 'approved' : 'waiting')

/**
 * Sales nobody paid for on lines that are not from a session, where staff are
 * not charged (wageserver StaffDebt/staffDebtPolicy.js settleDayRows). They
 * went to an account or stay with the guest, and are still part of the sales.
 */
export const movedOf = (rows) => (rows || []).reduce((sum, row) => sum + (row?.isSession ? 0 : num(row?.movedDebt)), 0)

/**
 * The figures a posted sales day shows. Total takes out the debt-sales rows
 * (they record products owed, not new money) and the inventory shortage is
 * the figure the day's reconciliation charged, when there is one.
 */
export const saleFigures = (sale, reconShortage) => {
    const recovered = num(sale.totalDebtRecovered)
    let unAccounted = 0
    let debtRows = 0
    // A POS session line's debt is money missing from orders already in its
    // cash and bank, so it comes back out of the total. A stay or a line typed
    // by hand owes on top of what was paid, so its debt is part of the sale.
    // Worked out from the lines, so days saved with the old figure show right.
    let sessionDebt = 0
    ;(sale.record || []).forEach((row) => {
        unAccounted += num(row.unAccountedSales)
        if (row.isDebtSales) debtRows += 1
        if (row.isSession) sessionDebt += num(row.debt) - num(row.unAccountedSales)
    })
    const rows = sale.record || []
    const salesDebt = (sale.record || []).length ? sessionDebt : num(sale.totalSalesDebt)
    return {
        total: round2(num(sale.totalCashSales) + num(sale.totalBankSales) + num(sale.totalDebt) - salesDebt + num(sale.totalShortage) + movedOf(rows)),
        bank: num(sale.totalBankSales),
        cash: num(sale.totalCashSales),
        debts: num(sale.totalDebt) + num(sale.totalShortage) - recovered,
        recovered,
        short: round2(rows.reduce((sum, row) => sum + num(row.shortfall), 0)),
        guestOwes: round2(rows.reduce((sum, row) => sum + num(row.guestOwes), 0)),
        shortage: reconShortage ?? num(sale.totalInventoryShortageDue),
        entries: (sale.record || []).length,
        unAccounted,
        debtRows,
    }
}

/**
 * A day with less than 200 unaccounted and no debt-sales rows needs no
 * product list, so it counts as done ('auto-generated'), as it always has.
 */
export const productsRefOf = (sale) => {
    // POS orders already took their own items out of stock, so a day the
    // Session Manager posted counts as having its products. Someone can still
    // add the products behind money no order explains.
    if (sale.autoPosted && !sale.productsRef) return 'auto-generated'
    const { unAccounted, debtRows } = saleFigures(sale)
    if (Math.round(unAccounted) < 200 && debtRows === 0) return 'auto-generated'
    return sale.productsRef || null
}

export const inDates = (date, from, to) => {
    const at = new Date(date).getTime()
    return at >= new Date(from).getTime() && at <= new Date(to).getTime()
}

// ---------- rows ----------

export const saleRow = (sale, { reconShortage, employees } = {}) => {
    if (sale.isApproval) {
        const lines = Array.isArray(sale.data) ? sale.data : []
        const state = requestState(sale)
        return {
            key: `request:${sale.createdAt}`,
            item: sale,
            request: true,
            createdAt: num(sale.createdAt),
            date: sale.postingDate || '',
            kind: 'Approval request',
            total: lines.reduce((sum, line) => sum + num(line.totalSales), 0),
            bank: lines.reduce((sum, line) => sum + num(line.bankSales), 0),
            cash: lines.reduce((sum, line) => sum + num(line.cashSales), 0),
            debts: lines.reduce((sum, line) => sum + num(line.debt) + num(line.shortage), 0),
            recovered: 0,
            short: lines.reduce((sum, line) => sum + num(line.shortfall), 0),
            shortage: 0,
            entries: lines.length,
            products: '',
            state,
            stateLabel: STATES[state].label,
            tone: STATES[state].tone,
            by: personLabel(employees, sale.handlerId) || sale.handlerId || '',
            verified: !!sale.approvers?.length,
            message: sale.message || '',
        }
    }
    const figures = saleFigures(sale, reconShortage)
    const productRequest = sale.approval
    const products = productsRefOf(sale) ? 'Added' : productRequest ? (requestState(productRequest) === 'approved' ? 'Approved, not added' : requestState(productRequest) === 'rejected' ? 'Sent back' : 'Waiting for approval') : 'Not added'
    return {
        key: `sale:${sale.createdAt}`,
        item: sale,
        request: false,
        createdAt: num(sale.createdAt),
        date: sale.postingDate || '',
        kind: sale.autoPosted ? 'Sales day, auto posted' : 'Sales day',
        ...figures,
        products,
        state: 'posted',
        stateLabel: STATES.posted.label,
        tone: STATES.posted.tone,
        by: '',
        verified: !!productRequest?.approvers?.length,
        message: '',
    }
}

export const rentRow = (rent, { employees } = {}) => {
    if (rent.isApproval) {
        const data = rent.data || {}
        const state = requestState(rent)
        return {
            key: `request:${rent.createdAt}`,
            item: rent,
            request: true,
            createdAt: num(rent.createdAt),
            date: data.paymentDate || rent.postingDate || '',
            space: data.rentalSpace || '',
            month: data.paymentMonth || '',
            expected: num(data.expectedPayment),
            paid: num(data.paymentAmount),
            balance: num(data.balanceRemaining),
            from: data.receivedFrom || '',
            receipt: data.rentalReceipt || '',
            state,
            stateLabel: STATES[state].label,
            tone: STATES[state].tone,
            by: personLabel(employees, rent.handlerId) || rent.handlerId || '',
            message: rent.message || '',
        }
    }
    return {
        key: `rent:${rent.createdAt}`,
        item: rent,
        request: false,
        createdAt: num(rent.createdAt),
        date: rent.paymentDate || rent.postingDate || '',
        space: rent.rentalSpace || '',
        month: rent.paymentMonth || '',
        expected: num(rent.expectedPayment),
        paid: num(rent.paymentAmount),
        balance: num(rent.balanceRemaining),
        from: rent.receivedFrom || '',
        receipt: rent.rentalReceipt || '',
        state: rent.reversed ? 'reversed' : 'posted',
        stateLabel: rent.reversed ? STATES.reversed.label : STATES.posted.label,
        tone: rent.reversed ? STATES.reversed.tone : STATES.posted.tone,
        by: '',
        message: '',
    }
}

/**
 * Why a recovery request may carry a receipt used before: a reason other
 * than Sales Debt (an unpresented POS receipt or a mismatched pay point),
 * or the receipt the request was sent with.
 */
export const recoveryFlags = (request, reasons) => {
    const fields = request?.data?.recoveryFields || []
    const other = fields.find((field) => num(field.recoveryReason) > 1)
    return {
        reason: other ? reasons[num(other.recoveryReason) - 1]?.value || '' : '',
        voidReceipt: request?.data?.voidReceipt || null,
    }
}

export const recoveryRow = (request, { employees, reasons } = {}) => {
    const data = request.data || {}
    const fields = data.recoveryFields || []
    const state = requestState(request)
    const flags = recoveryFlags(request, reasons || [])
    return {
        key: `request:${request.createdAt}`,
        item: request,
        request: true,
        createdAt: num(request.createdAt),
        date: request.postingDate || '',
        person: personLabel(employees, data.recoveryEmployeeId),
        period: `${data.recoveryMonth || ''} ${data.recoveryYear || ''}`.trim(),
        lines: fields.length,
        amount: fields.reduce((sum, field) => sum + num(field.recoveryAmount), 0),
        state,
        stateLabel: STATES[state].label,
        tone: STATES[state].tone,
        by: personLabel(employees, request.handlerId) || request.handlerId || '',
        flagged: !!(flags.reason || flags.voidReceipt),
        flags,
        message: request.message || '',
    }
}

// ---------- columns ----------

export const SALE_COLUMNS = [
    { key: 'date', label: 'Posting date', date: true },
    { key: 'kind', label: 'Record' },
    { key: 'total', label: 'Total sales', number: true },
    { key: 'bank', label: 'Bank', number: true },
    { key: 'cash', label: 'Cash', number: true },
    { key: 'debts', label: 'Debts', number: true },
    { key: 'recovered', label: 'Recovered', number: true },
    { key: 'shortage', label: 'Inventory shortage', number: true },
    { key: 'entries', label: 'Sales made', number: true },
    { key: 'products', label: 'Products' },
    { key: 'stateLabel', label: 'Status' },
]

/** No debt or recovery columns where staff are not charged for shortages. */
export const saleColumns = (staffDebt, rows = []) => {
    const kept = staffDebt ? SALE_COLUMNS : SALE_COLUMNS.filter(({ key }) => !['debts', 'recovered', 'shortage'].includes(key))
    if (staffDebt && !rows.some((row) => row.short)) return kept
    const at = kept.findIndex(({ key }) => key === 'cash') + 1
    return [...kept.slice(0, at), { key: 'short', label: 'Short, put to accounts', number: true }, ...kept.slice(at)]
}

export const RENT_COLUMNS = [
    { key: 'date', label: 'Payment date', date: true },
    { key: 'space', label: 'Rental space' },
    { key: 'month', label: 'For the month' },
    { key: 'expected', label: 'Expected', number: true },
    { key: 'paid', label: 'Paid', number: true },
    { key: 'balance', label: 'Balance', number: true },
    { key: 'from', label: 'Received from' },
    { key: 'receipt', label: 'Receipt' },
    { key: 'stateLabel', label: 'Status' },
]

export const RECOVERY_COLUMNS = [
    { key: 'date', label: 'Posting date', date: true },
    { key: 'person', label: 'Employee' },
    { key: 'period', label: 'Debts of' },
    { key: 'lines', label: 'Recoveries', number: true },
    { key: 'amount', label: 'Amount', number: true },
    { key: 'by', label: 'Requested by' },
    { key: 'stateLabel', label: 'Status' },
]

export const FIRST_SORT = { key: 'date', down: true }

/** Newest first unless a heading says otherwise; ties go newest first. */
export const inOrder = (rows, sort = FIRST_SORT) => {
    const { key, down } = sort
    return [...rows].sort((a, b) => {
        const order = typeof a[key] === 'number' && typeof b[key] === 'number' ? a[key] - b[key] : String(a[key] ?? '').localeCompare(String(b[key] ?? ''), undefined, { numeric: true })
        return (down ? -order : order) || b.createdAt - a.createdAt
    })
}

export const matches = (row, words) => {
    if (!words.length) return true
    const text = keyOf(Object.values(row).filter((value) => typeof value === 'string' || typeof value === 'number').join(' '))
    return words.every((word) => text.includes(word))
}
