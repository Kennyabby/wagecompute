import { useEffect, useRef, useState } from 'react'
import { loadPendingChanges, PENDING_EVENT } from '../../../Resources/offlineDb'

// A fallback for changes made in another tab, which do not fire this tab's event.
const POLL_MS = 5000

/**
 * Whether this device still holds changes for one table, read from the
 * offline queue each time it changes. match(change) says which queued
 * changes belong to the table. Returns { waiting, refused, online }.
 */
const usePendingSync = (company, userId, match) => {
    const [state, setState] = useState({ waiting: 0, refused: 0, online: typeof navigator === 'undefined' ? true : navigator.onLine !== false })
    const matchRef = useRef(match)
    matchRef.current = match
    useEffect(() => {
        if (!company || !userId) return undefined
        let gone = false
        const read = async () => {
            const list = await loadPendingChanges(company, userId).catch(() => [])
            if (gone) return
            const mine = (list || []).filter((change) => {
                try { return matchRef.current(change) } catch (e) { return false }
            })
            const refused = mine.filter((change) => change.lastStatus === 'rejected').length
            const online = navigator.onLine !== false
            setState((was) => (was.waiting === mine.length && was.refused === refused && was.online === online ? was : { waiting: mine.length, refused, online }))
        }
        read()
        const timer = setInterval(read, POLL_MS)
        window.addEventListener(PENDING_EVENT, read)
        window.addEventListener('online', read)
        window.addEventListener('offline', read)
        return () => {
            gone = true
            clearInterval(timer)
            window.removeEventListener(PENDING_EVENT, read)
            window.removeEventListener('online', read)
            window.removeEventListener('offline', read)
        }
    }, [company, userId])
    return state
}

export default usePendingSync
