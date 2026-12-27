/* Central Admin: Authentication and Blocked IPs pages (wageserver
   UserModule/CentralAdmin/securityAdmin.js). Policy changes, removing an
   authenticator, banning and lifting a ban ask for a fresh authenticator
   code; requestAdmin shows that prompt. */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { applyFilters, optionsOf } from '../Shared/FilterBar'
import { confirmAction } from '../../Resources/confirmAction'
import { Button, Card, Empty, Field, Loading, Notice, Paged, SearchBox, SlideOver, Tag } from '../Shared/ui/kit'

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
  ? <span title={location.asn || ''}>{location.countryCode ? `${location.countryCode} ` : ''}{location.network || location.country || ''}</span>
  : <span className='ux-note'>--</span>)

// The phone holding someone's sign-in codes. Its name is what they typed at
// set-up; the server cannot see the phone itself, only where it was set up
// and where its last code was used.
const EnrolledDevice = ({ row }) => {
  if (!row.enrolled) return <p className='ux-note'>No authenticator enrolled.</p>
  const d = row.device || {}
  return (
    <dl className='cax-facts'>
      <div><dt>Device name</dt><dd>{d.name || 'Not named'}</dd></div>
      <div><dt>Set up</dt><dd>{when(row.enrolledAt)}{d.browser ? ` using ${d.browser}` : ''}{d.ip ? ` (${d.ip})` : ''}</dd></div>
      <div className='is-wide'><dt>Last code used</dt><dd>{when(d.lastUsedAt)}{d.lastUsedFrom?.browser ? ` on ${d.lastUsedFrom.browser} (${d.lastUsedFrom.ip})` : ''}</dd></div>
    </dl>
  )
}

// The same fields and values as the shared FilterBar, drawn with the kit so
// it matches the rest of Central Admin. FilterBar itself stays as it is,
// because workspace Settings uses it too.
const Filters = ({ fields, values, onChange, shown, total }) => {
  const set = (key, value) => onChange({ ...values, [key]: value })
  const active = fields.some((f) => String(values[f.key] || '').trim())
  const search = fields.find((f) => f.type === 'search')
  return (
    <div className='cax-filters-in-card cax-stack'>
      {search ? <SearchBox label={search.label} placeholder={search.placeholder || 'Type to search'} value={values[search.key] || ''} onChange={(e) => set(search.key, e.target.value)} /> : null}
      <div className='cax-filters'>
        {fields.filter((f) => f.type !== 'search').map((f) => (
          <Field key={f.key} label={f.label}>
            <select value={values[f.key] || ''} onChange={(e) => set(f.key, e.target.value)}>
              <option value=''>Any</option>
              {(f.options || []).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
            </select>
          </Field>
        ))}
      </div>
      <div className='cax-filter-count'>
        <span className='ux-note'><strong>{shown}</strong> of {total} shown</span>
        {active ? <Button small variant='quiet' onClick={() => onChange({})}>Clear filters</Button> : null}
      </div>
    </div>
  )
}

const authTag = (row) => (row.enrolled ? <Tag tone='good'>Enrolled</Tag>
  : row.pending ? <Tag tone='info'>Setting up</Tag>
    : row.required ? <Tag tone='warn'>Due at next sign-in</Tag> : <Tag>Not required</Tag>)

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

  const [loaded, setLoaded] = useState(false)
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
    setLoaded(true)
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

  // Side panels: a Central Admin account, a workspace person, a settings change.
  const [openCentral, setOpenCentral] = useState('')
  const [openPerson, setOpenPerson] = useState('')
  const [openChange, setOpenChange] = useState(null)
  const centralRow = auths.central.find((r) => r.account === openCentral) || null
  const personRow = auths.workspace.find((r) => `${r.db}|${r.account}` === openPerson) || null

  return (
    <div className='cax-stack'>
      <Card title='Who must use two-step sign-in' description='The platform rule. A workspace can set its own rule for its admins and staff below or from its Settings, and a setting for one person comes before both.' flush>
        {!overview ? <Loading label='Loading the rule' rows={3} /> : (
          <table className='ux-table'>
            <thead><tr><th>Role</th><th>Requirement</th><th className='is-end'>Change</th></tr></thead>
            <tbody>
              <tr><td data-label='Role'>Central Admin</td><td data-label='Requirement'><Tag tone='good'>Required</Tag></td><td data-label='Change' className='is-end'><span className='ux-note'>Always</span></td></tr>
              {[['admins', 'Workspace owners and admins'], ['staff', 'Workspace staff']].map(([role, label]) => (
                <tr key={role}>
                  <td data-label='Role'>{label}</td>
                  <td data-label='Requirement'>{policy[role] ? <Tag tone='good'>Required</Tag> : <Tag>Not required</Tag>}</td>
                  <td data-label='Change' className='is-end'>
                    <Button small variant={policy[role] ? 'danger' : 'primary'} disabled={busy === 'policy' || !overview} onClick={() => setRolePolicy(role, !policy[role])}>
                      {policy[role] ? 'Stop requiring it' : 'Require it'}
                    </Button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        <div className='cax-card-pad cax-stack'>
          <p className='ux-note'>Owners always follow the platform rule unless you set theirs below. Turning it off keeps an authenticator on file; it is just not asked for. Desktop installs are not affected.</p>
          {overview && (
            <dl className='cax-facts'>
              <div><dt>Kill switch</dt><dd>{overview.modes.lockdown}</dd></div>
              <div><dt>Module permissions</dt><dd>{overview.modes.permissions}</dd></div>
              <div><dt>VPN and hosting networks</dt><dd>{overview.modes.networkGuard}</dd></div>
              <div><dt>IP location</dt><dd>{overview.modes.ipLocation ? 'on' : 'off (set IPINFO_TOKEN)'}</dd></div>
              <div><dt>Your address</dt><dd>{overview.yourIp}</dd></div>
            </dl>
          )}
        </div>
      </Card>

      <Card title='Central Admin accounts' description='Open an account for its enrolled device.' flush>
        {!loaded ? <Loading label='Loading accounts' rows={3} />
          : !auths.central.length ? <Empty title='No Central Admin accounts found' />
            : (
              <Paged rows={auths.central} label='accounts' size={10} sizes={[20]}>{(page) => (
                <table className='ux-table'>
                  <thead><tr><th>Account</th><th>Name</th><th>Authenticator</th><th>Device</th><th>Last sign-in</th></tr></thead>
                  <tbody>
                    {page.map((row) => (
                      <tr key={row.account} className={openCentral === row.account ? 'is-selected' : ''}>
                        <td data-label='Account'>
                          <button type='button' className='ux-row-button' onClick={() => setOpenCentral(row.account)}>{row.account}</button>
                          {row.base ? <> <Tag tone='info'>Base super admin</Tag></> : null}
                        </td>
                        <td data-label='Name'>{row.name || '--'}</td>
                        <td data-label='Authenticator'>{row.enrolled ? <Tag tone='good'>Enrolled</Tag> : row.pending ? <Tag tone='info'>Setting up</Tag> : <Tag tone='warn'>Not set up</Tag>}</td>
                        <td data-label='Device'>{row.enrolled ? (row.device?.name || 'Not named') : '--'}</td>
                        <td data-label='Last sign-in'>{when(row.lastLoginAt)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}</Paged>
            )}
      </Card>

      <Card title={`Workspace rules (${shownRules.length})`} description='A rule here applies to every admin or staff member in that workspace, unless a person has their own setting.' flush>
        <Filters fields={ruleFields} values={ruleFilters} onChange={setRuleFilters} shown={shownRules.length} total={workspaceRules.length} />
        {!loaded ? <Loading label='Loading workspace rules' rows={4} />
          : !shownRules.length ? <Empty title={workspaceRules.length ? 'No workspace matches the filters' : 'No workspaces yet'} />
            : (
              <Paged rows={shownRules} label='workspaces' size={20} sizes={[50]} resetKey={JSON.stringify(ruleFilters)}>{(page) => (
                <table className='ux-table'>
                  <thead><tr><th>Workspace</th><th>Admins (not the owner)</th><th>Staff</th><th>Last changed by</th></tr></thead>
                  <tbody>
                    {page.map((w) => (
                      <tr key={w.db}>
                        <td data-label='Workspace'>{w.name}</td>
                        {['admins', 'staff'].map((role) => (
                          <td key={role} data-label={role === 'admins' ? 'Admins (not the owner)' : 'Staff'}>
                            <select className='ux-input cax-cell-select' aria-label={`${w.name} ${role} rule`} value={w[role] === true ? 'on' : w[role] === false ? 'off' : 'default'} disabled={busy === `ws|${w.db}|${role}`} onChange={(e) => setWorkspaceRule(w.db, role, e.target.value)}>
                              <option value='default'>Platform rule ({policy[role] ? 'on' : 'off'})</option>
                              <option value='on'>On</option>
                              <option value='off'>Off</option>
                            </select>
                          </td>
                        ))}
                        <td data-label='Last changed by'>{w.updatedBy ? `${w.updatedBy}${w.updatedByScope === 'central-admin' ? ' (Central Admin)' : ''}` : '--'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}</Paged>
            )}
      </Card>

      <Card
        title={`Workspace sign-ins (${workspaceRows.length})`}
        description='Open a person to change their own two-step setting or remove their device so they can use another phone. An authenticator app does not say which phone it is on, so the device name is what the person typed when they set it up. People who set up before names were asked for show as Not named.'
        flush
      >
        <Filters fields={signInFields} values={signInFilters} onChange={setSignInFilters} shown={workspaceRows.length} total={auths.workspace.length} />
        {!loaded ? <Loading label='Loading sign-ins' rows={5} />
          : !workspaceRows.length ? <Empty title={auths.workspace.length ? 'Nobody matches the filters' : 'No workspace sign-ins yet'} />
            : (
              <Paged rows={workspaceRows} label='people' size={20} sizes={[50, 100]} resetKey={JSON.stringify(signInFilters)} keepAs='ca-sec-signins'>{(page) => (
                <table className='ux-table'>
                  <thead><tr><th>Account</th><th>Workspace</th><th>Role</th><th>Two-step setting</th><th>At sign-in</th><th>Authenticator</th><th>Device</th></tr></thead>
                  <tbody>
                    {page.map((row) => {
                      const key = `${row.db}|${row.account}`
                      return (
                        <tr key={key} className={openPerson === key ? 'is-selected' : ''}>
                          <td data-label='Account'><button type='button' className='ux-row-button' onClick={() => setOpenPerson(key)}>{row.account}</button></td>
                          <td data-label='Workspace'>{row.workspace}</td>
                          <td data-label='Role'>{row.role}</td>
                          <td data-label='Two-step setting'>{row.mode === 'on' ? 'On' : row.mode === 'off' ? 'Off' : 'Follow role'}</td>
                          <td data-label='At sign-in'>
                            {row.required ? 'Asked' : 'Not asked'}
                            <span className='ux-note'>{row.source === 'person' ? ` (set by ${row.modeScope === 'central-admin' ? 'Central Admin' : row.modeBy || 'workspace'})` : row.source === 'workspace' ? ' (workspace rule)' : ' (platform rule)'}</span>
                          </td>
                          <td data-label='Authenticator'>{authTag(row)}</td>
                          <td data-label='Device'>{row.enrolled ? (row.device?.name || 'Not named') : '--'}</td>
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
              )}</Paged>
            )}
      </Card>

      <Card title={`Failed sign-ins (${failures.length})`} description='The latest 200.' flush>
        {!loaded ? <Loading label='Loading failed sign-ins' rows={4} />
          : !failures.length ? <Empty title='No failed sign-ins recorded' />
            : (
              <Paged rows={failures} label='failed sign-ins' size={20} sizes={[50, 100]}>{(page) => (
                <table className='ux-table'>
                  <thead><tr><th>When</th><th>Platform</th><th>Account tried</th><th>Workspace</th><th>Address</th><th>Network</th><th>Route</th></tr></thead>
                  <tbody>
                    {page.map((row) => (
                      <tr key={row._id}>
                        <td data-label='When'>{when(row.at)}</td>
                        <td data-label='Platform'>{row.platform}</td>
                        <td data-label='Account tried'>{row.account}</td>
                        <td data-label='Workspace'>{row.workspace || '--'}</td>
                        <td data-label='Address'>{row.ip}</td>
                        <td data-label='Network'><Where location={row.location} /></td>
                        <td data-label='Route'>{row.route}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}</Paged>
            )}
      </Card>

      <Card title={`Credential history (${changes.length})`} description='This history is only ever added to. Nothing in the app edits or deletes it.' flush>
        {!loaded ? <Loading label='Loading credential history' rows={4} />
          : !changes.length ? <Empty title='No changes recorded yet' />
            : (
              <Paged rows={changes} label='changes' size={20} sizes={[50, 100]}>{(page) => (
                <table className='ux-table'>
                  <thead><tr><th>When</th><th>Change</th><th>Account</th><th>Workspace</th><th>By</th><th>Address</th><th>Detail</th></tr></thead>
                  <tbody>
                    {page.map((row) => (
                      <tr key={row._id}>
                        <td data-label='When'>{when(row.at)}</td>
                        <td data-label='Change'>{KIND_LABELS[row.kind] || row.kind}</td>
                        <td data-label='Account'>{row.account}{row.scope === 'central-admin' ? <span className='ux-note'> (Central Admin)</span> : null}</td>
                        <td data-label='Workspace'>{row.db || '--'}</td>
                        <td data-label='By'>{row.by}{row.byScope === 'central-admin' && row.scope !== 'central-admin' ? <span className='ux-note'> (support)</span> : null}</td>
                        <td data-label='Address'>{row.ip}</td>
                        <td data-label='Detail' className='cax-wrap-cell'>{changeDetail(row)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}</Paged>
            )}
      </Card>

      <Card title={`Settings changes (${settingsChanges.length})`} description='Open a change to see every field that changed. Secret values such as keys and passwords are stored as [hidden].' flush>
        {!loaded ? <Loading label='Loading settings changes' rows={4} />
          : !settingsChanges.length ? <Empty title='No settings changes recorded yet' />
            : (
              <Paged rows={settingsChanges} label='changes' size={20} sizes={[50, 100]}>{(page) => (
                <table className='ux-table'>
                  <thead><tr><th>When</th><th>Where</th><th>Setting</th><th>By</th><th>Address</th><th className='is-number'>Fields changed</th></tr></thead>
                  <tbody>
                    {page.map((row) => (
                      <tr key={row._id} className={openChange?._id === row._id ? 'is-selected' : ''}>
                        <td data-label='When'><button type='button' className='ux-row-button' onClick={() => setOpenChange(row)}>{when(row.at)}</button></td>
                        <td data-label='Where'>{row.area === 'platform-company' ? 'Platform' : row.db}</td>
                        <td data-label='Setting'>{row.area === 'company-details' ? 'Company profile' : row.name}</td>
                        <td data-label='By'>{row.by}</td>
                        <td data-label='Address'>{row.ip}</td>
                        <td data-label='Fields changed' className='is-number'>{(row.changes || []).length}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}</Paged>
            )}
      </Card>

      {centralRow ? (
        <SlideOver
          className='cax-overlay'
          title={centralRow.account}
          subtitle={centralRow.name || 'Central Admin account'}
          onClose={() => setOpenCentral('')}
          footer={!centralRow.base && centralRow.enrolled ? (
            <Button variant='danger' disabled={!!busy} onClick={() => removeAuthenticator(centralRow)}>Remove device</Button>
          ) : null}
        >
          <div className='cax-stack'>
            <dl className='cax-facts'>
              <div><dt>Authenticator</dt><dd>{centralRow.enrolled ? 'Enrolled' : centralRow.pending ? 'Setting up' : 'Not set up'}</dd></div>
              <div><dt>Last sign-in</dt><dd>{when(centralRow.lastLoginAt)}</dd></div>
            </dl>
            <EnrolledDevice row={centralRow} />
            {centralRow.base ? <Notice tone='plain' title='Protected'>The base super admin&apos;s device cannot be removed from here.</Notice> : null}
          </div>
        </SlideOver>
      ) : null}

      {personRow ? (
        <SlideOver
          className='cax-overlay'
          title={personRow.account}
          subtitle={`${personRow.workspace} (${personRow.role})`}
          onClose={() => setOpenPerson('')}
          footer={personRow.enrolled ? (
            <Button variant='danger' disabled={!!busy} onClick={() => removeAuthenticator(personRow)}>Remove device</Button>
          ) : null}
        >
          <div className='cax-stack'>
            <Field label='Two-step sign-in for this person' hint={`${personRow.required ? 'Asked for a code' : 'Not asked for a code'} at sign-in, ${personRow.source === 'person' ? `set by ${personRow.modeScope === 'central-admin' ? 'Central Admin' : personRow.modeBy || 'workspace'}` : personRow.source === 'workspace' ? 'because of the workspace rule' : 'because of the platform rule'}.`}>
              <select value={personRow.mode || 'default'} disabled={busy === `${personRow.db}|${personRow.account}`} onChange={(e) => setPersonMode(personRow, e.target.value)}>
                <option value='default'>Follow role</option>
                <option value='on'>On</option>
                <option value='off'>Off</option>
              </select>
            </Field>
            <dl className='cax-facts'>
              <div><dt>Authenticator</dt><dd>{authTag(personRow)}</dd></div>
              <div><dt>Database</dt><dd>{personRow.db}</dd></div>
            </dl>
            <EnrolledDevice row={personRow} />
          </div>
        </SlideOver>
      ) : null}

      {openChange ? (
        <SlideOver
          wide
          className='cax-overlay'
          title={openChange.area === 'company-details' ? 'Company profile' : openChange.name}
          subtitle={`${openChange.area === 'platform-company' ? 'Platform' : openChange.db}, ${when(openChange.at)}`}
          onClose={() => setOpenChange(null)}
        >
          <div className='cax-stack'>
            <dl className='cax-facts'>
              <div><dt>By</dt><dd>{openChange.by}</dd></div>
              <div><dt>Address</dt><dd>{openChange.ip}</dd></div>
            </dl>
            <table className='ux-table'>
              <thead><tr><th>Field</th><th>Before</th><th>After</th></tr></thead>
              <tbody>
                {(openChange.changes || []).map((c) => (
                  <tr key={c.field}>
                    <td data-label='Field'>{c.field}</td>
                    {c.change
                      ? <td data-label='Change' colSpan={2}>{c.change}</td>
                      : (
                        <>
                          <td data-label='Before' className='cax-wrap-cell'>{showValue(c.from)}</td>
                          <td data-label='After' className='cax-wrap-cell'>{showValue(c.to)}</td>
                        </>
                      )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </SlideOver>
      ) : null}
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

  const [loaded, setLoaded] = useState(false)
  const load = useCallback(async () => {
    const [b, e] = await Promise.all([
      requestAdmin('GET', `admin/security/blocked-ips?state=${state}`),
      requestAdmin('GET', 'admin/security/events?limit=300'),
    ])
    if (b.ok) setBans(b.rows || [])
    if (e.ok) setEvents(e.rows || [])
    setLoaded(true)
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

  const [openBan, setOpenBan] = useState('')
  const banRow = bans.find((r) => r.ip === openBan) || null

  return (
    <div className='cax-stack'>
      <Card title='Ban an address' description='Addresses are also banned automatically and permanently after attack tools, probes or repeated failed sign-ins. An address your users signed in from in the last 30 days is never banned automatically. Its events are listed below for you to decide.'>
        <form onSubmit={ban}>
          <div className='cax-filters'>
            <Field label='IP address'>
              <input value={form.ip} onChange={(e) => setForm((f) => ({ ...f, ip: e.target.value }))} />
            </Field>
            <Field label='Reason' wide>
              <input value={form.reason} onChange={(e) => setForm((f) => ({ ...f, reason: e.target.value }))} />
            </Field>
          </div>
          <div className='cax-form-actions'>
            <Button variant='danger' type='submit' disabled={busy || !form.ip.trim() || !form.reason.trim()}>Ban this address</Button>
          </div>
        </form>
      </Card>

      <Card
        title={`Blocked addresses (${bans.length})`}
        description='Open an address to see why it was banned or to lift the ban.'
        flush
        actions={(
          <select className='ux-input cax-cell-select' aria-label='Which bans to show' value={state} onChange={(e) => setState(e.target.value)}>
            <option value='active'>Banned now</option>
            <option value='lifted'>Lifted</option>
            <option value='all'>All</option>
          </select>
        )}
      >
        {!loaded ? <Loading label='Loading blocked addresses' rows={4} />
          : !bans.length ? <Empty title='No addresses here' />
            : (
              <Paged rows={bans} label='addresses' size={20} sizes={[50, 100]} resetKey={state}>{(page) => (
                <table className='ux-table'>
                  <thead><tr><th>Address</th><th>Network</th><th>Reason</th><th>By</th><th>Banned</th><th>Status</th></tr></thead>
                  <tbody>
                    {page.map((row) => (
                      <tr key={row.ip} className={openBan === row.ip ? 'is-selected' : ''}>
                        <td data-label='Address'><button type='button' className='ux-row-button' onClick={() => setOpenBan(row.ip)}>{row.ip}</button></td>
                        <td data-label='Network'><Where location={row.location} /></td>
                        <td data-label='Reason' className='cax-wrap-cell'>{row.reason}</td>
                        <td data-label='By'>{row.automatic ? 'Automatic' : row.bannedBy}</td>
                        <td data-label='Banned'>{when(row.bannedAt)}</td>
                        <td data-label='Status'>{row.active ? <Tag tone='bad'>Banned</Tag> : <Tag tone='good'>Lifted {when(row.liftedAt)}</Tag>}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}</Paged>
            )}
      </Card>

      <Card title={`Recent security events (${events.length})`} description='The latest 300.' flush>
        {!loaded ? <Loading label='Loading events' rows={4} />
          : !events.length ? <Empty title='No events recorded' />
            : (
              <Paged rows={events} label='events' size={20} sizes={[50, 100]}>{(page) => (
                <table className='ux-table'>
                  <thead><tr><th>When</th><th>Event</th><th>Address</th><th>Network</th><th>Request</th><th className='is-number'>Weight</th></tr></thead>
                  <tbody>
                    {page.map((row) => (
                      <tr key={row._id}>
                        <td data-label='When'>{when(row.at)}</td>
                        <td data-label='Event'>{EVENT_LABELS[row.kind] || row.kind}{row.kind === 'network' ? <span className='ux-note'> ({row.network}{row.refused ? ', refused' : ', allowed'})</span> : null}</td>
                        <td data-label='Address'>{row.ip}</td>
                        <td data-label='Network'>{row.label ? <span>{row.label}</span> : <Where location={row.location} />}</td>
                        <td data-label='Request' className='cax-wrap-cell'>{row.method} {row.path}</td>
                        <td data-label='Weight' className='is-number'>{row.weight}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}</Paged>
            )}
      </Card>

      {banRow ? (
        <SlideOver
          className='cax-overlay'
          title={banRow.ip}
          subtitle={banRow.active ? 'Banned now' : `Lifted ${when(banRow.liftedAt)}`}
          onClose={() => setOpenBan('')}
          footer={banRow.active ? <Button variant='primary' disabled={busy} onClick={() => lift(banRow.ip)}>Lift ban</Button> : null}
        >
          <dl className='cax-facts'>
            <div><dt>Network</dt><dd><Where location={banRow.location} /></dd></div>
            <div><dt>By</dt><dd>{banRow.automatic ? 'Automatic' : banRow.bannedBy}</dd></div>
            <div><dt>Banned</dt><dd>{when(banRow.bannedAt)}</dd></div>
            <div><dt>Status</dt><dd>{banRow.active ? <Tag tone='bad'>Banned</Tag> : <Tag tone='good'>Lifted</Tag>}</dd></div>
            <div className='is-wide'><dt>Reason</dt><dd>{banRow.reason}</dd></div>
          </dl>
        </SlideOver>
      ) : null}
    </div>
  )
}
