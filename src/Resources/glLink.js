// Opening the record a General Ledger line came from (Journals, Open in ...).
//
// A ledger line's sourceId is the record's _id for the record itself, but the
// lines for a booking's or rental's payments, a sale's debts and recoveries,
// and overpayments carry that _id with a suffix ("<id>-payment-<id>-0",
// "<id>-debt-2"). The pages compared the whole sourceId with the record's
// _id, so those links opened the module and found nothing. Every page now
// takes the record's id from here.

const OBJECT_ID = /^[0-9a-f]{24}/i

/** The id of the record a ledger line belongs to. */
export const glRecordId = (sourceId) => {
    const text = String(sourceId || '')
    const id = text.match(OBJECT_ID)
    return id ? id[0] : text
}

/** What to tell someone when the record a ledger link names is not there. */
export const glMissingText = (what) => `The ${what} this ledger entry came from could not be found. It may have been removed, or it was recorded under another workspace. Open entry in the General Ledger shows everything the entry itself holds.`
