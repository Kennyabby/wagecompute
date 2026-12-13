/** The rows of one page. A page past the end gives the last one, so deleting
 *  the only row of the last page does not leave an empty list. */
export const pageOf = (rows, page, size) => {
    const pages = Math.max(1, Math.ceil(rows.length / size))
    const at = Math.min(Math.max(1, page), pages)
    const start = (at - 1) * size
    return { page: at, pages, start, rows: rows.slice(start, start + size) }
}

/** First, last, and the pages beside the open one; 0 marks a gap. */
export const pageNumbers = (page, pages) => {
    if (pages <= 7) return Array.from({ length: pages }, (_, i) => i + 1)
    const first = Math.min(Math.max(2, page - 1), pages - 4)
    const last = Math.max(Math.min(pages - 1, page + 1), 5)
    const middle = Array.from({ length: last - first + 1 }, (_, i) => first + i)
    return [1, ...(first > 2 ? [0] : []), ...middle, ...(last < pages - 1 ? [0] : []), pages]
}
