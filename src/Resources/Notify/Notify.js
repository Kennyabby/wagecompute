import './Notify.css'
import { useContext, useEffect, useRef } from 'react'
import { createPortal } from 'react-dom'
import { FiAlertCircle, FiAlertTriangle, FiCheckCircle, FiInfo, FiX } from 'react-icons/fi'
import ContextProvider from '../ContextProvider'
import { Button, Dialog } from '../../Components/Shared/ui/kit'

const LOOKS = {
    success: { icon: FiCheckCircle, name: 'Done' },
    error: { icon: FiAlertCircle, name: 'Problem' },
    warning: { icon: FiAlertTriangle, name: 'Warning' },
    info: { icon: FiInfo, name: 'Note' },
}
// Pages pass 100000 for "until something replaces it", such as "Saving...".
const STAYS = 100000
// 84 places ask for one second, too short to read a sentence in.
const LEAST = 3000
const textOf = (value) => (typeof value === 'string' ? value : value?.message || value?.mess || (value === undefined || value === null ? '' : String(value)))

/**
 * The app's messages. A plain message is a toast that goes after `timeout`.
 * With an actionMessage it is a question instead: a dialog with that button
 * and Cancel, which waits for an answer however long it takes, because a
 * question that disappears on a timer gets answered by nobody.
 */
const Notify = ({ notifyMessage, notifyState, timeout = 5000, action, actionMessage, cancel }) => {
    const timer = useRef(null)
    const { setAlert, setAlertState, setActionMessage } = useContext(ContextProvider)

    const close = () => {
        setAlert('')
        setAlertState(null)
        if (actionMessage) setActionMessage('')
    }

    useEffect(() => {
        if (timer.current) clearTimeout(timer.current)
        if (notifyMessage && !actionMessage && timeout !== STAYS) timer.current = setTimeout(close, Math.max(LEAST, timeout || 5000))
        return () => { if (timer.current) clearTimeout(timer.current) }
        // close is remade on every render; the message and its time are the real triggers.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [notifyMessage, timeout, actionMessage])

    const message = textOf(notifyMessage)
    if (!message && !actionMessage) return null
    const tone = LOOKS[notifyState] ? notifyState : 'info'
    const { icon: Icon, name } = LOOKS[tone]

    if (actionMessage) {
        return (
            <Dialog
                title={tone === 'error' || tone === 'warning' ? 'Check before going on' : 'Please confirm'}
                onClose={() => { if (typeof cancel === 'function') cancel(); close() }}
                onSubmit={() => { if (typeof action === 'function') action(); close() }}
                footer={(
                    <div className='ntf-foot'>
                        <Button onClick={() => { if (typeof cancel === 'function') cancel(); close() }}>Cancel</Button>
                        <Button variant={tone === 'error' ? 'danger' : 'primary'} type='submit'>{actionMessage}</Button>
                    </div>
                )}
            >
                <p className='ntf-question'>{message}</p>
            </Dialog>
        )
    }

    return createPortal(
        <div className='ux ntf-stack' role={tone === 'error' ? 'alert' : 'status'} aria-live={tone === 'error' ? 'assertive' : 'polite'}>
            <div className={`ntf-toast is-${tone}`} key={message}>
                <Icon className='ntf-icon' aria-hidden='true' />
                <p className='ntf-text'><span className='ntf-name'>{name}. </span>{message}</p>
                <button type='button' className='ntf-close' aria-label='Close this message' onClick={close}><FiX aria-hidden='true' /></button>
                {timeout !== STAYS ? <span className='ntf-time' style={{ animationDuration: `${Math.max(LEAST, timeout || 5000) / 1000}s` }} aria-hidden='true' /> : <span className='ntf-busy' aria-hidden='true' />}
            </div>
        </div>,
        document.body,
    )
}

export default Notify
