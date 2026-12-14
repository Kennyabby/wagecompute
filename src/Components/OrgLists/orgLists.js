// What the Departments and Positions pages know: which is which, who is in
// each entry, and how the list is searched, filtered and sorted.
//
// Employees carry the name of their department and position, typed over years,
// so names are matched whatever their capitals or stray spaces, the same way
// the server does (wageserver UserModule/Users/orgLists.js).
import { isDismissed, nameOf } from '../Employees/employeeFields'

export const KINDS = {
    departments: { path: 'departments', One: 'Department', one: 'department', many: 'departments', Many: 'Departments', field: 'department', other: 'position', Other: 'Position', others: 'positions' },
    positions: { path: 'positions', One: 'Position', one: 'position', many: 'positions', Many: 'Positions', field: 'position', other: 'department', Other: 'Department', others: 'departments' },
}

export const MAX_NAME = 80
export const MAX_DESCRIPTION = 500

const text = (value) => String(value ?? '').trim()
export const keyOf = (name) => text(name).toLowerCase().replace(/\s+/g, ' ')
export const idOf = (entry) => String(entry?._id || '')
export const countOf = (count, one, many) => `${count.toLocaleString()} ${count === 1 ? one : many}`
export const peopleText = (count) => countOf(count, 'person', 'people')

// Entries made before the date was kept still carry it in their database id.
const addedAt = (entry) => {
    if (entry.createdAt) return Number(entry.createdAt) || Date.parse(entry.createdAt) || 0
    const id = idOf(entry)
    return /^[0-9a-f]{24}$/i.test(id) ? parseInt(id.slice(0, 8), 16) * 1000 : 0
}

/** Each entry with the people in it, and whether its name is there twice. */
export const withPeople = (kind, entries, employees) => {
    const groups = new Map()
    ;(employees || []).forEach((person) => {
        const key = keyOf(person[kind.field])
        if (!key) return
        if (groups.has(key)) groups.get(key).push(person)
        else groups.set(key, [person])
    })
    const times = new Map()
    entries.forEach((entry) => times.set(keyOf(entry.name), (times.get(keyOf(entry.name)) || 0) + 1))
    return entries.map((entry) => {
        const key = keyOf(entry.name)
        const all = groups.get(key) || []
        return {
            id: idOf(entry),
            entry,
            documentNo: text(entry.documentNo),
            name: text(entry.name),
            description: text(entry.description),
            addedAt: addedAt(entry),
            here: all.filter((person) => !isDismissed(person)),
            left: all.filter(isDismissed),
            twice: !!key && times.get(key) > 1,
        }
    })
}

/** Names people working here carry that are not on the list: [{ name, count }]. */
export const missingNames = (kind, entries, employees) => {
    const known = new Set(entries.map((entry) => keyOf(entry.name)))
    const found = new Map()
    ;(employees || []).forEach((person) => {
        const key = keyOf(person[kind.field])
        if (!key || known.has(key) || isDismissed(person)) return
        const held = found.get(key) || { name: text(person[kind.field]).replace(/\s+/g, ' '), count: 0 }
        held.count += 1
        found.set(key, held)
    })
    return [...found.values()].sort((a, b) => b.count - a.count || a.name.localeCompare(b.name))
}

export const addedText = (row) => (row.addedAt ? new Date(row.addedAt).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : '')

/** The columns of the list. `value` is what it is sorted by. */
export const COLUMNS = [
    { key: 'id', label: 'ID', value: (row) => row.documentNo },
    { key: 'name', label: 'Name', value: (row) => row.name },
    { key: 'description', label: 'Description', value: (row) => row.description },
    { key: 'here', label: 'People now', number: true, value: (row) => row.here.length },
    { key: 'left', label: 'People who left', number: true, value: (row) => row.left.length },
    { key: 'added', label: 'Added', date: true, number: true, value: (row) => row.addedAt },
]
export const FIRST_SORT = { key: 'id', down: true }
export const NO_FILTERS = { other: '', details: '', from: '', to: '' }
export const DETAILS = {
    described: ['With a description', (row) => !!row.description],
    plain: ['No description', (row) => !row.description],
    noId: ['No ID', (row) => !row.documentNo],
    twice: ['Name on the list twice', (row) => row.twice],
}

const day = (time) => (time ? new Date(time).toLocaleDateString('en-CA') : '')

const inOrder = ({ key, down }) => {
    const { value, number } = COLUMNS.find((column) => column.key === key) || COLUMNS[0]
    const compare = number ? (a, b) => value(a) - value(b) : (a, b) => value(a).localeCompare(value(b), undefined, { numeric: true, sensitivity: 'base' })
    const last = (row) => (value(row) === '' ? 1 : 0)
    // Blanks go last either way. Where two are level, the latest added is first.
    return (a, b) => last(a) - last(b) || (down ? -compare(a, b) : compare(a, b)) || b.addedAt - a.addedAt || a.name.localeCompare(b.name)
}

/** The rows on screen: one tab, the search and the filters, in order. */
export const listRows = (kind, rows, { tab = 'all', query = '', sort = FIRST_SORT, ...filters }) => {
    const { other, details, from, to } = { ...NO_FILTERS, ...filters }
    const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean)
    const within = (row) => {
        if (!from && !to) return true
        const added = day(row.addedAt)
        return !!added && (!from || added >= from) && (!to || added <= to)
    }
    return rows
        .filter((row) => (tab === 'all' || (tab === 'used') === !!row.here.length)
            && (!other || row.here.some((person) => keyOf(person[kind.other]) === keyOf(other)))
            && (!details || DETAILS[details][1](row))
            && within(row))
        .filter((row) => {
            // A person's name or ID finds the entry they are in.
            const all = [row.documentNo, row.name, row.description, ...row.here.map((person) => `${nameOf(person)} ${person.i_d}`)].join(' ').toLowerCase()
            return words.every((word) => all.includes(word))
        })
        .sort(inOrder(sort))
}
