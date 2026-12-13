import { findUsedReceipt, receiptNumbers, usedReceiptDetails } from './receiptMatch'
import { buildPaymentReceipts } from './paymentReceipts'

const row = (paymentReceipt, extra = {}) => ({ paymentReceipt, paymentPoint: 'moniepoint', paymentDate: '2026-12-01', ...extra })

describe('receipt numbers', () => {
  it('reads every way staff type more than one receipt', () => {
    expect(receiptNumbers('1829, 1830')).toEqual(['1829', '1830'])
    expect(receiptNumbers('3315/3316')).toEqual(['3315', '3316'])
    expect(receiptNumbers('41709/cash')).toEqual(['41709'])
    expect(receiptNumbers('1829 cash')).toEqual(['1829'])
    expect(receiptNumbers('cash(5000)')).toEqual([])
    expect(receiptNumbers('CASH')).toEqual([])
    expect(receiptNumbers('INV/2026/12')).toEqual(['inv/2026/12'])
    expect(receiptNumbers(undefined)).toEqual([])
  })

  it('finds a number that was really used at the same pay point', () => {
    expect(findUsedReceipt([row(1829)], '1829', 'moniepoint')).toBeTruthy()
    expect(findUsedReceipt([row('1829,1830')], '1830', 'moniepoint')).toBeTruthy()
    expect(findUsedReceipt([row(123)], '0123', 'moniepoint')).toBeTruthy()
    expect(findUsedReceipt([row(1829)], '1829', 'opay')).toBeUndefined()
  })

  it('does not flag a lower number than an earlier day used', () => {
    expect(findUsedReceipt([row(5000)], '1200', 'moniepoint')).toBeUndefined()
  })

  it('does not match two different receipts that are not plain numbers', () => {
    expect(findUsedReceipt([row('TRF-A1'), row(undefined), row('')], 'TRF-B2', 'moniepoint')).toBeUndefined()
    expect(findUsedReceipt([row('')], '1829,', 'moniepoint')).toBeUndefined()
  })

  it('tells long bank references apart', () => {
    const sales = [{ createdAt: 1, postingDate: '2026-12-01', recoveryList: [{ recoveryDate: '2026-12-01', recoveryPoint: 'bank', recoveryAmount: 5, recoveryReceipt: '100004261201093012345678901234' }] }]
    const rows = buildPaymentReceipts({ sales })
    expect(findUsedReceipt(rows, '100004261201093012345678901235', 'bank')).toBeUndefined()
    const used = findUsedReceipt(rows, '100004261201093012345678901234', 'bank')
    expect(usedReceiptDetails(used).voidReceipt).toBe('100004261201093012345678901234')
  })
})
