import { canOpenPath, homePathOf, isModulePath, landingPathOf, openablePages } from './modulePages'

describe('default module after sign-in', () => {
    const enabled = ['dashboard', 'settings', 'inventory', 'business-central', 'journals']

    test('no default chosen keeps the usual behaviour', () => {
        expect(landingPathOf({ permissions: ['inventory'] }, enabled)).toBeNull()
    })

    test('a permitted default is where the user lands', () => {
        expect(landingPathOf({ permissions: ['inventory', 'business-central'], defaultModule: 'business-central' }, enabled)).toBe('/business-central')
    })

    test('a default the user lost permission for is ignored', () => {
        expect(landingPathOf({ permissions: ['inventory'], defaultModule: 'business-central' }, enabled)).toBeNull()
    })

    test('a default the workspace does not have is ignored', () => {
        expect(landingPathOf({ permissions: ['all'], defaultModule: 'payroll' }, enabled)).toBeNull()
    })

    test('admins holding everything can land on any enabled module', () => {
        expect(landingPathOf({ status: 'admin', permissions: ['all'], defaultModule: 'journals' }, enabled)).toBe('/journals')
        expect(landingPathOf({ status: 'admin', access: 'admin', permissions: [], defaultModule: 'journals' }, enabled)).toBe('/journals')
    })

    test('an admin the owner narrowed lands only where they still hold', () => {
        expect(landingPathOf({ status: 'admin', permissions: ['sales'], defaultModule: 'journals' }, enabled)).not.toBe('/journals')
    })

    test('journals opens with either the journals or the reports permission', () => {
        expect(openablePages({ permissions: ['reports'] }, ['reports']).map((page) => page.key)).toEqual(['journals'])
    })

    test('an unknown workspace module list leaves permissions to decide', () => {
        expect(openablePages({ permissions: ['sales'] }).map((page) => page.key)).toEqual(['sales'])
    })
})

describe('where a user is placed', () => {
    const enabled = ['dashboard', 'sales', 'pos', 'inventory', 'payroll']
    const staff = { status: 'user', permissions: ['dashboard', 'inventory', 'pos', 'sales', 'payroll'] }

    test('sign-in opens the default module, or the first one held', () => {
        expect(homePathOf({ ...staff, defaultModule: 'payroll' }, enabled)).toBe('/payroll')
        expect(homePathOf(staff, enabled)).toBe('/sales')
    })

    test('a user whose only module is not a usual first page still lands on it', () => {
        expect(homePathOf({ permissions: ['payroll'] }, enabled)).toBe('/payroll')
        expect(homePathOf({ permissions: [] }, enabled)).toBeNull()
        expect(homePathOf(null, enabled)).toBeNull()
    })

    test('every module held can be opened and the others cannot', () => {
        staff.permissions.forEach((key) => expect(canOpenPath(staff, `/${key}`)).toBe(true))
        expect(canOpenPath(staff, '/settings')).toBe(false)
        expect(canOpenPath({ permissions: ['reports'] }, '/reports')).toBe(true)
    })

    test('only module addresses count as modules', () => {
        expect(isModulePath('/sales?view=1')).toBe(true)
        expect(isModulePath('/profile')).toBe(false)
        expect(isModulePath('/')).toBe(false)
    })
})

describe('the HRM page', () => {
    test('opens for anyone on a workspace with HRM, whatever their basic permissions', () => {
        expect(openablePages({ permissions: [] }, ['dashboard', 'hrm-employees']).map((page) => page.key)).toEqual(['hrm'])
        expect(homePathOf({ permissions: [] }, ['dashboard', 'hrm-employees'])).toBe('/hrm')
        expect(canOpenPath({ permissions: [] }, '/hrm')).toBe(true)
    })

    test('never shows on a basic workspace, nor when the module list is unknown', () => {
        expect(openablePages({ permissions: ['all'] }, ['dashboard', 'employees', 'payroll']).some((page) => page.key === 'hrm')).toBe(false)
        expect(openablePages({ permissions: ['sales'] }).some((page) => page.key === 'hrm')).toBe(false)
    })
})
