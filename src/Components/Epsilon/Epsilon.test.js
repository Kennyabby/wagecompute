import { render, screen, fireEvent, within } from '@testing-library/react'
import ContextProvider from '../../Resources/ContextProvider'
import Epsilon from './Epsilon'
import streamEpsilonMessage from './streamEpsilon'

jest.mock('./streamEpsilon', () => jest.fn())
jest.mock('../../utils/exportUtils', () => ({ generatePDF: jest.fn(), generateExcel: jest.fn() }))

beforeAll(() => { Element.prototype.scrollIntoView = jest.fn() })

// history: what ai/epsilon/history answers with.
const shell = (history) => ({
    server: '',
    company: 'acme',
    companyRecord: { name: 'Acme' },
    centralCompany: {},
    fetchServer: jest.fn((method, body, path) => {
        if (path === 'ai/epsilon/history') return Promise.resolve(history)
        if (path === 'ai/epsilon/conversations') return Promise.resolve({ ok: true, conversations: [] })
        return Promise.resolve({ ok: true, record: [] })
    }),
})

const openChat = (value) => {
    render(<ContextProvider.Provider value={value}><Epsilon /></ContextProvider.Provider>)
    fireEvent.click(screen.getByRole('button', { name: 'Open Epsilon' }))
}

test('an empty chat offers starters and says when the panel opens', async () => {
    const seen = []
    const note = (e) => seen.push(e.detail.open)
    window.addEventListener('wc:epsilon-panel', note)
    openChat(shell({ ok: true, messages: [] }))
    await screen.findByText('Ask Epsilon')
    fireEvent.click(screen.getByText('What can you do for me?'))
    expect(screen.getByLabelText('Message to Epsilon').value).toBe('What can you do for me?')
    expect(seen).toContain(true)
    window.removeEventListener('wc:epsilon-panel', note)
})

test('a chat that fails to load says so and offers to try again', async () => {
    openChat(shell({ err: true, mess: 'offline' }))
    await screen.findByText(/This chat could not be loaded/)
    expect(screen.getByRole('button', { name: 'Try again' })).toBeInTheDocument()
    expect(screen.queryByText('Ask Epsilon')).toBeNull()
})

test('a reply shows its tokens but never the model, and a failure offers Send again', async () => {
    streamEpsilonMessage.mockImplementationOnce(async ({ onEvent }) => {
        onEvent('model_start', { model: 'claude-haiku-5-5' })
        onEvent('text_delta', { text: 'Here is how.' })
        onEvent('done', { ok: true, text: 'Here is how.', usage: { totalTokens: 1200, naira: 6, free: false, rateLimitTokensRemaining: 8800, rateLimitResetAt: null } })
    })
    openChat(shell({ ok: true, messages: [] }))
    await screen.findByText('Ask Epsilon')
    const box = screen.getByLabelText('Message to Epsilon')
    fireEvent.change(box, { target: { value: 'How do I add a product?' } })
    fireEvent.click(screen.getByRole('button', { name: 'Send' }))
    await screen.findByText('1.2k tokens used (about ₦6)')
    expect(screen.getByText('8.8k left in this window')).toBeInTheDocument()
    expect(document.body.textContent).not.toMatch(/haiku|claude|sonnet|grok|gemini/i)

    streamEpsilonMessage.mockImplementationOnce(async ({ onEvent }) => {
        onEvent('done', { ok: false, mess: 'Connection to Epsilon was interrupted. Please try again.' })
    })
    fireEvent.change(box, { target: { value: 'And a vendor?' } })
    fireEvent.click(screen.getByRole('button', { name: 'Send' }))
    const alert = await screen.findByRole('alert')
    expect(within(alert).getByText(/interrupted/)).toBeInTheDocument()
    expect(within(alert).getByRole('button', { name: 'Send again' })).toBeInTheDocument()
})
