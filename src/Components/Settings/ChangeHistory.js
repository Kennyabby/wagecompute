import { useEffect, useState } from 'react'
import { Card, Empty, Loading, Paged, SectionHead, Tabs } from '../Shared/ui/kit'

// Settings, Change history (admins only): every settings change field by
// field, company detail changes, and sign-in changes in this workspace
// (wageserver settings.js /getChangeHistory). Read-only; nothing in the app
// edits or deletes these records.
const when = (value) => {
  const d = new Date(value)
  return Number.isNaN(d.getTime()) ? '--' : d.toLocaleString('en-NG', { dateStyle: 'medium', timeStyle: 'short' })
}

const show = (value) => {
  if (value === null || value === undefined) return '(none)'
  if (typeof value === 'object') return value.truncated ? `${value.preview}...` : JSON.stringify(value)
  return String(value)
}

const CREDENTIAL_LABELS = {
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

const credentialDetail = (row) => {
  const d = row.detail || {}
  if (row.kind === 'access-changed') return `${d.from} to ${d.to}`
  if (row.kind === 'two-step-changed') return d.mode ? `turned ${d.mode}` : d.role ? `${d.role}: ${d.value}` : ''
  if (row.kind.startsWith('two-step-') && d.device) return `device: ${d.device}`
  if (row.kind === 'permissions-changed') {
    const parts = []
    if (d.added?.length) parts.push(`added ${d.added.join(', ')}`)
    if (d.removed?.length) parts.push(`removed ${d.removed.join(', ')}`)
    ;(d.fields || []).forEach((f) => parts.push(`${f.field}: ${show(f.from)} to ${show(f.to)}`))
    return parts.join('; ')
  }
  return ''
}

const BATCH = 300

const ChangeHistory = ({ fetchServer, server }) => {
  const [data, setData] = useState({ settings: [], credentials: [] })
  const [more, setMore] = useState({}) // which lists have older rows on the server
  const [tab, setTab] = useState('settings')
  const [message, setMessage] = useState('Loading...')

  useEffect(() => {
    let cancelled = false
    fetchServer('POST', { limit: BATCH }, 'getChangeHistory', server).then((resp) => {
      if (cancelled) return
      if (resp?.err) { setMessage(resp.mess || 'Could not load the change history.'); return }
      setData({ settings: resp.settings || [], credentials: resp.credentials || [] })
      setMore(resp.more || {})
      setMessage('')
    })
    return () => { cancelled = true }
  }, [fetchServer, server])

  const loadOlder = async (list) => {
    const resp = await fetchServer('POST', { limit: BATCH, list, skip: data[list].length }, 'getChangeHistory', server)
    if (!resp || resp.err) return false
    // A change recorded since the first load pushes the rest down by one, so a
    // row already on screen can arrive again.
    const held = new Set(data[list].map((row) => row._id))
    const older = (resp[list] || []).filter((row) => !held.has(row._id))
    setData((prev) => ({ ...prev, [list]: [...prev[list], ...older] }))
    setMore((prev) => ({ ...prev, [list]: !!resp.more?.[list] }))
    return older.length > 0
  }
  const count = (list) => `${data[list].length}${more[list] ? '+' : ''}`

  return (
    <>
      <SectionHead title='Change history' description='Who changed a setting, a permission or a sign-in, and what it was before. Nothing here can be edited or deleted.' />
      <Tabs
        label='Change history sections'
        items={[{ key: 'settings', label: `Settings (${count('settings')})` }, { key: 'credentials', label: `Sign-in and access (${count('credentials')})` }]}
        value={tab}
        onChange={setTab}
      />
      <Card flush>
        {message === 'Loading...' ? <Loading rows={5} /> : message ? <Empty>{message}</Empty> : null}
        {!message && tab === 'settings' && (data.settings.length ? (
          <Paged key='settings' rows={data.settings} label='changes' more={more.settings} onMore={() => loadOlder('settings')}>{(shown) => <table className='ux-table'>
            <thead><tr><th>When</th><th>Setting</th><th>By</th><th>Changes</th></tr></thead>
            <tbody className='is-top'>
              {shown.map((row) => (
                <tr key={row._id}>
                  <td data-label='When' className='settings-when'>{when(row.at)}</td>
                  <td data-label='Setting'>{row.area === 'company-details' ? 'Company profile' : row.name}</td>
                  <td data-label='By'><span className='settings-long'>{row.by}{row.byScope === 'central-admin' ? ' (support)' : ''}</span></td>
                  <td data-label='Changes' className='is-stack settings-long'>
                    {(row.changes || []).map((c) => (
                      <div key={c.field}>
                        <strong>{c.field}</strong>{c.change ? ` ${c.change}` : ''}: {c.change === 'added' ? show(c.to) : c.change === 'removed' ? show(c.from) : `${show(c.from)} to ${show(c.to)}`}
                      </div>
                    ))}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>}</Paged>
        ) : <Empty>No settings changes recorded yet.</Empty>)}
        {!message && tab === 'credentials' && (data.credentials.length ? (
          <Paged key='credentials' rows={data.credentials} label='changes' more={more.credentials} onMore={() => loadOlder('credentials')}>{(shown) => <table className='ux-table'>
            <thead><tr><th>When</th><th>Change</th><th>Account</th><th>By</th><th>Address</th><th>Detail</th></tr></thead>
            <tbody className='is-top'>
              {shown.map((row) => (
                <tr key={row._id}>
                  <td data-label='When' className='settings-when'>{when(row.at)}</td>
                  <td data-label='Change'>{CREDENTIAL_LABELS[row.kind] || row.kind}</td>
                  <td data-label='Account'><span className='settings-long'>{row.account}</span></td>
                  <td data-label='By'><span className='settings-long'>{row.by}{row.byScope === 'central-admin' ? ' (support)' : ''}</span></td>
                  <td data-label='Address'>{row.ip}</td>
                  <td data-label='Detail' className='is-stack settings-long'>{credentialDetail(row)}</td>
                </tr>
              ))}
            </tbody>
          </table>}</Paged>
        ) : <Empty>No sign-in changes recorded yet.</Empty>)}
      </Card>
    </>
  )
}

export default ChangeHistory
