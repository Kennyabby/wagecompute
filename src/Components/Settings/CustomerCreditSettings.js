import { useContext, useEffect, useState } from 'react'
import ContextProvider from '../../Resources/ContextProvider'
import { Card, LoadFailed, Loading, Notice, SectionHead, Switch } from '../Shared/ui/kit'
import useWho from '../Inventory/useWho'

// The workspace switch for the customer funds check
// (server: BusinessPartners/customerCredit.js). It lives in Settings because
// it changes how every sales order, shipment and invoice is posted. The
// limits themselves are asked for and approved under Customers & Vendors,
// Credit limits. The switch is kept where the credit workflow keeps it, so
// it is read and changed through the credit routes, admin only.
const when = (ms) => (ms ? new Date(ms).toLocaleString(undefined, { day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' }) : '')

const CustomerCreditSettings = ({ isAdmin }) => {
    const { fetchServer, server, setAlert, setAlertState, setAlertTimeout } = useContext(ContextProvider)
    const who = useWho()
    const [state, setState] = useState(null)
    const [failed, setFailed] = useState('')
    const [busy, setBusy] = useState(false)

    const load = async () => {
        const resp = await fetchServer('POST', {}, 'customer-credit/fundsCheck', server)
        if (!resp || resp.err || !resp.ok) { setFailed(resp?.mess || 'The customer funds check could not be loaded. Check the connection and try again.'); return }
        setFailed('')
        setState(resp)
    }
    useEffect(() => { if (isAdmin) load() }, [isAdmin]) // eslint-disable-line react-hooks/exhaustive-deps

    const flip = async (on) => {
        setBusy(true)
        try {
            const resp = await fetchServer('POST', { on }, 'customer-credit/setFundsCheck', server)
            const ok = resp && !resp.err && resp.ok !== false
            setAlertState(ok ? 'success' : 'error')
            setAlert(resp?.mess || (ok ? 'Saved.' : 'The switch was not changed. Check the connection and try again.'))
            setAlertTimeout(ok ? 3500 : 5000)
            if (ok) await load()
        } finally {
            setBusy(false)
        }
    }

    const head = <SectionHead title='Customer credit' description='Whether sales to corporate customers are checked against what they have paid. Credit limits are asked for and approved under Customers & Vendors, Credit limits.' />
    if (!isAdmin) return <>{head}<Notice tone='warn' title='Admins only'>Only a workspace admin can turn the customer funds check on or off.</Notice></>
    if (failed) return <>{head}<Card><LoadFailed onRetry={load}>{failed}</LoadFailed></Card></>
    if (!state) return <>{head}<Card><Loading label='Loading the customer funds check' rows={3} /></Card></>

    return (
        <>
            {head}
            <Card
                title='Customer funds check'
                description='While this is on, a sales order, a shipment or an invoice is refused when the customer has not paid in enough to cover it, unless the shortfall fits within their approved credit limit. Open sales orders count against what they have paid. Quotes are not checked.'
            >
                <Switch
                    label={state.fundsCheck ? 'On: sales documents are checked' : 'Off: sales documents are not checked'}
                    hint='Applies to the next document saved, shipped or posted. Documents already posted are not changed.'
                    checked={!!state.fundsCheck}
                    disabled={busy}
                    onChange={(event) => flip(event.target.checked)}
                />
                {state.changedAt ? <p className='ux-note'>{`Last turned ${state.fundsCheck ? 'on' : 'off'} by ${who(state.changedBy)} on ${when(state.changedAt)}.`}</p> : null}
            </Card>
            {state.history?.length ? (
                <Card title='Changes' description='The last ten times the check was turned on or off.'>
                    <ul className='ux-note'>
                        {state.history.map((entry) => <li key={`${entry.at}-${entry.by}`}>{`${entry.fundsCheck ? 'Turned on' : 'Turned off'} by ${who(entry.by)}, ${when(entry.at)}`}</li>)}
                    </ul>
                </Card>
            ) : null}
        </>
    )
}

export default CustomerCreditSettings
