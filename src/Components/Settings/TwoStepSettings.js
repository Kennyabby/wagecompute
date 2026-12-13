import { useCallback, useEffect, useMemo, useState } from 'react'
import FilterBar, { applyFilters } from '../Shared/FilterBar'
import { Button, Card, ConfirmPassword, Dialog, Empty, Loading, Paged, SectionHead, TableRoom, Tag, Toast } from '../Shared/ui/kit'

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
  const [turningOff, setTurningOff] = useState(null) // the person being asked about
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
  const sendPerson = (person, mode) => send(`person|${person.emailid}`, 'twoStep/userMode', { emailid: person.emailid, mode })
  const setPerson = (person, mode) => (mode === 'off' ? setTurningOff(person) : sendPerson(person, mode))

  const head = (
    <SectionHead
      title='Two-step sign-in'
      description='Choose who confirms their sign-in with a code from an authenticator app. A setting for one person comes before the rule for their role. Turning it off keeps their authenticator on file, so turning it back on needs no new set-up.'
    />
  )
  if (message) return <>{head}<Card>{message === 'Loading...' ? <Loading rows={5} /> : <Empty>{message}</Empty>}</Card></>

  return (
    <>
      {head}
      <Card title='By role' flush>
        <TableRoom><table className='ux-table'>
          <thead><tr><th>Role</th><th>In this workspace</th></tr></thead>
          <tbody>
            {['admins', 'staff'].map((role) => {
              const value = data.workspace[role] === true ? 'on' : data.workspace[role] === false ? 'off' : 'default'
              return (
                <tr key={role}>
                  <td>{ROLE_LABELS[role]}</td>
                  <td>
                    <select className='ux-input settings-short' aria-label={`Two-step sign-in for ${ROLE_LABELS[role]}`} value={value} disabled={busy === `role|${role}`} onChange={(e) => setRole(role, e.target.value)}>
                      <option value='default'>Platform rule ({data.platform[role] ? 'on' : 'off'})</option>
                      <option value='on'>On</option>
                      <option value='off'>Off</option>
                    </select>
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table></TableRoom>
      </Card>

      <Card title='By person' flush>
        <FilterBar fields={PEOPLE_FIELDS} values={filters} onChange={setFilters} shown={people.length} total={data.people.length} />
        {people.length ? (
          <Paged rows={people} label='people' resetKey={JSON.stringify(filters)}>{(shown) => <table className='ux-table settings-top-line'>
            <thead><tr><th>Person</th><th>Role</th><th>Setting</th><th>At sign-in</th><th>Authenticator</th></tr></thead>
            <tbody>
              {shown.map((person) => (
                <tr key={person.emailid}>
                  <td><strong>{person.name || person.emailid}</strong>{person.name && person.name !== person.emailid ? <small className='settings-long'>{person.emailid}</small> : null}</td>
                  <td data-label='Role'><span>{ROLE_NAMES[person.role]}{person.canManage && person.role !== 'owner' ? <small>manages two-step</small> : null}</span></td>
                  <td data-label='Setting'>
                    {person.editable ? (
                      <select className='ux-input settings-mode' aria-label={`Two-step sign-in for ${person.name || person.emailid}`} value={person.mode} disabled={busy === `person|${person.emailid}`} onChange={(e) => setPerson(person, e.target.value)}>
                        <option value='default'>Follow role</option>
                        <option value='on'>On</option>
                        <option value='off'>Off</option>
                      </select>
                    ) : <span className='ux-note'>{lockedText(person)}</span>}
                  </td>
                  <td data-label='At sign-in'><span>{person.required ? 'Asked for a code' : 'Password only'}<small>{whyText(person)}</small></span></td>
                  <td data-label='Authenticator'>{person.enrolled ? <Tag tone='good'>Set up</Tag> : person.required ? <Tag tone='warn'>Set up at next sign-in</Tag> : <Tag>Not set up</Tag>}</td>
                </tr>
              ))}
            </tbody>
          </table>}</Paged>
        ) : <Empty>Nobody matches these filters.</Empty>}
      </Card>

      {turningOff ? (
        <Dialog
          title='Turn two-step sign-in off?'
          onClose={() => setTurningOff(null)}
          onSubmit={() => { const person = turningOff; setTurningOff(null); sendPerson(person, 'off') }}
          footer={<><Button onClick={() => setTurningOff(null)}>Cancel</Button><Button variant='danger' type='submit'>Turn it off</Button></>}
        >
          <p>{`Turn two-step sign-in off for ${turningOff.emailid}? They will sign in with their password only.`}</p>
        </Dialog>
      ) : null}
      {prompt ? <ConfirmPassword message={prompt.text} value={password} onChange={setPassword} onCancel={() => closePrompt('')} onConfirm={closePrompt} /> : null}
      <Toast message={status} />
    </>
  )
}

export default TwoStepSettings
