import { toggleModuleSelection, neededBy, neededByNote, withDependencies } from './moduleSelection'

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
