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

describe('Fleet accounts on the till', () => {
    it('asks for the vehicle and its driver, and finds the folio by plate', async () => {
        window.localStorage.clear()
        const fetchServer = jest.fn(async (method, body, path) => (path === 'forecourt/fleet/till'
            ? { ok: true, vehicles: [{ vehicleId: 'v1', plate: 'LAG 123', folioNo: 'FOL-9', drivers: ['Musa'] }] }
            : { ok: true, folios: [{ folioNo: 'FOL-9', holderName: 'Haulage', holderRef: '', balance: 0, available: null }] }))
        const onChange = jest.fn()
        const draw = (value) => <ContextProvider.Provider value={{ fetchServer, server: 's', enabledModules: ['forecourt'] }}><FolioTender wrh='Bar' remaining={500} value={value} onChange={onChange} /></ContextProvider.Provider>
        const { rerender } = render(draw(null))
        await waitFor(() => expect(window.localStorage.getItem('fleet::')).toContain('LAG 123'))
        fireEvent.click(screen.getByRole('button', { name: 'Charge to folio' }))
        fireEvent.change(screen.getByLabelText('Find the folio'), { target: { value: 'lag 1' } })
        await waitFor(() => expect(fetchServer).toHaveBeenCalledWith('POST', { search: 'FOL-9', salesPoint: 'Bar' }, 'folios/lookup', 's'))
        fireEvent.click(await screen.findByRole('button', { name: /FOL-9/ }))
        const picked = onChange.mock.calls[0][0]
        expect(picked).toMatchObject({ needsVehicle: true, needsDriver: true, vehicleId: 'v1', driver: '' })
        rerender(draw(picked))
        fireEvent.change(screen.getByLabelText('Driver'), { target: { value: 'Musa' } })
        expect(onChange).toHaveBeenLastCalledWith(expect.objectContaining({ driver: 'Musa' }))
    })
})
