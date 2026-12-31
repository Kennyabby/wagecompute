import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import ContextProvider from '../../Resources/ContextProvider'
import DemoSwitcher, { addressOf } from './DemoSwitcher'

const row = (key, over = {}) => ({ key, name: key === 'farm' ? 'Farming' : 'Retail', group: key === 'farm' ? 'industrial' : 'retail', company: `${key} company`, about: 'What it does.', shows: ['One thing', 'Another'], state: 'ready', ...over })
const status = (over = {}) => ({ ok: true, here: 'home', canFill: true, needs: '', industries: [row('shop'), row('farm', { state: 'empty' })], ...over })
const show = (answers, centralCompany = { subdomain: 'demo' }) => {
    const fetchServer = jest.fn(async (method, body, route) => (typeof answers[route] === 'function' ? answers[route](body) : answers[route]))
    const go = jest.fn()
    const view = render(<ContextProvider.Provider value={{ fetchServer, server: 's', centralCompany }}><DemoSwitcher go={go} /></ContextProvider.Provider>)
    return { fetchServer, go, ...view }
}
const sent = (f, route) => f.mock.calls.filter((c) => c[2] === route).map((c) => c[1])
const press = (name) => fireEvent.click(screen.getByRole('button', { name }))

describe('the demo switcher', () => {
    it('asks nothing and shows nothing in an ordinary workspace', async () => {
        const { fetchServer, container } = show({ 'demo/status': status() }, { subdomain: 'acme' })
        await act(async () => { await Promise.resolve() })
        expect(fetchServer).not.toHaveBeenCalled()
        expect(container).toBeEmptyDOMElement()
    })
    it('shows no sign of itself to someone the server refuses', async () => {
        const { fetchServer, container } = show({ 'demo/status': { ok: false, mess: 'Only an admin of the demo workspace with every permission can open the sample workspaces.' } })
        await waitFor(() => expect(fetchServer).toHaveBeenCalled())
        await act(async () => { await Promise.resolve() })
        expect(container).toBeEmptyDOMElement()
    })
    it('opens a filled industry and finds one by what it shows', async () => {
        const { fetchServer, go } = show({ 'demo/status': status(), 'demo/switch': { handoffCode: 'a b', subdomain: 'demoretail' } })
        await screen.findByText('Demo workspace')
        press('Choose industry')
        fireEvent.change(screen.getByLabelText('Find an industry or feature'), { target: { value: 'farm' } })
        expect(screen.queryByText('Retail')).toBeNull()
        fireEvent.change(screen.getByLabelText('Find an industry or feature'), { target: { value: '' } })
        press('Open Retail')
        await waitFor(() => expect(go).toHaveBeenCalledWith('http://demoretail.localhost/login?adminHandoff=a%20b&next=dashboard'))
        expect(sent(fetchServer, 'demo/switch')).toEqual([{ to: 'shop' }])
    })
    it('fills what is empty at once, and asks before clearing what is there', async () => {
        const { fetchServer } = show({ 'demo/status': status(), 'demo/load': ({ keys }) => status({ industries: [row('shop', keys[0] === 'shop' ? { state: 'waiting' } : {}), row('farm', { state: 'filling', step: 'Purchases', done: 3, total: 9 })] }) })
        await screen.findByText('Demo workspace')
        press('Choose industry')
        press('Fill Farming with sample records')
        await screen.findByText('Filling, 3 of 9')
        press('Start Retail over')
        expect(sent(fetchServer, 'demo/load')).toHaveLength(1)
        fireEvent.click(within(screen.getByRole('dialog', { name: 'Start Retail over?' })).getByRole('button', { name: 'Clear it and fill it again' }))
        await screen.findByText('Waiting its turn')
        expect(sent(fetchServer, 'demo/load')).toEqual([{ keys: ['farm'], startOver: false }, { keys: ['shop'], startOver: true }])
    })
    it('says what is missing when the samples have no database, and why an opening failed', async () => {
        show({ 'demo/status': status({ canFill: false, needs: 'Set it up first.' }), 'demo/switch': { ok: false, mess: 'Not filled yet, sorry.' } })
        await screen.findByText('Demo workspace')
        press('Choose industry')
        expect(screen.getByText('Set it up first.')).toBeInTheDocument()
        expect(screen.queryByRole('button', { name: /fill/i })).toBeNull()
        press('Open Retail')
        expect(await screen.findByText('Not filled yet, sorry.')).toBeInTheDocument()
    })
    it('says which made-up company this is, with the way back', async () => {
        const { fetchServer, go } = show({ 'demo/status': status({ here: 'shop' }), 'demo/switch': { handoffCode: 'c', subdomain: 'demo' } }, { subdomain: 'demoretail', sampleOf: 'home' })
        await screen.findByText('shop company, a made-up company')
        press('Back to demo workspace')
        await waitFor(() => expect(go).toHaveBeenCalled())
        expect(sent(fetchServer, 'demo/switch')).toEqual([{ to: 'home' }])
    })
    it('builds the address for the live site and for this computer', () => {
        expect(addressOf({ protocol: 'https:', hostname: 'demo.epxcentral.com', port: '' }, 'demofuel', 'x')).toBe('https://demofuel.epxcentral.com/login?adminHandoff=x&next=dashboard')
        expect(addressOf({ protocol: 'http:', hostname: 'demo.localhost', port: '3000' }, 'demofuel', 'x')).toBe('http://demofuel.localhost:3000/login?adminHandoff=x&next=dashboard')
    })
})
