// Electron desktop build only, the pre-login local workspace manager
// (App.js renders this instead of LandingPage at '/' when
// window.electronAPI.isElectron is set, which only ever happens inside the
// desktop shell, see electron/preload.js). Mirrors Odoo's on-premise
// database manager: a single master password (independent of any user's own
// login) gates listing/creating tenant databases in the bundled local
// MongoDB, before the normal Login screen is ever reached.
//
// Ahead of all of that now sits the offline-license gate (see
// wageserver/UserModule/Users/userLogin.js's /desktop/license/* routes and
// wageserver/UserModule/OfflineLicense/offlineLicense.js on the central
// side): a purchased, verified license key is required before the master
// password / workspace picker is ever reached at all, and the app can be
// locked out again later if it goes too long without reconnecting or its
// license lapses, both checked here since this is the one place already
// positioned to react to the result.
import { useState, useEffect, useContext } from 'react'
import { useNavigate } from 'react-router-dom'
import ContextProvider from '../../Resources/ContextProvider'
import { setDesktopTenant, callDesktop } from '../../Resources/ClientServerAPIConn/fetchServer'
import applogo from '../../Resources/assets/images/enterprisecompute.png'
import { Button, Check, Field, Loading, Notice } from '../Shared/ui/kit'
import SignShell from '../Login/SignShell'
import IndustrySelect from '../Shared/IndustrySelect'

const emptyCreateFields = {
    companyName: '', subdomain: '', fullName: '', emailid: '', password: '',
    address: '', city: '', country: 'Nigeria', state: '', industry: '',
}

// mode='initial' (default): the full first-run chain, terms, license,
// master-password setup-or-entry, picker/create. Used at '/' whenever no
// database has ever been selected on this install.
// mode='switch': terms/license are install-wide one-time gates unrelated to
// which database is active, so this skips straight to the master-password
// gate (already set, by definition, in this mode) then the picker/create.
// Reached only via Settings > Databases once a database is already in use,
// which is the one deliberate door back into this screen after first run.
const TenantSetup = ({ mode = 'initial' }) => {
    const { server, loadPage } = useContext(ContextProvider)
    const Navigate = useNavigate()

    // 'termsChecking' | 'termsGate' |
    // 'licenseChecking' | 'licenseActivate' | 'licenseBlocked' |
    // 'checking' | 'setMaster' | 'enterMaster' | 'picker' | 'create'
    const [stage, setStage] = useState(mode === 'switch' ? 'checking' : 'termsChecking')
    const [termsAgreed, setTermsAgreed] = useState(false)
    const [licenseKeyInput, setLicenseKeyInput] = useState('')
    const [licenseBlockInfo, setLicenseBlockInfo] = useState(null) // { reachedCentral, mess }
    const [masterPassword, setMasterPassword] = useState('')
    const [masterPasswordConfirm, setMasterPasswordConfirm] = useState('')
    const [setupToken, setSetupToken] = useState('')
    const [tenants, setTenants] = useState([])
    const [createFields, setCreateFields] = useState({ ...emptyCreateFields })
    const [message, setMessage] = useState('')
    const [busy, setBusy] = useState(false)

    const proceedPastLicenseGate = async () => {
        const resp = await callDesktop(server, 'desktop/hasMasterPassword')
        setStage(resp.ok && resp.hasMasterPassword ? 'enterMaster' : 'setMaster')
    }

    const runLicenseRecheck = async ({ blocking }) => {
        const resp = await callDesktop(server, 'desktop/license/recheck', {})
        if (resp.blocked) {
            setLicenseBlockInfo({
                reachedCentral: !!resp.reachedCentral,
                mess: resp.reachedCentral
                    ? (resp.mess || 'Your license is no longer valid. Please renew or contact support.')
                    : 'This app needs to connect to the internet to continue. Please connect to a stable internet connection and try again.',
            })
            if (blocking) setStage('licenseBlocked')
        } else if (blocking) {
            await proceedPastLicenseGate()
        }
        return resp
    }

    const startLicenseFlow = async () => {
        const status = await callDesktop(server, 'desktop/license/status')
        if (!status.ok || !status.activated) {
            setStage('licenseActivate')
            return
        }
        const blocked = status.overdue || status.licenseStatus !== 'active'
        if (blocked) {
            await runLicenseRecheck({ blocking: true })
        } else {
            await proceedPastLicenseGate()
            // Opportunistic, non-blocking, lets a well-connected install
            // silently pick up a renewed expiry/updated modules/reset
            // connectivity deadline on any day it happens to be online,
            // not just on its deadline day.
            runLicenseRecheck({ blocking: false })
        }
    }

    // The very first thing this screen ever checks, nothing else (license
    // activation, master password, workspace creation) is reachable until
    // this install has a recorded, timestamped acceptance. Runs once on
    // launch; the license flow below only starts once this clears.
    useEffect(() => {
        (async () => {
            if (mode === 'switch') {
                // Terms/license were already satisfied to get this install
                // into a usable state at all, re-checking them here would
                // just be the exact "why am I being asked this again"
                // fatigue this mode exists to avoid. Master password is not
                // skippable: it's the one gate this entry point exists to
                // enforce every time.
                await proceedPastLicenseGate()
                return
            }
            const status = await callDesktop(server, 'desktop/terms/status')
            if (status.ok && status.accepted) {
                await startLicenseFlow()
            } else {
                setStage('termsGate')
            }
        })()
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [])

    const handleAcceptTerms = async () => {
        if (!termsAgreed) {
            setMessage('You must agree to the Terms of Service and Privacy Policy to continue.')
            return
        }
        setMessage('')
        setBusy(true)
        const resp = await callDesktop(server, 'desktop/terms/accept', {})
        setBusy(false)
        if (!resp.ok) {
            setMessage(resp.mess || 'Could not record your acceptance. Please try again.')
            return
        }
        setStage('licenseChecking')
        await startLicenseFlow()
    }

    const handleActivateLicense = async () => {
        setMessage('')
        if (!licenseKeyInput.trim()) {
            setMessage('Enter your license key.')
            return
        }
        setBusy(true)
        const resp = await callDesktop(server, 'desktop/license/activate', { licenseKey: licenseKeyInput.trim() })
        setBusy(false)
        if (!resp.ok) {
            setMessage(resp.mess || 'License activation failed.')
            return
        }
        await proceedPastLicenseGate()
    }

    const handleRetryLicenseBlock = async () => {
        setBusy(true)
        await runLicenseRecheck({ blocking: true })
        setBusy(false)
    }

    const loadTenants = async (token) => {
        const resp = await callDesktop(server, 'desktop/listLocalTenants', undefined, token)
        if (resp.ok) {
            setTenants(resp.tenants || [])
            setStage('picker')
        } else {
            setMessage(resp.mess || 'Could not load local workspaces.')
        }
    }

    const handleSetMasterPassword = async () => {
        setMessage('')
        if (masterPassword.length < 8) {
            setMessage('Master password must be at least 8 characters.')
            return
        }
        if (masterPassword !== masterPasswordConfirm) {
            setMessage('Passwords do not match.')
            return
        }
        setBusy(true)
        const resp = await callDesktop(server, 'desktop/setMasterPassword', { password: masterPassword })
        if (!resp.ok) {
            setBusy(false)
            setMessage(resp.mess || 'Could not set the master password.')
            return
        }
        const verifyResp = await callDesktop(server, 'desktop/verifyMasterPassword', { password: masterPassword })
        setBusy(false)
        if (!verifyResp.ok) {
            setMessage(verifyResp.mess || 'Master password was set, but verification failed. Please try entering it.')
            setStage('enterMaster')
            return
        }
        setSetupToken(verifyResp.setupToken)
        await loadTenants(verifyResp.setupToken)
    }

    const handleVerifyMasterPassword = async () => {
        setMessage('')
        setBusy(true)
        const resp = await callDesktop(server, 'desktop/verifyMasterPassword', { password: masterPassword })
        setBusy(false)
        if (!resp.ok) {
            setMessage(resp.mess || 'Could not verify the master password.')
            return
        }
        setSetupToken(resp.setupToken)
        await loadTenants(resp.setupToken)
    }

    // Tries to silently resume a database's session using whatever refresh
    // token Electron's main process may have stored for it (see
    // electron/main.js and wageserver's POST /desktop/session/resume).
    // This is what lets switching back to a database not logged out of, and
    // not expired, skip login entirely. Returns whether it succeeded;
    // callers fall back to the normal /login screen for that database
    // otherwise (first-ever visit to a database, an expired session, or a
    // database explicitly logged out of all resolve to no stored token or a
    // rejected resume, both handled identically here).
    const attemptResumeSession = async (db) => {
        const refreshToken = await window.electronAPI?.getTenantRefreshToken?.(db)
        if (!refreshToken) return false
        const resp = await callDesktop(server, 'desktop/session/resume', { refreshToken, db })
        if (!resp.ok || !resp.id) return false
        const now = Date.now()
        let sess = 0
        String(resp.id).split('').forEach((chr) => { sess += chr.codePointAt(0) })
        window.localStorage.setItem('sessn-cmp', db)
        window.localStorage.setItem('sess-recg-id', now + '-' + sess)
        window.localStorage.setItem('idt-curr-usr', now + '')
        window.localStorage.setItem('sessn-id', resp.id)
        if (resp.refreshToken) window.electronAPI?.saveTenantRefreshToken?.(db, resp.refreshToken)
        window.electronAPI?.notifyUserLoggedIn?.()
        loadPage(resp.id, 'dashboard', { fresh: true })
        return true
    }

    const handleSelectTenant = async (tenant) => {
        setDesktopTenant(tenant.db)
        setBusy(true)
        const resumed = await attemptResumeSession(tenant.db)
        setBusy(false)
        if (!resumed) Navigate('/login')
    }

    const handleCreateFieldChange = (e) => {
        const { name, value } = e.target
        setCreateFields((prev) => {
            const updated = { ...prev, [name]: value }
            if (name === 'companyName' && !prev.subdomain) {
                updated.subdomain = value.toLowerCase().replace(/[^a-z0-9]/g, '')
            }
            return updated
        })
    }

    const handleCreateTenant = async () => {
        setMessage('')
        const { companyName, fullName, emailid, password } = createFields
        if (!companyName || !fullName || !emailid || !password) {
            setMessage('Company name, your name, email, and password are all required.')
            return
        }
        if (password.length < 8) {
            setMessage('Password must be at least 8 characters.')
            return
        }
        setBusy(true)
        // Requires being online for this one call, see
        // /desktop/license/create-branch, to confirm the subdomain against
        // the offline license (exact match for the very first workspace,
        // unique-per-account for any later branch). Every later app launch
        // does not need to repeat this.
        const resp = await callDesktop(server, 'desktop/license/create-branch', createFields, setupToken)
        setBusy(false)
        if (!resp.ok) {
            setMessage(resp.mess || 'Could not create the local workspace.')
            return
        }
        setDesktopTenant(resp.tenant.db)
        Navigate('/login')
    }

    const HEAD = {
        termsChecking: ['Loading', ''],
        termsGate: ['Before you start', 'Review the Terms of Service and Privacy Policy. They open in your web browser.'],
        licenseChecking: ['Checking your licence', ''],
        licenseActivate: ['Activate this app', 'Enter your offline licence key. You can find or buy one in the licence portal on our website.'],
        licenseBlocked: ['Licence check needed', ''],
        checking: ['Checking this computer', ''],
        setMaster: ['Choose a master password', "First-time setup. This password is separate from everyone's own sign-in and is asked for every time the workspace manager opens."],
        enterMaster: ['Unlock the workspace manager', 'Enter the master password for this computer.'],
        picker: ['Choose a workspace', 'Pick the workspace to open on this computer.'],
        create: ['Create a workspace', 'Going online for this one step confirms the workspace against your licence.'],
    }
    const [title, lead] = HEAD[stage] || ['', '']

    return (
        <SignShell
            logo={applogo}
            wide={stage === 'create'}
            statement='Your workspaces, on this computer.'
            note='Everything runs from the local database. The app goes online to check the licence and to sync.'
        >
            <div>
                <p className='sign-note'>Enterprise Compute Desktop</p>
                <h1>{title}</h1>
                {lead ? <p className='sign-muted'>{lead}</p> : null}
            </div>

            {message && <div role='alert'><Notice tone='warn'>{message}</Notice></div>}

            {['termsChecking', 'licenseChecking', 'checking'].includes(stage) && <Loading label={title} rows={2} />}

            {stage === 'termsGate' && (
                <div className='sign-stack'>
                    <div className='sign-row is-buttons'>
                        <Button onClick={() => window.electronAPI?.openExternalLink?.('https://epxcentral.com/terms')}>View Terms of Service</Button>
                        <Button onClick={() => window.electronAPI?.openExternalLink?.('https://epxcentral.com/privacy')}>View Privacy Policy</Button>
                    </div>
                    <Check label='I have read and agree to the Terms of Service and Privacy Policy.' checked={termsAgreed} onChange={(e) => setTermsAgreed(e.target.checked)} />
                    <Button variant='primary' className='sign-submit' disabled={busy || !termsAgreed} onClick={handleAcceptTerms}>
                        {busy ? 'Continuing...' : 'Continue'}
                    </Button>
                </div>
            )}

            {stage === 'licenseActivate' && (
                <form className='sign-stack' onSubmit={(e) => { e.preventDefault(); handleActivateLicense() }}>
                    <Field label='Licence key'>
                        <input
                            type='text'
                            className='sign-key'
                            placeholder='EC-XXXX-XXXX-XXXX-XXXX'
                            value={licenseKeyInput}
                            onChange={(e) => setLicenseKeyInput(e.target.value.toUpperCase())}
                            autoFocus
                        />
                    </Field>
                    <Button variant='primary' type='submit' className='sign-submit' disabled={busy}>
                        {busy ? 'Activating...' : 'Activate licence'}
                    </Button>
                </form>
            )}

            {stage === 'licenseBlocked' && licenseBlockInfo && (
                <div className='sign-stack'>
                    <Notice tone='warn'>{licenseBlockInfo.mess}</Notice>
                    <Button variant='primary' className='sign-submit' disabled={busy} onClick={handleRetryLicenseBlock}>
                        {busy ? 'Checking...' : 'Check again'}
                    </Button>
                    {licenseBlockInfo.reachedCentral && (
                        <Button onClick={() => { setLicenseKeyInput(''); setStage('licenseActivate') }}>Enter a different licence key</Button>
                    )}
                </div>
            )}

            {stage === 'setMaster' && (
                <form className='sign-stack' onSubmit={(e) => { e.preventDefault(); handleSetMasterPassword() }}>
                    <Field label='Master password' hint='At least 8 characters.'>
                        <input type='password' autoComplete='new-password' value={masterPassword} onChange={(e) => setMasterPassword(e.target.value)} autoFocus />
                    </Field>
                    <Field label='Confirm master password'>
                        <input type='password' autoComplete='new-password' value={masterPasswordConfirm} onChange={(e) => setMasterPasswordConfirm(e.target.value)} />
                    </Field>
                    <Button variant='primary' type='submit' className='sign-submit' disabled={busy}>
                        {busy ? 'Setting up...' : 'Save master password'}
                    </Button>
                </form>
            )}

            {stage === 'enterMaster' && (
                <form className='sign-stack' onSubmit={(e) => { e.preventDefault(); handleVerifyMasterPassword() }}>
                    <Field label='Master password'>
                        <input type='password' autoComplete='current-password' value={masterPassword} onChange={(e) => setMasterPassword(e.target.value)} autoFocus />
                    </Field>
                    <Button variant='primary' type='submit' className='sign-submit' disabled={busy}>
                        {busy ? 'Checking...' : 'Unlock'}
                    </Button>
                </form>
            )}

            {stage === 'picker' && (
                <div className='sign-stack'>
                    {tenants.length === 0 && <Notice>No workspaces on this computer yet. Create one below.</Notice>}
                    {tenants.length > 0 && (
                        <ul className='sign-choices'>
                            {tenants.map((tenant) => (
                                <li key={tenant.db}>
                                    <button type='button' className='sign-choice-row' disabled={busy} onClick={() => handleSelectTenant(tenant)}>
                                        <strong>{tenant.name}</strong>
                                        <span>Open</span>
                                    </button>
                                </li>
                            ))}
                        </ul>
                    )}
                    <Button onClick={() => setStage('create')}>Create a new workspace</Button>
                </div>
            )}

            {stage === 'create' && (
                <form className='sign-stack' onSubmit={(e) => { e.preventDefault(); handleCreateTenant() }}>
                    <div className='sign-grid'>
                        <Field label='Company name'>
                            <input name='companyName' value={createFields.companyName} onChange={handleCreateFieldChange} autoFocus />
                        </Field>
                        <Field label='Workspace ID' hint='Must match the one on your licence for the first workspace.'>
                            <input name='subdomain' value={createFields.subdomain} onChange={handleCreateFieldChange} />
                        </Field>
                        <Field label='Your full name'>
                            <input name='fullName' autoComplete='name' value={createFields.fullName} onChange={handleCreateFieldChange} />
                        </Field>
                        <Field label='Your email'>
                            <input name='emailid' type='email' autoComplete='email' value={createFields.emailid} onChange={handleCreateFieldChange} />
                        </Field>
                        <Field label='Password' hint='At least 8 characters.'>
                            <input name='password' type='password' autoComplete='new-password' value={createFields.password} onChange={handleCreateFieldChange} />
                        </Field>
                        <Field label='Address'>
                            <input name='address' autoComplete='street-address' value={createFields.address} onChange={handleCreateFieldChange} />
                        </Field>
                        <Field label='City'>
                            <input name='city' value={createFields.city} onChange={handleCreateFieldChange} />
                        </Field>
                        <Field label='State'>
                            <input name='state' value={createFields.state} onChange={handleCreateFieldChange} />
                        </Field>
                    </div>
                    <IndustrySelect value={createFields.industry} onChange={(value, event) => handleCreateFieldChange(event)} hint='The trial opens the modules this business needs, with a dashboard, menu and settings to match. Other modules can be added in Settings, Billing.' />
                    <div className='sign-row is-buttons'>
                        <Button variant='primary' type='submit' disabled={busy}>{busy ? 'Creating...' : 'Create workspace'}</Button>
                        <Button onClick={() => setStage('picker')}>Cancel</Button>
                    </div>
                </form>
            )}
        </SignShell>
    )
}

export default TenantSetup
