import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import ContextProvider from '../../Resources/ContextProvider'
import Returns from './Returns'
import VoucherTender from '../PointOfSales/parts/VoucherTender'
import LoyaltyTender from '../PointOfSales/parts/LoyaltyTender'

jest.mock('../Inventory/useWho', () => () => (login) => login)

const ret = {
    _id: 'r1', returnNo: 'RET-000001', orderNumber: 'ORD-9', salesPoint: 'Bar', amount: 200, reason: 'Broken seal',
    refund: { method: 'cash' }, lines: [{ productId: 'P1', name: 'Rice', quantity: 2, unitPrice: 100, amount: 200, restock: 'stock', parts: [{ location: 'Bar', quantity: 2 }] }],
    status: 'requested', requestedBy: 'clerk', requestedAt: 1, approvals: [], history: [], canDecide: true, canWithdraw: false, canFinish: false, postingDate: '2026-12-31',
}
const voucher = { _id: 'v1', voucherNo: 'VCH-000001', code: '****-****-AB12', kind: 'gift', amount: 5000, balance: 3000, status: 'active', createdBy: 'boss', createdAt: 1 }
const overview = (may) => ({
    ok: true, may, returns: [ret], vouchers: may.see ? [voucher] : [], accounts: [],
    settings: { loyaltyOn: true, spendPerPoint: 100, pointValue: 1, refundApprovalAbove: 0 }, payMethods: ['cash', 'pos'],
})
const order = {
    ok: true,
    order: { orderNumber: 'ORD-9', salesPoint: 'Bar', total: 300, paidAt: 1, paidWith: ['cash'], voucher: null, loyalty: null, folio: null },
    lines: [{ productId: 'P1', name: 'Rice', sold: 3, delivered: 3, returnable: 3, unitPrice: 100 }],
    earlier: [], refunded: 0,
}

const show = (may) => {
    const fetchServer = jest.fn(async (method, body, path) => {
        if (path === 'returns/overview') return overview(may)
        if (path === 'returns/order/find') return order
        if (path === 'returns/tills') return { ok: true, tills: [{ employeeId: 'cashier', start: 5, wrh: 'Bar' }] }
        if (path === 'returns/return/save') return { ok: true, returnNo: 'RET-000002', mess: 'Saved.' }
        if (path === 'returns/return/decide') return { ok: true, mess: 'Approved.' }
        return { ok: false, err: true, mess: 'not expected' }
    })
    const value = { fetchServer, server: 's', company: 'acme', companyRecord: {}, setAlert: jest.fn(), setAlertState: jest.fn(), setAlertTimeout: jest.fn(), enabledModules: ['returns', 'pos'] }
    render(<MemoryRouter><ContextProvider.Provider value={value}><Returns /></ContextProvider.Provider></MemoryRouter>)
    return fetchServer
}

describe('Returns page', () => {
    it('hides New return and Sell a voucher from someone without the permissions', async () => {
        show({ see: true, process: false, issue: false })
        expect(await screen.findByText('RET-000001')).toBeInTheDocument()
        expect(screen.queryByRole('button', { name: /New return/ })).toBeNull()
        expect(screen.queryByRole('button', { name: /Sell a voucher/ })).toBeNull()
    })

    it('makes a return from the order, sending only what came back and why', async () => {
        const fetchServer = show({ see: true, process: true })
        fireEvent.click(await screen.findByRole('button', { name: /New return/ }))
        fireEvent.change(screen.getByLabelText('Order number', { exact: false }), { target: { value: 'ORD-9' } })
        fireEvent.click(screen.getByRole('button', { name: /Find the order/ }))
        fireEvent.change(await screen.findByLabelText('Quantity of Rice back'), { target: { value: '2' } })
        fireEvent.change(screen.getByLabelText('Why it came back', { exact: false }), { target: { value: 'Broken seal' } })
        // The only open till is picked for the cash.
        await screen.findByLabelText('Cash comes from the till of', { exact: false })
        fireEvent.click(screen.getByRole('button', { name: /Return and refund/ }))
        await waitFor(() => expect(fetchServer).toHaveBeenCalledWith('POST', expect.objectContaining({
            orderNumber: 'ORD-9', reason: 'Broken seal', lines: [{ productId: 'P1', quantity: 2, restock: 'stock' }], refund: { method: 'cash', till: { employeeId: 'cashier', start: 5, wrh: 'Bar' } },
        }), 'returns/return/save', 's'))
        const sent = fetchServer.mock.calls.find((call) => call[2] === 'returns/return/save')[1]
        expect(sent.amount).toBeUndefined()
        expect(sent.key).toBeTruthy()
    })

    it('sends an approval for a waiting refund', async () => {
        const fetchServer = show({ see: true })
        fireEvent.click(await screen.findByText('RET-000001'))
        fireEvent.click(await screen.findByRole('button', { name: 'Approve' }))
        fireEvent.click(screen.getAllByRole('button', { name: 'Approve' }).pop())
        await waitFor(() => expect(fetchServer).toHaveBeenCalledWith('POST', expect.objectContaining({ returnId: 'r1', approve: true }), 'returns/return/decide', 's'))
    })

    it('shows only the returns to an approver outside the module', async () => {
        show({ see: false })
        expect(await screen.findByText('RET-000001')).toBeInTheDocument()
        expect(screen.queryByRole('tab', { name: 'Vouchers' })).toBeNull()
        expect(screen.queryByRole('tab', { name: 'Loyalty' })).toBeNull()
    })
})

describe('Till voucher and points', () => {
    const withServer = (ui, fetchServer) => render(<ContextProvider.Provider value={{ fetchServer, server: 's' }}>{ui}</ContextProvider.Provider>)

    it('checks a voucher and offers no more than what is left to pay', async () => {
        const onChange = jest.fn()
        const fetchServer = jest.fn(async () => ({ ok: true, active: true, voucher: { voucherNo: 'VCH-000001', balance: 3000, status: 'active', expiresOn: '' } }))
        withServer(<VoucherTender remaining={1200} value={null} onChange={onChange} />, fetchServer)
        fireEvent.click(screen.getByRole('button', { name: 'Pay with a voucher' }))
        fireEvent.change(screen.getByLabelText('Voucher code', { exact: false }), { target: { value: 'abcd-efgh-jk23' } })
        fireEvent.click(screen.getByRole('button', { name: 'Check the voucher' }))
        await waitFor(() => expect(onChange).toHaveBeenCalledWith(expect.objectContaining({ voucherNo: 'VCH-000001', code: 'ABCDEFGHJK23', amount: '1200' })))
        expect(fetchServer).toHaveBeenCalledWith('POST', { code: 'ABCDEFGHJK23' }, 'returns/voucher/check', 's')
    })

    it('refuses an expired voucher', async () => {
        const onChange = jest.fn()
        const fetchServer = jest.fn(async () => ({ ok: true, active: true, voucher: { voucherNo: 'VCH-000002', balance: 3000, status: 'expired', expiresOn: '2026-01-01' } }))
        withServer(<VoucherTender remaining={1200} value={null} onChange={onChange} />, fetchServer)
        fireEvent.click(screen.getByRole('button', { name: 'Pay with a voucher' }))
        fireEvent.change(screen.getByLabelText('Voucher code', { exact: false }), { target: { value: 'ABCDEFGHJK23' } })
        fireEvent.click(screen.getByRole('button', { name: 'Check the voucher' }))
        expect(await screen.findByText(/expired on 2026-01-01/)).toBeInTheDocument()
        expect(onChange).not.toHaveBeenCalled()
    })

    it('offers to join loyalty when the phone number is new', async () => {
        const onChange = jest.fn()
        const fetchServer = jest.fn(async (method, body, path) => (path === 'returns/loyalty/find'
            ? { ok: true, active: true, rules: { pointValue: 1, spendPerPoint: 100 }, account: null }
            : { ok: true, account: { accountNo: 'LOY-000001', name: 'Ada', phone: '08031234567', points: 0, status: 'active' } }))
        withServer(<LoyaltyTender remaining={500} value={null} onChange={onChange} />, fetchServer)
        fireEvent.click(screen.getByRole('button', { name: 'Loyalty customer' }))
        fireEvent.change(screen.getByLabelText('Customer phone'), { target: { value: '08031234567' } })
        fireEvent.click(screen.getByRole('button', { name: 'Find the customer' }))
        fireEvent.change(await screen.findByLabelText('Customer name'), { target: { value: 'Ada' } })
        fireEvent.click(screen.getByRole('button', { name: 'Join loyalty' }))
        await waitFor(() => expect(onChange).toHaveBeenCalledWith(expect.objectContaining({ accountNo: 'LOY-000001', pointValue: 1, use: '' })))
    })
})
