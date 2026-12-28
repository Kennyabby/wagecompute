import { render, screen, fireEvent, waitFor, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import CreditLimits from './CreditLimits'

jest.mock('../Inventory/useWho', () => () => (login) => login)

const show = (props) => render(<MemoryRouter><CreditLimits say={jest.fn()} {...props} /></MemoryRouter>)

const overview = (over = {}) => ({
    ok: true,
    fundsCheck: true,
    maySwitch: false,
    mayAsk: true,
    customers: [
        { customerId: 'c1', customerNo: 'CUS-00001', name: 'Acme Stores', onAccount: 100, committed: 100, available: 0, creditOn: true, creditLimit: 500, approvedBy: 'boss' },
        { customerId: 'c2', customerNo: 'CUS-00002', name: 'Zenith Foods', onAccount: -50, committed: 0, available: -50, creditOn: false, creditLimit: 0, waiting: 'CCR-00002' },
    ],
    requests: [
        { _id: 'r2', requestNo: 'CCR-00002', status: 'requested', reason: 'Bigger orders', requestedBy: 'clerk', requestedAt: 1, approvals: [], lines: [{ customerId: 'c2', customerNo: 'CUS-00002', customerName: 'Zenith Foods', enabled: true, limit: 900 }], canDecide: true, canWithdraw: false },
        { _id: 'r1', requestNo: 'CCR-00001', status: 'approved', reason: 'Regular buyer', requestedBy: 'clerk', requestedAt: 1, approvals: [], lines: [{ customerId: 'c1', customerNo: 'CUS-00001', customerName: 'Acme Stores', enabled: true, limit: 500 }], canDecide: false, canWithdraw: false },
    ],
    ...over,
})

describe('credit limits screen', () => {
    it('shows the check, the figures and the waiting request, and tells non-admins who turns it on', async () => {
        const ask = jest.fn(async () => overview())
        show({ ask })
        expect(await screen.findByText('Customer funds check')).toBeInTheDocument()
        expect(screen.queryByRole('switch')).toBeNull()
        expect(screen.queryByRole('link', { name: /Settings/ })).toBeNull()
        expect(screen.getByText(/A workspace admin turns it on in Settings, Customer credit/)).toBeInTheDocument()
        expect(screen.getAllByText(/Acme Stores/).length).toBeGreaterThan(0)
        expect(screen.getByText('CCR-00002')).toBeInTheDocument()
        expect(screen.getByRole('button', { name: /Ask for credit limits/ })).toBeInTheDocument()
        // Zenith already has a request waiting, so only Acme can be asked for.
        expect(screen.getAllByRole('button', { name: 'Ask for a limit' })).toHaveLength(1)
    })

    it('needs a note to turn a request down, and sends the decision to the server', async () => {
        const ask = jest.fn(async (path) => (path === 'customer-credit/decide' ? { ok: true, mess: 'Done.' } : overview()))
        show({ ask })
        fireEvent.click(await screen.findByRole('button', { name: 'Turn down' }))
        const dialog = await screen.findByRole('dialog')
        expect(within(dialog).getByText('Why it is turned down')).toBeInTheDocument()
        fireEvent.change(within(dialog).getByRole('textbox'), { target: { value: 'Not yet' } })
        fireEvent.click(within(dialog).getByRole('button', { name: 'Turn down' }))
        await waitFor(() => expect(ask).toHaveBeenCalledWith('customer-credit/decide', { requestId: 'r2', approve: false, note: 'Not yet' }))
    })

    it('sends an admin to Settings for the switch, and shows a plain message when loading fails', async () => {
        const ask = jest.fn(async () => overview({ maySwitch: true }))
        const { unmount } = show({ ask })
        const link = await screen.findByRole('link', { name: /Settings, Customer credit/ })
        expect(link).toHaveAttribute('href', '/settings?view=credit')
        expect(screen.queryByRole('switch')).toBeNull()
        unmount()
        show({ ask: jest.fn(async () => ({ err: true, mess: 'Server is busy.' })) })
        expect(await screen.findByText(/Server is busy/)).toBeInTheDocument()
    })
})
