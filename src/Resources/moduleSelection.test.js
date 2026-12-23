import { toggleModuleSelection, neededBy, neededByNote, withDependencies, freeModulesFor, desktopModules, replacedBy } from './moduleSelection'

const catalog = [
  { key: 'inventory', name: 'Inventory', deps: [] },
  { key: 'sales', name: 'Sales', deps: ['inventory'] },
  { key: 'pos', name: 'POS', deps: ['sales', 'inventory'] },
  { key: 'delivery', name: 'Delivery', deps: ['sales'] },
  { key: 'assets', name: 'Assets', deps: [] },
]

test('picking a module picks what it depends on', () => {
  expect(toggleModuleSelection(catalog, [], 'pos').sort()).toEqual(['inventory', 'pos', 'sales'])
})

test('a module another picked module needs cannot be taken off', () => {
  const selected = ['inventory', 'sales', 'pos']
  expect(toggleModuleSelection(catalog, selected, 'sales')).toEqual(selected)
  expect(toggleModuleSelection(catalog, selected, 'inventory')).toEqual(selected)
  expect(neededByNote(catalog, selected, 'sales')).toBe('Needed by POS')
})

test('needs are followed through other modules', () => {
  // Delivery needs Sales, which needs Inventory.
  expect(neededBy(catalog, ['inventory', 'sales', 'delivery'], 'inventory')).toEqual(['Sales', 'Delivery'])
})

test('once the module needing it is off, it can be taken off', () => {
  const withoutPos = toggleModuleSelection(catalog, ['inventory', 'sales', 'pos'], 'pos')
  expect(withoutPos).toEqual(['inventory', 'sales'])
  expect(toggleModuleSelection(catalog, withoutPos, 'sales')).toEqual(['inventory'])
})

test('a module nothing needs comes off with one click', () => {
  expect(toggleModuleSelection(catalog, ['assets', 'inventory'], 'assets')).toEqual(['inventory'])
  expect(neededByNote(catalog, ['assets'], 'assets')).toBe('')
})

test('withDependencies fills in a list', () => {
  expect(withDependencies(catalog, ['delivery']).sort()).toEqual(['delivery', 'inventory', 'sales'])
})

test('basic Payroll and HRM exclude each other: ticking one takes the other off', () => {
  const hr = [
    { key: 'payroll', deps: [], family: 'hr', variant: 'basic' },
    { key: 'hrm', deps: [], family: 'hr', variant: 'advanced' },
    { key: 'sales', deps: [] },
  ]
  expect(toggleModuleSelection(hr, ['payroll', 'sales'], 'hrm').sort()).toEqual(['hrm', 'sales'])
  expect(toggleModuleSelection(hr, ['hrm', 'sales'], 'payroll').sort()).toEqual(['payroll', 'sales'])
  expect(toggleModuleSelection(hr, ['payroll'], 'sales').sort()).toEqual(['payroll', 'sales'])
})

test('free modules follow the HR family picked, HRM stays off desktop, and HRM replaces Payroll', () => {
  const hr = [
    { key: 'dashboard', tier: 'free', deps: [] },
    { key: 'employees', tier: 'free', deps: [], family: 'hr', variant: 'basic' },
    { key: 'payroll', tier: 'standard', deps: [], family: 'hr', variant: 'basic' },
    { key: 'hrm-employees', tier: 'free', deps: [], family: 'hr', variant: 'advanced' },
    { key: 'hrm', tier: 'standard', deps: [], family: 'hr', variant: 'advanced' },
    { key: 'sales', tier: 'standard', deps: [] },
  ]
  expect(freeModulesFor(hr, ['sales']).map((m) => m.key)).toEqual(['dashboard', 'employees'])
  expect(freeModulesFor(hr, ['hrm']).map((m) => m.key)).toEqual(['dashboard', 'hrm-employees'])
  expect(desktopModules(hr).map((m) => m.key)).toEqual(['dashboard', 'employees', 'payroll', 'sales'])
  expect(replacedBy(hr, ['payroll', 'sales'], ['hrm'])).toEqual(['payroll'])
  expect(replacedBy(hr, ['payroll', 'sales'], ['sales'])).toEqual([])
})
