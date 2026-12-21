// Every figure in the app shows at most 2 decimal places (owner decision,
// 21 Dec 2026). Number#toLocaleString allows 3 by default and most screens,
// exports and PDFs call it with no options, so the cap is set once here
// instead of at each of the 200-odd call sites, and new screens get it too.
//
// Left alone: percentages, whose default is already whole numbers, and any
// call that asks for 2 or fewer itself. A call that asks for more than 2 is
// brought down to 2.

const capOptions = (options) => {
    const opts = { ...(options || {}) }
    if (opts.style === 'percent' && opts.maximumFractionDigits === undefined) return opts
    if (opts.maximumFractionDigits === undefined || opts.maximumFractionDigits > 2) opts.maximumFractionDigits = 2
    if (opts.minimumFractionDigits !== undefined && opts.minimumFractionDigits > opts.maximumFractionDigits) {
        opts.minimumFractionDigits = opts.maximumFractionDigits
    }
    return opts
}

export const installTwoDecimals = () => {
    const original = Number.prototype.toLocaleString
    if (original.cappedAtTwo) return
    const capped = function toLocaleString(locales, options) {
        return original.call(this, locales, capOptions(options))
    }
    capped.cappedAtTwo = true
    // eslint-disable-next-line no-extend-native
    Object.defineProperty(Number.prototype, 'toLocaleString', { value: capped, writable: true, configurable: true })
}

export { capOptions }

installTwoDecimals()
