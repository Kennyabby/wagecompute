import { useContext, useEffect, useState } from 'react'
import ContextProvider from '../../Resources/ContextProvider'
import { Notice } from './ui/kit'
import { useModuleLink } from './ui/place'
import { useExpectedCosts } from './expectedCosts'
import useWho from '../Inventory/useWho'
import './modulePage.css'

// What Landed cost, Recurring billing and Delivery runs share: loading the
// page's overview, sending a form, document links and dates.

export const naira = (n) => `${Number(n) < 0 ? '-' : ''}₦${Math.abs(Number(n || 0)).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
export const qty = (n) => Number(n || 0).toLocaleString(undefined, { maximumFractionDigits: 4 })
export const timeOf = (at) => (at ? new Date(at).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' }) : '-')
export const dayOf = (offset = 0) => {
    const d = new Date(Date.now() + offset * 864e5)
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}
export const nameAndId = (name, id) => (name && id ? `${name} (${id})` : name || id || '-')
/** One key per form opened. The same press sent twice is written once. */
export const newKey = () => `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`
export const has = (row, words, fields) => !words.trim() || fields.some((f) => String(row[f] ?? '').toLowerCase().includes(words.trim().toLowerCase()))

const LOST = 'That did not go through. Check the connection and try again.'

export const useModulePage = (base, name) => {
    const { server, fetchServer, setAlert, setAlertState, setAlertTimeout, company, companyRecord, centralCompany } = useContext(ContextProvider)
    const who = useWho()
    const linkTo = useModuleLink()
    const expected = useExpectedCosts()
    const [data, setData] = useState(null)
    const [failed, setFailed] = useState('')
    const [busy, setBusy] = useState('')

    const ask = async (path, body = {}) => {
        const resp = await fetchServer('POST', { ...body, tzOffset: new Date().getTimezoneOffset() }, `${base}/${path}`, server)
        return resp?.ok ? resp : { ...resp, ok: false, mess: resp?.mess || LOST }
    }
    const say = (text, state = 'success') => { setAlertState(state); setAlert(text); setAlertTimeout(5000) }
    const load = async () => {
        const resp = await ask('overview')
        if (!resp.ok) { setFailed(resp.mess); return null }
        setFailed('')
        setData(resp)
        return resp
    }
    /** Sends a change. Answers the reply; a refusal is said here unless `quiet`. */
    const send = async (path, body, { quiet = false, reload = true } = {}) => {
        setBusy(path)
        const resp = await ask(path, body)
        if (resp.ok) say(resp.mess || 'Saved.')
        else if (!quiet) say(resp.mess, 'error')
        if (reload) await load()
        setBusy('')
        return resp
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
    useEffect(() => { document.title = `${name} | Enterprise Compute Central`; load() }, [])

    /** A document number that opens its record, or plain text for someone who may not open it. */
    const link = (page, params, text) => {
        if (!text) return '-'
        const go = linkTo(page, params, name)
        return go ? <button type='button' className='ux-row-button mp-inline' onClick={(e) => { e.stopPropagation(); go() }}>{text}</button> : text
    }
    const companyInfo = {
        name: companyRecord?.name || company || 'Company', address: companyRecord?.address || '', phone: companyRecord?.phone || companyRecord?.mobile || '',
        email: companyRecord?.email || companyRecord?.emailid || '', logoUrl: centralCompany?.logoUrl || null,
    }
    // What kind of business this is, for the examples a form gives. Empty when none was chosen.
    const industry = centralCompany?.industryGuide?.industry || ''
    return { data, failed, busy, load, ask, send, say, who, link, companyInfo, industry, expected }
}

export const Problem = ({ children }) => (children ? <div className='mp-problem'><Notice tone='bad' title='That did not go through'><span role='alert'>{children}</span></Notice></div> : null)

export const Facts = ({ rows }) => (
    <dl className='mp-facts'>
        {rows.filter(([, value]) => value !== undefined && value !== null && value !== '').map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}
    </dl>
)

export const History = ({ steps = [], who }) => (steps.length ? (
    <section className='mp-section'>
        <h3 className='ux-section'>History</h3>
        <ul className='mp-history'>{steps.map((h, i) => <li key={i}>{`${timeOf(h.at)}, ${h.by?.includes(' ') ? h.by : who(h.by)}: ${h.action}${h.note ? `. ${h.note}` : ''}`}</li>)}</ul>
    </section>
) : null)
