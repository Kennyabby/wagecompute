import { render, screen, fireEvent, waitFor, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import ContextProvider from '../../Resources/ContextProvider'
import Forecourt from './Forecourt'

jest.mock('../Inventory/useWho', () => () => (login) => login)

const line = { nozzleId: 'n1', nozzleName: 'P1-A', tankId: 't1', tankName: 'Tank 1', location: 'station', productId: 'PMS', productName: 'Petrol', opening: 1000, gap: 0, closing: 1150, tests: [], parts: [{ price: 900, sold: 150 }], sold: 150, value: 135000 }
const base = {
    ok: true, settings: { tolerancePct: 0.5, toleranceLitres: 0 }, pumps: [{ _id: 'p1', name: 'Pump 1', active: true }],
    tanks: [{ _id: 't1', name: 'Tank 1', productId: 'PMS', productName: 'Petrol', location: 'station', capacity: 10000, table: [{ dip: 0, litres: 0 }, { dip: 100, litres: 10000 }], active: true, price: 900, bookStock: 7750, lastDip: { _id: 'd1', at: 5, day: '2026-12-31', dip: 77, litres: 7700 } }],
    nozzles: [{ _id: 'n1', name: 'P1-A', pumpId: 'p1', tankId: 't1', productId: 'PMS', reading: 1150, total: 150, meterMax: 0, active: true, openShiftId: null }],
    shifts: [{ _id: 's1', shiftNo: 'FSH-000001', employee: 'ada', wrh: 'station', status: 'closed', openedAt: 1, closedAt: 2, lines: [line], ringUp: null, history: [{ at: 1, by: 'ada', action: 'opened' }] }],
    dips: [
        { _id: 'd1', kind: 'dip', tankName: 'Tank 1', at: 5, day: '2026-12-31', dip: 77, litres: 7700, by: 'dipper' },
        { _id: 'v1', kind: 'delivery', deliveryNo: 'FDL-000001', tankId: 't1', tankName: 'Tank 1', at: 4, status: 'unlinked', before: { litres: 4750 }, after: { litres: 7700 }, measured: 2950, by: 'dipper' },
    ],
    prices: [{ _id: 'x', productId: 'PMS', productName: 'Petrol', at: 3, from: 850, to: 900, readings: [{ nozzleId: 'n1', nozzleName: 'P1-A', reading: 1100 }], by: 'manager' }],
    recons: [{ _id: 'r1', reconNo: 'WSR-000001', tankName: 'Tank 1', location: 'station', openingDip: { day: '2026-12-30' }, closingDip: { day: '2026-12-31' }, opening: 5000, delivered: 3000, sales: 250, expected: 7750, closing: 7700, variance: -50, tolerance: 1.25, within: false, status: 'requested', requestedBy: 'dipper', approvals: [], mayDecide: true }],
    sessions: [{ employee: 'ada', start: 1, wrh: 'station' }], places: ['station'], products: [{ productId: 'PMS', name: 'Petrol' }], fleet: true,
}
const show = (may, { expected = null, overview = {} } = {}) => {
    const fetchServer = jest.fn(async (method, body, path) => {
        if (path === 'forecourt/overview') return { ...base, ...overview, may }
        if (path === 'forecourt/shifts/check') return { ok: true, sessionOpen: true, openShifts: [], shifts: ['FSH-000001'], products: [{ productId: 'PMS', name: 'Petrol', metered: 150, rung: 30, unrung: 120 }], expected }
        if (path === 'forecourt/fleet/list') return { ok: true, month: '2026-12', folios: [{ _id: 'f1', folioNo: 'FOL-1', holderName: 'Haulage' }], vehicles: [{ _id: 'c1', plate: 'LAG 1', folioId: 'f1', folioNo: 'FOL-1', holderName: 'Haulage', drivers: ['Musa'], monthlyLimit: 10000, used: 6000, fills: 1, active: true }] }
        return { ok: true, mess: 'Done.' }
    })
    const value = { fetchServer, server: 's', company: 'acme', companyRecord: { permissions: ['forecourt', 'pos'] }, setAlert: jest.fn(), setAlertState: jest.fn(), setAlertTimeout: jest.fn(), enabledModules: ['forecourt', 'pos', 'inventory', 'folios'] }
    render(<MemoryRouter><ContextProvider.Provider value={value}><Forecourt /></ContextProvider.Provider></MemoryRouter>)
    return fetchServer
}
const sent = (fetchServer, path) => fetchServer.mock.calls.find((c) => c[2] === path)?.[1]
beforeEach(() => window.sessionStorage.clear())

describe('Forecourt page', () => {
    it('shows a reader every list and no buttons that change anything', async () => {
        show({})
        expect(await screen.findByText('135,000.00', { exact: false })).toBeInTheDocument()
        expect(screen.queryByRole('button', { name: /Open a shift/ })).toBeNull()
        expect(screen.queryByRole('tab', { name: 'Setup' })).toBeNull()
        fireEvent.click(screen.getByRole('tab', { name: 'Tanks and dips' }))
        expect(await screen.findByText('Needs its purchase')).toBeInTheDocument()
        expect(screen.queryByRole('button', { name: 'Link purchase' })).toBeNull()
        fireEvent.click(screen.getByRole('tab', { name: 'Prices' }))
        expect(await screen.findByText('P1-A at 1,100')).toBeInTheDocument()
    })

    it('rings up what the till missed, and keeps expected cash from someone who may not see it', async () => {
        const fetchServer = show({ meters: true })
        fireEvent.click(await screen.findByRole('button', { name: 'FSH-000001' }))
        expect(await screen.findByText('120 not rung up')).toBeInTheDocument()
        expect(screen.queryByText('Expected cash for fuel')).toBeNull()
        fireEvent.click(screen.getByRole('button', { name: 'Ring up the difference' }))
        await waitFor(() => expect(sent(fetchServer, 'forecourt/shifts/ringUp')).toMatchObject({ shiftId: 's1' }))
    })

    it('opens a shift with the readings of the ticked nozzles', async () => {
        const fetchServer = show({ meters: true })
        fireEvent.click(await screen.findByRole('button', { name: /Open a shift/ }))
        const dialog = await screen.findByRole('dialog', { name: 'Open a shift' })
        fireEvent.change(within(dialog).getByLabelText('Attendant'), { target: { value: 'ada|1' } })
        fireEvent.click(within(dialog).getByLabelText('P1-A, Petrol'))
        expect(within(dialog).getByLabelText('Meter of P1-A')).toHaveValue(1150)
        fireEvent.click(within(dialog).getByRole('button', { name: 'Open shift' }))
        await waitFor(() => expect(sent(fetchServer, 'forecourt/shifts/open')).toMatchObject({ employee: 'ada', sessionStart: 1, nozzles: [{ nozzleId: 'n1', reading: 1150, rolledOver: false }] }))
    })

    it('lets an approver decide a wet stock variance and see nothing else', async () => {
        const fetchServer = show({ approve: true }, { overview: { approverOnly: true, tanks: undefined, nozzles: undefined, shifts: undefined, dips: undefined, prices: undefined } })
        fireEvent.click(await screen.findByRole('button', { name: 'Approve' }))
        expect(screen.getAllByRole('tab')).toHaveLength(1)
        fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Save decision' }))
        await waitFor(() => expect(sent(fetchServer, 'forecourt/recons/decide')).toMatchObject({ id: 'r1', approve: true }))
    })

    it('reads the calibration table and lists fleet vehicles for whoever sets up', async () => {
        const fetchServer = show({ manage: true, meters: true, dips: true })
        fireEvent.click(await screen.findByRole('tab', { name: 'Fleet' }))
        expect(await screen.findByText('LAG 1')).toBeInTheDocument()
        fireEvent.click(screen.getByRole('tab', { name: 'Setup' }))
        fireEvent.click(await screen.findByRole('button', { name: /Add a tank/ }))
        const dialog = await screen.findByRole('dialog')
        const set = (label, value) => fireEvent.change(within(dialog).getByLabelText(label), { target: { value } })
        set('Name', 'Tank 2'); set('Product', 'PMS'); set('Place in Inventory', 'station'); set('Capacity in litres', '5000'); set('Calibration table', '0 0\n50, 5000\n')
        fireEvent.click(within(dialog).getByRole('button', { name: 'Save tank' }))
        await waitFor(() => expect(sent(fetchServer, 'forecourt/tanks/save')).toMatchObject({ name: 'Tank 2', capacity: 5000, table: [{ dip: 0, litres: 0 }, { dip: 50, litres: 5000 }] }))
    })
})
