// Electron desktop build only, replaces BillingSettingsPanel in the
// "Billing & Plan" settings tab (relabeled "License" for this build, see
// Settings.js). This app was paid for once via the offline license, not
// through any in-app subscription, so nothing here initiates payment; it
// just shows this install's current license status (read from the LOCAL
// bundled backend, same /desktop/license/* routes TenantSetup already
// uses) and links out to the real license portal for renewal/management.
import { useState, useEffect, useContext, useCallback } from 'react'
import ContextProvider from '../../Resources/ContextProvider'
import { Button, Card, Empty, Notice, SectionHead } from '../Shared/ui/kit'

const DesktopLicensePanel = () => {
    const { server } = useContext(ContextProvider)
    const [status, setStatus] = useState(null)
    const [busy, setBusy] = useState(false)
    const [message, setMessage] = useState('')

    const loadStatus = useCallback(async () => {
        try {
            const resp = await fetch(`${server}/desktop/license/status`)
            const data = await resp.json()
            setStatus(data)
        } catch (e) {
            setStatus({ ok: false })
        }
    }, [server])

    useEffect(() => { loadStatus() }, [loadStatus])

    const handleRecheck = async () => {
        setBusy(true)
        setMessage('')
        try {
            const resp = await fetch(`${server}/desktop/license/recheck`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({}) })
            const data = await resp.json()
            setMessage(data.reachedCentral ? 'License status refreshed.' : 'Could not reach the license server, so this is the last known status.')
        } catch (e) {
            setMessage('Could not reach the license server, so this is the last known status.')
        }
        await loadStatus()
        setBusy(false)
    }

    const daysRemaining = status?.expiresAt ? Math.ceil((status.expiresAt - Date.now()) / (24 * 60 * 60 * 1000)) : null

    return (
        <>
            <SectionHead
                title='License'
                description='The license this install runs on. Renewing and ending it is done on the license portal.'
                actions={(
                    <>
                        <Button disabled={busy} onClick={handleRecheck}>{busy ? 'Checking...' : 'Recheck Now'}</Button>
                        <Button variant='primary' onClick={() => window.electronAPI?.openExternalLink?.('https://epxcentral.com/offline-license-portal/login')}>Manage License (Renew / Terminate)</Button>
                    </>
                )}
            />
            {message && <div className='settings-gap-below' role='status'><Notice>{message}</Notice></div>}
            <Card>
                {!status?.activated ? <Empty>No license activated on this install.</Empty> : (
                    <dl className='settings-facts'>
                        <div className='settings-fact'><dt>Status</dt><dd>{status.licenseStatus || '-'}</dd></div>
                        <div className='settings-fact'><dt>Expires</dt><dd>{status.expiresAt ? `${new Date(status.expiresAt).toLocaleDateString('en-GB', { dateStyle: 'medium' })} (${daysRemaining} day(s) remaining)` : '--'}</dd></div>
                        <div className='settings-fact'><dt>Licensed Modules</dt><dd>{(status.modules || []).join(', ') || 'none'}</dd></div>
                    </dl>
                )}
            </Card>
        </>
    )
}

export default DesktopLicensePanel
