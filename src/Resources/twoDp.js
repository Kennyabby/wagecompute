// At most 2 decimal places for a figure (owner decision, 21 Dec 2026). Kept
// apart from twoDecimals.js so a module or test can use these without also
// changing how every number in the page formats.

/** A number to the cent. Anything else (text being typed, dates, blanks) is returned as it came. */
export const twoDp = (value) => (typeof value === 'number' && Number.isFinite(value)
    ? Math.round((value + Number.EPSILON) * 100) / 100
    : value)

/** Sheet rows, as arrays or as objects, with every number in them to the cent. */
export const twoDpRows = (rows) => (Array.isArray(rows)
    ? rows.map((row) => {
        if (Array.isArray(row)) return row.map(twoDp)
        if (row && typeof row === 'object' && !(row instanceof Date)) return Object.fromEntries(Object.entries(row).map(([key, value]) => [key, twoDp(value)]))
        return twoDp(row)
    })
    : rows)
