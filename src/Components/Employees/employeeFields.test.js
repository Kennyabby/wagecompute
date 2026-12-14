import { initialsOf, listEmployees, nextEmployeeId, nextSort } from './employeeFields'

const people = [
    { i_d: '2', firstName: 'Ada', lastName: 'Obi', department: 'Bar', position: 'Cashier' },
    { i_d: '10', firstName: 'Bola', lastName: 'Ade', department: 'Kitchen' },
    { i_d: '31', firstName: 'Chidi', lastName: 'Eze', department: 'Bar', dismissalDate: '2026-01-04' },
    { i_d: 'consultant', firstName: 'Dan', lastName: '', department: 'Admin' },
]
const ids = (options) => listEmployees(people, options).map((person) => person.i_d)

test('current and dismissed people are kept apart', () => {
    expect(ids({ side: 'current' })).toEqual(['10', '2', 'consultant'])
    expect(ids({ side: 'dismissed' })).toEqual(['31'])
})

test('a search matches names in any order, IDs and roles, within a department', () => {
    expect(ids({ side: 'current', query: 'obi ada' })).toEqual(['2'])
    expect(ids({ side: 'current', query: 'CASHIER' })).toEqual(['2'])
    expect(ids({ side: 'current', query: 'a', department: 'Kitchen' })).toEqual(['10'])
})

test('the latest ID comes first, as a number, with IDs that are words at the end', () => {
    expect(ids({ side: 'current' })).toEqual(['10', '2', 'consultant'])
    expect(ids({ side: 'current', sort: { key: 'id', down: false } })).toEqual(['2', '10', 'consultant'])
})

test('a heading sorts A to Z, then the other way, with blanks last both times', () => {
    const up = nextSort({ key: 'id', down: true }, 'position')
    expect(up).toEqual({ key: 'position', down: false })
    expect(ids({ side: 'current', sort: up })[0]).toBe('2')
    const down = nextSort(up, 'position')
    expect(down.down).toBe(true)
    expect(ids({ side: 'current', sort: down })[0]).toBe('2')
    expect(ids({ side: 'current', sort: { key: 'name', down: true } })).toEqual(['consultant', '10', '2'])
})

test('filters narrow by position, missing details and dates', () => {
    const more = [{ i_d: '1', firstName: 'A', hiredDate: '2026-02-01', profilePhotoId: 'x' }, { i_d: '3', firstName: 'B', hiredDate: '2026-03-01' }, { i_d: '4', firstName: 'C' }]
    const found = (filters) => listEmployees(more, { side: 'current', ...filters }).map((person) => person.i_d)
    expect(ids({ side: 'current', position: 'Cashier' })).toEqual(['2'])
    expect(found({ missing: 'photo' })).toEqual(['4', '3'])
    expect(found({ missing: 'hired' })).toEqual(['4'])
    expect(found({ from: '2026-02-01', to: '2026-02-28' })).toEqual(['1'])
})

test('the next ID follows the highest number, dismissed people included', () => {
    expect(nextEmployeeId(people)).toBe('32')
    expect(nextEmployeeId([])).toBe('1')
})

test('initials come from the first and last names', () => {
    expect(initialsOf('Ada Ngozi Obi')).toBe('AO')
    expect(initialsOf('')).toBe('?')
})
