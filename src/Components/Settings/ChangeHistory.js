import { useEffect, useState } from 'react'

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

const ChangeHistory = ({ fetchServer, server }) => {
  const [data, setData] = useState({ settings: [], credentials: [] })
  const [tab, setTab] = useState('settings')
  const [message, setMessage] = useState('Loading...')

  useEffect(() => {
    let cancelled = false
    fetchServer('POST', { limit: 300 }, 'getChangeHistory', server).then((resp) => {
      if (cancelled) return
      if (resp?.err) { setMessage(resp.mess || 'Could not load the change history.'); return }
      setData({ settings: resp.settings || [], credentials: resp.credentials || [] })
      setMessage('')
    })
    return () => { cancelled = true }
  }, [fetchServer, server])

  const cell = { padding: '8px 10px', borderBottom: '1px solid #e2e8f0', verticalAlign: 'top', fontSize: '0.88rem' }

  return (
    <div>
      <div className='settings-billing-tabs' style={{ marginBottom: 12 }}>
        <button type='button' className={tab === 'settings' ? 'active' : ''} onClick={() => setTab('settings')}>Settings ({data.settings.length})</button>
        <button type='button' className={tab === 'credentials' ? 'active' : ''} onClick={() => setTab('credentials')}>Sign-in and access ({data.credentials.length})</button>
      </div>
      {message ? <p>{message}</p> : null}
      {!message && tab === 'settings' && (
        <div style={{ overflowX: 'auto' }}>
          <table style={{ width: '100%', borderCollapse: 'collapse' }}>
            <thead><tr><th style={cell}>When</th><th style={cell}>Setting</th><th style={cell}>By</th><th style={cell}>Changes</th></tr></thead>
            <tbody>
              {data.settings.length ? data.settings.map((row) => (
                <tr key={row._id}>
                  <td style={cell}>{when(row.at)}</td>
                  <td style={cell}>{row.area === 'company-details' ? 'Company profile' : row.name}</td>
                  <td style={cell}>{row.by}{row.byScope === 'central-admin' ? ' (support)' : ''}</td>
                  <td style={cell}>
                    {(row.changes || []).map((c) => (
                      <div key={c.field}>
                        <strong>{c.field}</strong>{c.change ? ` ${c.change}` : ''}: {c.change === 'added' ? show(c.to) : c.change === 'removed' ? show(c.from) : `${show(c.from)} to ${show(c.to)}`}
                      </div>
                    ))}
                  </td>
                </tr>
              )) : <tr><td style={cell} colSpan={4}>No settings changes recorded yet.</td></tr>}
            </tbody>
          </table>
        </div>
      )}
      {!message && tab === 'credentials' && (
        <div style={{ overflowX: 'auto' }}>
          <table style={{ width: '100%', borderCollapse: 'collapse' }}>
            <thead><tr><th style={cell}>When</th><th style={cell}>Change</th><th style={cell}>Account</th><th style={cell}>By</th><th style={cell}>Address</th><th style={cell}>Detail</th></tr></thead>
            <tbody>
              {data.credentials.length ? data.credentials.map((row) => (
                <tr key={row._id}>
                  <td style={cell}>{when(row.at)}</td>
                  <td style={cell}>{CREDENTIAL_LABELS[row.kind] || row.kind}</td>
                  <td style={cell}>{row.account}</td>
                  <td style={cell}>{row.by}{row.byScope === 'central-admin' ? ' (support)' : ''}</td>
                  <td style={cell}>{row.ip}</td>
                  <td style={cell}>{credentialDetail(row)}</td>
                </tr>
              )) : <tr><td style={cell} colSpan={6}>No sign-in changes recorded yet.</td></tr>}
            </tbody>
          </table>
        </div>
      )}
    </div>
  )
}

export default ChangeHistory
