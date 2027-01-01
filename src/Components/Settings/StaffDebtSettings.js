import { useContext, useEffect, useState } from 'react'
import ContextProvider from '../../Resources/ContextProvider'
import { Button, Card, Dialog, Field, LoadFailed, Loading, Notice, SectionHead, Switch } from '../Shared/ui/kit'
import { staffDebtOn, useStaffDebt } from '../Shared/staffDebt'

const naira = (value) => `₦${Number(value || 0).toLocaleString(undefined, { maximumFractionDigits: 2 })}`

// Whether shortages are charged to the person responsible, and who picks the
// account when they are not (wageserver StaffDebt/staffDebtRoutes.js, admin
// only). The accounts themselves are listed under Accounting Links.
const StaffDebtSettings = ({ isAdmin, onOpenLinks }) => {
    const { fetchServer, server, settings, setSettings, company, companyRecord, getSettings, setAlert, setAlertState, setAlertTimeout } = useContext(ContextProvider)
    const on = staffDebtOn(settings)
    const { chosenBy } = useStaffDebt()
    const [accounts, setAccounts] = useState(null)
    const [failed, setFailed] = useState('')
    const [asking, setAsking] = useState(null)
    const [busy, setBusy] = useState(false)

    const ask = (path, body = {}) => Promise.resolve(fetchServer('POST', body, `staffDebt/${path}`, server)).catch(() => null)
    const load = async () => {
        const resp = await ask('accounts')
        if (!resp?.ok) { setFailed(resp?.mess || 'The shortage accounts could not be loaded. Check the connection and try again.'); return }
        setFailed('')
        setAccounts(resp)
    }
    useEffect(() => { if (isAdmin) load() }, [isAdmin]) // eslint-disable-line react-hooks/exhaustive-deps

    const say = (ok, text) => { setAlertState(ok ? 'success' : 'error'); setAlert(text); setAlertTimeout(ok ? 3500 : 5000) }
    const save = async (enabled, by) => {
        setBusy(true)
        const resp = await ask('save', { enabled, chosenBy: by })
        setBusy(false)
        say(!!resp?.ok, resp?.mess || 'The setting was not saved. Check the connection and try again.')
        if (!resp?.ok) return
        setAsking(null)
        // Shown at once; the saved copy follows.
        if (setSettings) setSettings((was) => [...(was || []).filter((entry) => entry?.name !== 'staffDebt'), resp.setting])
        getSettings(company, companyRecord)
    }
    // Switching off hides what staff owe, so the amount is shown first.
    const askOff = async () => {
        setBusy(true)
        const standing = await ask('standing')
        setBusy(false)
        if (!standing?.ok) { say(false, standing?.mess || 'What staff owe now could not be worked out. Try again.'); return }
        setAsking(standing)
    }

    const head = <SectionHead title='Staff debt' description='Whether a till or a stock count that comes up short is charged to the person responsible, or put to an account you choose.' />
    if (!isAdmin) return <>{head}<Notice tone='warn' title='Admins only'>Only a workspace admin can change the staff debt setting.</Notice></>
    if (failed) return <>{head}<Card><LoadFailed onRetry={load}>{failed}</LoadFailed></Card></>
    if (!accounts) return <>{head}<Card><Loading label='Loading the staff debt setting' rows={3} /></Card></>

    return (
        <>
            {head}
            <Card title='Charge shortages to staff'>
                <Switch
                    label={on ? 'On: shortages become a debt of the person responsible' : 'Off: shortages go to the accounts you listed'}
                    hint={on ? 'A session that closes short, a stock count that is short and unpaid sales are recorded against staff and recovered from them.' : 'No debt is recorded against staff. Debt recovery and staff debt figures are hidden, and the server refuses both.'}
                    checked={on}
                    disabled={busy}
                    onChange={(event) => (event.target.checked ? save(true, chosenBy) : askOff())}
                />
            </Card>
            {!on ? (
                <Card className='settings-gap' title='Who picks the account when a session is short'>
                    <Field label='The account is picked by' hint='Anyone who may not pick sees only the default account the shortage goes to. Whoever runs the Session Manager can change it afterwards either way.'>
                        <select value={chosenBy} disabled={busy} onChange={(event) => save(false, event.target.value)}>
                            <option value='ending'>Anyone ending a session</option>
                            <option value='manager'>Only admins and the Session Manager</option>
                        </select>
                    </Field>
                </Card>
            ) : null}
            <Card
                className='settings-gap'
                title='Accounts a shortage can go to'
                description='Used only while staff debt is off. Set under Accounting Links, Shortages.'
                actions={<Button small onClick={onOpenLinks}>Change accounts</Button>}
            >
                {accounts.accounts.length
                    ? <ul className='settings-plain-list'>{accounts.accounts.map((account) => <li key={account.code}>{`${account.code} - ${account.name}`}{account.code === accounts.defaultAccount ? ' (default)' : ''}</li>)}</ul>
                    : <Notice tone='warn' title='No account is set'>Choose a default account before switching staff debt off.</Notice>}
            </Card>
            {asking ? (
                <Dialog
                    title='Stop charging shortages to staff?'
                    onClose={() => setAsking(null)}
                    footer={<><Button disabled={busy} onClick={() => setAsking(null)}>Cancel</Button><Button variant='primary' disabled={busy || !accounts.defaultAccount} onClick={() => save(false, chosenBy)}>{busy ? 'Saving...' : 'Switch staff debt off'}</Button></>}
                >
                    <p>From now on a shortage goes to the account chosen at the till, or to {accounts.accounts.find((account) => account.code === accounts.defaultAccount)?.name || 'the default account'} when nobody chooses.</p>
                    {asking.people ? <Notice tone='warn' title={`${asking.people} ${asking.people === 1 ? 'person owes' : 'people owe'} ${naira(asking.amount)} now`}>This stays in the ledger but is hidden, and is not taken from pay or recovered until staff debt is switched on again. Recover or settle it first if you want it closed.</Notice> : <p className='ux-note'>Staff owe nothing now.</p>}
                    {asking.recoveriesWaiting ? <Notice tone='warn' title={`${asking.recoveriesWaiting} debt ${asking.recoveriesWaiting === 1 ? 'recovery is' : 'recoveries are'} waiting for approval`}>They cannot be posted while staff debt is off.</Notice> : null}
                    <p className='ux-note'>Pay slips already saved keep their figures.</p>
                </Dialog>
            ) : null}
        </>
    )
}

export default StaffDebtSettings
