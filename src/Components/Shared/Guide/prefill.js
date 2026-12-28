// Hands a setup helper draft to the screen whose form saves it. The helper
// never saves anything: it opens the normal form filled in, and the person
// checks it and presses that form's own Save, which goes through the same
// permission checks as typing it in by hand.
//
// The draft rides in sessionStorage as well as an event, because the form's
// screen may not be open yet: the helper navigates there, and the screen
// picks the draft up once it has loaded its own lists.
import { useEffect, useRef } from 'react'

const KEY = 'ec.guidePrefill'
const EVENT = 'ec:guide-prefill'
const FRESH_MS = 2 * 60 * 1000

export const sendPrefill = (kind, item) => {
    const detail = { kind, item, at: Date.now() }
    try { sessionStorage.setItem(KEY, JSON.stringify(detail)) } catch (e) { /* private mode: the event alone still works */ }
    window.dispatchEvent(new CustomEvent(EVENT, { detail }))
}

const take = (kinds) => {
    try {
        const detail = JSON.parse(sessionStorage.getItem(KEY) || 'null')
        if (!detail || !kinds.includes(detail.kind) || Date.now() - detail.at > FRESH_MS) return null
        sessionStorage.removeItem(KEY)
        return detail
    } catch (e) {
        return null
    }
}

/** Calls handler({kind, item}) for drafts of these kinds, once `ready`. */
export const usePrefill = (kinds, handler, ready) => {
    const latest = useRef(handler)
    latest.current = handler
    const list = kinds.join(',')
    useEffect(() => {
        if (!ready) return undefined
        const wanted = list.split(',')
        const waiting = take(wanted)
        if (waiting) latest.current(waiting)
        const onEvent = () => {
            const detail = take(wanted)
            if (detail) latest.current(detail)
        }
        window.addEventListener(EVENT, onEvent)
        return () => window.removeEventListener(EVENT, onEvent)
    }, [ready, list])
}
