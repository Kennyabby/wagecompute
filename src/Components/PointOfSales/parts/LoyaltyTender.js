import { useContext, useState } from 'react'
import ContextProvider from '../../../Resources/ContextProvider'
import { Button, Field, Notice } from '../../Shared/ui/kit'
import { money } from './VoucherTender'

/**
 * Loyalty on the till's payment screen: find the customer by phone, or have
 * them join, so the sale earns points; and optionally pay part of it with
 * points they already have.
 *
 * Only the account number and points to use travel with the payment
 * (loyaltyAsk). The server works out what the points are worth and what the
 * sale earns, from the settings in Returns (wageserver Returns/returns.js
 * tendersFromPos), and refuses points the account no longer has.
 *
 * value: { accountNo, name, points, pointValue, spendPerPoint, use } or null.
 */
const LoyaltyTender = ({ remaining, value, onChange }) => {
    const { server, fetchServer } = useContext(ContextProvider)
    const [open, setOpen] = useState(false)
    const [phone, setPhone] = useState('')
    const [name, setName] = useState('')
    const [joining, setJoining] = useState(null)
    const [busy, setBusy] = useState(false)
    const [problem, setProblem] = useState('')
    const ask = (path, body) => fetchServer('POST', body, path, server)

    const pick = (account, rules) => {
        setOpen(false)
        setJoining(null)
        setPhone('')
        setName('')
        onChange({ ...account, pointValue: rules.pointValue, spendPerPoint: rules.spendPerPoint, use: '' })
    }
    const find = async () => {
        if (phone.replace(/\D/g, '').length < 7) { setProblem('Type the customer\'s phone number.'); return }
        if (typeof navigator !== 'undefined' && navigator.onLine === false) { setProblem('Loyalty needs a connection. Try again once online.'); return }
        setBusy(true)
        const resp = await ask('returns/loyalty/find', { phone })
        setBusy(false)
        if (resp?.err || !resp?.ok) { setProblem(resp?.mess || 'The customer could not be found.'); return }
        if (!resp.active) { setProblem('Loyalty is turned off for this workspace.'); return }
        setProblem('')
        if (!resp.account) { setJoining(resp.rules); return }
        if (resp.account.status !== 'active') { setProblem(`${resp.account.name} (${resp.account.accountNo}) is closed. Someone who manages loyalty can open it again in Returns.`); return }
        pick(resp.account, resp.rules)
    }
    const join = async () => {
        if (!name.trim()) { setProblem('Type the customer\'s name.'); return }
        setBusy(true)
        const resp = await ask('returns/loyalty/enrol', { name, phone })
        setBusy(false)
        if (resp?.err || !resp?.ok) { setProblem(resp?.mess || 'The customer could not join.'); return }
        setProblem('')
        pick(resp.account, joining)
    }

    if (value) {
        const use = Math.floor(Number(value.use || 0))
        const worth = Math.round(use * value.pointValue * 100) / 100
        const most = Math.min(value.points, value.pointValue > 0 ? Math.floor((remaining + 0.005) / value.pointValue) : 0)
        return (
            <div className='till-folio'>
                <div className='till-folio-head'>
                    <span><strong>{`${value.name} (${value.accountNo})`}</strong><small>{`${value.points.toLocaleString()} points, worth ${money(value.points * value.pointValue)}. Earns 1 point per ${money(value.spendPerPoint)}.`}</small></span>
                    <Button small variant='quiet' onClick={() => onChange(null)}>Remove</Button>
                </div>
                {value.points > 0 ? (
                    <Field label='Points to pay with' hint={`Up to ${most.toLocaleString()} on this bill. Leave empty to only earn points.`}>
                        <input type='number' inputMode='numeric' min='0' step='1' max={most} value={value.use} onChange={(e) => onChange({ ...value, use: e.target.value })} />
                    </Field>
                ) : null}
                {use > 0 ? <p className='ux-note'>{`${use.toLocaleString()} points pay ${money(worth)}.`}</p> : null}
                {use > value.points ? <Notice tone='warn'>{`The customer has only ${value.points.toLocaleString()} points.`}</Notice> : null}
            </div>
        )
    }

    return (
        <div className='till-folio'>
            {!open ? (
                <Button onClick={() => { setOpen(true); setProblem(''); setJoining(null) }}>Loyalty customer</Button>
            ) : (
                <>
                    <Field label='Customer phone'>
                        <input type='tel' autoFocus value={phone} maxLength={30} onChange={(e) => { setPhone(e.target.value); setJoining(null) }} onKeyDown={(e) => { if (e.key === 'Enter' && !joining) { e.preventDefault(); find() } }} />
                    </Field>
                    {joining ? (
                        <>
                            <p className='ux-note'>No loyalty customer has that number. Type their name to have them join.</p>
                            <Field label='Customer name'><input value={name} maxLength={120} onChange={(e) => setName(e.target.value)} /></Field>
                        </>
                    ) : null}
                    {problem ? <Notice tone='warn'>{problem}</Notice> : null}
                    <div className='till-tender-actions'>
                        {joining
                            ? <Button small variant='primary' disabled={busy} onClick={join}>{busy ? 'Saving...' : 'Join loyalty'}</Button>
                            : <Button small variant='primary' disabled={busy} onClick={find}>{busy ? 'Finding...' : 'Find the customer'}</Button>}
                        <Button small variant='quiet' onClick={() => setOpen(false)}>Cancel</Button>
                    </div>
                </>
            )}
        </div>
    )
}

export default LoyaltyTender
