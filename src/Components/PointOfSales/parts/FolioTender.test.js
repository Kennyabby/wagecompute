import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import ContextProvider from '../../../Resources/ContextProvider'
import FolioTender from './FolioTender'

const show = (fetchServer, props = {}) => {
    const onChange = jest.fn()
    const utils = render(
        <ContextProvider.Provider value={{ fetchServer, server: 's' }}>
            <FolioTender wrh='Bar' remaining={500} value={null} onChange={onChange} {...props} />
        </ContextProvider.Provider>,
    )
    return { onChange, ...utils }
}

describe('Charge to folio on the till', () => {
    beforeEach(() => window.localStorage.clear())

    it('looks up folios for this sales point and puts what is left of the limit on the picked one', async () => {
        const fetchServer = jest.fn(async () => ({ ok: true, folios: [
            { folioNo: 'FOL-000001', holderName: 'Ada Obi', holderRef: 'Room 12', balance: 100, available: 200 },
            { folioNo: 'FOL-000002', holderName: 'Full Tab', holderRef: '', balance: 900, available: 0 },
        ] }))
        const { onChange } = show(fetchServer)
        fireEvent.click(screen.getByRole('button', { name: 'Charge to folio' }))
        await waitFor(() => expect(fetchServer).toHaveBeenCalledWith('POST', { search: '', salesPoint: 'Bar' }, 'folios/lookup', 's'))
        expect(await screen.findByText('Limit reached')).toBeInTheDocument()
        expect(screen.getByRole('button', { name: /FOL-000002/ })).toBeDisabled()
        fireEvent.click(screen.getByRole('button', { name: /FOL-000001/ }))
        expect(onChange).toHaveBeenCalledWith(expect.objectContaining({ folioNo: 'FOL-000001', amount: '200' }))
    })

    it('warns when the amount is over what is left on the limit', () => {
        show(jest.fn(), { value: { folioNo: 'FOL-000001', holderName: 'Ada Obi', holderRef: '', available: 200, amount: '250' } })
        expect(screen.getByText("That is more than is left on the folio's limit.")).toBeInTheDocument()
    })

    it('shows the server refusal', async () => {
        show(jest.fn(async () => ({ ok: false, err: true, status: 403, mess: 'You do not have Charge to folio.' })))
        fireEvent.click(screen.getByRole('button', { name: 'Charge to folio' }))
        expect(await screen.findByText('You do not have Charge to folio.')).toBeInTheDocument()
    })

    it('offline, searches the folios this till last loaded and says they may be out of date', async () => {
        const online = jest.fn(async () => ({ ok: true, folios: [{ folioNo: 'FOL-000001', holderName: 'Ada Obi', holderRef: 'Room 12', balance: 100, available: 200 }] }))
        const first = show(online)
        fireEvent.click(screen.getByRole('button', { name: 'Charge to folio' }))
        expect(await screen.findByRole('button', { name: /FOL-000001/ })).toBeInTheDocument()
        first.unmount()
        const dropped = jest.fn(async () => ({ err: true, mess: 'Could not connect to server. Please check your internet connection' }))
        const { onChange } = show(dropped)
        fireEvent.click(screen.getByRole('button', { name: 'Charge to folio' }))
        const saved = await screen.findByRole('button', { name: /FOL-000001/ })
        expect(screen.getByText(/Offline: the folios as they were/)).toBeInTheDocument()
        fireEvent.click(saved)
        expect(onChange).toHaveBeenCalledWith(expect.objectContaining({ folioNo: 'FOL-000001' }))
    })
})
