import { useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react'
import ContextProvider from '../../Resources/ContextProvider'
import { getAppCache, setAppCache } from '../../Resources/offlineDb'
import { clampToCurrentDay } from '../../Resources/viewWindow'
import { readLowStock } from '../../Resources/lowStock'
import { monthsThrough, periodDates, previousPeriod } from './dashboardFigures'

// Must match wageserver UserModule/Summaries/dashboardSummary.js. Figures
// saved or pushed under another number are ignored.
const DASHBOARD_SUMMARY_ENGINE_VERSION = 10
// Minimum gap between background refetches of the reorder list. It runs real
// aggregates, and wc:dashboard-summary-update can fire often while POS sells.
const REORDER_REFRESH_THROTTLE_MS = 20000
const COMPARE_KEY = 'dashboard-compare'
const list = (value) => (Array.isArray(value) ? value : [])

const isUsable = (snap, expectedKey) => {
    const key = snap?._summaryKey || snap?.summaryKey || ''
    return Number(snap?._rollups?.engineVersion || 0) === DASHBOARD_SUMMARY_ENGINE_VERSION && (!key || key === expectedKey)
}

/**
 * Everything the dashboard shows and the filters it is shown for. Figures are
 * worked out on the server (wageserver UserModule/Summaries), painted from the
 * copy kept on this device first, and replaced when the answer arrives.
 */
const useDashboard = () => {
    const {
        fetchServer, server, company, companyRecord, products, saleFrom, saleTo, employees,
        getSessionEnd, salesSessions, lastActiveSessions, sessionManagerRequired,
        setAlert, setAlertState, setAlertTimeout, allowBacklogs, getSessionStart, centralCompany,
    } = useContext(ContextProvider)
    const viewer = companyRecord?.emailid
    const usual = periodDates('month')

    const [fromDate, setFromDate] = useState(saleFrom || usual.from)
    const [toDate, setToDate] = useState(saleTo || usual.to)
    const [draftFromDate, setDraftFromDate] = useState(saleFrom || usual.from)
    const [draftToDate, setDraftToDate] = useState(saleTo || usual.to)
    const [locationFilter, setLocationFilter] = useState('')
    const [productFilter, setProductFilter] = useState('')
    const [employeeFilter, setEmployeeFilter] = useState('')
    const [seasonFilter, setSeasonFilter] = useState('')

    const showDates = ({ from, to }) => { setDraftFromDate(from); setDraftToDate(to); setFromDate(from); setToDate(to) }
    // A quarter left on would cut down whatever period is picked next.
    const pickPeriod = (key) => { setSeasonFilter(''); showDates(periodDates(key)) }
    const pickSeason = (season) => { setSeasonFilter(season); showDates(periodDates(season || 'month')) }
    const applyDates = () => { if (draftFromDate && draftToDate) { setFromDate(draftFromDate); setToDate(draftToDate) } }
    const clearFilters = () => {
        showDates(periodDates('month'))
        setLocationFilter('')
        setProductFilter('')
        setEmployeeFilter('')
        setSeasonFilter('')
    }

    // Without admin status or allowBacklogs the dashboard shows the current
    // day only (Resources/viewWindow.js). Every way of picking dates lands here.
    const currentDayOnly = companyRecord?.status !== 'admin' && !allowBacklogs
    useEffect(() => {
        if (!currentDayOnly) return
        const applied = clampToCurrentDay(fromDate, toDate, getSessionStart)
        if (applied.from !== fromDate) setFromDate(applied.from)
        if (applied.to !== toDate) setToDate(applied.to)
        const draft = clampToCurrentDay(draftFromDate, draftToDate, getSessionStart)
        if (draft.from !== draftFromDate) setDraftFromDate(draft.from)
        if (draft.to !== draftToDate) setDraftToDate(draft.to)
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [currentDayOnly, fromDate, toDate, draftFromDate, draftToDate])

    // ---- Figures ----
    const summaryKey = [fromDate, toDate, locationFilter || 'all', productFilter || 'all', employeeFilter || 'all', seasonFilter || 'all'].join('|')
    const [snapshot, setSnapshot] = useState(null)
    // Which filters the figures on screen were made for. While it differs from
    // summaryKey they belong to the choice before, and the page says so.
    const [shownKey, setShownKey] = useState('')
    const [updatedAt, setUpdatedAt] = useState(0)
    const [loading, setLoading] = useState(true)
    const [error, setError] = useState('')
    const requestRef = useRef(0)
    const show = (snap, key, at) => { setSnapshot(snap); setShownKey(key); setUpdatedAt(Number(at) || 0) }

    const load = async (force = false) => {
        if (!company || !viewer) return
        requestRef.current += 1
        const request = requestRef.current
        const isCurrent = () => requestRef.current === request
        setError('')
        setLoading(true)
        if (!force) {
            try {
                const cached = await getAppCache(company, viewer, `dashboard-summary-${summaryKey}`)
                if (isCurrent() && cached?.data && isUsable(cached.data, summaryKey)) show(cached.data, summaryKey, cached.data._updatedAt)
            } catch (e) {
                console.warn('Dashboard: reading the saved figures failed', e)
            }
        }
        try {
            const resp = await fetchServer('POST', {
                fromDate, toDate, locationFilter, productFilter, employeeFilter, seasonFilter,
                forceRefresh: !!force,
                tzOffset: new Date().getTimezoneOffset(),
            }, 'getDashboardSummary', server)
            if (!isCurrent()) return
            if (!resp?.ok || !resp.snapshot) {
                setError(resp?.mess || resp?.error || 'The dashboard figures could not be loaded.')
                return
            }
            // Kept under the key asked for, the one looked up next time. The
            // server's own key differs when it narrowed the dates.
            const kept = { ...resp.snapshot, _summaryKey: summaryKey, _updatedAt: resp.updatedAt }
            show(kept, summaryKey, resp.updatedAt)
            Promise.resolve(setAppCache(company, viewer, `dashboard-summary-${summaryKey}`, kept)).catch((e) => console.warn('Dashboard: saving the figures failed', e))
        } catch (e) {
            if (isCurrent()) setError('The dashboard figures could not be loaded.')
        } finally {
            if (isCurrent()) setLoading(false)
        }
    }

    // The industry's own section. A workspace without an industry asks nothing.
    const industry = centralCompany?.industryGuide?.industry
    const [industryCards, setIndustryCards] = useState(null)
    const industryAsked = useRef('')
    const loadIndustry = async () => {
        if (!industry || industry === 'general' || !company || !server) return
        const dates = `${fromDate}|${toDate}`
        industryAsked.current = dates
        const resp = await fetchServer('POST', { fromDate, toDate, today: periodDates('today').to, tzOffset: new Date().getTimezoneOffset() }, 'dashboard/industry', server)
        // An answer for dates no longer chosen is dropped.
        if (industryAsked.current !== dates) return
        setIndustryCards({ name: resp?.name || '', cards: Array.isArray(resp?.cards) ? resp.cards : [], failed: !resp?.ok })
    }
    useEffect(() => {
        loadIndustry()
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [industry, fromDate, toDate, company, server])

    useEffect(() => {
        load()
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [summaryKey, company, viewer])

    // Figures pushed by the server as records change (App.js live updates).
    useEffect(() => {
        const onUpdate = (event) => {
            const summary = event?.detail?.summary
            if (!summary || event.detail.company !== company || summary.summaryKey !== summaryKey) return
            if (!isUsable(summary.snapshot, summaryKey)) return
            show(summary.snapshot, summaryKey, summary.updatedAt || Date.now())
            setError('')
        }
        window.addEventListener('wc:dashboard-summary-update', onUpdate)
        return () => window.removeEventListener('wc:dashboard-summary-update', onUpdate)
    }, [company, summaryKey])

    // ---- The period before, only when asked for: the server works out and
    // keeps a summary for every set of dates it is asked about. ----
    const [comparing, setComparingState] = useState(() => {
        try { return window.localStorage.getItem(COMPARE_KEY) === 'on' } catch (e) { return false }
    })
    const setComparing = (on) => {
        setComparingState(on)
        try { window.localStorage.setItem(COMPARE_KEY, on ? 'on' : 'off') } catch (e) { /* storage is blocked */ }
    }
    const before = useMemo(() => previousPeriod(fromDate, toDate), [fromDate, toDate])
    const [previous, setPrevious] = useState({ key: '', kpis: null })
    const compareOn = comparing && !currentDayOnly
    useEffect(() => {
        if (!compareOn || !company || !viewer) return undefined
        let cancelled = false
        Promise.resolve(fetchServer('POST', {
            fromDate: before.from, toDate: before.to, locationFilter, productFilter, employeeFilter, seasonFilter: '',
            tzOffset: new Date().getTimezoneOffset(),
        }, 'getDashboardSummary', server))
            .catch(() => null)
            .then((resp) => { if (!cancelled) setPrevious({ key: summaryKey, kpis: resp?.ok ? resp.snapshot?.kpis || null : null }) })
        return () => { cancelled = true }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [compareOn, summaryKey, company, viewer])

    // ---- Low stock: Resources/lowStock.js, the list Epsilon's own
    // reorder suggestions come from, so the two never disagree. ----
    const [reorder, setReorder] = useState([])
    const [reorderLoad, setReorderLoad] = useState('loading') // loading | ready | failed | denied
    const reorderBusy = useRef(false)
    const reorderStarted = useRef(0)
    const reorderSeen = useRef(0)
    const loadReorder = useCallback(async ({ force = false } = {}) => {
        if (!company) return
        if (!force && (reorderBusy.current || Date.now() - reorderStarted.current < REORDER_REFRESH_THROTTLE_MS)) return
        reorderBusy.current = true
        reorderStarted.current = Date.now()
        reorderSeen.current += 1
        const request = reorderSeen.current
        // A refresh that fails keeps the list already on screen.
        const fail = (state) => setReorderLoad((held) => (held === 'ready' ? held : state))
        try {
            const rows = await readLowStock(fetchServer, server, company, { location: locationFilter })
            if (reorderSeen.current !== request) return
            setReorder(rows)
            setReorderLoad('ready')
        } catch (e) {
            if (reorderSeen.current === request) fail(e?.denied ? 'denied' : 'failed')
        } finally {
            if (reorderSeen.current === request) reorderBusy.current = false
        }
    }, [company, locationFilter, fetchServer, server])

    useEffect(() => {
        setReorderLoad('loading')
        loadReorder({ force: true })
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [company, locationFilter])
    useEffect(() => {
        const onChange = () => loadReorder()
        // The first fires once the figures are rebuilt, the second the moment
        // stock moves, such as a purchase order being received.
        window.addEventListener('wc:dashboard-summary-update', onChange)
        window.addEventListener('wc:inventory-stock-changed', onChange)
        return () => {
            window.removeEventListener('wc:dashboard-summary-update', onChange)
            window.removeEventListener('wc:inventory-stock-changed', onChange)
        }
    }, [loadReorder])

    // ---- Session Manager reminders ----
    useEffect(() => {
        if (!Array.isArray(lastActiveSessions) || !sessionManagerRequired || companyRecord?.status !== 'admin') return
        const overdue = lastActiveSessions.filter((s) => s.active && getSessionEnd(s.start) <= Date.now())
        const ended = lastActiveSessions.filter((s) => s.end).length
        if (overdue.length) {
            setAlertState('info')
            setAlert('The session has ended. Please stop the Session Manager.')
            setAlertTimeout(5000)
        }
        if (ended && ended === lastActiveSessions.length) {
            setAlertState('info')
            setAlert('All sessions ended. Please start the Session Manager.')
            setAlertTimeout(8000)
        }
        // getSessionEnd is remade on every render of the app.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [salesSessions, lastActiveSessions, companyRecord, sessionManagerRequired, setAlert, setAlertState, setAlertTimeout])

    // ---- Names and filter choices. The server sends its own lists; the ones
    // this device holds fill in until then. ----
    const catalog = snapshot?.productCatalog
    const staff = snapshot?.employeeCatalog
    const productName = useMemo(() => {
        const names = new Map()
        ;(products || []).forEach((p) => names.set(String(p.i_d || p.productId), p.name || p.productName || p.description || 'Product'))
        list(catalog).forEach((p) => names.set(String(p.value), p.label || 'Product'))
        return (id) => names.get(String(id)) || String(id)
    }, [catalog, products])

    const ownStaff = useMemo(() => (Array.isArray(employees) ? employees : []).map((e) => {
        const parts = [e.firstName, e.otherName, e.lastName].filter(Boolean)
        const name = (parts.length ? parts.join(' ') : (e.fullName || e.name || 'Employee')).trim()
        return { value: String(e.i_d || ''), email: String(e.emailid || '').toLowerCase(), label: `${name} (${e.i_d || e.emailid || ''})` }
    }), [employees])
    const employeeName = useMemo(() => {
        const names = new Map()
        ownStaff.forEach((e) => {
            if (e.email) names.set(e.email, e.label)
            if (e.value) names.set(e.value.toLowerCase(), e.label)
        })
        list(staff).forEach((e) => { if (e?.value) names.set(String(e.value).toLowerCase(), e.label || e.value) })
        return (id) => (id === undefined || id === null || id === '' ? '' : names.get(String(id).toLowerCase()) || String(id))
    }, [staff, ownStaff])

    const locationOptions = useMemo(() => {
        const sent = list(snapshot?.locationOptions)
        if (sent.length) return sent
        return [...new Set((products || []).flatMap((p) => Object.keys(p.locationStock || {})).filter(Boolean))].sort()
    }, [snapshot?.locationOptions, products])
    const productOptions = useMemo(() => {
        const sent = list(snapshot?.productOptions)
        return sent.length ? sent : (products || []).map((p) => ({ value: p.i_d || p.productId, label: p.name || p.productName || p.description || 'Product' }))
    }, [snapshot?.productOptions, products])
    const employeeOptions = useMemo(() => {
        // Only people with sales or services in the period. Someone already
        // chosen stays listed when the dates move to a period without them.
        const sent = list(snapshot?.employeeOptions)
        return !employeeFilter || sent.some((item) => String(item.value) === String(employeeFilter)) ? sent : [{ value: employeeFilter, label: employeeName(employeeFilter) }, ...sent]
    }, [snapshot?.employeeOptions, employeeFilter, employeeName])

    const figures = useMemo(() => {
        const pick = (key) => list(snapshot?.[key])
        return {
            kpis: snapshot?.kpis || {},
            revenuePaid: snapshot?.revenuePaid || null,
            otherRevenue: pick('otherRevenue'),
            series: pick('series'),
            monthlySeries: monthsThrough(pick('monthlySeries'), fromDate, toDate),
            revenueMix: pick('revenueMix'),
            topProducts: pick('topProducts'),
            topLocations: pick('topLocations'),
            topEmployeesSales: pick('topEmployeesSales'),
            topEmployeesServices: pick('topEmployeesServices'),
            topExpenseCategories: pick('topExpenseCategories'),
            topProductsBySales: pick('topProductsBySales'),
            topPurchaseItems: pick('topPurchaseItems'),
            productQuantities: pick('productLocationBreakdown'),
            productSales: [...pick('productLocationSalesBreakdown')].sort((a, b) => Number(b.totalAmount || 0) - Number(a.totalAmount || 0)),
            receipts: pick('paymentReceipts'),
            catalog: pick('productCatalog'),
            activeSessions: list(snapshot?.posSessions?.activeSessions),
            lastSessions: list(snapshot?.posSessions?.lastActiveSessions),
            deliverySessions: list(snapshot?.posSessions?.lastDeliverySessions),
        }
    }, [snapshot, fromDate, toDate])

    return {
        filters: { fromDate, toDate, draftFromDate, draftToDate, locationFilter, productFilter, employeeFilter, seasonFilter },
        setDraftFromDate, setDraftToDate, setLocationFilter, setProductFilter, setEmployeeFilter,
        pickPeriod, pickSeason, applyDates, clearFilters, currentDayOnly,
        locationOptions, productOptions, employeeOptions, productName, employeeName,
        figures, loading, error, updatedAt,
        ready: !!snapshot,
        current: !!snapshot && shownKey === summaryKey,
        refresh: () => { load(true); loadReorder({ force: true }); loadIndustry() },
        industryCards, retryIndustry: loadIndustry,
        retry: () => load(),
        reorder, reorderLoad,
        retryReorder: () => { setReorderLoad('loading'); loadReorder({ force: true }) },
        comparing: compareOn, setComparing, before,
        compared: compareOn && previous.key === summaryKey ? previous : null,
    }
}

export default useDashboard
