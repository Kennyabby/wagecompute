import { useState } from 'react'
import { VatSelect, useVat } from '../Shared/vat'
import { Button, Dialog, Field, Notice } from '../Shared/ui/kit'

const TYPES = ['Income Statement', 'Balance Sheet']
const codeOf = (account) => Number(account?.['g/l code'])

/**
 * A new account in the Expenses section of the chart of accounts. The code
 * offered is the next free one under the chosen sub header; the server
 * checks it again against the whole chart before saving.
 */
const ExpenseAccount = ({ code, accounts, subHeaders, busy, problem, onSave, onClose }) => {
    const [parent, setParent] = useState(subHeaders.length === 1 ? String(codeOf(subHeaders[0])) : '')
    const [type, setType] = useState('Income Statement')
    const [name, setName] = useState('')
    const [glCode, setGlCode] = useState('')
    const [vatType, setVatType] = useState('')
    const { on: vatOn } = useVat()
    const [tried, setTried] = useState(false)

    const under = accounts.filter((account) => Number(account['sub-header-code']) === Number(parent))
    const last = Math.max(Number(parent) || Number(code) || 0, ...under.map(codeOf).filter(Number.isFinite))
    const suggested = parent ? last + 10 : ''
    const chosen = glCode === '' ? suggested : Number(glCode)
    const taken = accounts.some((account) => codeOf(account) === Number(chosen))
    const named = accounts.some((account) => String(account.name || '').trim().toLowerCase() === name.trim().toLowerCase())
    const missing = [!parent && 'the sub header', !name.trim() && 'the account name', !(Number(chosen) > 0) && 'the G/L code', vatOn && !vatType && 'its VAT'].filter(Boolean)
    const ready = !missing.length && !taken && !named

    return (
        <Dialog
            title='Add an expense account'
            onClose={() => { if (!busy) onClose() }}
            onSubmit={() => { setTried(true); if (ready && !busy) onSave({ 'header-code': code, 'sub-header-code': Number(parent), 'g/l code': Number(chosen), name: name.trim(), type, ...(vatType ? { vatType } : {}) }) }}
            footer={<><Button disabled={busy} onClick={onClose}>Cancel</Button><Button variant='primary' type='submit' disabled={busy}>{busy ? 'Adding...' : 'Add account'}</Button></>}
        >
            <p className='ux-note'>It is added under Expenses in the chart of accounts, and can be chosen as a category straight away.</p>
            {problem ? <div className='ux-message'><Notice tone='warn' title='Not added'><span role='alert'>{problem}</span></Notice></div> : null}
            {!subHeaders.length ? <div className='ux-message'><Notice tone='warn' title='No sub headers under Expenses'>Each account sits under a sub header. Ask a workspace admin to add one in the chart of accounts first.</Notice></div> : null}
            <div className='exp-pay-facts'>
                <Field label='Sub header'>
                    <select value={parent} disabled={busy} onChange={(event) => { setParent(event.target.value); setGlCode('') }}>
                        <option value=''>Choose a sub header</option>
                        {subHeaders.map((header) => <option key={codeOf(header)} value={codeOf(header)}>{header.name} ({codeOf(header)})</option>)}
                    </select>
                </Field>
                <Field label='Account type' hint='Day to day costs are on the income statement.'>
                    <select value={type} disabled={busy} onChange={(event) => setType(event.target.value)}>
                        {TYPES.map((entry) => <option key={entry} value={entry}>{entry}</option>)}
                    </select>
                </Field>
                <Field label='Account name' hint={named ? 'An expense account already has this name.' : undefined}>
                    <input value={name} maxLength={80} disabled={busy} onChange={(event) => setName(event.target.value)} />
                </Field>
                <Field label='G/L code' hint={taken ? 'That code is already used. The next free one is offered when the box is empty.' : parent ? `The next free code under it is ${suggested}.` : 'Choose the sub header first.'}>
                    <input type='number' min='1' step='1' value={glCode === '' ? suggested : glCode} disabled={busy || !parent} onChange={(event) => setGlCode(event.target.value)} />
                </Field>
                {vatOn ? <VatSelect value={vatType} disabled={busy} onChange={setVatType} hint='What an expense in this account starts with. Wages, rent and bank interest are exempt.' /> : null}
            </div>
            {tried && missing.length ? <p className='exp-error' role='alert'>Still needed: {missing.join(', ')}.</p> : null}
        </Dialog>
    )
}

export default ExpenseAccount
