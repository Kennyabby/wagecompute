import { render, screen, fireEvent, waitFor, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import ContextProvider from '../../Resources/ContextProvider'
import Kitchen from './Kitchen'

jest.mock('../Inventory/useWho', () => () => (login) => login)

const ticket = { key: 'ORD-1:Kitchen', orderNumber: 'ORD-1', station: 'Kitchen', table: 'T1', handlerId: 'cashier', salesPoint: 'kitchen', placedAt: Date.now() - 5 * 60e3, items: [{ productId: 'D1', name: 'Jollof rice', quantity: 2, note: 'No pepper' }], quantity: 2, state: 'new', added: false }
const products = [
    { i_d: 'D1', name: 'Jollof rice', type: 'goods', salesPrice: 3000, costPrice: 0 },
    { i_d: 'I1', name: 'Rice (kg)', type: 'goods', costPrice: 1000 },
]

const show = (may, recipes = []) => {
    const fetchServer = jest.fn(async (method, body, path) => {
        if (path === 'kitchen/board') return { ok: true, stations: ['Kitchen'], tickets: [ticket], servedCount: 0, may, now: Date.now() }
        if (path === 'kitchen/bump') return { ok: true, mess: 'Moved.' }
        if (path === 'kitchen/recipes') return { ok: true, recipes, stations: [{ name: 'Kitchen', categories: ['Food'] }], categories: ['Food'] }
        if (path === 'kitchen/recipes/save') return { ok: true, mess: 'Saved.' }
        if (path === 'kitchen/wastage/lines') return { ok: true, recipe: true, lines: [{ productId: 'I1', quantity: 1 }] }
        if (path === 'inventory/postDamage') return { ok: true, mess: 'Sent.' }
        return { ok: false, err: true, mess: 'not expected' }
    })
    const value = { fetchServer, server: 's', company: 'acme', products, getProducts: jest.fn(), wrhs: [{ name: 'kitchen' }], setAlert: jest.fn(), setAlertState: jest.fn(), setAlertTimeout: jest.fn(), enabledModules: ['kitchen', 'pos', 'inventory'] }
    render(<MemoryRouter><ContextProvider.Provider value={value}><Kitchen /></ContextProvider.Provider></MemoryRouter>)
    return fetchServer
}

beforeEach(() => window.sessionStorage.clear())

describe('Kitchen page', () => {
    it('shows tickets but no buttons or setup tabs to someone who only watches', async () => {
        show({ bump: false, recipes: false, wastage: false })
        expect(await screen.findByText('No pepper')).toBeInTheDocument()
        expect(screen.queryByRole('button', { name: 'Start cooking' })).toBeNull()
        expect(screen.queryByRole('tab', { name: 'Recipes' })).toBeNull()
        expect(screen.queryByRole('tab', { name: 'Wastage' })).toBeNull()
    })

    it('moves a ticket on', async () => {
        const fetchServer = show({ bump: true, recipes: false, wastage: false })
        fireEvent.click(await screen.findByRole('button', { name: 'Start cooking' }))
        await waitFor(() => expect(fetchServer).toHaveBeenCalledWith('POST', { orderNumber: 'ORD-1', station: 'Kitchen', to: 'cooking' }, 'kitchen/bump', 's'))
    })

    it('saves a recipe with what one portion uses', async () => {
        const fetchServer = show({ bump: false, recipes: true, wastage: false })
        fireEvent.click(await screen.findByRole('tab', { name: 'Recipes' }))
        fireEvent.click(await screen.findByRole('button', { name: /New recipe/ }))
        const dialog = await screen.findByRole('dialog', { name: 'New recipe' })
        fireEvent.change(within(dialog).getByLabelText('Dish'), { target: { value: 'D1' } })
        fireEvent.change(within(dialog).getByLabelText('Ingredient 1'), { target: { value: 'I1' } })
        fireEvent.change(within(dialog).getByLabelText('Quantity', { exact: false }), { target: { value: '0.5' } })
        fireEvent.click(within(dialog).getByRole('button', { name: 'Save recipe' }))
        await waitFor(() => expect(fetchServer).toHaveBeenCalledWith('POST', { productId: 'D1', notes: undefined, ingredients: [{ productId: 'I1', quantity: 0.5 }] }, 'kitchen/recipes/save', 's'))
    })

    it('lists saved recipes', async () => {
        show({ bump: false, recipes: true, wastage: false }, [{ productId: 'D1', dishName: 'Jollof rice', active: true, updatedBy: 'chef', versions: 0, cost: 500, price: 3000, foodCostPct: 16.67, lines: [{ productId: 'I1', name: 'Rice (kg)', quantity: 0.5, cost: 500 }] }])
        fireEvent.click(await screen.findByRole('tab', { name: 'Recipes' }))
        expect(await screen.findByText(/Jollof rice/)).toBeInTheDocument()
    })

    it('sends wastage of a dish to Inventory as its ingredients', async () => {
        const fetchServer = show({ bump: false, recipes: false, wastage: true })
        fireEvent.click(await screen.findByRole('tab', { name: 'Wastage' }))
        fireEvent.click(await screen.findByRole('button', { name: /Record wastage/ }))
        const dialog = await screen.findByRole('dialog', { name: 'Record wastage' })
        fireEvent.change(within(dialog).getByLabelText('What was wasted'), { target: { value: 'D1' } })
        fireEvent.change(within(dialog).getByLabelText('Quantity', { exact: false }), { target: { value: '2' } })
        fireEvent.click(within(dialog).getByRole('button', { name: 'Send the write-off' }))
        await waitFor(() => expect(fetchServer).toHaveBeenCalledWith('POST', { note: expect.objectContaining({ location: 'kitchen', reason: 'Damaged', lines: [{ productId: 'I1', quantity: 1 }], notes: 'Kitchen wastage: 2 x Jollof rice (D1), by its recipe.' }) }, 'inventory/postDamage', 's'))
    })
})
