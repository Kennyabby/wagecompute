import { render, screen, fireEvent, waitFor, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import ContextProvider from '../../Resources/ContextProvider'
import FrontOffice from './FrontOffice'

jest.mock('../Inventory/useWho', () => () => (login) => login)

const arriving = {
    _id: 'r1', reservationNo: 'RES-000001', guestId: 'G1', guestName: 'Ada Obi', roomNo: '1', typeId: 't1', typeName: 'Standard',
    arrival: '2026-12-31', departure: '2027-01-02', nights: 2, total: 20000, status: 'reserved', depositHeld: 5000, history: [], deposits: [],
}
const overview = (may) => ({
    ok: true, may, businessDay: '2026-12-31', arrivals: [arriving], departures: [], inHouse: [], rateRequests: [], lastAudit: null,
    types: [{ _id: 't1', name: 'Standard', rooms: ['1', '2'], baseRate: 10000 }], plans: [],
    rooms: [{ roomNo: '1', state: 'clean' }, { roomNo: '2', state: 'dirty' }],
    settings: { taxPct: 0, servicePct: 0 }, payMethods: ['cash', 'bank'], companies: [], guests: [{ i_d: 'G1', fullName: 'Ada Obi' }], staff: [],
})
const everything = { reservations: true, checkInOut: true, audit: true, housekeeping: true, overrideRate: false, setup: false, folios: true }

const show = (may) => {
    const fetchServer = jest.fn(async (method, body, path) => {
        if (path === 'front-office/overview') return overview(may)
        if (path === 'front-office/reservations/get') return { ok: true, reservation: arriving, folio: null, lines: [] }
        if (path === 'front-office/check-in') return { ok: true, mess: 'Ada Obi is in room 1.' }
        if (path === 'front-office/night-audit/preview') return { ok: true, day: '2026-12-30', realDay: '2026-12-31', nights: [], total: 0, arrivals: [arriving], departures: [] }
        if (path === 'front-office/night-audit/run') return { ok: true, mess: 'Night audit done.' }
        return { ok: false, err: true, mess: 'not expected' }
    })
    const value = { fetchServer, server: 's', company: 'acme', companyRecord: {}, setAlert: jest.fn(), setAlertState: jest.fn(), setAlertTimeout: jest.fn(), enabledModules: ['front-office', 'folios', 'accommodations'] }
    render(<MemoryRouter><ContextProvider.Provider value={value}><FrontOffice /></ContextProvider.Provider></MemoryRouter>)
    return fetchServer
}

beforeEach(() => window.sessionStorage.clear())

describe('Front office page', () => {
    it('hides New reservation, Night audit and Setup from someone with only the page', async () => {
        show({ reservations: false, checkInOut: false, audit: false, housekeeping: false, overrideRate: false, setup: false, folios: true })
        expect((await screen.findAllByText('RES-000001')).length).toBeGreaterThan(0)
        expect(screen.queryByRole('button', { name: /New reservation/ })).toBeNull()
        expect(screen.queryByRole('button', { name: /Night audit/ })).toBeNull()
        expect(screen.queryByRole('tab', { name: 'Setup' })).toBeNull()
    })

    it('checks a guest in with their ID document and the keys given', async () => {
        const fetchServer = show(everything)
        fireEvent.click((await screen.findAllByRole('button', { name: 'RES-000001' }))[0])
        fireEvent.click(await screen.findByRole('button', { name: 'Check in' }))
        const dialog = await screen.findByRole('dialog', { name: /Check in Ada Obi/ })
        fireEvent.change(within(dialog).getByLabelText('ID document', { exact: false }), { target: { value: 'Passport' } })
        fireEvent.change(within(dialog).getByLabelText('ID number', { exact: false }), { target: { value: 'A1234567' } })
        fireEvent.click(within(dialog).getByRole('button', { name: 'Check in' }))
        await waitFor(() => expect(fetchServer).toHaveBeenCalledWith('POST', expect.objectContaining({
            id: 'r1', roomNo: '1', idType: 'Passport', idNumber: 'A1234567', keys: 1,
        }), 'front-office/check-in', 's'))
    })

    it('lists arrivals still pending before night audit charges the nights', async () => {
        const fetchServer = show(everything)
        fireEvent.click(await screen.findByRole('button', { name: /Night audit/ }))
        const dialog = await screen.findByRole('dialog', { name: /Night audit for/ })
        expect(within(dialog).getByText(/RES-000001, Ada Obi/)).toBeInTheDocument()
        fireEvent.click(within(dialog).getByRole('button', { name: 'Charge the nights and close the day' }))
        await waitFor(() => expect(fetchServer).toHaveBeenCalledWith('POST', { day: '2026-12-30' }, 'front-office/night-audit/run', 's'))
    })
})
