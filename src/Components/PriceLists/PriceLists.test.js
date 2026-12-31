import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import ContextProvider from '../../Resources/ContextProvider'
import PriceLists from './PriceLists'
import Ticket from '../PointOfSales/parts/Ticket'
import engine from '../../Resources/pricingEngine'

jest.mock('../Inventory/useWho', () => () => (login) => login)

const list = { _id: 'l1', listNo: 'PL-000001', name: 'Trade', scope: 'salesPoint', channels: ['pos'], customerIds: [], groupIds: [], salesPoints: ['Bar'], status: 'active', lineCount: 1, createdBy: 'boss', createdAt: 1, history: [] }
const request = { _id: 'r1', requestNo: 'PRQ-000001', docType: 'order', docNo: 'SO-000004', customerName: 'Acme', customerNo: 'C-1', lines: [{ productId: 'P1', name: 'Rice', price: 50, floor: 80, listPrice: 100 }], status: 'requested', requestedBy: 'rep', requestedAt: 1, approvals: [], canDecide: true, canWithdraw: false }
const overview = (may) => ({
    ok: true, may, lists: [list], promotions: [], groups: [], requests: [request], salesPoints: ['Bar'], categories: ['Food'], customers: [], products: [{ i_d: 'P1', name: 'Rice', salesPrice: 120 }],
})

const show = (may) => {
    const fetchServer = jest.fn(async (method, body, path) => {
        if (path === 'price-lists/overview') return overview(may)
        if (path === 'price-lists/request/decide') return { ok: true, mess: 'Approved.' }
        return { ok: false, err: true, mess: 'not expected' }
    })
    const value = { fetchServer, server: 's', company: 'acme', companyRecord: {}, setAlert: jest.fn(), setAlertState: jest.fn(), setAlertTimeout: jest.fn(), enabledModules: ['price-lists', 'business-partners'] }
    render(<MemoryRouter><ContextProvider.Provider value={value}><PriceLists /></ContextProvider.Provider></MemoryRouter>)
    return fetchServer
}

describe('Price lists page', () => {
    it('lists the price lists and hides the make buttons from someone without the permissions', async () => {
        show({ see: true, manageLists: false, managePromotions: false })
        expect(await screen.findByText('PL-000001')).toBeInTheDocument()
        expect(screen.queryByRole('button', { name: /New price list/ })).toBeNull()
        expect(screen.queryByRole('button', { name: /New promotion/ })).toBeNull()
    })

    it('shows the make buttons to those who may', async () => {
        show({ see: true, manageLists: true, managePromotions: true })
        expect(await screen.findByRole('button', { name: /New price list/ })).toBeInTheDocument()
        expect(screen.getByRole('button', { name: /New promotion/ })).toBeInTheDocument()
    })

    it('sends an approval for a pricing request', async () => {
        const fetchServer = show({ see: true })
        fireEvent.click(await screen.findByRole('tab', { name: /Pricing approvals/ }))
        fireEvent.click(await screen.findByRole('button', { name: 'Approve' }))
        fireEvent.click(screen.getAllByRole('button', { name: 'Approve' }).pop())
        await waitFor(() => expect(fetchServer).toHaveBeenCalledWith('POST', expect.objectContaining({ requestId: 'r1', approve: true }), 'price-lists/request/decide', 's'))
    })

    it('shows only the approvals tab to an approver outside the module', async () => {
        show({ see: false })
        expect(await screen.findByText('PRQ-000001')).toBeInTheDocument()
        expect(screen.queryByRole('tab', { name: 'Price lists' })).toBeNull()
    })
})

describe('Till ticket with prices', () => {
    it('takes the promotion off the line total and offers Change price only when passed', () => {
        const item = { i_d: 'P1', name: 'Rice', quantity: 3, salesPrice: 100, listNo: 'PL-000001', promoDiscount: 100, promoNo: 'PRM-000001' }
        const money = (v) => `N${Number(v).toFixed(2)}`
        const { rerender } = render(<Ticket items={[item]} priceOf={(i) => i.salesPrice} money={money} total={200} canAdd mayLower={() => true} onStep={() => {}} onType={() => {}} onRemove={() => {}} />)
        expect(screen.getAllByText('N200.00').length).toBeGreaterThan(0)
        expect(screen.getByText(/price list PL-000001; N100.00 off, promotion PRM-000001/)).toBeInTheDocument()
        expect(screen.queryByRole('button', { name: 'Change price' })).toBeNull()
        rerender(<Ticket items={[item]} priceOf={(i) => i.salesPrice} money={money} total={200} canAdd mayLower={() => true} onStep={() => {}} onType={() => {}} onRemove={() => {}} onPrice={() => {}} />)
        expect(screen.getByRole('button', { name: 'Change price' })).toBeInTheDocument()
    })

    it('prices a buy two get one free the same way the server does', () => {
        const promos = [{ promoNo: 'PRM-1', kind: 'buy_get', status: 'active', buyProductId: 'P1', buyQty: 2, getProductId: 'P1', getQty: 1, getPercent: 100 }]
        const [deal] = engine.promotionsFor([{ productId: 'P1', category: 'Food', quantity: 3, unitPrice: 100 }], promos, { salesPoint: 'Bar', moments: [engine.localMoment(new Date())] })
        expect(deal.discount).toBe(100)
    })
})
