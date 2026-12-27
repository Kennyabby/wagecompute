import { useEffect, useState } from 'react'
import QRCode from 'qrcode'
import { Button, Dialog, Field, Notice } from '../Shared/ui/kit'
import '../Shared/ui/kit.css'
import './Sign.css'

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

  const submit = () => {
    if (ready && !busy) onSubmit(code, deviceName.trim())
  }

  return (
    <Dialog
      title={step === 'enroll' ? 'Set up two-step sign-in' : 'Enter your sign-in code'}
      onClose={busy ? undefined : onCancel}
      onSubmit={submit}
      footer={(
        <>
          <Button onClick={onCancel} disabled={busy}>Cancel</Button>
          <Button variant='primary' type='submit' disabled={busy || !ready}>
            {busy ? 'Checking...' : (step === 'enroll' ? 'Turn on and sign in' : 'Sign in')}
          </Button>
        </>
      )}
    >
      <div className='sign-stack'>
        {step === 'enroll' ? (
          <>
            <p className='sign-muted'>This workspace confirms each sign-in with a code from an authenticator app (Google Authenticator, Microsoft Authenticator, 1Password). Scan this once, then enter the 6-digit code the app shows.</p>
            <div className='sign-enrol'>
              {qr ? <img className='sign-enrol-qr' src={qr} alt='Authenticator set-up code' /> : null}
              <p className='sign-note'>Or enter this key by hand: <code className='sign-code'>{(enrolment?.secret || '').replace(/(.{4})/g, '$1 ').trim()}</code></p>
            </div>
            <Field label='Name the phone you scanned it with'>
              <input maxLength={60} value={deviceName} placeholder='For example: My Samsung A15' onChange={(e) => setDeviceName(e.target.value)} />
            </Field>
          </>
        ) : (
          <p className='sign-muted'>Open your authenticator app and enter the 6-digit code for this workspace.</p>
        )}
        <Field label='Six-digit code'>
          <input
            className='sign-otp'
            inputMode='numeric'
            autoComplete='one-time-code'
            maxLength={6}
            value={code}
            onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))}
            autoFocus
          />
        </Field>
        {message ? <div role='alert'><Notice tone='warn'>{message}</Notice></div> : null}
        <p className='sign-note'>Lost your phone? Another admin can reset this from Settings, Team Access. For the workspace owner, contact Enterprise Compute support.</p>
      </div>
    </Dialog>
  )
}

export default TwoStepPrompt
