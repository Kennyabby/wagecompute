// Every field on an employee record, by tab. The form, the read-only view and
// a new record's blanks all come from here.

const YES_NO = ['Yes', 'No']
const GENDERS = ['Male', 'Female']

/**
 * type: text (default), email, date, number, money, digits, select.
 * from: a select whose choices come from the workspace.
 * pay: removed by the server for anyone but admins.
 * fixed: shown, never typed.
 */
export const TABS = [
    {
        key: 'basic',
        label: 'Basic Info',
        photo: { kind: 'profile', label: 'Employee photo' },
        fields: [
            { name: 'i_d', label: 'Employee ID', hint: 'Also what they sign in with. It cannot be changed later.' },
            { name: 'firstName', label: 'First name' },
            { name: 'lastName', label: 'Last name' },
            { name: 'otherName', label: 'Other name' },
            { name: 'gender', label: 'Gender', type: 'select', options: GENDERS },
            { name: 'dateOfBirth', label: 'Date of birth', type: 'date' },
            { name: 'phoneNo', label: 'Phone number', type: 'tel' },
            { name: 'email', label: 'Email', type: 'email' },
            { name: 'emailid', label: 'Email ID', hint: 'Login ID or email, if it is not the employee ID.' },
            { name: 'domainName', label: 'Domain', hint: 'For example, example.com' },
            { name: 'department', label: 'Department', type: 'select', from: 'departments' },
            { name: 'position', label: 'Position', type: 'select', from: 'positions' },
            { name: 'address', label: 'Address', wide: true },
        ],
    },
    {
        key: 'hr',
        label: 'HR Info',
        fields: [
            { name: 'hiredDate', label: 'Hired date', type: 'date' },
            { name: 'expectedWorkDays', label: 'Expected work days', type: 'number', hint: 'Leave blank to use the workspace default.' },
            { name: 'salary', label: 'Salary (monthly, naira)', type: 'money', pay: true },
            { name: 'bankName', label: 'Bank name', pay: true },
            { name: 'bankBranch', label: 'Bank branch', pay: true },
            { name: 'accountNo', label: 'Account number', type: 'digits', pay: true },
            { name: 'employeeDebt', label: 'Debt (naira)', type: 'money', fixed: true },
            { name: 'employeeDebtRecoverd', label: 'Recovered (naira)', type: 'money', fixed: true },
            { name: 'dismissalDate', label: 'Dismissal date', type: 'date', hint: 'From this date they cannot sign in and lose their permissions. Clearing it does not give access back.' },
            { name: 'dismissalReason', label: 'Dismissal reason' },
        ],
    },
    {
        key: 'guarantor',
        label: 'Guarantor Info',
        photo: { kind: 'guarantor', label: 'Guarantor photo' },
        fields: [
            { name: 'guarantorName', label: 'Full name' },
            { name: 'guarantorPhoneNo', label: 'Phone number', type: 'tel' },
            { name: 'guarantorGender', label: 'Gender', type: 'select', options: GENDERS },
            { name: 'guarantorMaritalStatus', label: 'Marital status' },
            { name: 'guarantorReligion', label: 'Religion' },
            { name: 'guarantorLGA', label: 'Local government of origin' },
            { name: 'guarantorSOA', label: 'State of origin' },
            { name: 'guarantorRelationship', label: 'Relationship' },
            { name: 'guarantorKnowsEmploeyeeFor', label: 'Has known the employee for' },
            { name: 'guarantorStance', label: 'Can vouch for the employee', type: 'select', options: YES_NO },
            { name: 'guarantorAddress', label: 'Address', wide: true },
        ],
    },
]

export const photoField = (kind, part) => `${kind === 'profile' ? 'profile' : 'guarantor'}Photo${part}`

const HELD_ONLY = ['guarantorFormCreatedAt', 'profilePhotoId', 'profilePhotoUrl', 'guarantorPhotoId', 'guarantorPhotoUrl']
export const blankEmployee = () => Object.fromEntries([
    ...TABS.flatMap((tab) => tab.fields.filter((field) => !field.fixed).map((field) => field.name)),
    ...HELD_ONLY,
].map((name) => [name, '']))

export const nameOf = (employee) => [employee?.firstName, employee?.otherName, employee?.lastName].map((part) => String(part || '').trim()).filter(Boolean).join(' ')
export const initialsOf = (name) => {
    const words = String(name || '').split(/\s+/).filter(Boolean)
    return (words.length > 1 ? words[0][0] + words[words.length - 1][0] : (words[0] || '?').slice(0, 2)).toUpperCase()
}
export const isDismissed = (employee) => !!employee?.dismissalDate
export const showDate = (value) => {
    if (!value) return ''
    const date = new Date(/^\d{4}-\d{2}-\d{2}$/.test(value) ? `${value}T00:00:00` : value)
    return Number.isNaN(date.getTime()) ? String(value) : date.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })
}
export const naira = (value) => `₦${Number(value || 0).toLocaleString()}`

/** One past the highest number in use. IDs that are words are left out. */
export const nextEmployeeId = (employees) => String(employees.reduce((top, { i_d }) => (/^\d+$/.test(String(i_d)) ? Math.max(top, Number(i_d)) : top), 0) + 1)

const byText = (read) => (a, b) => String(read(a) ?? '').localeCompare(String(read(b) ?? ''), undefined, { numeric: true, sensitivity: 'base' })
const byId = byText((employee) => employee.i_d)

/** The columns of the list. `text` is what it is sorted by. */
export const LIST_COLUMNS = [
    { key: 'id', label: 'ID', text: (employee) => employee.i_d },
    { key: 'name', label: 'Employee', text: nameOf },
    { key: 'department', label: 'Department', text: (employee) => employee.department },
    { key: 'position', label: 'Position', text: (employee) => employee.position },
    { key: 'phone', label: 'Phone', text: (employee) => employee.phoneNo },
    { key: 'email', label: 'Email', text: (employee) => employee.email || employee.emailid },
    { key: 'hired', label: 'Hired', date: true, text: (employee) => employee.hiredDate },
    { key: 'dismissed', label: 'Dismissed', date: true, dismissed: true, text: (employee) => employee.dismissalDate },
    { key: 'reason', label: 'Reason', dismissed: true, text: (employee) => employee.dismissalReason },
]
export const FIRST_SORT = { key: 'id', down: true }

/** Pressing a heading: A to Z first, then the other way. */
export const nextSort = (sort, key) => (sort.key === key ? { key, down: !sort.down } : { key, down: false })

const inOrder = ({ key, down }) => {
    const { text } = LIST_COLUMNS.find((column) => column.key === key) || LIST_COLUMNS[0]
    const compare = byText(text)
    // Blanks go last whichever way the list runs, and so do IDs that are
    // words: they were not given out in order, so they are not the latest.
    const last = (employee) => { const value = String(text(employee) ?? '').trim(); return !value || (key === 'id' && !/^\d+$/.test(value)) ? 1 : 0 }
    return (a, b) => last(a) - last(b) || (down ? -compare(a, b) : compare(a, b)) || byId(a, b)
}

const blank = (value) => !String(value ?? '').trim()
/** What a record can be short of. */
export const MISSING = {
    photo: ['No photo', (employee) => blank(employee.profilePhotoId)],
    phone: ['No phone number', (employee) => blank(employee.phoneNo)],
    department: ['No department', (employee) => blank(employee.department)],
    position: ['No position', (employee) => blank(employee.position)],
    hired: ['No hired date', (employee) => blank(employee.hiredDate)],
    guarantor: ['No guarantor', (employee) => blank(employee.guarantorName)],
    guarantorPhoto: ['No guarantor photo', (employee) => blank(employee.guarantorPhotoId)],
}

export const NO_FILTERS = { department: '', position: '', gender: '', missing: '', from: '', to: '' }

const within = (value, from, to) => {
    if (!from && !to) return true
    const day = String(value || '').slice(0, 10)
    return !!day && (!from || day >= from) && (!to || day <= to)
}

/** The list on screen: one side, the search and the filters, in order. */
export const listEmployees = (employees, { side, query = '', sort = FIRST_SORT, ...filters }) => {
    const { department, position, gender, missing, from, to } = { ...NO_FILTERS, ...filters }
    const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean)
    const dismissed = side === 'dismissed'
    return employees
        .filter((employee) => isDismissed(employee) === dismissed
            && (!department || employee.department === department)
            && (!position || employee.position === position)
            && (!gender || String(employee.gender || '').toLowerCase() === gender.toLowerCase())
            && (!missing || MISSING[missing][1](employee))
            && within(dismissed ? employee.dismissalDate : employee.hiredDate, from, to))
        .filter((employee) => {
            const text = [employee.i_d, nameOf(employee), employee.lastName, employee.firstName, employee.department, employee.position, employee.phoneNo, employee.email, employee.emailid].filter(Boolean).join(' ').toLowerCase()
            return words.every((word) => text.includes(word))
        })
        .sort(inOrder(sort))
}
