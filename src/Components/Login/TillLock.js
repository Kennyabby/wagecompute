import { useCallback, useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import applogo from '../../Resources/assets/images/enterprisecompute.png'
import { fetchPublicCompanyLogo } from '../../Resources/ClientServerAPIConn/fetchServer'
import TermScreen from './TermScreen'

// Minutes without a touch, click or key before a till locks itself.
export const TILL_IDLE_MINUTES = 5
const IDLE_MS = TILL_IDLE_MINUTES * 60 * 1000
const LOCKED_KEY = 'till-locked'
const ACTIVE_KEY = 'till-active-at'
const ACTIVITY_EVENTS = ['pointerdown', 'pointermove', 'keydown', 'wheel', 'touchstart']

// The lock is stored against the session it locked, so a refresh stays
// locked while a fresh sign-in (a new session) starts unlocked.
// Resume work on the terminal sign-in page (where a refresh lands a till)
// is the same as Resume work on the lock, so it clears the lock too.
export const clearTillLock = () => window.localStorage.removeItem(LOCKED_KEY)
const sessionId = () => window.localStorage.getItem('sessn-id') || ''
const storedLock = () => !!sessionId() && window.localStorage.getItem(LOCKED_KEY) === sessionId()

/**
 * Locks a till that has been left alone. The lock is laid over the page in
 * use, never a move to another page, so the open order, the cart, anything
 * typed and any open dialog are all still there when Resume work lifts it.
 *
 * The locked state is kept in localStorage: refreshing the page, or opening
 * the workspace in another tab, does not get around it, and every tab locks
 * and unlocks together. Activity is shared the same way, so a cashier busy
 * in one tab does not see another tab lock.
 *
 * While locked, the page underneath is made inert and key presses are
 * stopped before they reach it, so a barcode scanner (which types like a
 * keyboard) cannot add items to an order behind the lock screen.
 *
 * active: this session is a till session (App.js decides). onSignOut ends it.
 */
const TillLock = ({ active, server, onSignOut }) => {
  const [locked, setLocked] = useState(() => active && storedLock())
  const [logo, setLogo] = useState(null)
  const lastActive = useRef(Date.now())
  const lastShared = useRef(0)
  const resumeRef = useRef(null)
  const overlayRef = useRef(null)

  const lock = useCallback(() => {
    window.localStorage.setItem(LOCKED_KEY, sessionId())
    setLocked(true)
  }, [])

  const unlock = useCallback(() => {
    window.localStorage.removeItem(LOCKED_KEY)
    lastActive.current = Date.now()
    window.localStorage.setItem(ACTIVE_KEY, String(lastActive.current))
    setLocked(false)
  }, [])

  // Not a till session (an admin, signed out, or the profile still loading
  // after a refresh): nothing shows. The stored lock is left alone, so it
  // applies again the moment the same session is back.
  useEffect(() => {
    setLocked(active && storedLock())
  }, [active])

  useEffect(() => {
    if (!active || logo) return
    fetchPublicCompanyLogo(server).then((url) => { if (url) setLogo(url) }).catch(() => {})
  }, [active, server, logo])

  // Counts activity and checks the clock every few seconds.
  useEffect(() => {
    if (!active) return undefined
    const seen = () => {
      if (storedLock()) return
      const now = Date.now()
      lastActive.current = now
      // Written at most every 5 seconds; pointermove fires constantly.
      if (now - lastShared.current > 5000) {
        lastShared.current = now
        window.localStorage.setItem(ACTIVE_KEY, String(now))
      }
    }
    const check = () => {
      if (storedLock()) return
      const shared = Number(window.localStorage.getItem(ACTIVE_KEY) || 0)
      const last = Math.max(lastActive.current, shared)
      if (Date.now() - last >= IDLE_MS) lock()
    }
    // Another tab locked, unlocked or saw activity.
    const onStorage = (e) => {
      if (e.key === LOCKED_KEY) setLocked(!!e.newValue && e.newValue === sessionId())
    }
    ACTIVITY_EVENTS.forEach((name) => window.addEventListener(name, seen, { passive: true, capture: true }))
    window.addEventListener('storage', onStorage)
    const timer = setInterval(check, 5000)
    return () => {
      ACTIVITY_EVENTS.forEach((name) => window.removeEventListener(name, seen, { capture: true }))
      window.removeEventListener('storage', onStorage)
      clearInterval(timer)
    }
  }, [active, lock])

  // While locked: the app underneath takes no focus or clicks, and no key
  // press reaches it.
  useEffect(() => {
    if (!locked) return undefined
    const root = document.getElementById('root')
    root?.setAttribute('inert', '')
    root?.setAttribute('aria-hidden', 'true')
    // Stopped at the window, before any listener in the app sees it, even
    // when focus is on the lock's own buttons: a scanner types into
    // whatever has focus, and POS listens for it on the window. Inside the
    // lock the default still happens, so Tab moves and Enter presses a button.
    const stopKeys = (e) => {
      e.stopPropagation()
      if (!overlayRef.current?.contains(e.target)) e.preventDefault()
    }
    window.addEventListener('keydown', stopKeys, true)
    window.addEventListener('keypress', stopKeys, true)
    setTimeout(() => resumeRef.current?.focus(), 0)
    return () => {
      root?.removeAttribute('inert')
      root?.removeAttribute('aria-hidden')
      window.removeEventListener('keydown', stopKeys, true)
      window.removeEventListener('keypress', stopKeys, true)
    }
  }, [locked])

  if (!active || !locked) return null

  return createPortal(
    <div ref={overlayRef} className='till-lock' role='dialog' aria-modal='true' aria-label='This terminal is locked'>
      <TermScreen
        logo={logo || applogo}
        isLoggedIn
        resumeRef={resumeRef}
        status={`Locked after ${TILL_IDLE_MINUTES} minutes without use. Your work is just as you left it.`}
        foot='Resume work opens the same page, with the same order still open.'
        onResume={unlock}
        onSignOut={() => { window.localStorage.removeItem(LOCKED_KEY); onSignOut() }}
      />
    </div>,
    document.body
  )
}

export default TillLock
