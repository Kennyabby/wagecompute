import { render, screen, within } from '@testing-library/react'
import renderMarkdownLite from './markdownLite'

const show = (text) => render(<div>{renderMarkdownLite(text)}</div>)
const itemsIn = (list) => within(list).getAllByRole('listitem').map((li) => li.textContent)

describe('lists in Epsilon replies', () => {
    it('keeps a numbered list with blank lines between items as one list', () => {
        show('Do this:\n\n1. Add the category.\n\n1. Add each room.\n\n1. Save the links.')
        const lists = screen.getAllByRole('list')
        expect(lists).toHaveLength(1)
        expect(lists[0].tagName).toBe('OL')
        expect(itemsIn(lists[0])).toEqual(['Add the category.', 'Add each room.', 'Save the links.'])
    })
    it('keeps a bullet list with blank lines as one list', () => {
        show('- one\n\n- two\n- three')
        const lists = screen.getAllByRole('list')
        expect(lists).toHaveLength(1)
        expect(itemsIn(lists[0])).toEqual(['one', 'two', 'three'])
    })
    it('ends the list at other text, and a list picked up again keeps its number', () => {
        show('1. first\n2. second\n\nA note in between.\n\n3. third')
        const lists = screen.getAllByRole('list')
        expect(lists).toHaveLength(2)
        expect(lists[0]).not.toHaveAttribute('start')
        expect(lists[1]).toHaveAttribute('start', '3')
        expect(screen.getByText('A note in between.')).toBeInTheDocument()
    })
    it('does not join a numbered list and a bullet list', () => {
        show('1. one\n\n- dot')
        const [numbered, bullets] = screen.getAllByRole('list')
        expect(numbered.tagName).toBe('OL')
        expect(bullets.tagName).toBe('UL')
        expect(itemsIn(numbered)).toEqual(['one'])
        expect(itemsIn(bullets)).toEqual(['dot'])
    })
})
