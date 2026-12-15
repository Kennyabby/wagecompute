/* Central Admin: Authentication and Blocked IPs pages (wageserver
   UserModule/CentralAdmin/securityAdmin.js). Policy changes, removing an
   authenticator, banning and lifting a ban ask for a fresh authenticator
   code; requestAdmin shows that prompt. */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import './SecurityPanels.css'
import FilterBar, { applyFilters, optionsOf } from '../Shared/FilterBar'
import { confirmAction } from '../../Resources/confirmAction'

// setNotice is a new function on every render of CentralAdminApp; held in a
// ref so the loaders below do not rerun each time the parent renders.
const useNotify = (setNotice) => {
  const ref = useRef(setNotice)
  ref.current = setNotice
  return useCallback((type, text) => ref.current(type, text), [])
}

const when = (value) => {
  if (!value) return '--'
  const d = new Date(value)
  return Number.isNaN(d.getTime()) ? '--' : d.toLocaleString('en-NG', { dateStyle: 'medium', timeStyle: 'short' })
}

const Where = ({ location }) => (location
  ? <span className='sec-where' title={location.asn || ''}>{location.countryCode ? `${location.countryCode} ` : ''}{location.network || location.country || ''}</span>
  : <span className='sec-muted'>--</span>)

// The phone holding someone's sign-in codes. Its name is what they typed at
// set-up; the server cannot see the phone itself, only where it was set up
// and where its last code was used.
const EnrolledDevice = ({ row }) => {
  if (!row.enrolled) return <span className='sec-muted'>--</span>
  const d = row.device || {}
  return (
    <div className='sec-device'>
      <strong>{d.name || 'Not named'}</strong>
      <div className='sec-muted'>Set up {when(row.enrolledAt)}{d.browser ? ` using ${d.browser}` : ''}{d.ip ? ` (${d.ip})` : ''}</div>
      <div className='sec-muted'>Last code used {when(d.lastUsedAt)}{d.lastUsedFrom?.browser ? ` on ${d.lastUsedFrom.browser} (${d.lastUsedFrom.ip})` : ''}</div>
    </div>
  )
}

const showValue = (value) => {
  if (value === null || value === undefined) return '(none)'
  if (typeof value === 'object') return value.truncated ? `${value.preview}...` : JSON.stringify(value)
  return String(value)
}

const KIND_LABELS = {
  'password-set': 'Password set by an admin',
  'password-reset': 'Password reset by email code',
  'password-changed': 'Password changed',
  'two-step-enrolled': 'Two-step sign-in set up',
  'two-step-reset': 'Two-step sign-in removed',
  'access-changed': 'Access level changed',
  'permissions-changed': 'Permissions changed',
  'login-created': 'Login created',
  'login-deleted': 'Login deleted',
  'two-step-changed': 'Two-step sign-in rule changed',
}

const changeDetail = (row) => {
  const d = row.detail || {}
  if (row.kind === 'access-changed') return `${d.from} to ${d.to}`
  if (row.kind === 'permissions-changed') {
    const parts = []
    if (d.added?.length) parts.push(`added ${d.added.join(', ')}`)
    if (d.removed?.length) parts.push(`removed ${d.removed.join(', ')}`)
    ;(d.fields || []).forEach((f) => parts.push(`${f.field}: ${JSON.stringify(f.from)} to ${JSON.stringify(f.to)}`))
    return parts.join('; ')
  }
  if (row.kind === 'two-step-changed') return d.mode ? `turned ${d.mode}` : d.role ? `${d.role} ${d.value}` : Object.entries(d).map(([k, v]) => `${k} ${v ? 'on' : 'off'}`).join(', ')
  if (row.kind === 'login-created') return [d.owner ? 'workspace owner' : d.access, d.signup ? 'at sign-up' : ''].filter(Boolean).join(', ')
  if (row.kind.startsWith('two-step-') && (d.device || d.sessionsEnded !== undefined)) {
    return [d.device ? `device: ${d.device}` : '', d.sessionsEnded !== undefined ? `${d.sessionsEnded} session(s) ended` : ''].filter(Boolean).join(', ')
  }
  if (d.sessionsEnded !== undefined) return `${d.sessionsEnded} session(s) ended`
  return d.method || ''
}

// ---------------------------------------------------------------------------
// Authentication
// ---------------------------------------------------------------------------

export const AuthenticationPanel = ({ requestAdmin, setNotice }) => {
  const notify = useNotify(setNotice)
  const [overview, setOverview] = useState(null)
  const [auths, setAuths] = useState({ central: [], workspace: [] })
  const [failures, setFailures] = useState([])
  const [changes, setChanges] = useState([])
  const [settingsChanges, setSettingsChanges] = useState([])
  const [signInFilters, setSignInFilters] = useState({})
  const [ruleFilters, setRuleFilters] = useState({})
  const [busy, setBusy] = useState('')
  const [workspaceRules, setWorkspaceRules] = useState([])

  const load = useCallback(async () => {
    const [o, a, f, c, sc, w] = await Promise.all([
      requestAdmin('GET', 'admin/security/overview'),
      requestAdmin('GET', 'admin/security/authenticators'),
      requestAdmin('GET', 'admin/security/failed-signins?limit=200'),
      requestAdmin('GET', 'admin/security/credential-changes?limit=200'),
      requestAdmin('GET', 'admin/security/settings-changes?limit=200'),
      requestAdmin('GET', 'admin/security/two-step/workspaces'),
    ])
    if (o.ok) setOverview(o)
    if (a.ok) setAuths({ central: a.central || [], workspace: a.workspace || [] })
    if (f.ok) setFailures(f.rows || [])
    if (c.ok) setChanges(c.rows || [])
    if (sc.ok) setSettingsChanges(sc.rows || [])
    if (w.ok) setWorkspaceRules(w.workspaces || [])
    const failed = [o, a, f, c, sc, w].find((r) => !r.ok)
    if (failed) notify('error', failed.mess || 'Could not load the Authentication page.')
  }, [requestAdmin, notify])

  useEffect(() => { load() }, [load])

  const send = async (key, route, body) => {
    setBusy(key)
    const res = await requestAdmin('POST', route, body)
    setBusy('')
    notify(res.ok ? 'success' : 'error', res.mess)
    if (res.ok) load()
  }
  const setRolePolicy = (role, on) => send('policy', 'admin/security/policy', { [role]: on })
  const setWorkspaceRule = (db, role, value) => send(`ws|${db}|${role}`, 'admin/security/two-step/workspace-policy', { db, role, value })
  const setPersonMode = async (row, mode) => {
    if (mode === 'off' && !await confirmAction(`Turn two-step sign-in off for ${row.account} in ${row.workspace}? They will sign in with their password only.`)) return
    send(`${row.db}|${row.account}`, 'admin/security/two-step/user', { db: row.db, account: row.account, mode })
  }

  const removeAuthenticator = async (row) => {
    const who = row.scope === 'central-admin' ? `Central Admin ${row.account}` : `${row.account} in ${row.workspace}`
    const name = row.device?.name
    if (!await confirmAction(`Remove ${name ? `the device "${name}"` : 'the enrolled device'} for ${who}?\n\nConfirm who they are first. Codes from that device stop working and their open sessions end. At their next sign-in they enter their password and scan a new QR code with another device.`)) return
    setBusy(`${row.scope}|${row.db || ''}|${row.account}`)
    const res = await requestAdmin('POST', 'admin/security/authenticators/remove', { scope: row.scope, db: row.db, account: row.account })
    setBusy('')
    notify(res.ok ? 'success' : 'error', res.mess)
    if (res.ok) load()
  }

  // Filters for the two two-step tables. Each select compares one column;
  // the search box matches every word typed against email and workspace.
  const authState = (r) => (r.enrolled ? 'enrolled' : r.pending ? 'setting-up' : 'not-set-up')
  const setByOf = (r) => (r.source !== 'person' ? 'nobody' : r.modeScope === 'central-admin' ? 'central-admin' : 'workspace')
  const setUpWhen = (r) => {
    if (!r.enrolledAt) return 'never'
    const days = (Date.now() - new Date(r.enrolledAt).getTime()) / 864e5
    return days <= 7 ? 'week' : days <= 30 ? 'month' : 'older'
  }
  const signInFields = useMemo(() => [
    { key: 'q', label: 'Search', type: 'search', placeholder: 'Email, workspace or device' },
    { key: 'workspace', label: 'Workspace', type: 'select', options: optionsOf(auths.workspace, (r) => r.workspace) },
    { key: 'role', label: 'Role', type: 'select', options: [['owner', 'Owner'], ['admin', 'Admin'], ['staff', 'Staff']] },
    { key: 'mode', label: 'Setting', type: 'select', options: [['default', 'Follow role'], ['on', 'On'], ['off', 'Off']] },
    { key: 'asked', label: 'At sign-in', type: 'select', options: [['asked', 'Asked for a code'], ['not-asked', 'Password only']] },
    { key: 'source', label: 'Because of', type: 'select', options: [['person', 'Their own setting'], ['workspace', 'Workspace rule'], ['platform', 'Platform rule']] },
    { key: 'setBy', label: 'Own setting made by', type: 'select', options: [['central-admin', 'Central Admin'], ['workspace', 'The workspace'], ['nobody', 'Nobody']] },
    { key: 'auth', label: 'Authenticator', type: 'select', options: [['enrolled', 'Enrolled'], ['setting-up', 'Setting up'], ['not-set-up', 'Not set up']] },
    { key: 'setUp', label: 'Set up', type: 'select', options: [['week', 'Last 7 days'], ['month', 'Last 30 days'], ['older', 'Earlier'], ['never', 'Never']] },
  ], [auths.workspace])
  const workspaceRows = useMemo(() => applyFilters(auths.workspace, signInFields, signInFilters, {
    q: (r) => `${r.account} ${r.workspace} ${r.db} ${r.device?.name || ''} ${r.device?.browser || ''}`,
    workspace: (r) => r.workspace,
    role: (r) => r.role,
    mode: (r) => r.mode || 'default',
    asked: (r) => (r.required ? 'asked' : 'not-asked'),
    source: (r) => r.source,
    setBy: setByOf,
    auth: authState,
    setUp: setUpWhen,
  }).sort((a, b) => (a.workspace || '').localeCompare(b.workspace || '') || (a.role === 'staff') - (b.role === 'staff') || a.account.localeCompare(b.account)),
  [auths.workspace, signInFields, signInFilters])

  const ruleValue = (v) => (v === true ? 'on' : v === false ? 'off' : 'default')
  const ruleFields = useMemo(() => [
    { key: 'q', label: 'Search', type: 'search', placeholder: 'Workspace' },
    { key: 'admins', label: 'Admins rule', type: 'select', options: [['default', 'Platform rule'], ['on', 'On'], ['off', 'Off']] },
    { key: 'staff', label: 'Staff rule', type: 'select', options: [['default', 'Platform rule'], ['on', 'On'], ['off', 'Off']] },
    { key: 'changedBy', label: 'Last changed by', type: 'select', options: [['central-admin', 'Central Admin'], ['workspace', 'The workspace'], ['nobody', 'Never changed']] },
  ], [])
  const shownRules = useMemo(() => applyFilters(workspaceRules, ruleFields, ruleFilters, {
    q: (w) => `${w.name} ${w.db}`,
    admins: (w) => ruleValue(w.admins),
    staff: (w) => ruleValue(w.staff),
    changedBy: (w) => (!w.updatedBy ? 'nobody' : w.updatedByScope === 'central-admin' ? 'central-admin' : 'workspace'),
  }), [workspaceRules, ruleFields, ruleFilters])

  const policy = overview?.policy || {}

  return (
    <div className='sec-page'>
      <section className='ca-panel'>
        <div className='ca-panel-head'><h3>Who must use two-step sign-in</h3></div>
        <div className='ca-panel-content'>
          <table className='ca-table'>
            <thead><tr><th>Role</th><th>Requirement</th><th /></tr></thead>
            <tbody>
              <tr><td>Central Admin</td><td><span className='ca-badge active'>Required</span></td><td className='sec-muted'>Always</td></tr>
              {[['admins', 'Workspace owners and admins'], ['staff', 'Workspace staff']].map(([role, label]) => (
                <tr key={role}>
                  <td>{label}</td>
                  <td><span className={`ca-badge ${policy[role] ? 'active' : 'pending'}`}>{policy[role] ? 'Required' : 'Not required'}</span></td>
                  <td>
                    <button type='button' className='ca-inline-btn' disabled={busy === 'policy' || !overview} onClick={() => setRolePolicy(role, !policy[role])}>
                      {policy[role] ? 'Turn off' : 'Require'}
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className='sec-note'>This is the platform rule. A workspace can set its own rule for its admins and staff below or from its Settings, and a setting for one person comes before both. Owners always follow the platform rule unless you set theirs here. Turning it off keeps an authenticator on file; it is just not asked for. Desktop installs are not affected.</p>
          {overview && (
            <div className='sec-modes'>
              <span>Kill switch: <strong>{overview.modes.lockdown}</strong></span>
              <span>Module permissions: <strong>{overview.modes.permissions}</strong></span>
              <span>VPN and hosting networks: <strong>{overview.modes.networkGuard}</strong></span>
              <span>IP location: <strong>{overview.modes.ipLocation ? 'on' : 'off (set IPINFO_TOKEN)'}</strong></span>
              <span>Your address: <strong>{overview.yourIp}</strong></span>
            </div>
          )}
        </div>
      </section>

      <section className='ca-panel'>
        <div className='ca-panel-head'><h3>Central Admin accounts</h3></div>
        <div className='ca-table-wrap'>
          <table className='ca-table'>
            <thead><tr><th>Account</th><th>Authenticator</th><th>Enrolled device</th><th>Last sign-in</th><th /></tr></thead>
            <tbody>
              {auths.central.map((row) => (
                <tr key={row.account}>
                  <td>{row.account}{row.name ? <span className='sec-muted'> ({row.name})</span> : null}{row.base ? <span className='ca-badge sec-base'>Base super admin</span> : null}</td>
                  <td><span className={`ca-badge ${row.enrolled ? 'active' : 'pending'}`}>{row.enrolled ? 'Enrolled' : row.pending ? 'Setting up' : 'Not set up'}</span></td>
                  <td><EnrolledDevice row={row} /></td>
                  <td>{when(row.lastLoginAt)}</td>
                  <td>
                    {row.base
                      ? <span className='sec-muted'>Protected</span>
                      : row.enrolled && (
                        <button type='button' className='ca-inline-btn danger' disabled={!!busy} onClick={() => removeAuthenticator(row)}>Remove device</button>
                      )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section className='ca-panel'>
        <div className='ca-panel-head'><h3>Workspace rules ({shownRules.length})</h3></div>
        <div className='ca-panel-content'>
          <FilterBar fields={ruleFields} values={ruleFilters} onChange={setRuleFilters} shown={shownRules.length} total={workspaceRules.length} />
        </div>
        <div className='ca-table-wrap'>
          <table className='ca-table'>
            <thead><tr><th>Workspace</th><th>Admins (not the owner)</th><th>Staff</th><th>Last changed by</th></tr></thead>
            <tbody>
              {shownRules.map((w) => (
                <tr key={w.db}>
                  <td>{w.name}</td>
                  {['admins', 'staff'].map((role) => (
                    <td key={role}>
                      <select className='sec-select' value={w[role] === true ? 'on' : w[role] === false ? 'off' : 'default'} disabled={busy === `ws|${w.db}|${role}`} onChange={(e) => setWorkspaceRule(w.db, role, e.target.value)}>
                        <option value='default'>Platform rule ({policy[role] ? 'on' : 'off'})</option>
                        <option value='on'>On</option>
                        <option value='off'>Off</option>
                      </select>
                    </td>
                  ))}
                  <td className='sec-muted'>{w.updatedBy ? `${w.updatedBy}${w.updatedByScope === 'central-admin' ? ' (Central Admin)' : ''}` : '--'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section className='ca-panel'>
        <div className='ca-panel-head'>
          <h3>Workspace sign-ins ({workspaceRows.length})</h3>
        </div>
        <div className='ca-panel-content'>
          <p className='sec-note'>To let someone use another phone, choose Remove device. An authenticator app does not tell us which phone it is on, so the name is the one the person typed when they set it up; people who set up before names were asked for show as Not named.</p>
          <FilterBar fields={signInFields} values={signInFilters} onChange={setSignInFilters} shown={workspaceRows.length} total={auths.workspace.length} />
        </div>
        <div className='ca-table-wrap'>
          <table className='ca-table'>
            <thead><tr><th>Workspace</th><th>Account</th><th>Role</th><th>Two-step</th><th>Authenticator</th><th>Enrolled device</th><th /></tr></thead>
            <tbody>
              {workspaceRows.map((row) => (
                <tr key={`${row.db}|${row.account}`}>
                  <td>{row.workspace}</td>
                  <td>{row.account}</td>
                  <td>{row.role}</td>
                  <td>
                    <select className='sec-select' value={row.mode || 'default'} disabled={busy === `${row.db}|${row.account}`} onChange={(e) => setPersonMode(row, e.target.value)}>
                      <option value='default'>Follow role</option>
                      <option value='on'>On</option>
                      <option value='off'>Off</option>
                    </select>
                    <div className='sec-muted'>
                      {row.required ? 'Asked' : 'Not asked'}
                      {row.source === 'person' ? ` (set by ${row.modeScope === 'central-admin' ? 'Central Admin' : row.modeBy || 'workspace'})` : row.source === 'workspace' ? ' (workspace rule)' : ' (platform rule)'}
                    </div>
                  </td>
                  <td>
                    <span className={`ca-badge ${row.enrolled ? 'active' : row.required ? 'expiring' : 'pending'}`}>
                      {row.enrolled ? 'Enrolled' : row.pending ? 'Setting up' : row.required ? 'Due at next sign-in' : 'Not required'}
                    </span>
                  </td>
                  <td><EnrolledDevice row={row} /></td>
                  <td>
                    {row.enrolled && (
                      <button type='button' className='ca-inline-btn danger' disabled={!!busy} onClick={() => removeAuthenticator(row)}>Remove device</button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section className='ca-panel'>
        <div className='ca-panel-head'><h3>Failed sign-ins ({failures.length})</h3></div>
        <div className='ca-table-wrap'>
          <table className='ca-table'>
            <thead><tr><th>When</th><th>Platform</th><th>Account tried</th><th>Workspace</th><th>Address</th><th>Network</th><th>Route</th></tr></thead>
            <tbody>
              {failures.length ? failures.map((row) => (
                <tr key={row._id}>
                  <td>{when(row.at)}</td>
                  <td>{row.platform}</td>
                  <td>{row.account}</td>
                  <td>{row.workspace || '--'}</td>
                  <td>{row.ip}</td>
                  <td><Where location={row.location} /></td>
                  <td className='sec-muted'>{row.route}</td>
                </tr>
              )) : <tr><td colSpan={7} className='sec-muted'>No failed sign-ins recorded.</td></tr>}
            </tbody>
          </table>
        </div>
      </section>

      <section className='ca-panel'>
        <div className='ca-panel-head'><h3>Credential history ({changes.length})</h3></div>
        <div className='ca-table-wrap'>
          <table className='ca-table'>
            <thead><tr><th>When</th><th>Change</th><th>Account</th><th>Workspace</th><th>By</th><th>Address</th><th>Detail</th></tr></thead>
            <tbody>
              {changes.length ? changes.map((row) => (
                <tr key={row._id}>
                  <td>{when(row.at)}</td>
                  <td>{KIND_LABELS[row.kind] || row.kind}</td>
                  <td>{row.account}{row.scope === 'central-admin' ? <span className='sec-muted'> (Central Admin)</span> : null}</td>
                  <td>{row.db || '--'}</td>
                  <td>{row.by}{row.byScope === 'central-admin' && row.scope !== 'central-admin' ? <span className='sec-muted'> (support)</span> : null}</td>
                  <td>{row.ip}</td>
                  <td className='sec-detail'>{changeDetail(row)}</td>
                </tr>
              )) : <tr><td colSpan={7} className='sec-muted'>No changes recorded yet.</td></tr>}
            </tbody>
          </table>
        </div>
        <p className='sec-note'>This history is only ever added to. Nothing in the app edits or deletes it.</p>
      </section>

      <section className='ca-panel'>
        <div className='ca-panel-head'><h3>Settings changes ({settingsChanges.length})</h3></div>
        <div className='ca-table-wrap'>
          <table className='ca-table'>
            <thead><tr><th>When</th><th>Where</th><th>Setting</th><th>By</th><th>Address</th><th>Changes</th></tr></thead>
            <tbody>
              {settingsChanges.length ? settingsChanges.map((row) => (
                <tr key={row._id}>
                  <td>{when(row.at)}</td>
                  <td>{row.area === 'platform-company' ? 'Platform' : row.db}</td>
                  <td>{row.area === 'company-details' ? 'Company profile' : row.name}</td>
                  <td>{row.by}</td>
                  <td>{row.ip}</td>
                  <td className='sec-detail'>
                    {(row.changes || []).slice(0, 12).map((c) => (
                      <div key={c.field}>
                        <strong>{c.field}</strong>{c.change ? ` ${c.change}` : ''}: {c.change ? '' : `${showValue(c.from)} to ${showValue(c.to)}`}
                      </div>
                    ))}
                    {(row.changes || []).length > 12 ? <div className='sec-muted'>and {row.changes.length - 12} more</div> : null}
                  </td>
                </tr>
              )) : <tr><td colSpan={6} className='sec-muted'>No settings changes recorded yet.</td></tr>}
            </tbody>
          </table>
        </div>
        <p className='sec-note'>Secret values such as keys and passwords are stored as [hidden].</p>
      </section>
    </div>
  )
}

// ---------------------------------------------------------------------------
// Blocked IPs
// ---------------------------------------------------------------------------

const EVENT_LABELS = {
  'attack-tool': 'Attack tool',
  probe: 'Probe for a file or admin page',
  'ip-lockout': 'Too many failed sign-ins from this address',
  'account-lockout': 'Account locked by failed sign-ins',
  network: 'VPN, Tor or hosting network',
  'ban-skipped': 'Ban skipped: users sign in from here',
}

export const BlockedIpsPanel = ({ requestAdmin, setNotice }) => {
  const notify = useNotify(setNotice)
  const [state, setState] = useState('active')
  const [bans, setBans] = useState([])
  const [events, setEvents] = useState([])
  const [form, setForm] = useState({ ip: '', reason: '' })
  const [busy, setBusy] = useState(false)

  const load = useCallback(async () => {
    const [b, e] = await Promise.all([
      requestAdmin('GET', `admin/security/blocked-ips?state=${state}`),
      requestAdmin('GET', 'admin/security/events?limit=300'),
    ])
    if (b.ok) setBans(b.rows || [])
    if (e.ok) setEvents(e.rows || [])
    const failed = [b, e].find((r) => !r.ok)
    if (failed) notify('error', failed.mess || 'Could not load blocked addresses.')
  }, [requestAdmin, notify, state])

  useEffect(() => { load() }, [load])

  const ban = async (event) => {
    event.preventDefault()
    setBusy(true)
    const res = await requestAdmin('POST', 'admin/security/ban', { ip: form.ip.trim(), reason: form.reason.trim() })
    setBusy(false)
    notify(res.ok ? 'success' : 'error', res.mess)
    if (res.ok) { setForm({ ip: '', reason: '' }); load() }
  }

  const lift = async (ip) => {
    if (!await confirmAction(`Lift the ban on ${ip}? It can connect again straight away.`)) return
    setBusy(true)
    const res = await requestAdmin('POST', 'admin/security/unban', { ip })
    setBusy(false)
    notify(res.ok ? 'success' : 'error', res.mess)
    if (res.ok) load()
  }

  return (
    <div className='sec-page'>
      <section className='ca-panel'>
        <div className='ca-panel-head'><h3>Ban an address</h3></div>
        <form className='sec-ban-form' onSubmit={ban}>
          <input placeholder='IP address' value={form.ip} onChange={(e) => setForm((f) => ({ ...f, ip: e.target.value }))} />
          <input placeholder='Reason' value={form.reason} onChange={(e) => setForm((f) => ({ ...f, reason: e.target.value }))} />
          <button type='submit' className='ca-primary-btn' disabled={busy || !form.ip.trim() || !form.reason.trim()}>Ban</button>
        </form>
        <p className='sec-note'>Addresses are also banned automatically, permanently, after attack tools, probes or repeated failed sign-ins. An address your users have signed in from in the last 30 days is never banned automatically; its events are listed below for you to decide.</p>
      </section>

      <section className='ca-panel'>
        <div className='ca-panel-head'>
          <h3>Blocked addresses ({bans.length})</h3>
          <select value={state} onChange={(e) => setState(e.target.value)}>
            <option value='active'>Banned now</option>
            <option value='lifted'>Lifted</option>
            <option value='all'>All</option>
          </select>
        </div>
        <div className='ca-table-wrap'>
          <table className='ca-table'>
            <thead><tr><th>Address</th><th>Network</th><th>Reason</th><th>By</th><th>Banned</th><th>Status</th><th /></tr></thead>
            <tbody>
              {bans.length ? bans.map((row) => (
                <tr key={row.ip}>
                  <td>{row.ip}</td>
                  <td><Where location={row.location} /></td>
                  <td className='sec-detail'>{row.reason}</td>
                  <td>{row.automatic ? 'Automatic' : row.bannedBy}</td>
                  <td>{when(row.bannedAt)}</td>
                  <td>{row.active ? <span className='ca-badge suspended'>Banned</span> : <span className='ca-badge active'>Lifted {when(row.liftedAt)}</span>}</td>
                  <td>{row.active && <button type='button' className='ca-inline-btn' disabled={busy} onClick={() => lift(row.ip)}>Lift</button>}</td>
                </tr>
              )) : <tr><td colSpan={7} className='sec-muted'>No addresses here.</td></tr>}
            </tbody>
          </table>
        </div>
      </section>

      <section className='ca-panel'>
        <div className='ca-panel-head'><h3>Recent security events ({events.length})</h3></div>
        <div className='ca-table-wrap'>
          <table className='ca-table'>
            <thead><tr><th>When</th><th>Event</th><th>Address</th><th>Network</th><th>Request</th><th>Weight</th></tr></thead>
            <tbody>
              {events.length ? events.map((row) => (
                <tr key={row._id}>
                  <td>{when(row.at)}</td>
                  <td>{EVENT_LABELS[row.kind] || row.kind}{row.kind === 'network' ? <span className='sec-muted'> ({row.network}{row.refused ? ', refused' : ', allowed'})</span> : null}</td>
                  <td>{row.ip}</td>
                  <td>{row.label ? <span className='sec-where'>{row.label}</span> : <Where location={row.location} />}</td>
                  <td className='sec-detail'>{row.method} {row.path}</td>
                  <td>{row.weight}</td>
                </tr>
              )) : <tr><td colSpan={6} className='sec-muted'>No events recorded.</td></tr>}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  )
}
