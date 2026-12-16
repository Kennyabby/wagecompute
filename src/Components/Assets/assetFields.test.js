import { assetRow, monthlyOf, plannedMonths, stateOf } from './assetFields'

const asset = { _id: 'a1', assetNo: 'AST-000001', name: 'Van', status: 'active', acquisitionCost: 1200, residualValue: 200, usefulLifeMonths: 10, depreciationMethod: 'straight-line', nextDepreciationDate: '2026-01-15', depreciated: 0 }

test('straight line spreads cost less residual over the life', () => {
    expect(monthlyOf(asset)).toBe(100)
})

test('a month never goes below the residual value', () => {
    expect(monthlyOf(asset, 950)).toBe(50)
    expect(monthlyOf(asset, 1000)).toBe(0)
})

test('manual and no depreciation work nothing out', () => {
    expect(monthlyOf({ ...asset, depreciationMethod: 'manual' })).toBe(0)
    expect(monthlyOf({ ...asset, depreciationMethod: 'none' })).toBe(0)
})

test('reducing balance charges the yearly rate on what is left', () => {
    expect(monthlyOf({ ...asset, depreciationMethod: 'reducing-balance', annualDepreciationRate: 12 }, 200)).toBe(10)
})

test('the planned months stop at the residual value', () => {
    const planned = plannedMonths(asset, 24)
    expect(planned).toHaveLength(10)
    expect(planned[9].bookValue).toBe(200)
    expect(planned[1].date).toBe('2026-02-15')
})

test('drafts plan nothing and show their state', () => {
    expect(plannedMonths({ ...asset, status: 'draft' })).toHaveLength(0)
    expect(stateOf({ status: 'posted' }).label).toBe('In use')
    expect(stateOf({ status: 'active', fullyDepreciated: true }).label).toBe('Written down')
})

test('a row names the vendor and custodian with their IDs', () => {
    const row = assetRow({ ...asset, vendorId: 'v1', supplier: 'Office World', vendorNo: 'VEN-00001', custodian: 'E1' }, { employees: [{ i_d: 'E1', firstName: 'Ada', lastName: 'Obi' }] })
    expect(row.vendor).toBe('Office World (VEN-00001)')
    expect(row.custodian).toBe('Ada Obi (E1)')
})
