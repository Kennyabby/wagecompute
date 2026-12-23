import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import BCReports from './BCReports'
import ContextProvider from '../../Resources/ContextProvider'

jest.mock('../../utils/exportUtils', () => ({ generatePDF: jest.fn(), generateExcel: jest.fn() }))

const catalogue = {
    connected: true,
    domains: [{ key: 'custom', label: 'My reports' }],
    reports: [{ key: 'custom:r1', title: 'Item Sales Customer Wise', domain: 'custom', description: 'Built from Value Entries.', filters: [], available: true, custom: { id: 'r1', createdBy: 'me@test', pinned: true, draft: false } }],
}

// Where the reader is lives in the address, so each test starts on a clean one.
beforeEach(() => { window.history.replaceState(null, '', '/business-central') })

test('a built report is only deleted after its name has been typed', async () => {
    const api = { getReports: jest.fn().mockResolvedValue(catalogue), deleteReport: jest.fn().mockResolvedValue({ ok: true }) }
    const notify = jest.fn()
    const confirm = jest.spyOn(window, 'confirm')
    render(<BCReports api={api} lookups={{}} openKey='' onOpenKey={() => {}} onGoTo={() => {}} notify={notify} />)

    fireEvent.click(await screen.findByRole('button', { name: 'Delete' }))
    const box = within(screen.getByRole('dialog', { name: 'Delete "Item Sales Customer Wise"?' }))
    // What will be lost is spelled out, and nothing has been deleted yet.
    expect(box.getByText(/removed for good/)).toHaveTextContent('It will also disappear from the dashboard.')
    expect(box.getByText('The data in Business Central is not touched.')).toBeInTheDocument()
    expect(api.deleteReport).not.toHaveBeenCalled()
    expect(confirm).not.toHaveBeenCalled()

    // The wrong name, or part of it, leaves the button off.
    const remove = box.getByRole('button', { name: 'Delete for good' })
    expect(remove).toBeDisabled()
    fireEvent.change(box.getByLabelText('Type the report name to confirm'), { target: { value: 'Item Sales' } })
    expect(remove).toBeDisabled()
    fireEvent.submit(screen.getByRole('dialog'))
    expect(api.deleteReport).not.toHaveBeenCalled()

    // Backing out keeps the report.
    fireEvent.click(box.getByRole('button', { name: 'Keep the report' }))
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(api.deleteReport).not.toHaveBeenCalled()

    // The full name, in any capitals, switches it on.
    fireEvent.click(screen.getByRole('button', { name: 'Delete' }))
    fireEvent.change(screen.getByLabelText('Type the report name to confirm'), { target: { value: 'item sales customer wise' } })
    fireEvent.click(screen.getByRole('button', { name: 'Delete for good' }))
    await waitFor(() => expect(api.deleteReport).toHaveBeenCalledWith('r1'))
    await waitFor(() => expect(notify).toHaveBeenCalledWith('success', '"Item Sales Customer Wise" deleted.'))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
})

test('a balance sheet that does not balance offers the check that finds out why', async () => {
    const api = {
        getReports: jest.fn().mockResolvedValue({
            connected: true,
            domains: [{ key: 'finance', label: 'Finance' }],
            reports: [{ key: 'balanceSheet', title: 'Balance Sheet', domain: 'finance', description: 'What the company owns and owes.', available: true, filters: [] }],
        }),
        runReport: jest.fn().mockResolvedValue({ report: { kpis: [], charts: [], columns: [], rows: [], totals: {}, meta: { links: [{ report: 'balanceCheck', label: 'Find out why it does not balance', params: { asOf: '2026-10-25', branches: ['GARRISON'] } }] } } }),
    }
    const onOpenReport = jest.fn()
    const context = { setAlert: () => {}, setAlertState: () => {}, setAlertTimeout: () => {} }
    render(<ContextProvider.Provider value={context}><BCReports api={api} lookups={{}} openKey='balanceSheet' onOpenKey={() => {}} onOpenReport={onOpenReport} onGoTo={() => {}} /></ContextProvider.Provider>)

    fireEvent.click(await screen.findByRole('button', { name: 'Find out why it does not balance' }))
    expect(onOpenReport).toHaveBeenCalledWith('balanceCheck', { asOf: '2026-10-25', branches: ['GARRISON'] })
})

test('inbound and outbound lot filters search selectable lot numbers independently', async () => {
    const lots = Array.from({ length: 12 }, (_, index) => {
        const value = `LOT-${String(index + 1).padStart(2, '0')}`
        return { value, label: value }
    })
    lots.push({ value: 'MPD270726', label: 'MPD270726' }, { value: 'MPD280726', label: 'MPD280726' })
    const api = {
        getReports: jest.fn().mockResolvedValue({
            connected: true,
            domains: [{ key: 'inventory', label: 'Inventory' }],
            reports: [{
                key: 'lotApplicationHistory',
                title: 'Lot Application History',
                domain: 'inventory',
                description: 'Trace applications by lot.',
                available: true,
                filters: [
                    { key: 'inboundLotNos', type: 'multi', label: 'Inbound lot No.', lookup: 'lotNumbers' },
                    { key: 'outboundLotNos', type: 'multi', label: 'Outbound lot No.', lookup: 'lotNumbers' },
                ],
            }],
        }),
        getLotNumbers: jest.fn().mockResolvedValue({ lots }),
        runReport: jest.fn().mockResolvedValue({ report: { kpis: [], charts: [], columns: [], rows: [], totals: {}, meta: {} } }),
    }
    const context = { setAlert: () => {}, setAlertState: () => {}, setAlertTimeout: () => {} }
    render(<ContextProvider.Provider value={context}><BCReports api={api} lookups={{}} openKey='lotApplicationHistory' onOpenKey={() => {}} onGoTo={() => {}} /></ContextProvider.Provider>)

    expect(await screen.findByRole('heading', { name: 'Lot Application History' })).toBeInTheDocument()
    await waitFor(() => expect(api.getLotNumbers).toHaveBeenCalled())
    await screen.findByRole('button', { name: 'Run report' })
    // The two lot filters, in the order the report lists them.
    const [inboundButton, outboundButton] = screen.getAllByRole('button', { name: 'All' })

    fireEvent.click(inboundButton)
    fireEvent.change(screen.getByPlaceholderText('Search inbound lot no.'), { target: { value: 'MPD270' } })
    fireEvent.click(screen.getByLabelText('MPD270726'))
    fireEvent.click(outboundButton)
    fireEvent.change(screen.getByPlaceholderText('Search outbound lot no.'), { target: { value: 'MPD280' } })
    fireEvent.click(screen.getByLabelText('MPD280726'))
    fireEvent.click(screen.getByRole('button', { name: 'Run report' }))

    await waitFor(() => expect(api.runReport).toHaveBeenLastCalledWith('lotApplicationHistory', {
        inboundLotNos: ['MPD270726'],
        outboundLotNos: ['MPD280726'],
    }))
})

test('a pinned report is listed first, once, and unpinning puts it back in its group', async () => {
    const listed = {
        connected: true,
        domains: [{ key: 'sales', label: 'Sales' }, { key: 'stock', label: 'Stock' }],
        reports: [
            { key: 'salesAnalysis', title: 'Sales Analysis', domain: 'sales', description: 'Sales by item.', filters: [], available: true },
            { key: 'stock', title: 'Stock Report', domain: 'stock', description: 'Stock on hand.', filters: [], available: true },
        ],
        pinned: [],
    }
    const api = {
        getReports: jest.fn().mockResolvedValue(listed),
        pinReport: jest.fn(async (key, pinned) => ({ ok: true, pinned: pinned ? [key] : [] })),
    }
    const { container } = render(<BCReports api={api} lookups={{}} openKey='' onOpenKey={() => {}} onGoTo={() => {}} />)
    const headings = () => Array.from(container.querySelectorAll('h2')).map((heading) => heading.textContent)

    await screen.findByText('Stock Report')
    expect(headings()).toEqual(['Sales', 'Stock'])
    fireEvent.click(within(screen.getByText('Stock Report').closest('.bc-report-own')).getByRole('button', { name: 'Pin to the top' }))
    await waitFor(() => expect(api.pinReport).toHaveBeenCalledWith('stock', true))

    // At the top, and not repeated in its own group, which is now empty.
    expect(headings()).toEqual(['Your pinned reports', 'Sales'])
    expect(screen.getAllByText('Stock Report')).toHaveLength(1)
    const pinned = within(screen.getByRole('region', { name: 'Your pinned reports' }))
    // The button waits for the server's answer before it can be pressed again.
    await waitFor(() => expect(pinned.getByRole('button', { name: 'Unpin' })).toBeEnabled())
    fireEvent.click(pinned.getByRole('button', { name: 'Unpin' }))
    await waitFor(() => expect(api.pinReport).toHaveBeenLastCalledWith('stock', false))
    await waitFor(() => expect(headings()).toEqual(['Sales', 'Stock']))
})

test('a pin the server refuses is taken back and the reason shown', async () => {
    const listed = { connected: true, domains: [{ key: 'stock', label: 'Stock' }], reports: [{ key: 'stock', title: 'Stock Report', domain: 'stock', description: '', filters: [], available: true }], pinned: [] }
    const notify = jest.fn()
    const api = { getReports: jest.fn().mockResolvedValue(listed), pinReport: jest.fn().mockRejectedValue(new Error('You can pin up to 20 reports. Unpin one first.')) }
    render(<BCReports api={api} lookups={{}} openKey='' onOpenKey={() => {}} onGoTo={() => {}} notify={notify} />)

    fireEvent.click(await screen.findByRole('button', { name: 'Pin to the top' }))
    await waitFor(() => expect(notify).toHaveBeenCalledWith('error', 'You can pin up to 20 reports. Unpin one first.'))
    expect(screen.queryByRole('region', { name: 'Your pinned reports' })).toBeNull()
    expect(screen.getByRole('button', { name: 'Pin to the top' })).toBeInTheDocument()
})
