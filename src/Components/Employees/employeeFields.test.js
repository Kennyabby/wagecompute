import { initialsOf, listEmployees, nextEmployeeId } from './employeeFields'

const people = [
    { i_d: '2', firstName: 'Ada', lastName: 'Obi', department: 'Bar', position: 'Cashier' },
    { i_d: '10', firstName: 'Bola', lastName: 'Ade', department: 'Kitchen' },
    { i_d: '31', firstName: 'Chidi', lastName: 'Eze', department: 'Bar', dismissalDate: '2026-01-04' },
    { i_d: 'consultant', firstName: 'Dan', lastName: '', department: 'Admin' },
]
const ids = (options) => listEmployees(people, options).map((person) => person.i_d)

test('current and dismissed people are kept apart', () => {
    expect(ids({ side: 'current' })).toEqual(['2', '10', 'consultant'])
    expect(ids({ side: 'dismissed' })).toEqual(['31'])
})

test('a search matches names in any order, IDs and roles, within a department', () => {
    expect(ids({ side: 'current', query: 'obi ada' })).toEqual(['2'])
    expect(ids({ side: 'current', query: 'CASHIER' })).toEqual(['2'])
    expect(ids({ side: 'current', query: 'a', department: 'Kitchen' })).toEqual(['10'])
})

test('IDs sort as numbers', () => {
    expect(ids({ side: 'current', sort: 'id' }).slice(0, 2)).toEqual(['2', '10'])
})

test('the next ID follows the highest number, dismissed people included', () => {
    expect(nextEmployeeId(people)).toBe('32')
    expect(nextEmployeeId([])).toBe('1')
})

test('initials come from the first and last names', () => {
    expect(initialsOf('Ada Ngozi Obi')).toBe('AO')
    expect(initialsOf('')).toBe('?')
})
