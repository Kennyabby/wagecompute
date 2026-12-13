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

export const SORTS = {
    name: ['Name, A to Z', (a, b) => nameOf(a).localeCompare(nameOf(b))],
    nameDown: ['Name, Z to A', (a, b) => nameOf(b).localeCompare(nameOf(a))],
    id: ['ID, lowest first', (a, b) => String(a.i_d).localeCompare(String(b.i_d), undefined, { numeric: true })],
    idDown: ['ID, highest first', (a, b) => String(b.i_d).localeCompare(String(a.i_d), undefined, { numeric: true })],
    hired: ['Hired, newest first', (a, b) => String(b.hiredDate || '').localeCompare(String(a.hiredDate || ''))],
    dismissed: ['Dismissed, newest first', (a, b) => String(b.dismissalDate || '').localeCompare(String(a.dismissalDate || ''))],
}

/** The list on screen: one side, the search and a department, in order. */
export const listEmployees = (employees, { side, query = '', department = '', sort = 'name' }) => {
    const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean)
    return employees
        .filter((employee) => isDismissed(employee) === (side === 'dismissed') && (!department || employee.department === department))
        .filter((employee) => {
            const text = [employee.i_d, nameOf(employee), employee.lastName, employee.firstName, employee.department, employee.position, employee.phoneNo, employee.email, employee.emailid].filter(Boolean).join(' ').toLowerCase()
            return words.every((word) => text.includes(word))
        })
        .sort(SORTS[sort]?.[1] || SORTS.name[1])
}
