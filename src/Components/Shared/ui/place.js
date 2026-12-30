import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import ContextProvider from '../../../Resources/ContextProvider'

// Coming Back to a page as it was left: the same tab, search, filters, order,
// page of rows, open record and scroll.
//
// It is kept on the page's own entry in the browser history, beside what the
// router keeps there. So Back finds the place as it was at that moment, a
// refresh keeps it too, and opening the page afresh from the menu starts
// clean. Records are never kept, only which one was open.
//
// To use it: wrap the page in withPlace, and swap useState for useKept for
// anything the reader would expect to find again. Paged takes keepAs.
const PlaceContext = createContext(null)

const SCROLLERS = { page: '.mainview', panel: '.ux-panel-body' }
const held = () => window.history.state?.place || {}

export const PlaceProvider = ({ children }) => {
    const place = useRef(null)
    if (!place.current) {
        const path = window.location.pathname
        const values = { ...held().values }
        let timer
        const write = () => {
            clearTimeout(timer)
            // Once the address has moved on, the entry belongs to another page.
            if (window.location.pathname !== path) return
            const scroll = Object.fromEntries(Object.entries(SCROLLERS).map(([name, selector]) => [name, Math.round(document.querySelector(selector)?.scrollTop || 0)]))
            window.history.replaceState({ ...window.history.state, place: { values, scroll } }, '')
        }
        // A short wait, because browsers limit how often the entry may change.
        const soon = () => { clearTimeout(timer); timer = setTimeout(write, 250) }
        place.current = { values, write, soon, stop: () => clearTimeout(timer), scroll: held().scroll || {}, set: (key, value) => { values[key] = value; soon() } }
    }

    useEffect(() => {
        const { soon, stop, scroll } = place.current
        const wanted = Object.entries(SCROLLERS).filter(([name]) => scroll[name] > 0)
        const until = Date.now() + 5000
        let frame
        // The rows may still be on their way, so this waits until the page is
        // long enough. The reader scrolling first ends it.
        const settle = () => {
            for (let i = wanted.length - 1; i >= 0; i -= 1) {
                const [name, selector] = wanted[i]
                const box = document.querySelector(selector)
                if (box && box.scrollHeight - box.clientHeight >= scroll[name] - 1) { box.scrollTop = scroll[name]; wanted.splice(i, 1) }
            }
            if (wanted.length && Date.now() < until) frame = requestAnimationFrame(settle)
        }
        const giveUp = () => { wanted.length = 0 }
        const onScroll = () => { if (!wanted.length) soon() }
        settle()
        document.addEventListener('scroll', onScroll, true)
        document.addEventListener('wheel', giveUp, { passive: true })
        document.addEventListener('touchmove', giveUp, { passive: true })
        return () => {
            cancelAnimationFrame(frame)
            stop()
            document.removeEventListener('scroll', onScroll, true)
            document.removeEventListener('wheel', giveUp)
            document.removeEventListener('touchmove', giveUp)
        }
    }, [])

    return <PlaceContext.Provider value={place.current}>{children}</PlaceContext.Provider>
}

export const withPlace = (Page) => function PageWithPlace(props) {
    return <PlaceProvider><Page {...props} /></PlaceProvider>
}

/** useState that is found again on Back. Without a key, or outside a page that
 *  keeps its place, it is plain useState. `lasts` says whether a value is
 *  worth finding again; a half-filled new record is not. */
export const useKept = (key, initial, lasts = () => true) => {
    const place = useContext(PlaceContext)
    const pair = useState(() => (place && key && key in place.values ? place.values[key] : initial))
    const [value] = pair
    const before = useRef(value)
    useEffect(() => {
        if (!place || !key || before.current === value) return
        before.current = value
        place.set(key, lasts(value) ? value : initial)
        // Only a new value has to be written down.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [place, key, value])
    return pair
}

/**
 * Links from one module to a record in another. linkTo('employees', { person:
 * '102' }, 'Departments') gives what to run on a press, or undefined where
 * that module does not open for this person. `from` names the page for its
 * way back. `keep` is put with the page's place first, for what useKept
 * does not hold, such as a half-filled form waiting for a new vendor.
 */
export const useModuleLink = () => {
    const place = useContext(PlaceContext)
    const navigate = useNavigate()
    const { companyRecord, enabledModules } = useContext(ContextProvider)
    // `alsoBy` names narrower permissions that open the page asked for, such
    // as reconcile_inventory for the stock count in Inventory.
    return (page, params = {}, from = '', keep = null, alsoBy = []) => {
        const may = companyRecord?.permissions || []
        const allowed = (companyRecord?.status === 'admin' || may.includes('all') || may.includes(page) || alsoBy.some((p) => may.includes(p))) && (enabledModules || []).includes(page)
        if (!allowed) return undefined
        return () => {
            if (place && keep) Object.assign(place.values, keep)
            place?.write()
            navigate(`/${page}?${new URLSearchParams(params)}`, { state: { from } })
        }
    }
}

/**
 * A link inside a page whose permissions are its own (HRM keeps its own on
 * the server), so useModuleLink's page check does not apply. The caller
 * decides who may follow it; the place is kept for Back the same way.
 */
export const usePlaceLink = () => {
    const place = useContext(PlaceContext)
    const navigate = useNavigate()
    return (path, from = '') => {
        place?.write()
        navigate(path, { state: { from } })
    }
}

/**
 * The record a link asked for: { asked, from, back, done }. `back` returns to
 * the page that was left, as it was. `done` takes the request out of the
 * address once the record is closed, so a refresh does not open it again.
 */
export const useAskedFor = (key) => {
    const location = useLocation()
    const navigate = useNavigate()
    // Only the address of this page counts. A page still on screen for one
    // render after the side menu moved on would otherwise take the next
    // page's request as its own: Inventory read /hrm?tab=me as its own tab
    // and cleared it, so My HR opened on the HR dashboard instead.
    const own = useRef(location.pathname).current
    const asked = location.pathname === own ? new URLSearchParams(location.search).get(key) || '' : ''
    // Where the link came from, whichever key it asked by: a page opened from
    // the General Ledger by ?openGlSource also reads its `from` through
    // useAskedFor('expense'), and used to lose the way back.
    const from = location.pathname === own ? location.state?.from || '' : ''
    const back = useCallback(() => navigate(-1), [navigate])
    const done = () => { if (asked && window.location.pathname === own) navigate(own, { replace: true, state: null }) }
    return { asked, from, back, done }
}

// A record made in one module for the page that asked for it, such as a new
// vendor for the purchase being written. It waits in this tab until that page
// is back, is taken once, and is dropped if nobody comes back for it soon.
const MADE = 'ux-made'
const MADE_FOR_MS = 30 * 60 * 1000
export const handBack = (kind, record) => {
    try { window.sessionStorage.setItem(MADE, JSON.stringify({ kind, record, at: Date.now() })) } catch { /* the page asks again on its own */ }
}
export const takeMade = (kind) => {
    try {
        const held = JSON.parse(window.sessionStorage.getItem(MADE) || 'null')
        if (!held || held.kind !== kind) return null
        window.sessionStorage.removeItem(MADE)
        return Date.now() - held.at < MADE_FOR_MS ? held.record : null
    } catch { return null }
}
