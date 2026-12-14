import { IoArrowDown, IoArrowUp } from 'react-icons/io5'
import './lists.css'

/** Pressing a heading: A to Z first, then the other way. */
export const nextSort = (sort, key) => (sort.key === key ? { key, down: !sort.down } : { key, down: false })

/** A column heading that sorts the list. column: { key, label }. */
export const SortHeading = ({ column, sort, onSort, className }) => {
    const on = sort.key === column.key
    return (
        <th className={className} aria-sort={on ? (sort.down ? 'descending' : 'ascending') : 'none'}>
            <button type='button' className='ux-heading' onClick={() => onSort(nextSort(sort, column.key))}>
                {column.label}
                {on && sort.down ? <IoArrowDown aria-hidden='true' /> : <IoArrowUp aria-hidden='true' className={on ? undefined : 'is-idle'} />}
            </button>
        </th>
    )
}

const wording = (column) => {
    if (column.key === 'id') return ['earliest first', 'latest first']
    if (column.date) return ['oldest first', 'newest first']
    if (column.number) return ['fewest first', 'most first']
    return ['A to Z', 'Z to A']
}

/** On a phone the headings are hidden, so the order is chosen here. */
export const SortSelect = ({ label, columns, sort, onSort }) => (
    <select className='ux-input ux-sort-select' aria-label={label} value={`${sort.key}|${sort.down ? 1 : 0}`} onChange={(event) => { const [key, down] = event.target.value.split('|'); onSort({ key, down: down === '1' }) }}>
        {columns.flatMap((column) => wording(column).map((text, down) => <option key={`${column.key}${down}`} value={`${column.key}|${down}`}>{column.label}, {text}</option>))}
    </select>
)
