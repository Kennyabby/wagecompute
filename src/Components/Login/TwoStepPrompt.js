import { useEffect, useState } from 'react'
import QRCode from 'qrcode'
import './TwoStepPrompt.css'

// The second sign-in step for workspace owners and admins, and for staff when
// Central Admin requires it (wageserver
// SystemModule/twoStep.js). On first use it shows the set-up QR code for an
// authenticator app; after that it asks only for the 6-digit code.
const TwoStepPrompt = ({ step, enrolment, busy, message, onSubmit, onCancel }) => {
  const [code, setCode] = useState('')
  // An authenticator app never tells us which phone it is on, so the person
  // names it. Support reads that name to know which device to remove.
  const [deviceName, setDeviceName] = useState('')
  const [qr, setQr] = useState('')
  const ready = code.length === 6 && (step !== 'enroll' || !!deviceName.trim())

  useEffect(() => {
    let cancelled = false
    if (enrolment?.otpauthUrl) {
      QRCode.toDataURL(enrolment.otpauthUrl, { margin: 1, width: 220 })
        .then((url) => { if (!cancelled) setQr(url) })
        .catch(() => { if (!cancelled) setQr('') })
    }
    return () => { cancelled = true }
  }, [enrolment])

  const submit = (event) => {
    event.preventDefault()
    if (ready && !busy) onSubmit(code, deviceName.trim())
  }

  return (
    <div className='two-step-overlay' role='dialog' aria-modal='true' aria-labelledby='two-step-title'>
      <form className='two-step-card' onSubmit={submit}>
        <h3 id='two-step-title'>{step === 'enroll' ? 'Set up two-step sign-in' : 'Enter your sign-in code'}</h3>
        {step === 'enroll' ? (
          <>
            <p>This workspace confirms each sign-in with a code from an authenticator app (Google Authenticator, Microsoft Authenticator, 1Password). Scan this once, then enter the 6-digit code the app shows.</p>
            {qr ? <img className='two-step-qr' src={qr} alt='Authenticator set-up code' /> : null}
            <p className='two-step-key'>Or enter this key by hand: <code>{(enrolment?.secret || '').replace(/(.{4})/g, '$1 ').trim()}</code></p>
            <label className='two-step-device'>
              Name the phone you scanned it with
              <input maxLength={60} value={deviceName} placeholder='For example: My Samsung A15' onChange={(e) => setDeviceName(e.target.value)} />
            </label>
          </>
        ) : (
          <p>Open your authenticator app and enter the 6-digit code for this workspace.</p>
        )}
        <input
          className='two-step-input'
          inputMode='numeric'
          autoComplete='one-time-code'
          maxLength={6}
          value={code}
          onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))}
          aria-label='Six-digit code'
          autoFocus
        />
        {message ? <div className='two-step-message' role='alert'>{message}</div> : null}
        <div className='two-step-actions'>
          <button type='button' className='two-step-cancel' onClick={onCancel} disabled={busy}>Cancel</button>
          <button type='submit' className='two-step-submit' disabled={busy || !ready}>
            {busy ? 'Checking...' : (step === 'enroll' ? 'Turn on and sign in' : 'Sign in')}
          </button>
        </div>
        <p className='two-step-help'>Lost your phone? Another admin can reset this from Settings, Team Access. For the workspace owner, contact Enterprise Compute support.</p>
      </form>
    </div>
  )
}

export default TwoStepPrompt
