import { useContext, useEffect, useRef, useState } from 'react'
import ContextProvider from '../../../Resources/ContextProvider'
import { Button, Field, Notice } from '../../Shared/ui/kit'

/**
 * Charge to folio, on the till's payment screen.
 *
 * The cashier finds an open folio (by number, name, room or patient number)
 * that this till's sales point may charge, and puts part or all of the order
 * on it. Only the request travels with the payment (folioAsk); the server
 * checks the folio, the sales point, the limit and the Charge to folio
 * permission again when the payment reaches it (wageserver POS/posOps.js),
 * and holds the payment for review if any of them fails.
 *
 * value: { folioNo, holderName, holderRef, available, amount } or null.
 */
const FolioTender = ({ wrh, remaining, value, onChange }) => {
    const { server, fetchServer } = useContext(ContextProvider)
    const [open, setOpen] = useState(false)
    const [search, setSearch] = useState('')
    const [found, setFound] = useState(null)
    const [problem, setProblem] = useState('')
    const turn = useRef(0)
    const money = (n) => `₦${Number(n || 0).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`

    useEffect(() => {
        if (!open) return undefined
        const mine = turn.current + 1
        turn.current = mine
        const wait = setTimeout(async () => {
            if (typeof navigator !== 'undefined' && navigator.onLine === false) { setProblem('Finding a folio needs a connection. Take another payment method, or try again once online.'); return }
            const resp = await fetchServer('POST', { search, salesPoint: wrh }, 'folios/lookup', server)
            if (turn.current !== mine) return
            if (resp?.err || !resp?.ok) { setProblem(resp?.mess || 'Folios could not be looked up.'); setFound([]); return }
            setProblem('')
            setFound(resp.folios || [])
        }, 250)
        return () => clearTimeout(wait)
    }, [open, search, wrh]) // eslint-disable-line react-hooks/exhaustive-deps

    const pick = (folio) => {
        const room = folio.available === null ? remaining : Math.min(remaining, folio.available)
        onChange({ ...folio, amount: room > 0 ? String(Math.round(room * 100) / 100) : '' })
        setOpen(false)
    }

    if (value) {
        const over = value.available !== null && Number(value.amount) > value.available + 0.005
        return (
            <div className='till-folio'>
                <div className='till-folio-head'>
                    <span><strong>{`Folio ${value.folioNo}`}</strong><small>{`${value.holderName}${value.holderRef ? ` (${value.holderRef})` : ''}`}</small></span>
                    <Button small variant='quiet' onClick={() => onChange(null)}>Remove</Button>
                </div>
                <Field label='Amount charged to the folio' hint={value.available === null ? 'This folio has no limit.' : `${money(value.available)} is left of its limit.`}>
                    <input type='number' inputMode='decimal' min='0' step='0.01' value={value.amount} onChange={(e) => onChange({ ...value, amount: e.target.value })} />
                </Field>
                {over ? <Notice tone='bad'>That is more than is left on the folio's limit.</Notice> : null}
            </div>
        )
    }

    return (
        <div className='till-folio'>
            {!open ? (
                <Button onClick={() => { setOpen(true); setFound(null); setSearch('') }}>Charge to folio</Button>
            ) : (
                <>
                    <Field label='Find the folio' hint={`Open folios that ${wrh || 'this till'} may charge.`}>
                        <input type='search' autoFocus value={search} placeholder='Folio number, name or room' onChange={(e) => setSearch(e.target.value)} />
                    </Field>
                    {problem ? <Notice tone='bad'>{problem}</Notice> : null}
                    {found === null && !problem ? <p className='ux-note'>Looking up folios...</p> : null}
                    {found && !found.length && !problem ? <p className='ux-note'>No open folio matches, or none takes charges from this till.</p> : null}
                    {found && found.length ? (
                        <ul className='till-folio-list'>
                            {found.map((folio) => (
                                <li key={folio.folioNo}>
                                    <button type='button' className='till-folio-pick' disabled={folio.available !== null && folio.available <= 0} onClick={() => pick(folio)}>
                                        <strong>{folio.folioNo}</strong>
                                        <span>{`${folio.holderName}${folio.holderRef ? ` (${folio.holderRef})` : ''}`}</span>
                                        <small>{folio.available === null ? `Owes ${money(folio.balance)}, no limit` : folio.available > 0 ? `Owes ${money(folio.balance)}, ${money(folio.available)} left` : 'Limit reached'}</small>
                                    </button>
                                </li>
                            ))}
                        </ul>
                    ) : null}
                    <Button small variant='quiet' onClick={() => setOpen(false)}>Cancel</Button>
                </>
            )}
        </div>
    )
}

export default FolioTender
