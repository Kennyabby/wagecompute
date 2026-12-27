import { useContext, useEffect, useState } from 'react'
import ContextProvider from '../../Resources/ContextProvider'
import { Button, Card, Field, LoadFailed, Loading, Notice } from '../Shared/ui/kit'
import { isFullAdmin } from '../Offline Sync/OfflineSyncModal'

// The password someone without full admin rights types to open Offline Sync
// (wageserver offlineSyncLock.js). The server keeps only a hash, so this card
// can say whether one is set, never what it is.
const OfflineSyncPassword = () => {
    const { fetchServer, server, companyRecord, setAlert, setAlertState, setAlertTimeout } = useContext(ContextProvider)
    const admin = isFullAdmin(companyRecord)
    const [state, setState] = useState(null)
    const [failed, setFailed] = useState(false)
    const [password, setPassword] = useState('')
    const [again, setAgain] = useState('')
    const [busy, setBusy] = useState(false)
    const [problem, setProblem] = useState('')

    const load = async () => {
        setFailed(false)
        const resp = await fetchServer('POST', {}, 'offlineSync/lockStatus', server).catch(() => null)
        if (!resp || resp.err) { setFailed(true); return }
        setState(resp)
    }
    useEffect(() => { if (admin) load() }, [admin]) // eslint-disable-line react-hooks/exhaustive-deps

    const say = (text) => { setAlertState('success'); setAlert(text); setAlertTimeout(4000) }
    const save = async (remove = false) => {
        if (busy) return
        setProblem('')
        if (!remove) {
            if (password.length < 6) { setProblem('Use at least 6 characters.'); return }
            if (password !== again) { setProblem('The two passwords are not the same.'); return }
        }
        setBusy(true)
        const resp = await fetchServer('POST', remove ? { remove: true } : { password }, 'settings/saveOfflineSyncLock', server).catch(() => null)
        setBusy(false)
        if (!resp || resp.err) { setProblem(resp?.mess || 'It could not be saved. Please try again.'); return }
        setPassword('')
        setAgain('')
        say(resp.mess)
        load()
    }

    if (!admin) return <Card title='Offline Sync password'><p className='ux-note'>Only a workspace admin can set the Offline Sync password.</p></Card>
    if (failed) return <Card title='Offline Sync password'><LoadFailed onRetry={load}>Whether a password is set could not be checked.</LoadFailed></Card>
    if (!state) return <Card title='Offline Sync password'><Loading label='Checking the password' rows={2} /></Card>
    const changedOn = state.updatedAt ? new Date(state.updatedAt).toLocaleString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : ''

    return (
        <Card
            title='Offline Sync password'
            description='Offline Sync shows the sales and session changes a device has not sent yet. Admins with every permission open it directly. Anyone else with POS or delivery is asked for this password, so a cashier cannot open it alone but an admin can type it at that till.'
            footer={admin ? (
                <>
                    {state.set ? <Button variant='danger' className='settings-push' disabled={busy} onClick={() => save(true)}>Remove the password</Button> : null}
                    <Button variant='primary' disabled={busy || !password} onClick={() => save(false)}>{busy ? 'Saving...' : state.set ? 'Change the password' : 'Set the password'}</Button>
                </>
            ) : null}
        >
            <div className='settings-gap-below'>
                {state.set
                    ? <Notice title='A password is set'>{changedOn ? `Last changed ${changedOn}${state.updatedBy ? ` by ${state.updatedBy}` : ''}.` : null} It is stored scrambled, so nobody can read it back. Set a new one to change it.</Notice>
                    : <Notice tone='warn' title='No password is set'>Only admins with every permission can open Offline Sync until one is set.</Notice>}
            </div>
            {problem ? <div className='settings-gap-below'><Notice tone='warn' title='Not saved'><span role='alert'>{problem}</span></Notice></div> : null}
            {admin ? (
                <div className='ux-grid'>
                    <Field label={state.set ? 'New password' : 'Password'} hint='6 to 100 characters.'>
                        <input type='password' autoComplete='new-password' maxLength={100} value={password} disabled={busy} onChange={(event) => setPassword(event.target.value)} />
                    </Field>
                    <Field label='Type it again'>
                        <input type='password' autoComplete='new-password' maxLength={100} value={again} disabled={busy} onChange={(event) => setAgain(event.target.value)} />
                    </Field>
                </div>
            ) : <p className='ux-note'>Only a workspace admin can set this password.</p>}
        </Card>
    )
}

export default OfflineSyncPassword
