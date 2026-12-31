import fs from 'fs'
import path from 'path'
import { settingsNote, setupOf, wordsOf } from './industryWords'
import { MODULE_PAGES } from './modulePages'

const company = (industry, nav = []) => ({ industryGuide: { industry, layout: { nav } } })
const industries = [...fs.readFileSync(path.join(__dirname, '../LandingPage/content/industries.js'), 'utf8').matchAll(/slug: '([^']+)'/g)].map((m) => m[1])

test('every industry has words for each Settings section and the dashboard', () => {
    expect(industries.length).toBeGreaterThanOrEqual(14)
    industries.forEach((key) => {
        expect(wordsOf(company(key))?.top).toBeTruthy()
        ;['employees', 'approvals', 'accounting', 'payroll', 'stock', 'receipts', 'credit'].forEach((view) => expect(settingsNote(company(key), view)).toBeTruthy())
        ;['warehouses', 'product_categories', 'uom', 'paymentMethods'].forEach((list) => expect(settingsNote(company(key), 'general', list)).toBeTruthy())
    })
})

test('a workspace without an industry is told nothing', () => {
    ;[null, {}, company('general')].forEach((one) => {
        expect(settingsNote(one, 'employees')).toBe('')
        expect(setupOf(one, ['clinic'])).toEqual([])
    })
})

test('the set-up list holds only the modules the workspace has, in menu order', () => {
    const list = setupOf(company('healthcare', ['clinic', 'folios']), ['folios', 'clinic', 'controlled']).map(([key]) => key)
    expect(list).toEqual(['clinic', 'folios', 'controlled'])
    const all = setupOf(company('healthcare'), MODULE_PAGES.map((page) => page.key))
    expect(all.every(([key]) => MODULE_PAGES.some((page) => page.key === key))).toBe(true)
})
