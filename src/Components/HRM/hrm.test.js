import { changesOf, formOf, nameOf } from './hrmEmployeeFields'
import { hasRole, holds, naira, seesPay } from './hrmShared'
import { asSheet, readsAttendance, seesAttendanceTab } from './HrmAttendance'
import { monthLabel } from './hrmAttendancePdf'

describe('HRM employee form', () => {
    test('the bank is chosen by its id, and only changed fields are sent', () => {
        const record = { i_d: '31', firstName: 'Ngozi', bankId: 'b1', bankName: 'Guaranty Trust Bank', accountNo: '0123456789' }
        const form = formOf(record)
        expect(form.bank).toBe('b1')
        expect(changesOf(form, { ...form, city: 'Abuja' })).toEqual({ city: 'Abuja' })
        expect(changesOf(form, form)).toEqual({})
    })

    test('a person is named by the server name, then first and last name, then staff number', () => {
        expect(nameOf({ name: 'Ngozi Eze' })).toBe('Ngozi Eze')
        expect(nameOf({ firstName: 'Musa', lastName: 'Garba' })).toBe('Musa Garba')
        expect(nameOf({ i_d: '7' })).toBe('Employee 7')
    })
})

describe('what the signed-in person holds', () => {
    test('HR super admins hold everything; others what they were given', () => {
        expect(holds({ superAdmin: true, keys: [] }, 'user_management')).toBe(true)
        expect(holds({ keys: ['employee_management'] }, 'user_management')).toBe(false)
        expect(hasRole({ roles: ['hr_admin'] }, 'super_admin', 'hr_admin')).toBe(true)
        expect(seesPay({ keys: ['employee_management', 'document_upload'] })).toBe(false)
        expect(seesPay({ keys: ['payroll_read'] })).toBe(true)
    })

    test('money shows in naira with two places', () => {
        expect(naira(57800)).toBe('NGN 57,800.00')
        expect(naira('x')).toBe('-')
    })
})

describe('HRM attendance', () => {
    test('the tab shows for attendance permissions and manager templates, and not for an employee login', () => {
        expect(seesAttendanceTab({ keys: [], roles: ['employee'] })).toBe(false)
        expect(seesAttendanceTab({ keys: ['offsite_adjustment'], roles: [] })).toBe(true)
        expect(readsAttendance({ keys: [], roles: ['store_manager'] })).toBe(true)
        expect(readsAttendance({ keys: ['offsite_adjustment'], roles: [] })).toBe(false)
    })

    test('an export from the server becomes named columns, numbers kept as numbers', () => {
        const sheet = asSheet({ columns: ['Staff number', 'Total credit'], rows: [['7', 21.5], ['8', '']] })
        expect(sheet.columns).toEqual([{ name: 'c0', heading: 'Staff number', type: undefined }, { name: 'c1', heading: 'Total credit', type: 'number' }])
        expect(sheet.rows[0]).toEqual({ c0: '7', c1: 21.5 })
    })

    test('a month is named in words', () => {
        expect(monthLabel('2026-08')).toBe('August 2026')
        expect(monthLabel('')).toBe('')
    })
})

describe('page addresses', () => {
    const { HRM_ADDRESSES } = require('./HrmAddress')
    const { askedView } = require('./hrmShared')
    const TABS = ['dashboard', 'me', 'employees', 'approvals', 'lists', 'attendance', 'leave', 'payroll', 'loans', 'salary', 'access']

    test('every address opens a tab that exists', () => {
        Object.entries(HRM_ADDRESSES).forEach(([address, target]) => {
            expect([address, TABS.includes(target.split('/')[0])]).toEqual([address, true])
        })
        expect(HRM_ADDRESSES.payslips).toBe('payroll/payslips')
        expect(HRM_ADDRESSES.approvals).toBe('approvals')
        expect(HRM_ADDRESSES.security).toBe('access/security')
    })

    test('a view in the address counts only for the tab it names, and only when that tab shows it', () => {
        const views = [{ key: 'runs' }, { key: 'settings' }]
        window.history.replaceState(null, '', '/hrm?tab=attendance&view=settings')
        expect(askedView('payroll', views, 'runs')).toBe('runs')
        expect(askedView('attendance', [{ key: 'uploads' }, { key: 'settings' }], 'uploads')).toBe('settings')
        window.history.replaceState(null, '', '/hrm?tab=payroll&view=nothing')
        expect(askedView('payroll', views, 'runs')).toBe('runs')
        window.history.replaceState(null, '', '/hrm')
    })
})
