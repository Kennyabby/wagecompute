import { fireEvent, render, screen } from '@testing-library/react'
import SessionNotice, { cardsPerPage, pageOfLists } from './SessionNotice'

const lines = (n, from = 0) => [...Array(n)].map((_, i) => ({ key: `o${from + i}`, main: `Table ${from + i}` }))

test('every card lands on exactly one page, under its own heading', () => {
    const lists = [{ title: 'A', lines: lines(5) }, { title: 'B', lines: lines(4, 5) }]
    const seen = [0, 1, 2].flatMap((page) => pageOfLists(lists, page, 4).flatMap((list) => list.lines.map((line) => line.key)))
    expect(seen).toEqual(lines(9).map((line) => line.key))
    expect(pageOfLists(lists, 1, 4).map((list) => [list.title, list.lines.length])).toEqual([['A', 1], ['B', 3]])
})

test('there is always at least one card to a page', () => {
    expect(cardsPerPage(320, 300)).toBe(1)
})

test('a long list is paged, and the person can close it', () => {
    const onClose = jest.fn()
    render(<SessionNotice notice={{ title: 'Stop', lists: [{ title: 'Orders', lines: lines(30) }], at: 1 }} onClose={onClose} />)
    expect(screen.getByText('Table 0')).toBeTruthy()
    expect(screen.queryByText('Table 29')).toBeNull()
    fireEvent.click(screen.getByText('Next'))
    expect(screen.queryByText('Table 0')).toBeNull()
    fireEvent.click(screen.getByText('Close'))
    expect(onClose).toHaveBeenCalled()
})
