import { useState } from 'react'
import { IoAdd, IoTrashOutline } from 'react-icons/io5'
import { Button, Dialog, Field, Notice } from '../Shared/ui/kit'
import { money, nameOf } from './partnerFields'

const blankLine = (customerId = '') => ({ customerId, enabled: true, limit: '' })

/**
 * Sets or asks for credit limits, from the Credit limits tab and from a
 * customer's panel. A final-rank approver's request is approved as it is sent
 * (server: customer-credit/request), so for them this reads as setting the
 * limit, and the note is optional. Everyone else sends a request that waits
 * for the approvers.
 *
 * customers: [{ customerId, name, customerNo, creditOn, creditLimit, available?, waiting? }]
 * only: a customer id, when the dialog is for that one customer.
 */
const CreditAskDialog = ({ customers, only = '', start = '', final, ask, say, onDone, onClose }) => {
    const [lines, setLines] = useState([blankLine(only || start)])
    const [reason, setReason] = useState('')
    const [busy, setBusy] = useState(false)
    const [problem, setProblem] = useState('')
    const one = only ? customers.find((c) => c.customerId === only) : null

    const setLine = (at, field, value) => setLines((was) => was.map((line, i) => (i === at ? { ...line, [field]: value } : line)))
    const send = async () => {
        const chosen = lines.filter((line) => line.customerId)
        if (!chosen.length) { setProblem('Choose at least one customer.'); return }
        const missing = chosen.find((line) => line.enabled && !(Number(line.limit) > 0))
        if (missing) { setProblem(`Enter the credit limit for ${customers.find((c) => c.customerId === missing.customerId)?.name || 'each customer'}, or choose Turn credit off.`); return }
        if (!final && !reason.trim()) { setProblem('Say why the credit is needed, so the approver can decide.'); return }
        setBusy(true)
        setProblem('')
        const resp = await ask('customer-credit/request', { reason, lines: chosen.map((line) => ({ customerId: line.customerId, enabled: line.enabled, limit: line.enabled ? Number(line.limit) : 0 })) })
        setBusy(false)
        if (resp?.err || !resp?.ok) { setProblem(resp?.mess || 'That did not go through. Check the connection and try again.'); return }
        say(resp.mess || 'Done.')
        onDone(resp)
    }

    const many = !only
    const title = final
        ? (one ? `Set the credit limit for ${one.name}` : 'Set credit limits')
        : (one ? `Ask for a credit limit for ${one.name}` : 'Ask for credit limits')

    return (
        <Dialog
            wide={many}
            title={title}
            onClose={() => { if (!busy) onClose() }}
            onSubmit={send}
            footer={<><Button disabled={busy} onClick={onClose}>Cancel</Button><Button variant='primary' type='submit' disabled={busy}>{busy ? 'Saving...' : final ? (lines.length > 1 ? 'Save limits' : 'Save limit') : 'Send for approval'}</Button></>}
        >
            <p className='ux-note'>
                A limit is how far beyond what they have paid a customer may buy. What they already owe uses it up.{' '}
                {final
                    ? 'You approve at the final rank, so this applies as soon as you save. It is kept with the other credit requests, approved by you.'
                    : 'Nothing changes until the request is approved up the ranks on Settings, Approval Rules, Customers & Vendors.'}
            </p>
            {problem ? <Notice tone='bad' title={final ? 'Not saved yet' : 'Not sent yet'}>{problem}</Notice> : null}
            {lines.map((line, at) => {
                const current = customers.find((c) => c.customerId === line.customerId)
                const taken = lines.filter((_, i) => i !== at).map((other) => other.customerId)
                return (
                    <div key={at} className='bpx-credit-line'>
                        {many ? (
                            <Field label='Customer'>
                                <select value={line.customerId} onChange={(event) => setLine(at, 'customerId', event.target.value)}>
                                    <option value=''>Choose a customer</option>
                                    {customers.filter((c) => !taken.includes(c.customerId) && (!c.waiting || c.customerId === line.customerId)).map((c) => <option key={c.customerId} value={c.customerId}>{nameOf(c.name, c.customerNo)}</option>)}
                                </select>
                            </Field>
                        ) : null}
                        <Field label='Credit'>
                            <select value={line.enabled ? 'on' : 'off'} onChange={(event) => setLine(at, 'enabled', event.target.value === 'on')}>
                                <option value='on'>Give a limit</option>
                                <option value='off'>Turn credit off</option>
                            </select>
                        </Field>
                        {line.enabled ? (
                            <Field label='Limit (NGN)'>
                                <input type='number' inputMode='decimal' min='0' step='0.01' value={line.limit} onChange={(event) => setLine(at, 'limit', event.target.value)} placeholder='0.00' />
                            </Field>
                        ) : null}
                        {lines.length > 1 ? <Button small variant='quiet' aria-label='Remove this customer' onClick={() => setLines((was) => was.filter((_, i) => i !== at))}><IoTrashOutline /> Remove</Button> : null}
                        {current ? <p className='ux-note bpx-credit-now'>{`Now: ${current.creditOn ? `limit ${money(current.creditLimit)}` : 'no credit'}.${typeof current.available === 'number' ? ` Available ${money(current.available)}.` : ''}`}</p> : null}
                    </div>
                )
            })}
            {many && lines.length < 50 ? <Button small onClick={() => setLines((was) => [...was, blankLine()])}><IoAdd /> Add another customer</Button> : null}
            <Field label={final ? 'Note (optional)' : 'Why it is needed'}>
                <textarea rows={3} maxLength={500} value={reason} onChange={(event) => setReason(event.target.value)} />
            </Field>
        </Dialog>
    )
}

export default CreditAskDialog
