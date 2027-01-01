import { fitsIndustry } from './industryFit'

const clinic = { industryGuide: { industry: 'healthcare' } }

test('a workspace without an industry keeps every part', () => {
    for (const company of [null, {}, { industryGuide: { industry: 'general' } }]) {
        const fit = fitsIndustry(company, ['dashboard'])
        expect(fit.chosen).toBe(false)
        expect(['link:accommodations', 'config:posSettings', 'dash:delivery'].every(fit.part)).toBe(true)
        expect(fit.permission('cancel_pos_order')).toBe(true)
        expect(fit.approval('accommodation')).toBe(true)
    }
})

test('a workspace with an industry keeps the parts its modules use', () => {
    const fit = fitsIndustry(clinic, ['clinic', 'inventory', 'hrm', 'sales'])
    expect(fit.part('link:accommodations')).toBe(false)
    expect(fit.part('config:posSettings')).toBe(false)
    expect(fit.part('link:payroll')).toBe(true)
    // A part nobody listed is shown, so a new one is never lost.
    expect(fit.part('link:something-new')).toBe(true)
    expect(fit.permission('override_accomodation')).toBe(false)
    expect(fit.permission('approve_posttransfer')).toBe(true)
    expect(fit.permission('imports')).toBe(true)
    expect(fit.approval('accommodation')).toBe(false)
})

test('rentals are for restaurants and hotels', () => {
    const of = (industry) => fitsIndustry({ industryGuide: { industry } }, ['pos', 'sales', 'inventory'])
    for (const [industry, wanted] of [['restaurants', true], ['hospitality', true], ['fuel', false], ['retail', false], ['general', true]]) {
        expect([industry, ...['dash:rentals', 'link:rentals', 'sales:rentals'].map(of(industry).part), of(industry).permission('allow_rental_posts')]).toEqual([industry, wanted, wanted, wanted, wanted])
    }
})

test('kitchens, restaurant tills, menus and VIP prices are for places that serve food', () => {
    const parts = ['sales:kitchen', 'pos:restaurant', 'receipts:kitchen', 'product:vip', 'product:menu']
    const of = (industry, modules = ['pos', 'sales', 'inventory']) => parts.map(fitsIndustry({ industryGuide: { industry } }, modules).part)
    for (const [industry, wanted] of [['restaurants', true], ['hospitality', true], ['retail', false], ['pharmacy', false], ['healthcare', false], ['general', true]]) {
        expect([industry, ...of(industry)]).toEqual([industry, ...parts.map(() => wanted)])
    }
    // A shop that adds the Kitchen module has a kitchen.
    expect(of('retail', ['pos', 'kitchen'])).toEqual(parts.map(() => true))
})

test('Order Delivery needs a till to take the orders', () => {
    const of = (industry, modules) => fitsIndustry({ industryGuide: { industry } }, modules)
    expect(of('distribution', ['sales', 'delivery', 'delivery-runs']).part('page:delivery')).toBe(false)
    expect(of('distribution', ['sales', 'delivery', 'pos']).part('dash:delivery')).toBe(true)
    expect(of('general', ['delivery']).part('page:delivery')).toBe(true)
    expect(of('distribution', ['sales', 'delivery']).permission('access_pos_deliveries')).toBe(false)
})

test('till settings and account links need a till', () => {
    const fit = fitsIndustry({ industryGuide: { industry: 'logistics' } }, ['delivery', 'delivery-runs', 'sales', 'inventory'])
    for (const name of ['till', 'link:orders', 'inventory:reconcile', 'config:offlineSyncLock']) expect([name, fit.part(name)]).toEqual([name, false])
    expect(['cancel_pos_order', 'override_pos_receipts', 'edit_pos_order'].some(fit.permission)).toBe(false)
    expect(fit.part('staffDebt')).toBe(true)
})
