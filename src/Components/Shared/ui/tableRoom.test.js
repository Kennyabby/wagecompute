import { render } from '@testing-library/react'
import { TableRoom } from './kit'

// On a phone each row is drawn as a card and a cell shows its column name only
// through data-label, so a table without its own labels gets them here.
test('a table with no labels of its own gets them from its headings', () => {
    const { container } = render(
        <TableRoom>
            <table className='ux-table'>
                <thead><tr><th>Run</th><th>Month</th><th><span className='hrm-sr'>Actions</span></th></tr></thead>
                <tbody>
                    <tr><td>2</td><td>December 2026</td><td><button type='button'>Open</button></td></tr>
                    <tr><td colSpan={3}>Nothing more</td></tr>
                    <tr><td>1</td><td>Seniors<div className='ux-note'>A note under the name</div></td><td /></tr>
                </tbody>
            </table>
        </TableRoom>,
    )
    const rows = container.querySelectorAll('tbody tr')
    expect([...rows[0].cells].map((cell) => cell.getAttribute('data-label'))).toEqual(['Run', 'Month', null])
    expect(rows[1].cells[0].hasAttribute('data-label')).toBe(false)
    expect(rows[2].cells[1].classList.contains('is-stack')).toBe(true)
    expect(rows[0].cells[1].classList.contains('is-stack')).toBe(false)
})

test('a table that names its own cells is left as it is', () => {
    const { container } = render(
        <TableRoom>
            <table className='ux-table'>
                <thead><tr><th>Name</th><th>Staff no.</th></tr></thead>
                <tbody><tr><td>Adaeze</td><td data-label='Staff no.'>1001</td></tr></tbody>
            </table>
        </TableRoom>,
    )
    const cells = container.querySelectorAll('tbody td')
    expect(cells[0].hasAttribute('data-label')).toBe(false)
    expect(cells[1].getAttribute('data-label')).toBe('Staff no.')
})
