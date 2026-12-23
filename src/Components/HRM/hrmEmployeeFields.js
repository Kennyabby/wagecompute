// The HRM employee record, grouped as the profile shows it (plan E1). The
// server (wageserver/UserModule/HRM/hrmEmployees.js COLUMNS) checks every
// value again; these only draw the form.
import { STATUSES, SHIFT_TYPES } from './hrmShared'

const GENDERS = ['Male', 'Female']

export const GROUPS = [
    ['Identity', [
        { name: 'firstName', label: 'First name' },
        { name: 'lastName', label: 'Last name' },
        { name: 'otherName', label: 'Other name' },
        { name: 'gender', label: 'Gender', options: GENDERS },
        { name: 'dateOfBirth', label: 'Date of birth', type: 'date' },
        { name: 'phoneNo', label: 'Phone number', type: 'tel' },
        { name: 'email', label: 'Work email', type: 'email', hint: 'Setup links for their sign-in go here.' },
        { name: 'personalEmail', label: 'Personal email', type: 'email' },
        { name: 'emailid', label: 'Email ID', hint: 'A second sign-in ID, only if it is not the staff number.' },
        { name: 'address', label: 'Address', wide: true },
        { name: 'biometricId', label: 'Biometric ID', hint: 'The number the attendance device knows them by.' },
        { name: 'erpCode', label: 'ERP code' },
    ]],
    ['Placement', [
        { name: 'department', label: 'Department', list: 'departments', byName: true },
        { name: 'subDepartment', label: 'Sub department' },
        { name: 'position', label: 'Position', list: 'designations', byName: true },
        { name: 'level', label: 'Level', list: 'levels' },
        { name: 'housingLevel', label: 'Housing cost level', list: 'housingLevels', hint: 'Sets their rent relief for PAYE.' },
        { name: 'workLocation', label: 'Work location', list: 'locations', hint: 'Managers see only the people at their own locations.' },
        { name: 'city', label: 'City' },
        { name: 'company', label: 'Company' },
        { name: 'role', label: 'Role' },
    ]],
    ['Employment', [
        { name: 'hiredDate', label: 'Date joined', type: 'date' },
        { name: 'employmentStatus', label: 'Status', options: STATUSES, hint: 'Someone leaving is recorded with Record exit.' },
        { name: 'shiftType', label: 'Shift type', options: SHIFT_TYPES, hint: 'Sets which clock-in and clock-out times apply in attendance.' },
        { name: 'expectedWorkDays', label: 'Expected work days a month', type: 'number' },
    ]],
    ['Pay and bank', [
        { name: 'bank', label: 'Bank', list: 'banks', from: 'bankId' },
        { name: 'bankBranch', label: 'Bank branch' },
        { name: 'accountNo', label: 'Account number', inputMode: 'numeric' },
        { name: 'accountName', label: 'Account name' },
        { name: 'payeStart', label: 'PAYE from', type: 'date', hint: 'Blank means from their first payroll.' },
        { name: 'pensionStart', label: 'Pension from', type: 'date' },
        { name: 'companyPensionStart', label: 'Company pension from', type: 'date' },
    ], true],
    ['Guarantor', [
        { name: 'guarantorName', label: 'Full name' },
        { name: 'guarantorPhoneNo', label: 'Phone number', type: 'tel' },
        { name: 'guarantorRelationship', label: 'Relationship' },
        { name: 'guarantorAddress', label: 'Address', wide: true },
    ]],
]

export const ALL_FIELDS = GROUPS.flatMap(([, fields]) => fields)

/** The form's starting values from a record. */
export const formOf = (employee = {}) => Object.fromEntries(ALL_FIELDS.map((field) => [field.name, String(employee[field.from || field.name] ?? '')]))

/** Only what changed, so an edit never sends a field the person cannot change. */
export const changesOf = (before, form) => Object.fromEntries(Object.entries(form).filter(([name, value]) => String(before[name] ?? '') !== String(value ?? '')))

export const nameOf = (employee) => employee?.name || [employee?.firstName, employee?.lastName].filter(Boolean).join(' ') || `Employee ${employee?.i_d || ''}`.trim()
