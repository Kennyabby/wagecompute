import { useCallback, useEffect, useMemo, useState } from 'react'
import FilterBar, { applyFilters } from '../Shared/FilterBar'

// Settings, Two-step sign-in. Shown to the workspace owner and to admins the
// owner gave "manage_two_step"; the server checks the same thing on every
// call (wageserver userLogin.js /twoStep/*) and works on this workspace only.
// Nobody changes their own here, and the owner's is changed by Enterprise
// Compute support. Every change asks for your own password.
const ROLE_LABELS = { admins: 'Admins (not the owner)', staff: 'Staff' }
const ROLE_NAMES = { owner: 'Owner', admin: 'Admin', staff: 'Staff' }

const whyText = (person) => {
  if (person.source === 'person') {
    return person.modeScope === 'central-admin' ? 'set for them by Enterprise Compute support' : `set for them${person.modeBy ? ` by ${person.modeBy}` : ''}`
  }
  if (person.source === 'workspace') return "this workspace's rule for their role"
  return 'the platform rule for their role'
}

const lockedText = (person) => {
  if (person.role === 'owner') return "The owner's is changed by Enterprise Compute support."
  return 'You cannot change your own.'
}

// Every column can be filtered; the search box matches each word typed
// against name and email.
const PEOPLE_FIELDS = [
  { key: 'q', label: 'Search', type: 'search', placeholder: 'Name or email' },
  { key: 'role', label: 'Role', type: 'select', options: [['owner', 'Owner'], ['admin', 'Admin'], ['staff', 'Staff']] },
  { key: 'mode', label: 'Setting', type: 'select', options: [['default', 'Follow role'], ['on', 'On'], ['off', 'Off']] },
  { key: 'asked', label: 'At sign-in', type: 'select', options: [['asked', 'Asked for a code'], ['not-asked', 'Password only']] },
  { key: 'source', label: 'Because of', type: 'select', options: [['person', 'Their own setting'], ['workspace', 'Workspace rule'], ['platform', 'Platform rule']] },
  { key: 'setBy', label: 'Own setting made by', type: 'select', options: [['central-admin', 'Enterprise Compute support'], ['workspace', 'This workspace'], ['nobody', 'Nobody']] },
  { key: 'auth', label: 'Authenticator', type: 'select', options: [['yes', 'Set up'], ['no', 'Not set up']] },
  { key: 'manages', label: 'Manages two-step', type: 'select', options: [['yes', 'Yes'], ['no', 'No']] },
  { key: 'editable', label: 'You can change', type: 'select', options: [['yes', 'Yes'], ['no', 'No']] },
]
const PEOPLE_ACCESSORS = {
  q: (p) => `${p.name} ${p.emailid}`,
  role: (p) => p.role,
  mode: (p) => p.mode,
  asked: (p) => (p.required ? 'asked' : 'not-asked'),
  source: (p) => p.source,
  setBy: (p) => (p.source !== 'person' ? 'nobody' : p.modeScope === 'central-admin' ? 'central-admin' : 'workspace'),
  auth: (p) => (p.enrolled ? 'yes' : 'no'),
  manages: (p) => (p.canManage ? 'yes' : 'no'),
  editable: (p) => (p.editable ? 'yes' : 'no'),
}

const TwoStepSettings = ({ fetchServer, server }) => {
  const [data, setData] = useState(null)
  const [message, setMessage] = useState('Loading...')
  const [status, setStatus] = useState('')
  const [busy, setBusy] = useState('')
  const [prompt, setPrompt] = useState(null) // { text, resolve }
  const [password, setPassword] = useState('')
  const [filters, setFilters] = useState({})
  const people = useMemo(() => applyFilters(data?.people || [], PEOPLE_FIELDS, filters, PEOPLE_ACCESSORS), [data, filters])

  const load = useCallback(async () => {
    const resp = await fetchServer('POST', {}, 'twoStep/overview', server)
    if (!resp || resp.err || resp.ok === false) {
      setMessage(resp?.mess || 'Could not load two-step sign-in settings.')
      return
    }
    setData(resp)
    setMessage('')
  }, [fetchServer, server])

  useEffect(() => { load() }, [load])

  const askPassword = (text) => new Promise((resolve) => {
    setPassword('')
    setPrompt({ text, resolve })
  })
  const closePrompt = (value) => {
    if (prompt) prompt.resolve(value)
    setPrompt(null)
    setPassword('')
  }

  // The server answers 428 until it has your password; the call is resent with it.
  const send = async (key, endpoint, body) => {
    setBusy(key)
    let resp = await fetchServer('POST', body, endpoint, server)
    for (let tries = 0; tries < 3 && resp?.status === 428 && resp?.code === 'STEP_UP_REQUIRED'; tries += 1) {
      const actorPassword = await askPassword(resp.mess)
      if (!actorPassword) { resp = { err: true, mess: 'Not saved: your password is needed to confirm.' }; break }
      resp = await fetchServer('POST', { ...body, actorPassword }, endpoint, server)
    }
    setBusy('')
    setStatus(resp?.mess || (resp?.err ? 'Could not save.' : 'Saved.'))
    setTimeout(() => setStatus(''), 6000)
    if (!resp?.err && resp?.ok !== false) load()
  }

  const setRole = (role, value) => send(`role|${role}`, 'twoStep/rolePolicy', { role, value })
  const setPerson = (person, mode) => {
    if (mode === 'off' && !window.confirm(`Turn two-step sign-in off for ${person.emailid}? They will sign in with their password only.`)) return
    send(`person|${person.emailid}`, 'twoStep/userMode', { emailid: person.emailid, mode })
  }

  if (message) return <p>{message}</p>

  const cell = { padding: '8px 10px', borderBottom: '1px solid #e2e8f0', verticalAlign: 'top', fontSize: '0.88rem', textAlign: 'left' }
  const select = { padding: '5px 8px', border: '1px solid #cbd5e1', borderRadius: 6, background: '#fff' }

  return (
    <div>
      <p style={{ marginTop: 0 }}>
        Choose who confirms their sign-in with a code from an authenticator app. A setting for one person comes before the rule for their role.
        Turning it off keeps their authenticator on file, so turning it back on needs no new set-up.
      </p>
      {status ? <p role='status'><strong>{status}</strong></p> : null}

      <h4>By role</h4>
      <table style={{ width: '100%', borderCollapse: 'collapse', marginBottom: 20 }}>
        <thead><tr><th style={cell}>Role</th><th style={cell}>In this workspace</th></tr></thead>
        <tbody>
          {['admins', 'staff'].map((role) => {
            const value = data.workspace[role] === true ? 'on' : data.workspace[role] === false ? 'off' : 'default'
            return (
              <tr key={role}>
                <td style={cell}>{ROLE_LABELS[role]}</td>
                <td style={cell}>
                  <select style={select} value={value} disabled={busy === `role|${role}`} onChange={(e) => setRole(role, e.target.value)}>
                    <option value='default'>Platform rule ({data.platform[role] ? 'on' : 'off'})</option>
                    <option value='on'>On</option>
                    <option value='off'>Off</option>
                  </select>
                </td>
              </tr>
            )
          })}
        </tbody>
      </table>

      <h4>By person</h4>
      <FilterBar fields={PEOPLE_FIELDS} values={filters} onChange={setFilters} shown={people.length} total={data.people.length} />
      <div style={{ overflowX: 'auto' }}>
        <table style={{ width: '100%', borderCollapse: 'collapse' }}>
          <thead><tr><th style={cell}>Person</th><th style={cell}>Role</th><th style={cell}>Setting</th><th style={cell}>At sign-in</th><th style={cell}>Authenticator</th></tr></thead>
          <tbody>
            {people.length ? null : <tr><td style={cell} colSpan={5}>Nobody matches these filters.</td></tr>}
            {people.map((person) => (
              <tr key={person.emailid}>
                <td style={cell}>{person.name && person.name !== person.emailid ? <>{person.name}<br /><small>{person.emailid}</small></> : person.emailid}</td>
                <td style={cell}>{ROLE_NAMES[person.role]}{person.canManage && person.role !== 'owner' ? <><br /><small>manages two-step</small></> : null}</td>
                <td style={cell}>
                  {person.editable ? (
                    <select style={select} value={person.mode} disabled={busy === `person|${person.emailid}`} onChange={(e) => setPerson(person, e.target.value)}>
                      <option value='default'>Follow role</option>
                      <option value='on'>On</option>
                      <option value='off'>Off</option>
                    </select>
                  ) : <small>{lockedText(person)}</small>}
                </td>
                <td style={cell}>{person.required ? 'Asked for a code' : 'Password only'}<br /><small>{whyText(person)}</small></td>
                <td style={cell}>{person.enrolled ? 'Set up' : person.required ? 'Set up at next sign-in' : 'Not set up'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {prompt ? (
        <div className='own-password-overlay' role='dialog' aria-modal='true' aria-label='Confirm with your password'>
          <form className='own-password-card' onSubmit={(e) => { e.preventDefault(); if (password) closePrompt(password) }}>
            <h3>Confirm it is you</h3>
            <p>{prompt.text}</p>
            <input type='password' autoFocus autoComplete='current-password' aria-label='Your password' value={password} onChange={(e) => setPassword(e.target.value)} />
            <div className='own-password-actions'>
              <button type='button' onClick={() => closePrompt('')}>Cancel</button>
              <button type='submit' disabled={!password}>Confirm</button>
            </div>
          </form>
        </div>
      ) : null}
    </div>
  )
}

export default TwoStepSettings
