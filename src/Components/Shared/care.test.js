/* eslint-disable testing-library/no-node-access -- the sweep presses whatever a page offers, so it cannot name each button */
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import ContextProvider from '../../Resources/ContextProvider'
import School from '../School/School'
import Clinic from '../Clinic/Clinic'
import f from './care.fixture.json'

// School and Clinic. The answers are what the server sent during wageserver
// scripts/work/careTest.js, so a field a page reads under another name shows up here.
jest.mock('../Inventory/useWho', () => () => (login) => login)
// Printing would write files next to the project.
jest.mock('../../utils/paperPdf', () => ({ printPaper: jest.fn(), printPapers: jest.fn() }))
jest.mock('../../Resources/ClientServerAPIConn/API/fileCrudApi', () => ({ uploadFile: jest.fn() }))

const all = ['school', 'clinic', 'folios', 'recurring-billing', 'business-partners', 'employees', 'inventory', 'journals']
const answers = { 'school/overview': f.school, 'school/reports': f.schoolReports, 'school/register': f.register, 'school/cards/list': f.cards, 'school/fees/account': f.account, 'school/fees/preview': f.preview, 'clinic/overview': f.clinic, 'clinic/reports': f.clinicReports, 'clinic/visits/account': f.visit, 'clinic/record/open': f.record, 'clinic/access/log': f.log, 'clinic/prescriptions/open': f.script, 'clinic/lab/open': f.lab }
const show = (Page, over = {}, path = '/') => {
    const all7 = { ...answers, ...over }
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

const PAGES = { school: [School, 'school/overview'], clinic: [Clinic, 'clinic/overview'] }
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
                    const inside = [...panel.querySelectorAll('button')].map((x) => x.textContent).filter((x) => x && !/excel|pdf|close$|charge nights|print/i.test(x))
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
        show(Page, { [route]: { ...data, may: Object.fromEntries(Object.keys(data.may).map((k) => [k, false])) } })
        await settle(); await settle()
        expect(screen.queryAllByRole('button', { name: /^(new|add|log|plan|record|start|ask|settings|register|write)/i }).map((b) => b.textContent)).toEqual([])
    })
})

it('opens a clinical record only when asked, and not again on coming back', async () => {
    const { fetchServer, unmount } = show(Clinic)
    fireEvent.click(await screen.findByRole('tab', { name: 'Patients' }))
    const p = f.clinic.patients[0]
    press(new RegExp(p.patientNo))
    expect(sent(fetchServer, 'clinic/record/open')).toHaveLength(0)
    press('Open the clinical record')
    await waitFor(() => expect(sent(fetchServer, 'clinic/record/open')).toMatchObject([{ patientId: p._id, reason: '' }]))
    unmount()
    const back = show(Clinic)
    await screen.findByRole('tab', { name: 'Patients' }); await settle()
    expect(sent(back.fetchServer, 'clinic/record/open')).toHaveLength(0)
})

it('asks why before opening a record past its years in use', async () => {
    const { fetchServer } = show(Clinic, { 'clinic/record/open': (b) => (b.reason ? f.record : { ok: false, code: 'PAST_RETENTION', mess: 'Say why.' }) })
    fireEvent.click(await screen.findByRole('tab', { name: 'Patients' }))
    press(new RegExp(f.clinic.patients[0].patientNo)); press('Open the clinical record')
    await screen.findByLabelText('Why you are opening it')
    pick('Why you are opening it', 'A court asked for it', document.body)
    press('Open it')
    expect(await screen.findByText(/is on the access log/)).toBeInTheDocument()
    expect(sent(fetchServer, 'clinic/record/open').pop().reason).toBe('A court asked for it')
})

it('shows reception no way into a clinical record', async () => {
    show(Clinic, { 'clinic/overview': { ...f.clinic, prescriptions: [], requests: [], may: { desk: true, money: true } } })
    fireEvent.click(await screen.findByRole('tab', { name: 'Patients' }))
    press(new RegExp(f.clinic.patients[0].patientNo))
    expect(screen.queryByRole('button', { name: 'Open the clinical record' })).not.toBeInTheDocument()
    expect(screen.queryByRole('tab', { name: /Pharmacy|Laboratory|Who opened/ })).not.toBeInTheDocument()
})
