import { layoutOfCompany, leadWith, orderNavGroups, wordFor } from './industryLayout'
import { homePathOf } from './modulePages'

const GROUPS = [
    ['', ['dashboard']],
    ['Selling', ['pos', 'delivery', 'sales', 'accommodations', 'folios']],
    ['Stock and spending', ['inventory', 'purchase', 'expenses']],
    ['People', ['employees', 'payroll']],
    ['System', ['settings']],
]

describe('industry layout', () => {
    it('without an industry, everything is exactly as before', () => {
        expect(layoutOfCompany({})).toBeNull()
        expect(layoutOfCompany({ industryGuide: { layout: null } })).toBeNull()
        expect(orderNavGroups(GROUPS, undefined)).toBe(GROUPS)
        expect(leadWith(['a', 'b'], [])).toEqual(['a', 'b'])
        expect(wordFor(null, 'folios', 'Folios')).toBe('Folios')
    })

    it('puts the named modules first, keeps the dashboard on top, and drops or adds nothing', () => {
        const ordered = orderNavGroups(GROUPS, ['purchase', 'expenses', 'folios'])
        expect(ordered.map(([title]) => title)).toEqual(['', 'Stock and spending', 'Selling', 'People', 'System'])
        expect(ordered[1][1]).toEqual(['purchase', 'expenses', 'inventory'])
        expect(ordered[2][1]).toEqual(['folios', 'pos', 'delivery', 'sales', 'accommodations'])
        expect(ordered.flatMap(([, names]) => names).sort()).toEqual(GROUPS.flatMap(([, names]) => names).sort())
        expect(leadWith(['trend', 'activity', 'operations'], ['operations', 'unknown'])).toEqual(['operations', 'trend', 'activity'])
    })

    it('renames only what the industry names', () => {
        const layout = { words: { folios: 'Student accounts', sales: ' ' } }
        expect(wordFor(layout, 'folios', 'Folios')).toBe('Student accounts')
        expect(wordFor(layout, 'sales', 'Sales')).toBe('Sales')
        expect(wordFor(layout, 'pos', 'POS')).toBe('POS')
    })

    it('starts a person on the industry first page they can open, never one they cannot', () => {
        const enabled = ['dashboard', 'sales', 'pos', 'accommodations', 'folios']
        const staff = { permissions: ['sales', 'pos', 'accommodations'] }
        expect(homePathOf(staff, enabled)).toBe('/sales')
        expect(homePathOf(staff, enabled, ['accommodations', 'pos'])).toBe('/accommodations')
        expect(homePathOf({ permissions: ['sales'] }, enabled, ['accommodations', 'pos'])).toBe('/sales')
        expect(homePathOf({ ...staff, defaultModule: 'pos' }, enabled, ['accommodations'])).toBe('/pos')
    })
})
