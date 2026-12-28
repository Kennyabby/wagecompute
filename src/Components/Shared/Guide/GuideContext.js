// The guide: step-by-step tours of each module, the free setup helper and
// the getting-set-up checklist. Mounted once around the module pages in
// Dashboard.js, so it stays open while the person moves between modules.
//
// A tour starts by itself the first time someone opens a module that has
// one. Finishing or skipping it is remembered on the server per person and
// per module (/tours/mark), so it is not offered again on another device.
// A tour whose content changes enough to be worth seeing again gets a higher
// version in tours.js, and is then offered once more.
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react'
import { useLocation } from 'react-router-dom'
import ContextProvider from '../../../Resources/ContextProvider'
import { TOURS, AREA_NAMES, findTarget, stepKey } from './tours'
import TourOverlay from './TourOverlay'
import GuidePanel from './GuidePanel'
import './Guide.css'

const GuideContext = createContext(null)

/** The guide's controls, or null outside the module pages. */
export const useGuide = () => useContext(GuideContext)

// Each HRM page (?tab=) is a screen of its own with its own tour. The HR
// dashboard keeps the plain 'hrm' key, so progress saved before the pages
// had tours still counts for it.
const areaOf = (path, search) => {
    if (path === 'reports') return 'journals'
    if (path === 'hrm') {
        const tab = new URLSearchParams(search || '').get('tab') || ''
        return tab && tab !== 'dashboard' && TOURS[`hrm-${tab}`] ? `hrm-${tab}` : 'hrm'
    }
    // Business Central works the same way: each page is its own screen.
    if (path === 'business-central') {
        const tab = new URLSearchParams(search || '').get('tab') || ''
        return tab && tab !== 'dashboard' && TOURS[`bc-${tab}`] ? `bc-${tab}` : 'business-central'
    }
    return path
}

const pause = (ms) => new Promise((resolve) => { setTimeout(resolve, ms) })

/** The part a target names, once it is on screen, or null after `ms`. */
const waitFor = async (target, ms) => {
    const until = Date.now() + ms
    for (;;) {
        const el = findTarget(target)
        if (el || Date.now() >= until) return el
        // eslint-disable-next-line no-await-in-loop
        await pause(120)
    }
}

// Whether a step's part is on screen right now, without opening anything:
// every tab it lives under must be the open one, so a button that also
// appears elsewhere on the page is not mistaken for the one inside the tab.
const presentNow = (step) => {
    if (!step.target || step.data) return false
    const opens = step.open ? [].concat(step.open) : []
    const self = JSON.stringify(step.target)
    for (const [at, target] of opens.entries()) {
        const el = findTarget(target)
        if (!el) return false
        // A step that points at its own tab is about the tab being there,
        // such as one a new permission just added, open or not.
        const isOwnTab = at === opens.length - 1 && JSON.stringify(target) === self
        if (!isOwnTab && el.getAttribute('role') === 'tab' && el.getAttribute('aria-selected') !== 'true') return false
        if (!isOwnTab && el.getAttribute('aria-expanded') === 'false') return false
    }
    if (step.onlyIf && !findTarget(step.onlyIf)) return false
    return !!findTarget(step.target)
}

// Whether a tour has something of its own to show on this screen: its page
// (def.page, such as an HRM page's heading) is there, and at least one part
// it points at, or the tab that part sits in, is on screen. The Guide button
// every tour ends on does not count. Someone sent elsewhere because their
// access does not cover the page gets no tour of it.
const hasSomething = (def) => {
    if (def.page && !findTarget(def.page)) return false
    const own = def.steps.filter((step) => step.target && !step.common)
    if (!own.length) return true
    return own.some((step) => (step.open ? !!findTarget([].concat(step.open)[0]) : !!findTarget(step.target)))
}

// Whether `step` sits inside the tab `found` lives in, sub-tabs included.
const insideOf = (found, step) => {
    const outer = [].concat(found.open || [])
    const inner = [].concat(step.open || [])
    return outer.length > 0 && inner.length >= outer.length && outer.every((t, i) => JSON.stringify(t) === JSON.stringify(inner[i]))
}

export const GuideProvider = ({ path, children }) => {
    const { server, fetchServer } = useContext(ContextProvider)
    const location = useLocation()
    const pageArea = areaOf(path, location.search)
    // True while a module shows its "needs setting up first" screen. Its
    // tour waits, and is offered once the module itself appears.
    const [held, setHeld] = useState(false)
    // null while loading; false when it could not be read, in which case
    // nothing starts by itself, rather than repeating a tour already taken.
    const [progress, setProgress] = useState(null)
    const [tour, setTour] = useState(null) // { area, steps, index }
    // The Epsilon chat opens over any screen and has a tour of its own
    // (Epsilon.js says when it opens and closes). It takes over as the screen
    // only while no page tour is running, so opening the chat never cuts a
    // page tour short; its tour is offered once that one ends.
    const [epsilonOpen, setEpsilonOpen] = useState(false)
    useEffect(() => {
        const note = (event) => setEpsilonOpen(!!event.detail?.open)
        window.addEventListener('wc:epsilon-panel', note)
        return () => window.removeEventListener('wc:epsilon-panel', note)
    }, [])
    const area = epsilonOpen && TOURS.epsilon && (!tour || tour.area === 'epsilon') ? 'epsilon' : pageArea
    const [paused, setPaused] = useState(null) // { area, index } after "Ask about this"
    const [panel, setPanel] = useState(null) // null | 'hub' | 'chat'
    const [seed, setSeed] = useState(null) // { text, step } to send when the chat opens
    const offered = useRef(new Set())
    const [busy, setBusy] = useState(false) // looking for the next step's part
    const tourRef = useRef(null) // the tour as moveTo last left it
    const moves = useRef(0) // bumped per move, so an older look-up gives way
    const missing = useRef(new Set()) // tabs not on screen in this run
    const shown = useRef(new Set()) // keys of the steps shown in this run
    // Steps this person can now use on this screen but has never been shown,
    // usually because they were given a permission since their tour.
    const [fresh, setFresh] = useState(null) // { area, keys, titles }

    useEffect(() => {
        let gone = false
        fetchServer('POST', {}, 'tours/progress', server)
            .then((resp) => { if (!gone) setProgress(resp?.ok ? (resp.tours || {}) : false) })
            .catch(() => { if (!gone) setProgress(false) })
        return () => { gone = true }
    }, [fetchServer, server])

    // status 'known' only adds to the steps this person has been shown,
    // leaving the main tour's done or skipped as it was. The list is only
    // ever added to (here and on the server), so a permission taken away and
    // given back later does not bring its steps round again.
    const record = useCallback((forArea, status, index, known = []) => {
        const def = TOURS[forArea]
        if (!def) return
        const keys = [...new Set(known)].slice(0, 200)
        setProgress((now) => {
            const before = (now || {})[forArea] || {}
            const merged = [...new Set([...(before.known || []), ...keys])]
            const next = status === 'known'
                ? { ...before, known: merged }
                : { ...before, status, version: def.version, at: Date.now(), known: merged }
            return { ...(now || {}), [forArea]: next }
        })
        fetchServer('POST', { area: forArea, status, version: def.version, step: index, known: keys }, 'tours/mark', server).catch(() => {})
    }, [fetchServer, server])

    // Whether a step can be shown, worked out when the tour reaches it: first
    // its tabs are opened (open), then the part it points at must appear.
    // Steps whose part is not there (a tab or button this person's
    // permissions hide, a list still empty) are passed over rather than
    // pointing at nothing, and a tab found missing once is not waited for
    // again, so a whole section someone cannot see goes by at once. A
    // text-only step names the part it talks about in onlyIf.
    const ready = useCallback(async (step, token) => {
        const opens = step.open ? [].concat(step.open) : []
        for (const target of opens) {
            const key = JSON.stringify(target)
            if (missing.current.has(key)) return false
            const el = await waitFor(target, 2000)
            if (moves.current !== token) return false
            if (!el) { missing.current.add(key); return false }
            // A tab already open, or a Show/Hide button already showing, is left
            // alone: pressing it again would close what the step is inside.
            if (el.getAttribute('aria-selected') !== 'true' && el.getAttribute('aria-expanded') !== 'true') el.click()
        }
        // Inside a tab just opened, the part may still be loading.
        const patience = opens.length ? 2500 : 0
        if (step.onlyIf && !(await waitFor(step.onlyIf, patience))) return false
        if (step.target && !(await waitFor(step.target, patience))) return false
        return true
    }, [])

    // Moves to the first step from `from` on, in the direction of travel,
    // that can be shown. Past the last one the tour is finished; before the
    // first one it stays where it is.
    const moveTo = useCallback(async (from, dir) => {
        moves.current += 1
        const token = moves.current
        const now = tourRef.current
        if (!now) return
        setBusy(true)
        for (let i = from; i >= 0 && i < now.steps.length; i += dir) {
            // Each look-up waits, so a newer move or a closed tour wins.
            // eslint-disable-next-line no-await-in-loop
            const ok = await ready(now.steps[i], token)
            if (moves.current !== token || tourRef.current !== now) return
            if (ok) {
                shown.current.add(stepKey(now.steps[i]))
                setBusy(false)
                const moved = { ...now, index: i }
                tourRef.current = moved
                setTour(moved)
                return
            }
        }
        setBusy(false)
        if (dir < 0) return
        // Nothing left to show. A tour that never showed a step is dropped
        // without being recorded, so it is offered again once there is
        // something on screen for it.
        if (now.index >= 0) record(now.area, now.mini ? 'known' : 'done', now.index, [...shown.current, ...(now.newKeys || [])])
        tourRef.current = null
        setTour(null)
    }, [ready, record])

    // custom: { steps, mini, newKeys } for a short "new for you" tour, which
    // records what it showed without changing the main tour's status.
    const startTour = useCallback((forArea = area, from = 0, custom = null) => {
        const def = TOURS[forArea]
        if (!def || (!custom && !hasSomething(def))) return false
        const steps = custom?.steps || def.steps
        setPanel(null)
        setPaused(null)
        setFresh(null)
        missing.current = new Set()
        if (from === 0) shown.current = new Set()
        const start = { area: forArea, steps, index: -1, mini: !!custom?.mini, newKeys: custom?.newKeys || [] }
        tourRef.current = start
        setTour(start)
        moveTo(Math.max(0, Math.min(from, steps.length - 1)), 1)
        return true
    }, [area, moveTo])

    // The short tour for what is new: the steps found, and the rest of the
    // tab each one sits in, since a new tab usually brings its contents too.
    const startFresh = () => {
        if (!fresh || fresh.area !== area) return
        const all = TOURS[area].steps
        const known = new Set(progress?.[area]?.known || [])
        const found = all.filter((step) => fresh.keys.includes(stepKey(step)))
        const steps = all.filter((step) => step.target && !step.data && !known.has(stepKey(step))
            && (fresh.keys.includes(stepKey(step)) || found.some((f) => insideOf(f, step))))
        const intro = {
            title: 'New for you',
            body: 'You can now use some things on this screen that you have not been shown yet. This short tour covers only those.',
        }
        startTour(area, 0, { steps: [intro, ...steps], mini: true, newKeys: fresh.keys })
    }

    const dismissFresh = () => {
        if (!fresh) return
        record(fresh.area, 'known', null, fresh.keys)
        setFresh(null)
    }

    // Once this person has taken the tour for this screen, keep an eye out
    // for steps they have not been shown that are now on screen. Only reads
    // the page, never opens a tab, so it shows up as they move around.
    useEffect(() => {
        setFresh((now) => (now && now.area !== area ? null : now))
        if (held || !progress || tour || panel || !TOURS[area]) return undefined
        const seen = progress[area]
        if (!seen?.status || Number(seen.version) < TOURS[area].version) return undefined
        const known = new Set(seen.known || [])
        const look = () => {
            if (document.querySelector('.shell-block')) return
            const found = TOURS[area].steps.filter((step) => !known.has(stepKey(step)) && presentNow(step))
            const keys = found.map(stepKey)
            setFresh((now) => {
                if (!keys.length) return now && now.area === area ? null : now
                if (now && now.area === area && now.keys.join('\n') === keys.join('\n')) return now
                return { area, keys, titles: found.map((step) => step.title) }
            })
        }
        const timer = setInterval(look, 2500)
        return () => clearInterval(timer)
    }, [area, progress, tour, panel, held])

    // First visit to a module with a tour: offer it once the page has drawn.
    // Not while the module is held back for setup, where the page under the
    // tour is the setup notice instead; `held` changing back runs this again.
    // A page that loads its data first (HRM asks the server what the person
    // holds) may not have drawn by the first look, so it looks again for a
    // few seconds before starting with what it finds.
    useEffect(() => {
        if (held || !progress || tour || !TOURS[area] || offered.current.has(area)) return undefined
        const seen = progress[area]
        if (seen && Number(seen.version) >= TOURS[area].version) return undefined
        let tries = 0
        let timer
        const attempt = () => {
            if (document.querySelector('.shell-block')) return
            if (!hasSomething(TOURS[area])) {
                // The page may still be loading; after a few looks, leave it
                // unrecorded so a later visit with access can still offer it.
                if (tries < 6) { tries += 1; timer = setTimeout(attempt, 1000) }
                return
            }
            offered.current.add(area)
            startTour(area)
        }
        timer = setTimeout(attempt, 1200)
        return () => clearTimeout(timer)
    }, [area, progress, tour, startTour, held])

    // A tour belongs to the screen it started on. If the screen changes under
    // it (a page someone cannot open sends them elsewhere, or they press a
    // link), it stops without being recorded. A paused tour stays paused.
    useEffect(() => {
        if (tourRef.current && tourRef.current.area !== area) {
            moves.current += 1
            tourRef.current = null
            setTour(null)
        }
    }, [area])

    const finish = (status) => {
        if (!tour) return
        moves.current += 1
        // Skipping counts what is on screen now as known too, so someone who
        // skipped is not offered those parts again as new.
        const onScreen = status === 'skipped' ? TOURS[tour.area].steps.filter(presentNow).map(stepKey) : []
        const known = [...shown.current, ...tour.newKeys, ...onScreen]
        record(tour.area, tour.mini ? 'known' : status, tour.index, known)
        tourRef.current = null
        setTour(null)
    }

    const askAbout = (step) => {
        if (tour) setPaused({ area: tour.area, index: tour.index, custom: tour.mini ? { steps: tour.steps, mini: true, newKeys: tour.newKeys } : null })
        moves.current += 1
        tourRef.current = null
        setTour(null)
        setSeed({ text: `Tell me more about "${step.title}" on the ${AREA_NAMES[tour?.area || area] || 'current'} screen.`, step: step.title })
        setPanel('chat')
    }

    const openHelper = useCallback((text) => {
        setSeed(text ? { text } : null)
        setPanel('chat')
    }, [])

    // A tour paused by "Ask about this" picks up at the same step when the
    // chat closes, so asking a question never costs the person their place.
    // If they moved to another screen meanwhile, it stays paused and the hub
    // offers "Continue from step N" when they come back.
    const closePanel = () => {
        setPanel(null)
        setSeed(null)
        // Only from the chat: the hub's Open links close it while moving to
        // another page, where this tour does not belong.
        if (panel === 'chat' && paused && paused.area === area && !startTour(paused.area, paused.index, paused.custom)) setPaused(null)
    }

    const holdTours = useCallback((on) => setHeld(!!on), [])

    const value = useMemo(() => ({
        area,
        holdTours,
        hasTour: !!TOURS[area],
        progress,
        paused,
        openHub: () => setPanel('hub'),
        openHelper,
        startTour,
        resumeTour: () => paused && startTour(paused.area, paused.index, paused.custom),
    }), [area, holdTours, progress, paused, openHelper, startTour])

    return (
        <GuideContext.Provider value={value}>
            {children}
            {fresh && fresh.area === area && !tour && !panel && (
                <div className='ux guide-new' role='status'>
                    <strong>New for you on this screen</strong>
                    <p>
                        {fresh.titles.slice(0, 3).join(', ')}
                        {fresh.titles.length > 3 ? ` and ${fresh.titles.length - 3} more` : ''}
                    </p>
                    <div className='guide-new-actions'>
                        <button type='button' className='ux-btn is-small' onClick={dismissFresh}>Not now</button>
                        <button type='button' className='ux-btn is-primary is-small' onClick={startFresh}>Show me</button>
                    </div>
                </div>
            )}
            {tour && tour.index >= 0 && (
                <TourOverlay
                    key={tour.area}
                    title={AREA_NAMES[tour.area]}
                    steps={tour.steps}
                    index={tour.index}
                    busy={busy}
                    onIndex={(index) => moveTo(index, index >= tour.index ? 1 : -1)}
                    onDone={() => finish('done')}
                    onSkip={() => finish('skipped')}
                    onAsk={askAbout}
                />
            )}
            {panel && (
                <GuidePanel
                    view={panel}
                    onView={setPanel}
                    onClose={closePanel}
                    seed={seed}
                    onSeedUsed={() => setSeed(null)}
                />
            )}
        </GuideContext.Provider>
    )
}
