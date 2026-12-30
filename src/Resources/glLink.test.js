import { glMissingText, glRecordId } from './glLink'

// The id shapes found on real ledger lines, by source.
test('takes the record id from every ledger sourceId shape', () => {
    const id = '64b7f0c2a1b2c3d4e5f60718'
    expect(glRecordId(id)).toBe(id)
    expect(glRecordId(`${id}-payment-${'a'.repeat(24)}-0`)).toBe(id)
    expect(glRecordId(`${id}-debt-3`)).toBe(id)
    expect(glRecordId(`${id}-recovery-1-2`)).toBe(id)
    expect(glRecordId(`${id}-overpayment`)).toBe(id)
    expect(glRecordId('MPN-2026-12-01')).toBe('MPN-2026-12-01')
    expect(glRecordId(undefined)).toBe('')
})

test('the missing message names the record', () => {
    expect(glMissingText('booking')).toMatch(/^The booking this ledger entry came from could not be found/)
})
