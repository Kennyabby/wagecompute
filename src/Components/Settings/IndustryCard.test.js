import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import ContextProvider from '../../Resources/ContextProvider'
import IndustryCard from './IndustryCard'

const profiles = [
    { key: 'hospitality', name: 'Hotels & accommodation', group: 'hospitality', suggestedModules: ['accommodations', 'pos'], suggestedNames: ['Accommodations', 'POS'], categories: ['Room', 'Food'] },
    { key: 'nonprofit', name: 'Non-profit & NGO', group: 'care', suggestedModules: ['expenses'], suggestedNames: ['Expenses'], categories: [] },
]

const show = (fetchServer, industry = 'general', extra = {}) => render(
    <ContextProvider.Provider value={{ fetchServer, server: 's', company: 'acme', companyRecord: {}, ...extra }}>
        <IndustryCard guide={{ industry, profiles, hiddenSections: [] }} />
    </ContextProvider.Provider>,
)

describe('industry in Settings, Company Profile', () => {
    it('lists every industry with Something else first', () => {
        show(jest.fn())
        const options = screen.getAllByRole('option')
        expect(options[0]).toHaveTextContent('Something else')
        expect(options).toHaveLength(15)
    })

    it('shows what an industry brings and saves it with the starter categories', async () => {
        const refreshCentralCompany = jest.fn()
        const getSettings = jest.fn()
        const fetchServer = jest.fn(async () => ({ ok: true, industry: 'hospitality', added: ['Room'] }))
        show(fetchServer, 'general', { refreshCentralCompany, getSettings })
        const save = screen.getByRole('button', { name: 'Save industry' })
        expect(save).toBeDisabled()
        fireEvent.change(screen.getByLabelText('Industry'), { target: { value: 'hospitality' } })
        expect(screen.getByText('Accommodations, POS')).toBeInTheDocument()
        expect(screen.getByText('Room, Food')).toBeInTheDocument()
        expect(screen.getByRole('checkbox')).toBeChecked()
        fireEvent.click(save)
        await waitFor(() => expect(fetchServer).toHaveBeenCalledWith('POST', { industry: 'hospitality', addCategories: true }, 'company/industry', 's'))
        expect(await screen.findByText(/Added the product categories Room/)).toBeInTheDocument()
        expect(getSettings).toHaveBeenCalledWith('acme', {})
        expect(refreshCentralCompany).toHaveBeenCalled()
        expect(screen.getByRole('button', { name: 'Save industry' })).toBeDisabled()
    })

    it('going back to Something else sends general and adds nothing', async () => {
        const fetchServer = jest.fn(async () => ({ ok: true, industry: 'general', added: [] }))
        show(fetchServer, 'nonprofit')
        fireEvent.change(screen.getByLabelText('Industry'), { target: { value: '' } })
        expect(screen.getByText(/shows every Settings section/)).toBeInTheDocument()
        fireEvent.click(screen.getByRole('button', { name: 'Save industry' }))
        await waitFor(() => expect(fetchServer).toHaveBeenCalledWith('POST', { industry: 'general', addCategories: false }, 'company/industry', 's'))
    })

    it('shows the server refusal', async () => {
        const fetchServer = jest.fn(async () => ({ ok: false, err: true, mess: 'Only a workspace admin can choose the industry.' }))
        show(fetchServer)
        fireEvent.change(screen.getByLabelText('Industry'), { target: { value: 'nonprofit' } })
        fireEvent.click(screen.getByRole('button', { name: 'Save industry' }))
        expect(await screen.findByText('Only a workspace admin can choose the industry.')).toBeInTheDocument()
    })
})
