import { render, screen, fireEvent } from '@testing-library/react'
import ContextProvider from '../../Resources/ContextProvider'
import ReceiptSettings from './ReceiptSettings'

const show = () => render(
    <ContextProvider.Provider value={{ settings: [], fetchServer: jest.fn(async () => ({ ok: true })), server: 'https://api.example.com', company: 'shop', companyRecord: {}, centralCompany: { name: 'Shop' }, getSettings: jest.fn(), setAlert: jest.fn(), setAlertState: jest.fn(), setAlertTimeout: jest.fn() }}>
        <ReceiptSettings isAdmin />
    </ContextProvider.Provider>,
)

describe('receipt designs page', () => {
    it('says the tills still print the saved design until the changes are saved', () => {
        show()
        expect(screen.queryByText('Not saved yet')).toBeNull()
        fireEvent.click(screen.getAllByRole('switch')[0])
        expect(screen.getByText('Not saved yet')).toBeInTheDocument()
        expect(screen.getAllByRole('button', { name: 'Save receipt designs' }).length).toBe(2)
    })
})

it('offers kitchen and bar slips only where food is served', () => {
    const tabs = (industry) => {
        const { unmount } = render(
            <ContextProvider.Provider value={{ settings: [], enabledModules: ['pos'], server: 'https://api.example.com', companyRecord: {}, centralCompany: { name: 'Shop', industryGuide: { industry } } }}>
                <ReceiptSettings isAdmin />
            </ContextProvider.Provider>,
        )
        const names = screen.getAllByRole('tab').map((tab) => tab.textContent)
        unmount()
        return names
    }
    expect(tabs('retail')).toEqual(['Payment receipt', 'Customer bill'])
    expect(tabs('restaurants')).toEqual(['Payment receipt', 'Customer bill', 'Kitchen slip', 'Bar slip'])
    expect(tabs('general')).toHaveLength(4)
})
