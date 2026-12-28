import { useEffect, useState } from 'react'

// Epsilon is mounted only for people with an AI seat (App.js), so a page
// shows its "Ask Epsilon" buttons only while Epsilon is there to answer.
// Epsilon.js sets the flag and sends the event when it mounts and unmounts.
export const EPSILON_MOUNTED = 'wc:epsilon-mounted'

export const useEpsilonAvailable = () => {
    const [available, setAvailable] = useState(() => typeof window !== 'undefined' && !!window.__wcEpsilonMounted)
    useEffect(() => {
        const handler = (event) => setAvailable(!!event.detail?.mounted)
        window.addEventListener(EPSILON_MOUNTED, handler)
        setAvailable(!!window.__wcEpsilonMounted)
        return () => window.removeEventListener(EPSILON_MOUNTED, handler)
    }, [])
    return available
}

// Opens Epsilon with the question typed in. The person sends it, so they see
// exactly what is asked before anything is read.
export const askEpsilon = (question) => {
    window.dispatchEvent(new CustomEvent('wc:epsilon-ask', { detail: { question } }))
}

export const AskEpsilonButton = ({ question, children, className = 'ux-btn', title }) => {
    const available = useEpsilonAvailable()
    if (!available || !question) return null
    return (
        <button type='button' className={className} title={title || 'Opens Epsilon AI with this question typed in, for you to send'} onClick={() => askEpsilon(typeof question === 'function' ? question() : question)}>
            {children || 'Ask Epsilon about this'}
        </button>
    )
}
