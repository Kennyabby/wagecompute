import { useState, useEffect, useContext, useCallback } from 'react'
import { useNavigate } from 'react-router-dom'
import ContextProvider from '../../Resources/ContextProvider'
import MODULE_ICONS from '../../Resources/moduleIcons'
import { toggleModuleSelection, neededByNote, desktopModules } from '../../Resources/moduleSelection'
import { confirmAction } from '../../Resources/confirmAction'
import applogo from '../../Resources/assets/images/enterprisecompute.png'
import { Button, Field, Notice, Tag } from '../Shared/ui/kit'
import SignShell from '../Login/SignShell'
import { HumanCheck, useHumanCheck } from '../Shared/HumanCheck/HumanCheck'

const TOKEN_KEY = 'offline-portal-token'
const ONE_MONTH_MS = 31 * 24 * 60 * 60 * 1000

// The offline customer's own account, separate from any tenant/dashboard
// login. Only ever shows subscription status, the license key, and
// renew/terminate/reset-activation/register-new-license actions (see plan:
// "must not have access online to those modules"). Drawn with the same
// sign-in layout as the workspace pages, since it is a sign-in of its own.
const OfflineLicensePortal = () => {
  const { server } = useContext(ContextProvider)
  const navigate = useNavigate()
  const [stage, setStage] = useState('login') // login | dashboard
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [account, setAccount] = useState(null)
  const [license, setLicense] = useState(null)
  const [branches, setBranches] = useState([])
  const [message, setMessage] = useState('')
  const [busy, setBusy] = useState(false)
  const human = useHumanCheck('licence-portal-sign-in')

  // "Register for a new license", distinct from Renew (same key, extended
  // expiry): issues a brand new key under this same account, e.g. after a
  // termination, or just to start over with a different module set.
  const [showNewLicensePicker, setShowNewLicensePicker] = useState(false)
  const [moduleCatalog, setModuleCatalog] = useState([])
  const [offlinePricing, setOfflinePricing] = useState({})
  const [selectedModules, setSelectedModules] = useState([])

  const authedFetch = useCallback((path, options = {}) => {
    const token = window.localStorage.getItem(TOKEN_KEY)
    return fetch(`${server}/${path}`, {
      ...options,
      headers: {
        'Content-Type': 'application/json',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...(options.headers || {}),
      },
    }).then(r => r.json())
  }, [server])

  const loadMe = useCallback(async () => {
    const resp = await authedFetch('offline-license-portal/me')
    if (resp.ok) {
      setAccount(resp.account)
      setLicense(resp.license)
      setBranches(resp.branches || [])
      setStage('dashboard')
    } else {
      window.localStorage.removeItem(TOKEN_KEY)
      setStage('login')
    }
  }, [authedFetch])

  useEffect(() => {
    document.title = "License Portal | Enterprise Compute Central"
    if (window.localStorage.getItem(TOKEN_KEY)) loadMe()
  }, [loadMe])

  useEffect(() => {
    fetch(`${server}/platform-modules`).then(r => r.json()).then((data) => {
      if (data?.ok) {
        setModuleCatalog(data.catalog || [])
        setOfflinePricing(data.offlinePricing || {})
      }
    }).catch(() => {})
  }, [server])

  const handleLogin = async () => {
    if (!human.ready) {
      setMessage('Please complete the human check first.')
      return
    }
    setMessage('')
    setBusy(true)
    const resp = await authedFetch('offline-license-portal/login', { method: 'POST', body: JSON.stringify(human.withToken({ email, password })) }).catch(() => ({ ok: false, mess: 'The connection failed. Please try again.' }))
    // A token works once, so every attempt gets a fresh check.
    human.reset()
    setBusy(false)
    if (!resp.ok) {
      setMessage(resp.mess || 'Incorrect email or password.')
      return
    }
    window.localStorage.setItem(TOKEN_KEY, resp.token)
    await loadMe()
  }

  const handleRenew = async () => {
    setBusy(true)
    const resp = await authedFetch('offline-license-portal/renew/paystack/initialize', { method: 'POST' })
    setBusy(false)
    if (resp.ok) {
      window.location.href = resp.authorizationUrl
    } else {
      setMessage(resp.mess || 'Could not start renewal.')
    }
  }

  const handleTerminate = async () => {
    if (!await confirmAction('Terminate your license? This cannot be undone from here.')) return
    setBusy(true)
    const resp = await authedFetch('offline-license-portal/terminate', { method: 'POST' })
    setBusy(false)
    setMessage(resp.mess || '')
    if (resp.ok) await loadMe()
  }

  const handleResetActivation = async () => {
    if (!await confirmAction('Reset device activation? Your current device will need to re-enter the license key.')) return
    setBusy(true)
    const resp = await authedFetch('offline-license-portal/reset-activation', { method: 'POST' })
    setBusy(false)
    setMessage(resp.mess || '')
  }

  // Client-side dependency expansion for snappy checkbox UX only, the
  // server (resolveModuleDependencies) always re-resolves and is
  // authoritative for what's actually billed/granted.
  const toggleModule = (key) => {
    setSelectedModules((prev) => toggleModuleSelection(moduleCatalog, prev, key))
  }

  const newLicenseTotalNaira = selectedModules.reduce((sum, key) => sum + (Number(offlinePricing[key]) || 0), 0)

  const handleRegisterNewLicense = async () => {
    if (!selectedModules.length) {
      setMessage('Select at least one module.')
      return
    }
    setBusy(true)
    const resp = await authedFetch('offline-license-portal/register-new-license/paystack/initialize', {
      method: 'POST',
      body: JSON.stringify({ modules: selectedModules }),
    })
    setBusy(false)
    if (resp.ok) {
      window.location.href = resp.authorizationUrl
    } else {
      setMessage(resp.mess || 'Could not start a new license purchase.')
    }
  }

  const daysRemaining = license?.expiresAt ? Math.ceil((license.expiresAt - Date.now()) / (24 * 60 * 60 * 1000)) : null
  const showCountdown = license?.expiresAt ? (license.expiresAt - Date.now()) <= ONE_MONTH_MS : false
  const statusTone = license?.status === 'active' ? (showCountdown ? 'warn' : 'good') : 'bad'

  return (
    <SignShell
      logo={applogo}
      onLogo={() => navigate('/')}
      wide={showNewLicensePicker}
      statement='Your desktop licence, in one place.'
      note='Renew, reset the device or get a new key. The modules themselves run in the desktop app.'
    >
      <div>
        <h1>{stage === 'login' ? 'Licence portal' : showNewLicensePicker ? 'Register a new licence' : (account?.companyName || 'Your licence')}</h1>
        <p className='sign-muted'>
          {stage === 'login'
            ? 'Sign in to manage your Enterprise Compute desktop licence.'
            : showNewLicensePicker
              ? "This issues a brand new licence key under your account. Enter it in the desktop app's licence screen once payment completes."
              : 'Manage your Enterprise Compute desktop licence.'}
        </p>
      </div>

      {message && <div role='status'><Notice tone='warn'>{message}</Notice></div>}

      {stage === 'login' && (
        <form className='sign-stack' onSubmit={(e) => { e.preventDefault(); handleLogin() }}>
          <Field label='Email'>
            <input type='email' autoComplete='email' value={email} onChange={(e) => setEmail(e.target.value)} />
          </Field>
          <Field label='Password'>
            <input type='password' autoComplete='current-password' value={password} onChange={(e) => setPassword(e.target.value)} />
          </Field>
          <HumanCheck check={human} />
          <Button variant='primary' type='submit' className='sign-submit' disabled={busy || !human.ready}>{busy ? 'Signing in...' : 'Sign in'}</Button>
          <p className='sign-note'>
            No offline licence yet? <button type='button' className='sign-link' onClick={() => navigate('/signup')}>Buy one</button>
          </p>
        </form>
      )}

      {stage === 'dashboard' && account && !showNewLicensePicker && (
        <div className='sign-stack'>
          {!license && <Notice>No licence on this account yet.</Notice>}
          {license && (
            <>
              <div className='sign-verified'>
                <span>Status</span>
                <Tag tone={statusTone}>{license.status}</Tag>
              </div>
              <p className={showCountdown ? 'sign-warn' : 'sign-muted'}>
                {showCountdown
                  ? (daysRemaining > 0 ? `${daysRemaining} day(s) remaining. Renewal is due soon.` : 'Your licence has expired.')
                  : `Renews on ${new Date(license.expiresAt).toLocaleDateString()}`}
              </p>
              <Field label='Licence key' hint='Click the key to select it for copying.'>
                <input readOnly className='sign-key' value={license.licenseKey} onClick={(e) => e.target.select()} />
              </Field>
              <div className='sign-row is-buttons'>
                {license.status !== 'terminated' && (
                  <Button variant='primary' disabled={busy} onClick={handleRenew}>Renew</Button>
                )}
                <Button disabled={busy} onClick={handleResetActivation}>Reset device activation</Button>
                {license.status !== 'terminated' && (
                  <Button variant='danger' disabled={busy} onClick={handleTerminate}>Terminate</Button>
                )}
              </div>
              {branches.length > 0 && (
                <div className='sign-list'>
                  <strong>Workspaces (branches)</strong>
                  <ul>
                    {branches.map((b) => <li key={b.subdomain}>{b.subdomain}{b.isPrimary ? <Tag>Primary</Tag> : null}</li>)}
                  </ul>
                </div>
              )}
            </>
          )}
          <div className='sign-divided'>
            <p className='sign-muted'>{license?.status === 'terminated' ? 'Your licence was terminated. Register for a new one to keep using the desktop app.' : 'Want a fresh licence key, for example for a different set of modules?'}</p>
            <Button onClick={() => setShowNewLicensePicker(true)}>Register for a new licence</Button>
          </div>
        </div>
      )}

      {stage === 'dashboard' && showNewLicensePicker && (
        <div className='sign-stack'>
          {/* Epsilon excluded: never available on the offline/desktop
              build (no Anthropic key, no per-seat billing there); the
              server already strips it from computeOfflinePrice too.
              Business Central Reports is excluded for a similar reason:
              it syncs from a tenant's ERP server on a schedule and is
              only registered on the online platform. */}
          <div className='sign-modules'>
            {desktopModules(moduleCatalog).filter(m => m.tier === 'standard' && m.key !== 'epsilon').map((m) => {
              const Icon = MODULE_ICONS[m.key]
              const needed = neededByNote(moduleCatalog, selectedModules, m.key)
              return (
                <label key={m.key} className='sign-module' title={needed}>
                  <input type='checkbox' checked={selectedModules.includes(m.key)} disabled={!!needed} onChange={() => toggleModule(m.key)} />
                  {Icon && <Icon className='sign-module-icon' aria-hidden='true' />}
                  <span>
                    {m.name}
                    <small className='sign-muted'>₦{(Number(offlinePricing[m.key]) || 0).toLocaleString()} a year{needed ? `. ${needed}` : ''}</small>
                  </span>
                </label>
              )
            })}
          </div>
          <div className='sign-total'>
            <span>Total a year</span>
            <strong>₦{newLicenseTotalNaira.toLocaleString()}</strong>
          </div>
          <div className='sign-row is-buttons'>
            <Button variant='primary' disabled={busy} onClick={handleRegisterNewLicense}>
              {busy ? 'Opening payment...' : 'Continue to payment'}
            </Button>
            <Button onClick={() => setShowNewLicensePicker(false)}>Cancel</Button>
          </div>
        </div>
      )}
    </SignShell>
  )
}

export default OfflineLicensePortal
