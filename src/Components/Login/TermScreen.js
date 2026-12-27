import { useEffect, useState } from 'react'
import { HiLogin, HiLogout, HiArrowRight } from 'react-icons/hi'
import '../Shared/ui/kit.css'
import './Sign.css'

const formatDate = (date) => date.toLocaleDateString('en-US', { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' })
const formatTime = (date) => date.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: true })

/**
 * The till lock screen: full display, brand green, a large clock and one
 * obvious next step. Used by the terminal sign-in page and by TillLock,
 * which lays it over the page a cashier left idle.
 *
 * isLoggedIn: the session is still open, so offer Resume work and Sign out.
 * Otherwise offer the keypad sign-in (onSignIn).
 */
const TermScreen = ({ logo, onLogo, isLoggedIn, resuming = false, onSignIn, onResume, onSignOut, status, foot, resumeRef }) => {
  const [now, setNow] = useState(() => new Date())
  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), 1000)
    return () => clearInterval(timer)
  }, [])

  return (
    <main className='ux term'>
      <button type='button' className='term-brand' onClick={onLogo} tabIndex={onLogo ? 0 : -1}>
        <img src={logo} alt='' />
        <span>Enterprise Compute</span>
      </button>
      <div className='term-center'>
        <div className='term-clock' aria-live='off'>
          <strong>{formatTime(now)}</strong>
          <span>{formatDate(now)}</span>
        </div>
        <p className='term-status'>{status || (isLoggedIn ? 'Your session on this terminal is still open.' : 'Sign in with your staff ID and security PIN.')}</p>
        <div className='term-actions'>
          {!isLoggedIn ? (
            <button type='button' className='term-action is-primary' onClick={onSignIn}>
              <HiLogin aria-hidden='true' />
              <span><strong>Sign in to this terminal</strong><small>Staff ID and security PIN</small></span>
            </button>
          ) : (
            <>
              <button ref={resumeRef} type='button' className='term-action is-primary' aria-busy={resuming} disabled={resuming} onClick={onResume}>
                <HiArrowRight aria-hidden='true' />
                <span><strong>{resuming ? 'Opening...' : 'Resume work'}</strong><small>Back to where you left off</small></span>
              </button>
              <button type='button' className='term-action is-danger' onClick={onSignOut}>
                <HiLogout aria-hidden='true' />
                <span><strong>Sign out</strong><small>Ends your session on this terminal</small></span>
              </button>
            </>
          )}
        </div>
      </div>
      <p className='term-foot'>{foot || 'This terminal keeps your session until you sign out.'}</p>
    </main>
  )
}

export default TermScreen
