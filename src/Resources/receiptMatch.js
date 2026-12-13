// Decides whether a receipt number has been used before at a pay point.
// Accommodation payments, debt recoveries and the POS all ask here.
//
// Numbers are compared as text. Number() turned every receipt with a letter
// in it into NaN, and those all matched each other; it also rounded long
// bank references until two different ones looked the same.

// "1829, 1830", "3315/3316", "41709/cash" and "1829 cash" are all typed for a
// payment that covers several receipts or is part cash. A slash separates
// receipts only when every part is a number, so a reference such as
// INV/2026/12 stays whole.
export const receiptNumbers = (value) => {
  if (value === null || value === undefined) return []
  return String(value)
    .split(',')
    .flatMap((part) => {
      const text = part.replace(/\bcash\b\s*(\([^)]*\))?/gi, ' ').replace(/^[\s/]+|[\s/]+$/g, '')
      const pieces = text.split('/').map((piece) => piece.trim())
      return pieces.length > 1 && pieces.every((piece) => /^\d+$/.test(piece)) ? pieces : [text]
    })
    .map((text) => text.replace(/\s+/g, ' ').trim().toLowerCase())
    .map((text) => (/^\d+$/.test(text) ? text.replace(/^0+/, '') : text))
    .filter((text) => text && !['-', 'undefined', 'null', 'nan'].includes(text))
}

// The earlier payment that already carries one of these receipt numbers at
// the same pay point, or undefined. A lower number than an earlier day's is
// not a reused one: receipt books and terminals run side by side.
export const findUsedReceipt = (paymentReceipts, receipt, payPoint) => {
  const entered = new Set(receiptNumbers(receipt))
  if (!entered.size) return undefined
  return (paymentReceipts || []).find((row) => (
    row.paymentPoint === payPoint
    && receiptNumbers(row.receiptText ?? row.paymentReceipt).some((number) => entered.has(number))
  ))
}

export const usedReceiptDetails = (row) => ({
  voidReceipt: row.receiptText ?? row.paymentReceipt,
  voidReceiptDate: row.paymentDate,
  voidReceiptPoint: row.paymentPoint,
  voidReceiptAmount: row.paymentAmount,
  voidReceiptModule: row.paymentModule,
  voidReceiptHandler: row.paymentHandler,
})
