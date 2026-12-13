// Keeps technical errors off the screen. The server already does this
// (wageserver SystemModule/plainErrors.js, the same wording); this covers a
// server that has not been updated yet.

const UNREACHABLE = 'The server could not reach its database. Check the internet connection and try again.'
const FAILED = 'Something went wrong on the server. Try again, and contact support if it keeps happening.'
const CONNECTION = /ENOTFOUND|ECONN(REFUSED|RESET|ABORTED)|ETIMEDOUT|EAI_AGAIN|getaddrinfo|socket hang up|server selection|connection pool|PoolCleared|interrupted due to server monitor|mongodb(\+srv)?:\/\/|\.mongodb\.net/i
const TECHNICAL = /\bE11000\b|MongoServerError|PlanExecutor|is not a function|is not defined|is not iterable|Cannot (read|set) propert|undefined \(reading|node_modules|ENOENT/

export const plainError = (text) => {
    if (typeof text !== 'string') return text
    if (CONNECTION.test(text)) return UNREACHABLE
    return TECHNICAL.test(text) ? FAILED : text
}

/** A failed answer with its wording made fit to show. */
export const plainFailure = (body) => {
    const clean = { ...body };
    ['mess', 'message', 'error', 'detail', 'details'].forEach((field) => { if (typeof clean[field] === 'string') clean[field] = plainError(clean[field]) })
    return clean
}
