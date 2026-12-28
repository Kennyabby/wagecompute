import { render, screen, fireEvent } from '@testing-library/react'
import ContextProvider from '../../Resources/ContextProvider'
import StockTrail from './StockTrail'

const T0 = Date.UTC(2026, 11, 28, 9, 0, 0)
const posted = {
    request: { at: T0, by: 'asker', rows: [{ productId: 'P1', location: 'store', quantity: 100 }, { productId: 'P1', location: 'bar', quantity: 0 }] },
    approvals: [],
    posting: { at: T0 + 60000, by: 'boss', rows: [{ productId: 'P1', location: 'store', before: 97, change: -10, after: 87 }, { productId: 'P1', location: 'bar', before: 0, change: 10, after: 10 }] },
    now: null,
    moves: [{ productId: 'P1', location: 'store', label: 'Shipment', count: 1, quantity: -3 }],
    lines: [{ at: T0 + 2000, productId: 'P1', location: 'store', label: 'Shipment', quantity: -3, ref: 'S1', by: 'till' }],
    more: false,
}
const shell = (trail, ok = true) => ({ fetchServer: jest.fn().mockResolvedValue(ok ? { ok: true, trail } : { err: true, mess: 'No access.' }), server: '', employees: [{ emailid: 'x' }], profiles: [] })

test('a posted transfer shows request, in between and posting figures', async () => {
    render(<ContextProvider.Provider value={shell(posted)}><StockTrail body={{ kind: 'transfer', id: '1' }} names={new Map([['P1', 'Flour']])} status='posted' /></ContextProvider.Provider>)
    await screen.findByText('Before posting')
    expect(screen.getAllByText('Flour (P1)').length).toBeGreaterThan(1)
    expect(screen.getByText('87')).toBeInTheDocument()
    expect(screen.queryByText('Not matched to an entry')).toBeNull()
    fireEvent.click(screen.getByText('Show each entry (1)'))
    expect(screen.getByText('S1')).toBeInTheDocument()
})

test('an old record says it was not recorded', async () => {
    render(<ContextProvider.Provider value={shell({ request: null, approvals: [], posting: null, now: null, moves: [], lines: [] })}><StockTrail body={{ kind: 'transfer', id: '1' }} status='posted' /></ContextProvider.Provider>)
    await screen.findByText('Not recorded')
})

test('a refusal is shown with a retry', async () => {
    render(<ContextProvider.Provider value={shell(null, false)}><StockTrail body={{ kind: 'transfer', id: '1' }} /></ContextProvider.Provider>)
    await screen.findByText('No access.')
    expect(screen.getByText('Try again')).toBeInTheDocument()
})
