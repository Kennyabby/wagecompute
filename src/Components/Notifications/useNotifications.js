import { useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react'
import ContextProvider from '../../Resources/ContextProvider'
import { loadPendingChanges } from '../../Resources/offlineDb'
import { localDate } from '../../Resources/businessDay'
import { canSeeBacklog } from '../../Resources/viewWindow'
import { readLowStock } from '../../Resources/lowStock'
import { fitsIndustry } from '../Shared/industryFit'
import { getLedgerSetupStatus } from '../Dashboard/moduleSetup'
import { approvalEntries, isUnread, partnerEntries, salesEntries, stayEntries, stockEntries, systemEntries, tidyRead, unpostedDays } from './notificationRules'

// How often the parts that have to be asked for are asked for again. The
// rest (approvals, sessions, the plan) arrives live with the app's own data.
const REFRESH_MS = 10 * 60 * 1000
const STOCK_GAP_MS = 60 * 1000
const DAY = 86400000
const MAX_EVENTS = 30
const list = (value) => (Array.isArray(value) ? value : [])
const readJson = (key, empty) => { try { return JSON.parse(window.localStorage.getItem(key)) || empty } catch (e) { return empty } }
const keep = (key, value) => { try { window.localStorage.setItem(key, JSON.stringify(value)) } catch (e) { /* storage is blocked or full */ } }

/**
 * Every entry the signed-in person should see, newest facts first, with which
 * are unread. Each part is asked for only by someone whose access covers it:
 * the server would refuse the rest anyway. Read marks are kept on this device
 * for this person.
 */
const useNotifications = () => {
    const {
        fetchServer, server, company, companyRecord, centralCompany, enabledModules, approvals, canApproveSection, approvalWaitsForMe, products, settings, chartOfAccounts,
        settingsLoadState, chartOfAccountsLoadState, lastActiveSessions, sessionManagers, sessionManagerRequired, getSessionEnd, getSessionStart,
        getEmployeeName, employees, profiles, subscriptionState, allowBacklogs,
    } = useContext(ContextProvider)
    const me = companyRecord?.emailid || ''
    // The owner or an admin holding everything; a narrowed admin is told about what they hold.
    const isAdmin = companyRecord?.access === 'admin' || !!companyRecord?.permissions?.includes('all')
    const modules = list(enabledModules).join()
    const held = list(companyRecord?.permissions).join()
    const opens = useCallback((page) => (isAdmin || held.split(',').includes(page)) && modules.split(',').includes(page), [isAdmin, held, modules])
    const backlog = canSeeBacklog(companyRecord, allowBacklogs)

    // ---- Asked for ----
    const [asked, setAsked] = useState({})
    const [checkedAt, setCheckedAt] = useState(0)
    const [checking, setChecking] = useState(false)
    const running = useRef(false)
    const put = (part, value) => setAsked((old) => ({ ...old, [part]: value }))
    // These are remade on every render of the app; the loaders read the newest.
    const latest = useRef({})
    latest.current = { fetchServer, getSessionStart }

    const loadStock = useCallback(async (maxAge = STOCK_GAP_MS) => {
        if (!company || !['purchase', 'inventory', 'dashboard'].some(opens)) return
        const rows = await readLowStock(latest.current.fetchServer, server, company, { maxAge }).catch(() => null)
        if (rows) put('stock', rows)
    }, [company, server, opens])

    const refresh = useCallback(async () => {
        if (!company || !me || running.current) return
        running.current = true
        setChecking(true)
        // Only the session start is used here, so its orders are not downloaded.
        const ask = (collection, prop) => latest.current.fetchServer('POST', { database: company, collection, prop, ...(collection === 'POSSessions' ? { project: { orders: 0 } } : {}) }, 'getDocsDetails', server)
            .then((resp) => (resp && !resp.err && Array.isArray(resp.record) ? resp.record : null)).catch(() => null)
        const now = Date.now()
        const today = localDate(now)
        const ago = (days) => localDate(now - days * DAY)
        const report = (mode) => latest.current.fetchServer('POST', { mode, asOfDate: today, fromDate: `${today.slice(0, 4)}-01-01`, partnerId: '' }, 'business-partners/getReport', server)
            .then((resp) => (resp?.ok && Array.isArray(resp.rows) ? resp.rows : null)).catch(() => null)
        const jobs = [loadStock(), loadPendingChanges(company, me).then((rows) => put('pending', rows)).catch(() => {})]
        if (opens('accommodations') && backlog) jobs.push(ask('Accommodations', { departureDate: { $gte: ago(90), $lte: today } }).then((rows) => rows && put('stays', rows)))
        if (opens('sales') && backlog) jobs.push(Promise.all([ask('POSSessions', { type: 'sales', start: { $gte: now - 10 * DAY } }), ask('Sales', { postingDate: { $gte: ago(11) } })]).then(([sessions, posted]) => {
            if (sessions && posted) put('unposted', unpostedDays({ sessions, posted, today: localDate(latest.current.getSessionStart(now)), dateOf: (at) => localDate(latest.current.getSessionStart(Number(at))) }))
        }))
        if (opens('business-partners') && backlog) jobs.push(Promise.all([report('receivables'), report('payables')]).then(([receivables, payables]) => receivables && payables && put('partners', { receivables, payables })))
        await Promise.all(jobs)
        running.current = false
        setChecking(false)
        setCheckedAt(Date.now())
    }, [company, me, server, opens, backlog, loadStock])

    useEffect(() => {
        if (!company || !me || !modules) return undefined
        // After the page the person asked for has had the connection to itself.
        const first = setTimeout(refresh, 4000)
        const every = setInterval(() => { if (!document.hidden) refresh() }, REFRESH_MS)
        return () => { clearTimeout(first); clearInterval(every) }
    }, [company, me, modules, refresh])
    useEffect(() => {
        let timer
        // Selling moves stock all day: one check for each burst of changes.
        const onStock = () => { clearTimeout(timer); timer = setTimeout(() => loadStock(), 5000) }
        window.addEventListener('wc:inventory-stock-changed', onStock)
        return () => { clearTimeout(timer); window.removeEventListener('wc:inventory-stock-changed', onStock) }
    }, [loadStock])

    // ---- Things that happen once and leave no record to read later ----
    const eventsKey = `notifications-events:${company}:${me}`
    const [events, setEvents] = useState([])
    useEffect(() => { setEvents(company && me ? readJson(eventsKey, []) : []) }, [company, me, eventsKey])
    useEffect(() => {
        if (!company || !me) return undefined
        const add = (event) => setEvents((old) => {
            if (old.some((item) => item.id === event.id)) return old
            const next = [{ at: Date.now(), ...event }, ...old].slice(0, MAX_EVENTS)
            keep(eventsKey, next)
            return next
        })
        const onConflict = ({ detail }) => add({ id: `event:conflict:${detail?.change?.id || Date.now()}`, group: 'sales', tone: 'bad', title: 'A change from this till was kept for review', detail: detail?.message || 'The server already had a different version of the same order.', ...(opens('pos') ? { to: '/pos' } : {}) })
        const onSync = ({ detail }) => {
            const run = detail?.run
            if (run?.status !== 'failed' || !opens('business-central')) return
            add({ id: `event:bc:${run._id || run.startedAt}`, tone: 'bad', title: 'The Business Central sync failed', detail: String(run.error || 'Open Business Central to see what went wrong.').slice(0, 200), to: '/business-central' })
        }
        window.addEventListener('wc:pos-sync-conflict', onConflict)
        window.addEventListener('wc:bc-sync-update', onSync)
        return () => {
            window.removeEventListener('wc:pos-sync-conflict', onConflict)
            window.removeEventListener('wc:bc-sync-update', onSync)
        }
    }, [company, me, eventsKey, opens])

    // ---- Put together ----
    const names = useMemo(() => {
        const found = new Map()
        list(profiles).forEach((p) => p?.emailid && p.name && found.set(String(p.emailid).toLowerCase(), p.name))
        list(employees).forEach((e) => {
            const name = [e.firstName, e.lastName].filter(Boolean).join(' ') || e.name || e.fullName
            ;[e.i_d, e.emailid].forEach((id) => id && name && found.set(String(id).toLowerCase(), name))
        })
        return found
    }, [profiles, employees])
    const entries = useMemo(() => {
        if (!me) return []
        const nameOf = (id) => names.get(String(id || '').toLowerCase()) || getEmployeeName?.(id) || id || ''
        const dashboard = opens('dashboard')
        const setup = isAdmin ? list(enabledModules).map((page) => getLedgerSetupStatus(page, settings, chartOfAccounts, {
            settingsLoaded: settingsLoadState?.loaded || settings?.length > 0,
            chartLoaded: chartOfAccountsLoadState?.loaded || chartOfAccounts?.length > 0,
            fit: fitsIndustry(centralCompany, enabledModules),
        })).filter((status) => !status.ready && !status.checking).map((status) => status.title) : []
        const stockPage = opens('inventory') ? { to: '/inventory' } : opens('purchase') ? { to: '/purchase' } : {}
        return [
            ...approvalEntries({ approvals: list(approvals), me, opens, nameOf, waits: approvalWaitsForMe, canDecide: (module, section) => !!canApproveSection?.(module, section) }),
            ...stockEntries({
                lowStock: list(asked.stock), products: list(products), canSeePrices: dashboard,
                openStock: (place) => (dashboard ? { to: '/dashboard', state: { panel: 'stock', place } } : stockPage),
                openPrices: () => ({ to: '/dashboard', state: { panel: 'prices' } }),
            }),
            ...salesEntries({ sessions: list(lastActiveSessions), me, seesAll: isAdmin || dashboard, endOf: getSessionEnd, managers: list(sessionManagers), managerRequired: !!sessionManagerRequired && opens('pos'), unposted: list(asked.unposted), opens, nameOf }),
            ...stayEntries({ stays: list(asked.stays), today: localDate(Date.now()), opens }),
            ...partnerEntries({ ...asked.partners, opens }),
            ...systemEntries({ pending: list(asked.pending), subscription: subscriptionState, isAdmin, isDesktop: !!window.electronAPI?.isElectron, setup, backlogEnds: isAdmin ? 0 : companyRecord?.backlogExpiresAt, events, opens }),
        ]
        // The helpers from the app are remade on every render; what they read is listed.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [me, names, approvals, settings, chartOfAccounts, settingsLoadState, chartOfAccountsLoadState, products, asked, lastActiveSessions, sessionManagers, sessionManagerRequired, subscriptionState, companyRecord, events, opens, isAdmin, held, modules, centralCompany, checkedAt])

    // ---- Read marks ----
    const readKey = `notifications-read:${company}:${me}`
    const [read, setRead] = useState({})
    useEffect(() => { setRead(company && me ? readJson(readKey, {}) : {}) }, [company, me, readKey])
    const loaded = {
        approvals: false, system: false, sales: false,
        stock: !!asked.stock, stays: !!asked.stays, partners: !!asked.partners, unposted: !!asked.unposted, prices: list(products).length > 0,
    }
    const loadedKey = JSON.stringify(loaded)
    useEffect(() => {
        if (!company || !me) return
        setRead((old) => {
            const next = tidyRead(old, entries, JSON.parse(loadedKey))
            if (JSON.stringify(next) === JSON.stringify(old)) return old
            keep(readKey, next)
            return next
        })
    }, [entries, loadedKey, company, me, readKey])
    const markRead = (some) => setRead((old) => {
        const next = { ...old }
        some.forEach((entry) => { next[entry.id] = entry.value })
        // Approvals are never reused, so the oldest marks can go.
        const kept = Object.fromEntries(Object.entries(next).slice(-500))
        keep(readKey, kept)
        return kept
    })

    const marked = useMemo(() => entries.map((entry) => ({ ...entry, unread: isUnread(entry, read) })), [entries, read])
    return { entries: marked, unread: marked.filter((entry) => entry.unread).length, markRead, refresh, checking, checkedAt }
}

export default useNotifications
