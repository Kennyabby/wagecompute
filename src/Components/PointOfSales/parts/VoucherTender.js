import { useContext, useState } from 'react'
import ContextProvider from '../../../Resources/ContextProvider'
import { Button, Field, Notice } from '../../Shared/ui/kit'

/**
 * Pay with a gift voucher or store credit, on the till's payment screen.
 *
 * The cashier types the code from the slip and the till asks the server for
 * the balance. Only the code and amount travel with the payment
 * (voucherAsk); the server checks the balance and expiry again and takes the
 * amount off the voucher when the payment reaches it (wageserver
 * Returns/returns.js tendersFromPos), so a voucher spent twice at two tills
 * is refused at the second.
 *
 * value: { voucherNo, code, balance, expiresOn, amount } or null.
 */
export const money = (n) => `₦${Number(n || 0).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`

const VoucherTender = ({ remaining, value, onChange }) => {
    const { server, fetchServer } = useContext(ContextProvider)
    const [open, setOpen] = useState(false)
    const [code, setCode] = useState('')
    const [busy, setBusy] = useState(false)
    const [problem, setProblem] = useState('')

    const check = async () => {
        const typed = code.toUpperCase().replace(/[^A-Z0-9]/g, '')
        if (typed.length < 12) { setProblem('Type the whole code from the voucher slip.'); return }
        if (typeof navigator !== 'undefined' && navigator.onLine === false) { setProblem('Checking a voucher needs a connection. Take another payment method, or try again once online.'); return }
        setBusy(true)
        const resp = await fetchServer('POST', { code: typed }, 'returns/voucher/check', server)
        setBusy(false)
        if (resp?.err || !resp?.ok) { setProblem(resp?.mess || 'The voucher could not be checked.'); return }
        if (!resp.active) { setProblem('Vouchers are not part of this workspace\'s plan.'); return }
        const voucher = resp.voucher
        if (voucher.status === 'expired') { setProblem(`Voucher ${voucher.voucherNo} expired on ${voucher.expiresOn}.`); return }
        if (voucher.status !== 'active' || !(voucher.balance > 0)) { setProblem(`Voucher ${voucher.voucherNo} has nothing left on it.`); return }
        const room = Math.min(remaining, voucher.balance)
        setProblem('')
        setOpen(false)
        setCode('')
        onChange({ ...voucher, code: typed, amount: room > 0 ? String(Math.round(room * 100) / 100) : '' })
    }

    if (value) {
        const over = Number(value.amount) > value.balance + 0.005
        return (
            <div className='till-folio'>
                <div className='till-folio-head'>
                    <span><strong>{`Voucher ${value.voucherNo}`}</strong><small>{`${money(value.balance)} on it${value.expiresOn ? `, expires ${value.expiresOn}` : ''}`}</small></span>
                    <Button small variant='quiet' onClick={() => onChange(null)}>Remove</Button>
                </div>
                <Field label='Amount paid from the voucher'>
                    <input type='number' inputMode='decimal' min='0' step='0.01' value={value.amount} onChange={(e) => onChange({ ...value, amount: e.target.value })} />
                </Field>
                {over ? <Notice tone='warn'>That is more than is on the voucher.</Notice> : null}
            </div>
        )
    }

    return (
        <div className='till-folio'>
            {!open ? (
                <Button onClick={() => { setOpen(true); setProblem(''); setCode('') }}>Pay with a voucher</Button>
            ) : (
                <>
                    <Field label='Voucher code' hint='The 12 letters and numbers on the slip.'>
                        <input autoFocus autoComplete='off' value={code} maxLength={20} placeholder='XXXX-XXXX-XXXX' onChange={(e) => setCode(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); check() } }} />
                    </Field>
                    {problem ? <Notice tone='warn'>{problem}</Notice> : null}
                    <div className='till-tender-actions'>
                        <Button small variant='primary' disabled={busy} onClick={check}>{busy ? 'Checking...' : 'Check the voucher'}</Button>
                        <Button small variant='quiet' onClick={() => setOpen(false)}>Cancel</Button>
                    </div>
                </>
            )}
        </div>
    )
}

export default VoucherTender
