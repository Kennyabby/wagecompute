/* eslint-disable testing-library/no-node-access -- the sweep presses whatever a page offers, so it cannot name each button */
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import ContextProvider from '../../Resources/ContextProvider'
import Projects from '../Projects/Projects'
import Sites from '../Sites/Sites'
import Grants from '../Grants/Grants'
import Fleet from '../Fleet/Fleet'
import Farm from '../Farm/Farm'
import Manufacturing from '../Manufacturing/Manufacturing'
import answers from './stepSeven.fixture.json'

// Projects, Sites, Grants, Fleet, Farm and Work orders. The answers are what
// the server sent during wageserver scripts/work/stepSevenTest.js, so a field
// a page reads under another name shows up here.
jest.mock('../Inventory/useWho', () => () => (login) => login)
jest.mock('../../Resources/ClientServerAPIConn/API/fileCrudApi', () => ({ uploadFile: jest.fn() }))

const all = ['projects', 'sites', 'grants', 'fleet', 'farm', 'manufacturing', 'cost-lines', 'budgets', 'asset-care', 'assets', 'inventory', 'purchase', 'business-partners', 'employees', 'journals', 'attendance', 'delivery-runs', 'expenses']
const show = (Page, over = {}, path = '/') => {
    const all7 = { ...answers, 'costLines/pick': { ok: true, types: [], lines: [] }, 'sites/crew/month': { ok: true, month: '2026-12', hrm: false, people: [{ employeeId: 'e3', name: 'mason Person', days: 2, hours: 16, parts: [{ site: 'Lekki', percent: 100 }] }], sent: [], batches: [] }, ...over }
    const fetchServer = jest.fn(async (method, body, route) => { const a = all7[route]; return typeof a === 'function' ? a(body) : a || { ok: false, mess: `not expected: ${route}` } })
    const value = { fetchServer, server: 's', company: 'acme', companyRecord: { permissions: ['all'], status: 'admin' }, enabledModules: all, chartOfAccounts: [], fileSrc: (id) => `/f/${id}`, setAlert: jest.fn(), setAlertState: jest.fn(), setAlertTimeout: jest.fn() }
    const view = render(<MemoryRouter initialEntries={[path]}><ContextProvider.Provider value={value}><Page /></ContextProvider.Provider></MemoryRouter>)
    return { fetchServer, ...view }
}
const sent = (f, route) => f.mock.calls.filter((c) => c[2] === route).map((c) => c[1])
const pick = (label, value, box) => fireEvent.change(within(box).getByLabelText(label), { target: { value } })
const press = (name, box = document.body) => fireEvent.click(within(box).getByRole('button', { name }))
const clean = (where) => expect(`${where}: ${document.body.textContent.match(/.{0,40}(undefined|NaN|\[object|not expected).{0,40}/)?.[0] || ''}`).toBe(`${where}: `)
beforeEach(() => { window.sessionStorage.clear(); window.history.replaceState(null, '', '/') })

const PAGES = { projects: [Projects, 'projects/overview'], sites: [Sites, 'sites/overview'], grants: [Grants, 'grants/overview'], fleet: [Fleet, 'fleet/overview'], farm: [Farm, 'farm/overview'], manufacturing: [Manufacturing, 'manufacturing/overview'] }
const settle = () => act(async () => { await new Promise((done) => setTimeout(done, 0)) })
const top = () => [...document.querySelectorAll('[role=dialog]')].pop()
const shut = async () => { while (top()) { const n = document.querySelectorAll('[role=dialog]').length; fireEvent.click(within(top()).getAllByRole('button', { name: /close|cancel|go back/i })[0]); await settle(); if (document.querySelectorAll('[role=dialog]').length >= n) break } }

describe.each(Object.entries(PAGES))('%s', (name, [Page, route]) => {
    it('shows every tab, record and form without a missing figure', async () => {
        show(Page)
        const tabs = (await screen.findAllByRole('tab')).map((t) => t.textContent)
        let pressed = 0
        for (const tab of tabs) {
            fireEvent.click(screen.getAllByRole('tab').find((t) => t.textContent === tab)); await settle()
            clean(tab)
            const main = () => [...document.querySelectorAll('.mainview button, .ux-page button, main button')].filter((b) => !b.closest('[role=dialog]') && b.getAttribute('role') !== 'tab')
            const scope = main().length ? main : () => [...document.querySelectorAll('button')].filter((b) => !b.closest('[role=dialog]') && b.getAttribute('role') !== 'tab')
            const count = scope().length
            for (let i = 0; i < Math.min(count, 40); i += 1) {
                const b = scope()[i]
                if (!b || b.disabled || /excel|pdf|download|back|refresh|reload|csv/i.test(b.textContent)) continue
                const words = b.textContent
                fireEvent.click(b); await settle()
                clean(`${tab}, ${words}`); pressed += 1
                const panel = top()
                // What a record offers, one press deep.
                if (panel && !panel.querySelector('form') && panel.tagName !== 'FORM') {
                    const inside = [...panel.querySelectorAll('button')].map((x) => x.textContent).filter((x) => x && !/excel|pdf|close$|put it in use|release it|move it now|register$/i.test(x))
                    for (const x of inside.slice(0, 14)) {
                        const again = [...(top()?.querySelectorAll('button') || [])].find((y) => y.textContent === x)
                        if (!again || again.disabled) continue
                        fireEvent.click(again); await settle(); clean(`${tab}, ${words}, ${x}`)
                    }
                }
                await shut()
                const home = screen.queryAllByRole('tab').find((t) => t.textContent === tab)
                if (home) { fireEvent.click(home); await settle() }
            }
        }
        expect(pressed).toBeGreaterThan(8)
    }, 60000)
    it('offers nothing to change to someone who may only look', async () => {
        const data = answers[route]
        show(Page, { [route]: { ...data, may: Object.fromEntries(Object.keys(data.may).map((k) => [k, k === 'member'])) } })
        await screen.findAllByRole('tab')
        expect(screen.queryAllByRole('button', { name: /^(new|add|log|plan|record|start|ask|settings|register|write)/i }).map((b) => b.textContent)).toEqual([])
    })
})

it('repeats a failed save with the same key, so it is recorded once', async () => {
    const { fetchServer } = show(Farm, { 'harvests/save': null, 'farm/harvests/save': { ok: false, mess: 'The connection dropped.' } })
    const cycle = answers['farm/overview'].cycles.find((c) => c.status === 'running')
    fireEvent.click(await screen.findByRole('tab', { name: /Harvests/ }))
    press(/Record a harvest/)
    const box = await screen.findByRole('dialog', { name: 'Record a harvest' })
    pick('Cycle', cycle._id, box); pick(/^Quantity/, '5', box); pick('Kept in', answers['farm/overview'].places[0], box)
    press('Save the harvest', box)
    expect(await within(box).findByText('The connection dropped.')).toBeInTheDocument()
    press('Save the harvest', box)
    await waitFor(() => expect(sent(fetchServer, 'farm/harvests/save')).toHaveLength(2))
    const [one, two] = sent(fetchServer, 'farm/harvests/save')
    expect(one.key).toBe(two.key)
    expect(one).toMatchObject({ cycleId: cycle._id, productId: cycle.outputs[0].productId })
})

it('opens the record a link names', async () => {
    const order = answers['manufacturing/overview'].orders[0]
    show(Manufacturing, {}, `/manufacturing?open=${order._id}`)
    expect(await screen.findByRole('dialog', { name: new RegExp(order.orderNo) })).toBeInTheDocument()
})

it('hides costs from someone who only runs work orders', async () => {
    const data = answers['manufacturing/overview']
    show(Manufacturing, { 'manufacturing/overview': { ...data, may: { run: true } } })
    await screen.findAllByRole('tab')
    expect(document.body.textContent).not.toMatch(/₦|Cost so far|Reports/)
})
