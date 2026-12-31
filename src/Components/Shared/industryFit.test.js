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
