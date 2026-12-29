import './Notify.css'
import '../../Components/Shared/ui/kit.css'
import { useEffect, useRef } from 'react'
import { createPortal } from 'react-dom'
import { FiAlertCircle, FiAlertTriangle, FiCheckCircle, FiInfo, FiX } from 'react-icons/fi'

const LOOKS = {
    success: { icon: FiCheckCircle, name: 'Done' },
    error: { icon: FiAlertCircle, name: 'Problem' },
    warning: { icon: FiAlertTriangle, name: 'Warning' },
    info: { icon: FiInfo, name: 'Note' },
}
// The same rules as Notify.js: 100000 means "until something replaces it",
// and a sentence needs at least three seconds to be read.
const STAYS = 100000
const LEAST = 3000

/**
 * Messages on the sign-in, sign-up and reset pages. These pages sit outside
 * the signed-in app and close their messages through their own state, so this
 * takes onClose instead of using the app context. It draws the same toast as
 * Notify.js, so a message looks the same before and after sign-in.
 */
const AuthNotify = ({ message, type, onClose, notifyMessage, notifyState, timeout = 5000 }) => {
    const text = String(message || notifyMessage || '')
    const given = type || notifyState
    const tone = LOOKS[given] ? given : given === 'warn' ? 'warning' : 'info'
    const stays = Number(timeout) === STAYS
    const duration = !stays && Number(timeout) > 0 ? Math.max(LEAST, Number(timeout)) : 0
    // The pages pass a new arrow function on every render. Keeping it in a ref
    // stops each keystroke on the form from restarting the timer.
    const closeRef = useRef(onClose)
    closeRef.current = onClose

    useEffect(() => {
        if (!text || !duration) return undefined
        const timer = setTimeout(() => { if (closeRef.current) closeRef.current() }, duration)
        return () => clearTimeout(timer)
    }, [text, duration])

    if (!text) return null
    const { icon: Icon, name } = LOOKS[tone]

    return createPortal(
        <div className='ux ntf-stack' role={tone === 'error' ? 'alert' : 'status'} aria-live={tone === 'error' ? 'assertive' : 'polite'}>
            <div className={`ntf-toast is-${tone}`} key={text}>
                <Icon className='ntf-icon' aria-hidden='true' />
                <p className='ntf-text'><span className='ntf-name'>{name}. </span>{text}</p>
                {onClose ? <button type='button' className='ntf-close' aria-label='Close this message' onClick={onClose}><FiX aria-hidden='true' /></button> : null}
                {duration ? <span className='ntf-time' style={{ animationDuration: `${duration / 1000}s` }} aria-hidden='true' /> : null}
                {stays ? <span className='ntf-busy' aria-hidden='true' /> : null}
            </div>
        </div>,
        document.body,
    )
}

export default AuthNotify
