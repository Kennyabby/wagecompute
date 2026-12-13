// The items to reorder, from the server's own list (GET
// /purchase/recommendReorders), which Epsilon's suggestions also come from.
// The dashboard and the notifications both show it and the server works it
// out from the whole of the stock ledger, so one answer serves both.

let held = { key: '', at: 0, rows: null, asking: null }

/** Resolves to the rows. Throws an error with `denied` set when not allowed. */
export const readLowStock = (fetchServer, server, company, { location = '', maxAge = 0 } = {}) => {
    const key = `${company}|${location}`
    if (held.key === key) {
        if (held.asking) return held.asking
        if (held.rows && Date.now() - held.at < maxAge) return Promise.resolve(held.rows)
    }
    const query = location ? `?location=${encodeURIComponent(location)}` : ''
    const asking = Promise.resolve(fetchServer('GET', {}, `purchase/recommendReorders${query}`, server)).then((resp) => {
        if (resp?.authorized === false || resp?.status === 403) throw Object.assign(new Error('Not allowed'), { denied: true })
        if (resp?.err || !resp?.ok) throw new Error(resp?.mess || 'Stock levels could not be checked.')
        // A product whose category the location does not stock is there
        // through a wrong stock entry, not a need. Epsilon leaves these out
        // of its purchase orders too.
        const rows = (Array.isArray(resp.recommendations) ? resp.recommendations : []).filter((row) => !row.categoryLooksOffForLocation)
        if (held.asking === asking) held = { key, at: Date.now(), rows, asking: null }
        return rows
    }).catch((error) => {
        if (held.asking === asking) held = { key: '', at: 0, rows: null, asking: null }
        throw error
    })
    held = { key, at: 0, rows: null, asking }
    return asking
}
