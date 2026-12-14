import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import ContextProvider from '../../Resources/ContextProvider'
import Employees from './Employees'

jest.mock('heic2any', () => jest.fn())
jest.mock('../../Resources/ClientServerAPIConn/API/fileCrudApi', () => ({ uploadFile: jest.fn() }))

const stored = { _id: '6650f0c2a1b2c3d4e5f60718', i_d: 'EMP-7', firstName: 'Ada', lastName: 'Obi', department: 'Admin', position: 'Clerk', salary: '50000', createdAt: 1 }

const mount = (overrides = {}, address = '/employees') => {
    const fetchServer = jest.fn(async () => ({ ok: true, err: false, updated: true }))
    const value = {
        storePath: () => {}, fetchServer, server: '', intervalPeriod: 3600000,
        company: 'demo', companyRecord: { status: 'admin', emailid: 'admin@test', permissions: [] },
        departments: [], centralCompany: null, positions: [], editAccess: { employees: true },
        employees: [stored], setEmployees: jest.fn(), getEmployees: jest.fn(),
        sales: [], purchase: [], expenses: [], accommodations: [],
        alert: '', alertState: '', alertTimeout: 0, actionMessage: '',
        setAlert: jest.fn(), setAlertState: jest.fn(), setAlertTimeout: jest.fn(), setActionMessage: jest.fn(), fileSrc: (id) => (id ? `/files/${id}` : ''),
        ...overrides,
    }
    const { container, unmount } = render(<MemoryRouter initialEntries={[address]}><ContextProvider.Provider value={value}><Employees /></ContextProvider.Provider></MemoryRouter>)
    return { fetchServer: value.fetchServer, value, container, unmount }
}

const editSalary = (amount, again = false) => {
    fireEvent.click(screen.getByRole('button', { name: again ? 'Edit' : 'Edit Ada Obi' }))
    fireEvent.click(screen.getByRole('tab', { name: 'HR Info' }))
    fireEvent.change(screen.getByLabelText('Salary (monthly, naira)'), { target: { value: amount } })
}

const updatesSent = (fetchServer) => fetchServer.mock.calls.filter(([, , endpoint]) => endpoint === 'updateOneDoc').map(([, body]) => body)

test('a changed salary is sent and reported as saved', async () => {
    const { fetchServer, value } = mount()
    editSalary('65000')
    fireEvent.click(screen.getByRole('button', { name: 'Save Employee' }))
    await waitFor(() => expect(updatesSent(fetchServer)).toHaveLength(1))
    const [body] = updatesSent(fetchServer)
    expect(body.prop[0]).toEqual({ i_d: 'EMP-7' })
    expect(body.prop[1].salary).toBe('65000')
    // The database id can never be part of a change.
    expect(body.prop[1]).not.toHaveProperty('_id')
    await waitFor(() => expect(value.setAlert).toHaveBeenCalledWith('Employee Details Updated Successfully!'))
})

test('saving again after Discard still leaves the database id out', async () => {
    const { fetchServer } = mount()
    editSalary('70000')
    fireEvent.click(screen.getByRole('button', { name: 'Discard' }))
    fireEvent.click(screen.getByRole('button', { name: 'Discard changes' }))
    editSalary('71000', true)
    fireEvent.click(screen.getByRole('button', { name: 'Save Employee' }))
    await waitFor(() => expect(updatesSent(fetchServer)).toHaveLength(1))
    expect(updatesSent(fetchServer)[0].prop[1]).not.toHaveProperty('_id')
    expect(updatesSent(fetchServer)[0].prop[1].salary).toBe('71000')
})

test('a save the server did not apply is not reported as a success', async () => {
    const { value } = mount({ fetchServer: jest.fn(async () => ({ ok: true, err: false, updated: false })) })
    editSalary('80000')
    fireEvent.click(screen.getByRole('button', { name: 'Save Employee' }))
    await screen.findByText(/No employee record with ID EMP-7 was found/)
    expect(value.setAlert).not.toHaveBeenCalledWith('Employee Details Updated Successfully!')
})

test('a refused save shows the reason the server gave', async () => {
    mount({ fetchServer: jest.fn(async () => ({ err: true, status: 500, mess: 'The change was not saved: write conflict' })) })
    editSalary('90000')
    fireEvent.click(screen.getByRole('button', { name: 'Save Employee' }))
    await screen.findByText('The change was not saved: write conflict')
})

test('after a save the list is read again from the server, not the old cached copy', async () => {
    const { value } = mount()
    editSalary('65000')
    fireEvent.click(screen.getByRole('button', { name: 'Save Employee' }))
    await waitFor(() => expect(value.getEmployees).toHaveBeenCalledWith('demo', null, false, true))
})

test('an employee with history is not removed from the list when the server refuses', async () => {
    const reason = 'Ada Obi cannot be deleted because they are named in sales.'
    const { value } = mount({ fetchServer: jest.fn(async () => ({ allowed: false, places: ['sales'], reason })) })
    fireEvent.click(screen.getByRole('button', { name: 'Edit Ada Obi' }))
    fireEvent.click(screen.getByRole('button', { name: 'Delete' }))
    await screen.findByText(reason)
    expect(screen.queryByRole('button', { name: 'Delete employee' })).toBe(null)
    expect(value.setEmployees).not.toHaveBeenCalled()
})

test('the list shows a photo where there is one, and initials when it fails or is missing', () => {
    const { container } = mount({ employees: [{ ...stored, profilePhotoId: 'photo-1' }, { i_d: 'EMP-8', firstName: 'Bola', lastName: 'Ade' }] })
    // The pictures are decoration beside the name, so no role or text finds them.
    // eslint-disable-next-line testing-library/no-container, testing-library/no-node-access
    const pictures = () => container.querySelectorAll('.ux-person img')
    expect(pictures()).toHaveLength(1)
    expect(pictures()[0].getAttribute('src')).toBe('/files/photo-1')
    fireEvent.error(pictures()[0])
    expect(pictures()).toHaveLength(0)
    expect(screen.getByText('AO')).toBeTruthy()
    expect(screen.getByText('BA')).toBeTruthy()
})

test('a deletion waits for the check, then for the person to confirm', async () => {
    const { fetchServer } = mount({ fetchServer: jest.fn(async (method, body, path) => (path === 'employees/deleteCheck' ? { allowed: true, places: [] } : { isRemoved: true })) })
    const asked = () => fetchServer.mock.calls.map(([, , path]) => path)
    fireEvent.click(screen.getByRole('button', { name: 'Edit Ada Obi' }))
    fireEvent.click(screen.getByRole('button', { name: 'Delete' }))
    expect(screen.getByRole('button', { name: 'Checking...' }).disabled).toBe(true)
    const confirm = await screen.findByRole('button', { name: 'Delete employee' })
    expect(asked()).not.toContain('removeDoc')
    fireEvent.click(confirm)
    await waitFor(() => expect(asked()).toContain('removeDoc'))
})

test('Import is offered only to people who can edit employees', () => {
    const { unmount } = mount({ companyRecord: { status: 'user', emailid: '5', permissions: ['employees'] }, editAccess: {} })
    expect(screen.queryByRole('button', { name: 'Import' })).toBe(null)
    expect(screen.getByRole('button', { name: 'Export' })).toBeTruthy()
    unmount()
    mount()
    expect(screen.getByRole('button', { name: 'Import' })).toBeTruthy()
})

test('someone who is not an admin is told pay is hidden, and cannot blank it', async () => {
    const { salary, ...withoutPay } = stored
    const { fetchServer } = mount({ companyRecord: { status: 'user', emailid: '5', permissions: ['edit_employees'] }, employees: [withoutPay] })
    fireEvent.click(screen.getByRole('button', { name: 'Edit Ada Obi' }))
    fireEvent.click(screen.getByRole('tab', { name: 'HR Info' }))
    expect(screen.queryByLabelText('Salary (monthly, naira)')).toBe(null)
    fireEvent.click(screen.getByRole('button', { name: 'Save Employee' }))
    await waitFor(() => expect(updatesSent(fetchServer)).toHaveLength(1))
    expect(updatesSent(fetchServer)[0].prop[1]).not.toHaveProperty('salary')
})

test('a link from another page opens the person it names, once', async () => {
    const { value } = mount({}, { pathname: '/employees', search: '?person=EMP-7', state: { from: 'Departments' } })
    expect(await screen.findByRole('button', { name: 'Back to Departments' })).toBeTruthy()
    expect(screen.getByRole('dialog', { name: 'Ada Obi' })).toBeTruthy()
    fireEvent.click(screen.getAllByRole('button', { name: 'Close' }).pop())
    expect(screen.queryByRole('dialog')).toBe(null)
    expect(value.setAlert).not.toHaveBeenCalled()
})
