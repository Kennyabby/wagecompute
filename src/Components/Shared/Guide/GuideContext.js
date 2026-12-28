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
import ContextProvider from '../../../Resources/ContextProvider'
import { TOURS, AREA_NAMES, findTarget } from './tours'
import TourOverlay from './TourOverlay'
import GuidePanel from './GuidePanel'
import './Guide.css'

const GuideContext = createContext(null)

/** The guide's controls, or null outside the module pages. */
export const useGuide = () => useContext(GuideContext)

const areaOf = (path) => (path === 'reports' ? 'journals' : path)

export const GuideProvider = ({ path, children }) => {
    const { server, fetchServer } = useContext(ContextProvider)
    const area = areaOf(path)
    // null while loading; false when it could not be read, in which case
    // nothing starts by itself, rather than repeating a tour already taken.
    const [progress, setProgress] = useState(null)
    const [tour, setTour] = useState(null) // { area, steps, index }
    const [paused, setPaused] = useState(null) // { area, index } after "Ask about this"
    const [panel, setPanel] = useState(null) // null | 'hub' | 'chat'
    const [seed, setSeed] = useState(null) // { text, step } to send when the chat opens
    const offered = useRef(new Set())

    useEffect(() => {
        let gone = false
        fetchServer('POST', {}, 'tours/progress', server)
            .then((resp) => { if (!gone) setProgress(resp?.ok ? (resp.tours || {}) : false) })
            .catch(() => { if (!gone) setProgress(false) })
        return () => { gone = true }
    }, [fetchServer, server])

    const record = useCallback((forArea, status, index) => {
        const def = TOURS[forArea]
        if (!def) return
        setProgress((now) => ({ ...(now || {}), [forArea]: { status, version: def.version, at: Date.now() } }))
        fetchServer('POST', { area: forArea, status, version: def.version, step: index }, 'tours/mark', server).catch(() => {})
    }, [fetchServer, server])

    // Steps whose part of the screen is not there (a button this person's
    // permissions hide, a list still empty) are left out rather than
    // pointing at nothing.
    const startTour = useCallback((forArea = area, from = 0) => {
        const def = TOURS[forArea]
        if (!def) return false
        const steps = def.steps.filter((step) => !step.target || findTarget(step.target))
        if (!steps.length) return false
        setPanel(null)
        setPaused(null)
        setTour({ area: forArea, steps, index: Math.min(from, steps.length - 1) })
        return true
    }, [area])

    // First visit to a module with a tour: offer it once the page has drawn.
    // Not while the module is held back for setup, where the page under the
    // tour is the setup notice instead.
    useEffect(() => {
        if (!progress || tour || !TOURS[area] || offered.current.has(area)) return undefined
        const seen = progress[area]
        if (seen && Number(seen.version) >= TOURS[area].version) return undefined
        const timer = setTimeout(() => {
            if (document.querySelector('.shell-block')) return
            offered.current.add(area)
            startTour(area)
        }, 1200)
        return () => clearTimeout(timer)
    }, [area, progress, tour, startTour])

    const finish = (status) => {
        if (!tour) return
        record(tour.area, status, tour.index)
        setTour(null)
    }

    const askAbout = (step) => {
        if (tour) setPaused({ area: tour.area, index: tour.index })
        setTour(null)
        setSeed({ text: `Tell me more about "${step.title}" on the ${AREA_NAMES[tour?.area || area] || 'current'} screen.`, step: step.title })
        setPanel('chat')
    }

    const openHelper = useCallback((text) => {
        setSeed(text ? { text } : null)
        setPanel('chat')
    }, [])

    const value = useMemo(() => ({
        area,
        hasTour: !!TOURS[area],
        progress,
        paused,
        openHub: () => setPanel('hub'),
        openHelper,
        startTour,
        resumeTour: () => paused && startTour(paused.area, paused.index),
    }), [area, progress, paused, openHelper, startTour])

    return (
        <GuideContext.Provider value={value}>
            {children}
            {tour && (
                <TourOverlay
                    key={tour.area}
                    title={AREA_NAMES[tour.area]}
                    steps={tour.steps}
                    index={tour.index}
                    onIndex={(index) => setTour((now) => (now ? { ...now, index } : now))}
                    onDone={() => finish('done')}
                    onSkip={() => finish('skipped')}
                    onAsk={askAbout}
                />
            )}
            {panel && (
                <GuidePanel
                    view={panel}
                    onView={setPanel}
                    onClose={() => { setPanel(null); setSeed(null) }}
                    seed={seed}
                    onSeedUsed={() => setSeed(null)}
                />
            )}
        </GuideContext.Provider>
    )
}
