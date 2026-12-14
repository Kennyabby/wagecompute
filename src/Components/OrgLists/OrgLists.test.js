import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter, Route, Routes, useLocation, useNavigate } from 'react-router-dom'
import ContextProvider from '../../Resources/ContextProvider'
import Departments from '../Departments/Departments'
import { FIRST_SORT, KINDS, listRows, missingNames, withPeople } from './orgLists'

const kind = KINDS.departments
const ID = (n) => `6650f0c2a1b2c3d4e5f6071${n}`
const entries = [
    { _id: ID(1), documentNo: 'DEP-0009', name: 'Kitchen', description: 'Hot food' },
    { _id: ID(2), documentNo: 'DEP-0010', name: 'Sales' },
    { _id: ID(3), name: 'sales ' },
    { _id: ID(4), documentNo: 'DEP-0002', name: 'Store' },
]
const employees = [
    { i_d: '1', firstName: 'Ada', lastName: 'Obi', department: 'KITCHEN ', position: 'Cook' },
    { i_d: '2', firstName: 'Bola', lastName: 'Ade', department: 'Kitchen', position: 'Cook', dismissalDate: '2026-01-01' },
    { i_d: '3', firstName: 'Chi', lastName: 'Eze', department: 'Sales', position: 'Cashier' },
    { i_d: '4', firstName: 'Dan', lastName: 'Uba', department: 'Security', position: 'Guard' },
    { i_d: '5', firstName: 'Efe', lastName: 'Oke', department: 'Garden', position: 'Guard', dismissalDate: '2026-01-01' },
]
const rows = withPeople(kind, entries, employees)
const names = (options) => listRows(kind, rows, options).map((row) => row.name)

test('people are matched whatever the capitals or stray spaces on their record', () => {
    const kitchen = rows.find((row) => row.name === 'Kitchen')
    expect(kitchen.here.map((person) => person.i_d)).toEqual(['1'])
    expect(kitchen.left.map((person) => person.i_d)).toEqual(['2'])
    expect(rows.filter((row) => row.twice).map((row) => row.id)).toEqual([ID(2), ID(3)])
})

test('the latest ID comes first, and entries without one last, either way', () => {
    expect(names({ sort: FIRST_SORT })).toEqual(['Sales', 'Kitchen', 'Store', 'sales'])
    expect(names({ sort: { key: 'id', down: false } })).toEqual(['Store', 'Kitchen', 'Sales', 'sales'])
})

test('the tabs, filters and search narrow the list', () => {
    expect(names({ tab: 'empty' })).toEqual(['Store'])
    expect(names({ other: 'Cashier' })).toEqual(['Sales', 'sales'])
    expect(names({ details: 'described' })).toEqual(['Kitchen'])
    expect(names({ query: 'ada obi' })).toEqual(['Kitchen'])
    expect(names({ from: '2030-01-01' })).toEqual([])
})

test('names on the records of people here that are not on the list are reported', () => {
    expect(missingNames(kind, entries, employees)).toEqual([{ name: 'Security', count: 1 }])
})

const Elsewhere = () => {
    const { pathname, search } = useLocation()
    const navigate = useNavigate()
    return <button type='button' onClick={() => navigate(-1)}>{pathname}{search}</button>
}

// Each test is a page opened afresh, with nothing kept from the one before.
beforeEach(() => window.history.replaceState(null, ''))

const mount = (answers = {}, overrides = {}) => {
    const fetchServer = jest.fn(async (method, body, path) => answers[path] || {})
    const value = {
        storePath: () => {}, fetchServer, server: '', intervalPeriod: 3600000, company: 'demo', companyRecord: { status: 'user', emailid: 'a@b.test' },
        departments: entries, setDepartments: jest.fn(), getDepartments: jest.fn(async () => true), positions: [], employees, setEmployees: jest.fn(), getEmployees: jest.fn(async () => true), enabledModules: ['departments', 'employees'],
        setAlert: jest.fn(), setAlertState: jest.fn(), setAlertTimeout: jest.fn(), fileSrc: () => '', ...overrides,
    }
    render(
        <MemoryRouter initialEntries={['/departments']}>
            <ContextProvider.Provider value={value}>
                <Routes><Route path='/departments' element={<Departments />} /><Route path='/employees' element={<Elsewhere />} /></Routes>
            </ContextProvider.Provider>
        </MemoryRouter>,
    )
    const sent = (path) => fetchServer.mock.calls.filter((call) => call[2] === path).map((call) => call[1])
    return { value, sent }
}

test('a rename says who it reaches, and sends only the id and the two fields', async () => {
    const { value, sent } = mount({ 'departments/save': { record: { ...entries[0], name: 'Main kitchen' }, moved: 2 } })
    fireEvent.click(screen.getByRole('button', { name: 'Edit Kitchen' }))
    fireEvent.change(screen.getByLabelText('Department name'), { target: { value: 'Main kitchen' } })
    expect(screen.getByText(/changes it for 2 people/)).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Save Department' }))
    await waitFor(() => expect(value.setAlert).toHaveBeenCalledWith('Department saved. 2 people moved to the new name.'))
    expect(sent('departments/save')).toEqual([{ id: ID(1), name: 'Main kitchen', description: 'Hot food' }])
    expect(value.getDepartments).toHaveBeenLastCalledWith('demo', true)
})

test('a refused save keeps what was typed and gives the reason', async () => {
    const { value } = mount({ 'departments/save': { err: true, mess: 'Store is already on the list with ID DEP-0002.' } })
    fireEvent.click(screen.getByRole('button', { name: 'Add Department' }))
    fireEvent.click(screen.getByRole('button', { name: 'Save Department' }))
    expect(screen.getByText('Enter the department name.')).toBeTruthy()
    fireEvent.change(screen.getByLabelText('Department name'), { target: { value: 'Store' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save Department' }))
    await screen.findByText(/already on the list with ID DEP-0002/)
    expect(screen.getByLabelText('Department name').value).toBe('Store')
    expect(value.setDepartments).not.toHaveBeenCalled()
})

test('one in use cannot be deleted; one that is not is deleted only once confirmed', async () => {
    const reason = 'Kitchen cannot be deleted because 1 person working here has it on their record.'
    const { sent } = mount({ 'departments/deleteCheck': { allowed: false, reason } })
    fireEvent.click(screen.getByRole('button', { name: 'Edit Kitchen' }))
    fireEvent.click(screen.getByRole('button', { name: 'Delete' }))
    await screen.findByText(reason)
    expect(screen.queryByRole('button', { name: 'Delete department' })).toBe(null)
    expect(sent('departments/delete')).toEqual([])
})

test('an unused one is deleted only after it is confirmed', async () => {
    const { value, sent } = mount({ 'departments/deleteCheck': { allowed: true, reason: '' }, 'departments/delete': { deleted: true } })
    fireEvent.click(screen.getByRole('button', { name: 'Edit Store' }))
    fireEvent.click(screen.getByRole('button', { name: 'Delete' }))
    const confirm = await screen.findByRole('button', { name: 'Delete department' })
    expect(sent('departments/delete')).toEqual([])
    fireEvent.click(confirm)
    await waitFor(() => expect(value.setAlert).toHaveBeenCalledWith('Department deleted.'))
    expect(sent('departments/delete')).toEqual([{ id: ID(4) }])
})

test('a heading sorts up, then down', () => {
    mount()
    const first = () => within(screen.getAllByRole('row')[1]).getByRole('button', { name: /^(?!Edit)/ }).textContent
    expect(first()).toBe('Sales')
    fireEvent.click(screen.getByRole('button', { name: 'Name' }))
    expect(first()).toBe('Kitchen')
    fireEvent.click(screen.getByRole('button', { name: 'Name' }))
    expect(first()).toBe('Store')
})

test('when the employees cannot be loaded the page says so and shows no false counts', async () => {
    mount({}, { employees: [], getEmployees: jest.fn(async () => false) })
    await screen.findByText('The employees could not be loaded')
    expect(screen.queryByRole('tab', { name: /No one now/ })).toBe(null)
})

test('a person opens their record for those who may see it, and Back finds the same panel', async () => {
    mount({}, { companyRecord: { status: 'user', emailid: 'a@b.test', permissions: ['departments', 'employees'] } })
    fireEvent.click(screen.getByRole('button', { name: 'Kitchen' }))
    fireEvent.click(screen.getByRole('tab', { name: 'Left (1)' }))
    fireEvent.click(screen.getByRole('button', { name: 'Bola Ade' }))
    fireEvent.click(screen.getByRole('button', { name: '/employees?person=2' }))
    expect(await screen.findByRole('dialog', { name: 'Kitchen' })).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Bola Ade' })).toBeTruthy()
})

test('without the Employees module a person is a name only', () => {
    mount({}, { companyRecord: { status: 'user', emailid: 'a@b.test', permissions: ['departments'] } })
    fireEvent.click(screen.getByRole('button', { name: 'Kitchen' }))
    expect(screen.getByText('Ada Obi')).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Ada Obi' })).toBe(null)
})
