import { useContext, useEffect, useRef } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import ContextProvider from './ContextProvider'

/**
 * Opens the approval a notification was pressed for. Navigation carries
 * { openApproval: { module, section, createdAt } }; each module that deals
 * with approvals calls this once, saying how it opens one.
 *
 * open(approval) returns false while it is not ready, such as when a tab has
 * to change or a list is still loading, and is asked again after the next
 * draw. It gives up after a while: a record outside the dates on screen
 * never loads, and the page is still the right one to be on.
 */
const GIVE_UP_MS = 15000
const useOpenApproval = (module, open) => {
    const { approvals } = useContext(ContextProvider)
    const { state, pathname, search } = useLocation()
    const navigate = useNavigate()
    const done = useRef('')
    const started = useRef({ key: '', at: 0 })
    const wanted = state?.openApproval?.module === module ? state.openApproval : null
    // No dependency list on purpose: it is asked again after each draw until
    // the page is ready, then the request is cleared, which stops it.
    useEffect(() => {
        if (!wanted) return
        const key = `${wanted.createdAt}|${state.asked}`
        if (done.current === key) return
        if (started.current.key !== key) started.current = { key, at: Date.now() }
        const approval = (approvals || []).find((item) => item.module === module && item.section === wanted.section && item.createdAt === wanted.createdAt)
        const opened = approval && open(approval) !== false
        if (!opened && Date.now() - started.current.at < GIVE_UP_MS) return
        done.current = key
        // Off the address, so a refresh does not open it again.
        navigate(`${pathname}${search}`, { replace: true, state: null })
    })
}

export default useOpenApproval
