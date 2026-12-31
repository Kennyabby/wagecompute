import { render, screen, fireEvent, waitFor, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import ContextProvider from '../../Resources/ContextProvider'
import Controlled from './Controlled'

jest.mock('../Inventory/useWho', () => () => (login) => login)

const products = [
    { i_d: 'P1', name: 'Codeine syrup', type: 'goods' },
    { i_d: 'P2', name: 'Tramadol 50mg', type: 'goods' },
    { i_d: 'S1', name: 'Consultation', type: 'service' },
]
const row = { _id: 'm1', postingDate: '2026-12-30', productId: 'P1', product: 'Codeine syrup (P1)', registerClass: 'Schedule 2', movement: 'Shipment', place: 'shop', quantity: -1, balance: 9, by: 'cashier', document: 'ORD-7', opens: 'pos', reference: 'RX-55', prescriber: 'Dr Okafor' }

const show = (may) => {
    const fetchServer = jest.fn(async (method, body, path) => {
        if (path === 'controlled/overview') return { ok: true, classes: ['Schedule 2'], products: [{ productId: 'P1', name: 'Codeine syrup', registerClass: 'Schedule 2' }], changes: [], may }
        if (path === 'controlled/register') return { ok: true, from: '2026-12-01', to: '2026-12-31', rows: [row], products: [{ productId: 'P1', name: 'Codeine syrup', registerClass: 'Schedule 2', closing: 9 }] }
        if (path === 'controlled/products/set') return { ok: true, mess: 'Marked.' }
        return { ok: false, err: true, mess: 'not expected' }
    })
    const value = { fetchServer, server: 's', company: 'acme', companyRecord: { permissions: ['controlled', 'pos'] }, products, getProducts: jest.fn(), setAlert: jest.fn(), setAlertState: jest.fn(), setAlertTimeout: jest.fn(), enabledModules: ['controlled', 'pos', 'inventory'] }
    render(<MemoryRouter><ContextProvider.Provider value={value}><Controlled /></ContextProvider.Provider></MemoryRouter>)
    return fetchServer
}

beforeEach(() => window.sessionStorage.clear())

describe('Controlled products page', () => {
    it('shows each register movement with its prescription', async () => {
        show({ manage: false, sell: false })
        expect(await screen.findByText('RX-55')).toBeInTheDocument()
        expect(screen.getByText('Dr Okafor')).toBeInTheDocument()
        expect(screen.getByRole('button', { name: 'ORD-7' })).toBeInTheDocument()
        expect(screen.queryByRole('tab', { name: 'Classes' })).toBeNull()
    })

    it('hides the mark buttons from someone who cannot manage', async () => {
        show({ manage: false, sell: true })
        fireEvent.click(await screen.findByRole('tab', { name: 'Controlled products' }))
        expect(await screen.findAllByText(/Codeine syrup/)).not.toHaveLength(0)
        expect(screen.queryByRole('button', { name: /Mark a product/ })).toBeNull()
        expect(screen.queryByRole('button', { name: 'Remove the mark' })).toBeNull()
    })

    it('marks a product with its class and reason, offering only unmarked goods', async () => {
        const fetchServer = show({ manage: true, sell: true })
        fireEvent.click(await screen.findByRole('tab', { name: 'Controlled products' }))
        fireEvent.click(await screen.findByRole('button', { name: /Mark a product/ }))
        const dialog = await screen.findByRole('dialog', { name: 'Mark a product as controlled' })
        const pick = within(dialog).getByLabelText('Product')
        expect(within(pick).queryByText('Codeine syrup (P1)')).toBeNull()
        expect(within(pick).queryByText('Consultation (S1)')).toBeNull()
        fireEvent.change(pick, { target: { value: 'P2' } })
        fireEvent.change(within(dialog).getByLabelText('Why', { exact: false }), { target: { value: 'Pharmacist instruction' } })
        fireEvent.click(within(dialog).getByRole('button', { name: 'Mark as controlled' }))
        await waitFor(() => expect(fetchServer).toHaveBeenCalledWith('POST', { productId: 'P2', controlled: true, registerClass: 'Schedule 2', reason: 'Pharmacist instruction' }, 'controlled/products/set', 's'))
    })
})
