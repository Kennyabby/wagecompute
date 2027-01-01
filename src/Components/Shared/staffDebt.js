import { useContext, useEffect, useState } from 'react'
import ContextProvider from '../../Resources/ContextProvider'
import { fitsIndustry } from './industryFit'
import { Button, Field, Notice } from './ui/kit'

// Whether shortages are charged to the person responsible. An admin switches
// it in Settings, Staff Debt; until one does, it is on. The server holds the
// rule (wageserver StaffDebt/staffDebtPolicy.js). This decides what the pages
// show and offer.

const saved = (settings) => (Array.isArray(settings) ? settings : []).find((entry) => entry?.name === 'staffDebt')

export const staffDebtOn = (settings) => saved(settings)?.enabled !== false

const num = (value) => Number(value) || 0
const round2 = (value) => Math.round(num(value) * 100) / 100
const money = (value) => `₦${round2(value).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`

/**
 * { on, shown, chosenBy, mayChoose }
 * on      shortages are charged to staff.
 * shown   staff debt has a place on this workspace's pages: it is on, and the
 *         workspace has something that can make one, such as a till or a stay.
 * mayChoose  this person decides where any session's shortage goes.
 */
export const useStaffDebt = () => {
    const { settings, centralCompany, enabledModules, companyRecord } = useContext(ContextProvider) || {}
    const on = staffDebtOn(settings)
    const held = companyRecord?.permissions || []
    const fit = fitsIndustry(centralCompany, enabledModules)
    return {
        on,
        shown: on && fit.part('staffDebt'),
        // Only a place with rooms has guests to leave something unpaid.
        unpaidLabel: fit.part('sales:accommodations') ? 'Left unpaid by guests' : 'Left unpaid',
        chosenBy: saved(settings)?.chosenBy === 'manager' ? 'manager' : 'ending',
        mayChoose: companyRecord?.status === 'admin' || ['all', 'manage_session_manager', 'edit_ended_sessions'].some((name) => held.includes(name)),
    }
}

const cacheKey = (company) => `shortageAccounts:${company}`
const kept = (company) => {
    try { return JSON.parse(window.localStorage.getItem(cacheKey(company))) } catch (error) { return null }
}

/**
 * The accounts a shortage may be put to, as listed in Settings, Accounting
 * Links. The last list is kept on the device, because a till may be closed
 * without a connection.
 */
export const useShortageAccounts = (wanted = true) => {
    const { fetchServer, server, company } = useContext(ContextProvider) || {}
    const [list, setList] = useState(() => kept(company) || { accounts: [], defaultAccount: null })
    const [failed, setFailed] = useState(false)
    useEffect(() => {
        if (!wanted || !company) return undefined
        let gone = false
        Promise.resolve(fetchServer('POST', {}, 'staffDebt/accounts', server)).catch(() => null).then((resp) => {
            if (gone) return
            if (!resp?.ok) { setFailed(true); return }
            const next = { accounts: resp.accounts || [], defaultAccount: resp.defaultAccount || null }
            setFailed(false)
            setList(next)
            try { window.localStorage.setItem(cacheKey(company), JSON.stringify(next)) } catch (error) { /* A full or blocked store only costs the offline copy. */ }
        })
        return () => { gone = true }
        // fetchServer is a new function on every render of the app.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [wanted, company, server])
    return { ...list, failed: failed && !list.accounts.length }
}

const NOTE_MIN = 5 // wageserver StaffDebt/staffDebtPolicy.js NOTE_MIN
export const noteGiven = (note) => String(note || '').replace(/\s+/g, ' ').trim().length >= NOTE_MIN

/** Why a session is ended while it is short. Required, and kept with it. */
export const ShortageNote = ({ value, onChange, disabled, toAccounts = true }) => (
    <Field label={`Why is this session being ended ${toAccounts ? 'short' : 'with a debt'}? (required)`} hint='Say what happened and what you checked. It is saved with your name, and shows in the reports and on the ledger entry.'>
        <textarea rows={3} style={{ minHeight: 84 }} maxLength={500} required value={value} disabled={disabled} placeholder='For example: counted twice, one customer left without paying' onChange={(event) => onChange(event.target.value)} />
    </Field>
)

/** Where the shortage goes, for someone who may not choose. */
export const ShortageGoesTo = ({ lines, accounts, defaultAccount }) => (
    <div className='ux-field'>
        <label htmlFor='shortage-goes-to'>The shortage goes to</label>
        <input id='shortage-goes-to' className='ux-input' readOnly value={lines?.length ? linesInWords(lines, accounts) : defaultAccount ? nameOfAccount(accounts, defaultAccount) : 'The default shortage account'} />
        <p className='ux-note'>Only an admin or whoever runs the Session Manager can change this.</p>
    </div>
)

export const nameOfAccount = (accounts, code) => (accounts || []).find((account) => Number(account.code) === Number(code))?.name || `Account ${code}`

/** The lines with the last one taking whatever the others leave, as the server shares it. */
export const settledLines = (lines, total) => {
    let left = round2(total)
    const chosen = (lines || []).filter((line) => line?.accountCode)
    return chosen.map((line, index) => {
        const amount = index === chosen.length - 1 ? left : Math.min(left, Math.max(0, round2(line.amount)))
        left = round2(left - amount)
        return { accountCode: Number(line.accountCode), amount }
    }).filter((line) => line.amount > 0)
}

/** In words: "Shortages and overages ₦500.00, Discounts ₦200.00". */
export const linesInWords = (lines, accounts) => (lines || []).map((line) => `${nameOfAccount(accounts, line.accountCode)} ${money(line.amount)}`).join(', ')

/**
 * Picks the account a shortage is put to, or several with an amount each.
 * single: one account only.
 * leave: the wording of the empty choice, when leaving it for later is allowed.
 */
export const ShortageAccounts = ({ total, lines, onChange, accounts, leave = '', disabled = false, single = false, label = 'Put the shortage to' }) => {
    const rows = lines?.length ? lines : [{ accountCode: '', amount: 0 }]
    const settled = settledLines(rows, total)
    const set = (index, change) => onChange(rows.map((row, at) => (at === index ? { ...row, ...change } : row)))
    const unused = accounts.filter((account) => !rows.some((row) => Number(row.accountCode) === Number(account.code)))
    if (!accounts.length) return <Notice tone='warn' title='No shortage account to pick'>The list of shortage accounts is empty or has not loaded. An admin sets it in Settings, Accounting Links, Shortages. Until then the default account takes the shortage.</Notice>
    return (
        <div className='sd-lines'>
            {rows.map((row, index) => (
                <div className='till-fields' key={index}>
                    <Field label={index ? 'And to' : label}>
                        <select value={row.accountCode || ''} disabled={disabled} onChange={(event) => (event.target.value ? set(index, { accountCode: Number(event.target.value) }) : onChange(rows.filter((_, at) => at !== index)))}>
                            {index || leave ? <option value=''>{index ? 'Remove this line' : leave}</option> : <option value='' disabled>Choose an account</option>}
                            {accounts.filter((account) => Number(account.code) === Number(row.accountCode) || unused.includes(account)).map((account) => <option key={account.code} value={account.code}>{account.name}</option>)}
                        </select>
                    </Field>
                    {rows.length > 1 ? (index < rows.length - 1
                        ? <Field label='Amount'><input type='number' inputMode='decimal' min='0' value={row.amount || ''} disabled={disabled} onChange={(event) => set(index, { amount: event.target.value })} /></Field>
                        : <Field label='Amount' hint='What the other lines leave.'><input readOnly tabIndex={-1} value={money(settled.find((line) => line.accountCode === Number(row.accountCode))?.amount)} /></Field>) : null}
                </div>
            ))}
            {!single && rows[rows.length - 1].accountCode && unused.length
                ? <Button small disabled={disabled} onClick={() => onChange([...rows.map((row, at) => (at === rows.length - 1 && !num(row.amount) ? { ...row, amount: '' } : row)), { accountCode: Number(unused[0].code), amount: 0 }])}>Split with another account</Button>
                : null}
        </div>
    )
}
