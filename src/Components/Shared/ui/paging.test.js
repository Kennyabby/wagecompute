import { pageNumbers, pageOf } from './paging'

const rows = Array.from({ length: 45 }, (_, i) => i)

test('a page holds its own rows and says where they start', () => {
    expect(pageOf(rows, 2, 20)).toEqual({ page: 2, pages: 3, start: 20, rows: rows.slice(20, 40) })
    expect(pageOf(rows, 3, 20).rows).toEqual([40, 41, 42, 43, 44])
})

test('a page past the end falls back to the last one', () => {
    expect(pageOf(rows.slice(0, 40), 3, 20).page).toBe(2)
    expect(pageOf([], 4, 20)).toEqual({ page: 1, pages: 1, start: 0, rows: [] })
})

test('every row is on exactly one page', () => {
    const seen = [1, 2, 3, 4, 5].flatMap((page) => pageOf(rows, page, 10).rows)
    expect(seen).toEqual(rows)
})

test('page numbers stay short and always hold the ends and the open page', () => {
    expect(pageNumbers(2, 4)).toEqual([1, 2, 3, 4])
    expect(pageNumbers(1, 12)).toEqual([1, 2, 3, 4, 5, 0, 12])
    expect(pageNumbers(6, 12)).toEqual([1, 0, 5, 6, 7, 0, 12])
    expect(pageNumbers(12, 12)).toEqual([1, 0, 8, 9, 10, 11, 12])
    for (let pages = 1; pages < 30; pages += 1) {
        for (let page = 1; page <= pages; page += 1) {
            const shown = pageNumbers(page, pages)
            const real = shown.filter(Boolean)
            expect(shown.length).toBeLessThanOrEqual(7)
            expect(real).toEqual([...new Set(real)].sort((a, b) => a - b))
            expect(real).toEqual(expect.arrayContaining([1, page, pages]))
        }
    }
})
