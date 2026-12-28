import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import ContextProvider from '../../Resources/ContextProvider'
import CustomerCreditSettings from './CustomerCreditSettings'

jest.mock('../Inventory/useWho', () => () => (login) => login)

const show = (fetchServer, isAdmin = true) => render(
    <ContextProvider.Provider value={{ fetchServer, server: 's', setAlert: jest.fn(), setAlertState: jest.fn(), setAlertTimeout: jest.fn() }}>
        <CustomerCreditSettings isAdmin={isAdmin} />
    </ContextProvider.Provider>,
)

describe('customer credit in Settings', () => {
    it('shows the switch as saved and turns it on through the credit route', async () => {
        let on = false
        const fetchServer = jest.fn(async (method, body, path) => {
            if (path === 'customer-credit/setFundsCheck') { on = body.on; return { ok: true, mess: 'Customer funds check is on.' } }
            return { ok: true, fundsCheck: on, changedBy: on ? 'owner' : '', changedAt: on ? 1 : null, history: on ? [{ at: 1, by: 'owner', fundsCheck: true }] : [] }
        })
        show(fetchServer)
        const toggle = await screen.findByRole('switch')
        expect(toggle).not.toBeChecked()
        fireEvent.click(toggle)
        await waitFor(() => expect(fetchServer).toHaveBeenCalledWith('POST', { on: true }, 'customer-credit/setFundsCheck', 's'))
        await waitFor(() => expect(screen.getByRole('switch')).toBeChecked())
        expect(screen.getByText(/Turned on by owner/)).toBeInTheDocument()
    })

    it('loads nothing for someone who is not an admin', () => {
        const fetchServer = jest.fn()
        show(fetchServer, false)
        expect(screen.getByText(/Only a workspace admin/)).toBeInTheDocument()
        expect(fetchServer).not.toHaveBeenCalled()
    })
})
