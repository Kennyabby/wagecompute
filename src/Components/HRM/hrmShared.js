// Small pieces every HRM page uses. The server decides what each person may
// see and do (wageserver/UserModule/HRM); these only shape what it sends back.

import { createContext, useContext } from 'react'

// Opens a person's record on the Employees page, set by HRM.js for those who
// may read employee records. Every "Name (staff no.)" in HRM goes through
// Person, so a staff number anywhere opens that person, and Back returns.
export const PersonOpener = createContext(null)
export const Person = ({ id, name }) => {
    const open = useContext(PersonOpener)
    const text = name ? `${name} (${id})` : String(id || '')
    return open && id ? <button type='button' className='ux-row-button' title='Open their employee record' onClick={() => open(id)}>{text}</button> : text
}

export const naira = (value) => {
    const number = Number(value)
    return Number.isFinite(number) ? `NGN ${number.toLocaleString('en-NG', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}` : '-'
}

export const showDay = (value) => {
    if (!value) return ''
    const date = new Date(/^\d{4}-\d{2}-\d{2}$/.test(String(value)) ? `${value}T12:00:00Z` : value)
    return Number.isNaN(date.getTime()) ? '' : date.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Africa/Lagos' })
}

// Lagos time, as the server works dates out (appendix M1).
export const todayInLagos = () => new Date(Date.now() + 3600e3).toISOString().slice(0, 10)

// An address such as /hrm/payslips names a view inside a tab. HrmAddress puts
// it in ?view=, and that tab starts there when the view is one it shows. Two
// tabs both have a Settings view, so the view only counts for the tab named.
export const askedView = (tab, views, fallback) => {
    const address = new URLSearchParams(window.location.search)
    const asked = address.get('tab') === tab ? address.get('view') : ''
    return views.some((item) => item.key === asked) ? asked : fallback
}

export const countOf = (count, one, many) => `${Number(count || 0).toLocaleString()} ${count === 1 ? one : many}`

/** What the signed-in person holds in HRM, from /hrm/access/me. */
export const holds = (me, key) => !!me && (me.superAdmin || (me.keys || []).includes(key))
export const hasRole = (me, ...roles) => !!me && roles.some((role) => (me.roles || []).includes(role))
export const seesPay = (me) => ['salary_history_management', 'employee_salary_override_management', 'salary_config_management', 'payroll_preparation', 'payroll_read'].some((key) => holds(me, key))

export const RATINGS = ['Exceptional', 'Exceeds', 'Meets', 'Below', 'Poor', 'Not applicable']
export const EXIT_TYPES = ['Resigned', 'Sacked']
export const STATUSES = ['Active', 'On leave']
export const SHIFT_TYPES = ['General', 'Morning', 'Afternoon', 'Night']

/** Saves a file the browser made, such as an export. */
export const giveFile = (blob, name) => {
    const link = document.createElement('a')
    link.href = URL.createObjectURL(blob)
    link.download = name
    document.body.appendChild(link)
    link.click()
    link.remove()
    setTimeout(() => URL.revokeObjectURL(link.href), 10000)
}

/**
 * Opens a document the server handed over. Pictures and PDFs open in a new
 * tab; anything else is saved, so the browser never runs it as a page.
 */
export const openDocument = ({ name, type, data }) => {
    const bytes = Uint8Array.from(atob(data), (c) => c.charCodeAt(0))
    const viewable = type === 'application/pdf' || type === 'image/png' || type === 'image/jpeg'
    const blob = new Blob([bytes], { type: viewable ? type : 'application/octet-stream' })
    if (!viewable) { giveFile(blob, name || 'document'); return true }
    const url = URL.createObjectURL(blob)
    // Without noopener: with it the browser returns no window even when it
    // opened one, and the file would also be saved. Only a PDF or a picture
    // gets here, and the blob is this page's own.
    const tab = window.open(url, '_blank')
    setTimeout(() => URL.revokeObjectURL(url), 60000)
    if (!tab) giveFile(blob, name || 'document')
    return true
}
