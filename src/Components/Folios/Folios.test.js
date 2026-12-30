import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import ContextProvider from '../../Resources/ContextProvider'
import Folios from './Folios'

jest.mock('../Inventory/useWho', () => () => (login) => login)

const folioRow = { _id: 'f1', folioNo: 'FOL-000001', kind: 'guest', holderName: 'Ada Obi', holderRef: 'Room 12', phone: '', customerName: '', balance: 300, charged: 300, settled: 0, creditLimit: 1000, available: 700, salesPoints: ['Bar'], openedBy: 'clerk', openedAt: 1, status: 'open' }
const overview = (may) => ({
    ok: true,
    may,
    folios: [folioRow],
    corrections: [],
    totals: { open: { count: 1, balance: 300 }, closed: { count: 0 } },
    payMethods: ['cash', 'pos'],
})
const detail = {
    ok: true,
    folio: folioRow,
    lines: [{ _id: 'l1', type: 'charge', description: 'Dinner', amount: 300, postingDate: '2026-12-30', at: 1, by: 'clerk', payments: [], source: { kind: 'pos', orderNumber: 'ORD-9' }, ledger: 'none' }],
    corrections: [],
}

const show = (may) => {
    const fetchServer = jest.fn(async (method, body, path) => {
        if (path === 'folios/overview') return overview(may)
        if (path === 'folios/get') return detail
        if (path === 'folios/charge') return { ok: true, mess: 'Charged.' }
        return { ok: false, err: true, mess: 'not expected' }
    })
    const value = { fetchServer, server: 's', company: 'acme', companyRecord: {}, setAlert: jest.fn(), setAlertState: jest.fn(), setAlertTimeout: jest.fn(), enabledModules: ['folios', 'pos'] }
    render(<MemoryRouter><ContextProvider.Provider value={value}><Folios /></ContextProvider.Provider></MemoryRouter>)
    return fetchServer
}

describe('Folios page', () => {
    it('lists the folios with Name (ID) and only shows Open a folio to those who may', async () => {
        show({ see: true, open: false, charge: true })
        expect(await screen.findByText('FOL-000001')).toBeInTheDocument()
        expect(screen.getByText('Ada Obi (Room 12)')).toBeInTheDocument()
        expect(screen.queryByRole('button', { name: /Open a folio/ })).toBeNull()
    })

    it('opens a folio, shows its lines and sends a charge to the server', async () => {
        const fetchServer = show({ see: true, open: true, charge: true })
        fireEvent.click(await screen.findByText('FOL-000001'))
        expect(await screen.findByText('Dinner')).toBeInTheDocument()
        expect(screen.getByText('With the order')).toBeInTheDocument()
        fireEvent.click(screen.getByRole('button', { name: 'Charge' }))
        fireEvent.change(screen.getByLabelText('Amount'), { target: { value: '50' } })
        fireEvent.change(screen.getByLabelText('What it is for'), { target: { value: 'Laundry' } })
        fireEvent.click(screen.getByRole('button', { name: 'Charge it' }))
        await waitFor(() => expect(fetchServer).toHaveBeenCalledWith('POST', expect.objectContaining({ folioId: 'f1', amount: 50, description: 'Laundry' }), 'folios/charge', 's'))
    })

    it('hides Take payment and Move balance from someone without those permissions', async () => {
        show({ see: true, open: false, charge: false, settle: false, transfer: false })
        fireEvent.click(await screen.findByText('FOL-000001'))
        expect(await screen.findByText('Dinner')).toBeInTheDocument()
        expect(screen.queryByRole('button', { name: 'Take payment' })).toBeNull()
        expect(screen.queryByRole('button', { name: 'Move balance' })).toBeNull()
        expect(screen.queryByRole('button', { name: 'Charge' })).toBeNull()
    })
})
