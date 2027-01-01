import { useContext, useEffect, useMemo, useRef, useState } from 'react'
import { IoArrowBack, IoCloudUploadOutline } from 'react-icons/io5'
import ContextProvider from '../../Resources/ContextProvider'
import { canSeeBacklog, currentDayWindow } from '../../Resources/viewWindow'
import { getQueueSummary, syncPendingChanges } from '../../Resources/offlineSync'
import { uploadFile, deleteFile } from '../../Resources/ClientServerAPIConn/API/fileCrudApi'
import { Button, Dialog, LoadFailed, Loading, Notice, SectionHead, Tabs } from '../Shared/ui/kit'
import { takeMade, useAskedFor, useKept, useModuleLink, withPlace } from '../Shared/ui/place'
import SheetExport from '../Shared/lists/SheetExport'
import { generatePDF } from '../../utils/exportUtils'
import Overview from './Overview'
import ProductsTab from './ProductsTab'
import ProductPanel from './ProductPanel'
import ProductForm from './ProductForm'
import CorrectionsTab from './CorrectionsTab'
import CostHistory from './CostHistory'
import StockTab from './StockTab'
import MovementsTab from './MovementsTab'
import CountsTab from './CountsTab'
import AdjustmentRequests from './AdjustmentRequests'
import ApprovalCallout from '../Shared/ui/ApprovalCallout'
import TransfersTab from './TransfersTab'
import OlderRequests, { olderRequestsOf } from './OlderRequests'
import useOpenApproval from '../../Resources/useOpenApproval'
import ProductionTab, { BomForm } from './ProductionTab'
import UnitsTab from './UnitsTab'
import Postings from './Postings'
import ReconcileStock from './ReconcileStock'
import ReconciliationReports from './ReconciliationReports'
import { FIRST, NO_PRODUCT_FILTERS } from './inventoryPlace'
import { useExpectedCosts } from '../Shared/expectedCosts'
import { countOf, money, nameOf, productColumns, productRow, showDate, today } from './inventoryFields'
import { glRecordId } from '../../Resources/glLink'
import { fitsIndustry } from '../Shared/industryFit'
import { useStaffDebt } from '../Shared/staffDebt'
import './InventoryPage.css'

const HERE = 'Inventory'

/** Two or three views of one tab, such as orders and earlier transfers. */
const ViewSwitch = ({ label, items, value, onChange }) => (
    <div className='inv-span inv-switch' role='group' aria-label={label}>
        {items.map(([key, text]) => <Button key={key} small variant={key === value ? 'primary' : 'secondary'} aria-pressed={key === value} onClick={() => onChange(key)}>{text}</Button>)}
    </div>
)

// Three days either side of a ledger entry's date finds its stock line.
const aroundDay = (day) => {
    const at = Date.parse(`${day}T00:00:00Z`)
    if (Number.isNaN(at)) return null
    const shift = (n) => new Date(at + n * 864e5).toISOString().slice(0, 10)
    const end = shift(3) > today() ? today() : shift(3)
    return { from: shift(-3), to: end }
}

const Inventory = () => {
    const staffDebt = useStaffDebt()
    const {
        approvals, server, fetchServer, storePath, company, companyRecord, centralCompany, enabledModules, allowBacklogs, getSessionStart, setAlert, setAlertState, setAlertTimeout,
    } = useContext(ContextProvider)
    const fit = fitsIndustry(centralCompany, enabledModules)
    const [snap, setSnap] = useState(null)
    const [failed, setFailed] = useState('')
    const [list, setList] = useState(null)
    const [listFailed, setListFailed] = useState('')
    const [vendors, setVendors] = useState([])
    const [tab, setTab] = useKept('tab', 'overview')
    const [query, setQuery] = useKept('query', '')
    const [filters, setFilters] = useKept('filters', NO_PRODUCT_FILTERS)
    const [filtersOpen, setFiltersOpen] = useKept('filtersOpen', false)
    const [sort, setSort] = useKept('sort', FIRST.products)
    const [openId, setOpenId] = useKept('open', null)
    // Set when a product is opened from one place on the Stock report.
    const [openPlace, setOpenPlace] = useKept('openPlace', '')
    const [draft, setDraft] = useKept('draft', null)
    const [tQuery, setTQuery] = useKept('tQuery', '')
    const [tFilter, setTFilter] = useKept('tFilter', '')
    const [tSort, setTSort] = useKept('tSort', FIRST.transfers)
    const [tOpen, setTOpen] = useKept('tOpen', null)
    // Lines typed against the Stock list, waiting to fill a new transfer order.
    const [transferDraft, setTransferDraft] = useState(null)
    const [countPlace, setCountPlace] = useKept('countPlace', '')
    const [prodView, setProdView] = useKept('prodView', 'orders')
    const [prodQuery, setProdQuery] = useKept('prodQuery', '')
    const [stockFrom, setStockFrom] = useKept('stockFrom', today())
    const [stockTo, setStockTo] = useKept('stockTo', today())
    const [stockPlace, setStockPlace] = useKept('stockPlace', '')
    const [stockQuery, setStockQuery] = useKept('stockQuery', '')
    const [stockSort, setStockSort] = useKept('stockSort', FIRST.stock)
    const [moveFrom, setMoveFrom] = useKept('moveFrom', today())
    const [moveTo, setMoveTo] = useKept('moveTo', today())
    const [movePlace, setMovePlace] = useKept('movePlace', '')
    const [moveKind, setMoveKind] = useKept('moveKind', '')
    const [moveProduct, setMoveProduct] = useKept('moveProduct', '')
    const [moveRef, setMoveRef] = useKept('moveRef', '')
    const [adjView, setAdjView] = useKept('adjView', 'past')
    const [trView, setTrView] = useKept('trView', 'orders')
    const [trOlder, setTrOlder] = useKept('trOlder', null)
    // Reconciliation has two views: counting and saving, and the reports
    // where counts are recomputed, charged and posted.
    const [recView, setRecView] = useKept('recView', 'count')
    const [recLink, setRecLink] = useState(null)
    // A new ledger link starts the reports afresh; clearing a used one does not.
    const [recLinkNo, setRecLinkNo] = useState(0)
    const [highlight, setHighlight] = useState(null)
    const [editing, setEditing] = useState(null)
    const [bomFor, setBomFor] = useState(null)
    const [costOf, setCostOf] = useState(null)
    const [asking, setAsking] = useState('')
    const [damageStart, setDamageStart] = useState(null)
    const [moving, setMoving] = useState(false)
    const [saving, setSaving] = useState(false)
    const [problem, setProblem] = useState('')
    const turn = useRef(0)
    const linkTo = useModuleLink()
    const { asked: askedProduct, from, back, done } = useAskedFor('product')
    const { asked: askedTransfer, done: doneTransfer } = useAskedFor('transfer')
    const { asked: askedTab, done: doneTab } = useAskedFor('tab')
    const { asked: askedRun } = useAskedFor('run')
    // Kept from the first render: opening the asked tab clears the address.
    const [runAsked] = useState(askedRun)
    const { asked: askedGl, done: doneGl } = useAskedFor('openGlSource')
    const { asked: askedGlDate } = useAskedFor('openGlDate')
    const { asked: askedGlHandler } = useAskedFor('openGlHandler')
    const { asked: askedView } = useAskedFor('view')

    useEffect(() => {
        storePath('inventory')
        document.title = 'Inventory | Enterprise Compute Central'
    }, [storePath])

    const ask = (path, body = {}) => fetchServer('POST', body, path, server)
    const say = (text) => { setAlertState('success'); setAlert(text); setAlertTimeout(3000) }
    // Changes made while offline wait on this device; the app sends them on its
    // own, and this button sends them now, as the old Stock page's Sync did.
    const [pending, setPending] = useState(0)
    const [syncing, setSyncing] = useState(false)
    const email = companyRecord?.emailid
    const countPending = async () => {
        const name = company || window.localStorage.getItem('sessn-cmp')
        if (!name || !email) return
        try { setPending((await getQueueSummary(name, email)).pending || 0) } catch { setPending(0) }
    }
    useEffect(() => { countPending() }, [company, email]) // eslint-disable-line react-hooks/exhaustive-deps
    const sync = async () => {
        const name = company || window.localStorage.getItem('sessn-cmp')
        if (syncing || !name || !email) return
        setSyncing(true)
        try {
            const results = await syncPendingChanges(name, email, fetchServer, server)
            const bad = Array.isArray(results) ? results.filter((result) => result.status === 'error').length : 0
            if (bad) { setAlertState('error'); setAlert(`${countOf(bad, 'change', 'changes')} could not be sent. They are tried again on their own.`); setAlertTimeout(6000) } else say('Offline changes sent.')
        } catch {
            setAlertState('error'); setAlert('The offline changes could not be sent. Check the connection and try again.'); setAlertTimeout(5000)
        } finally {
            setSyncing(false)
            countPending()
            load()
        }
    }
    const backlog = canSeeBacklog(companyRecord, allowBacklogs)
    const minDate = backlog ? '' : currentDayWindow(getSessionStart).start
    const may = snap?.may || {}
    // The server sends transfer orders only to those who write, post or approve
    // them; the tab and every link into it follow the same rule.
    const seesTransfers = !!may.seeTransfers
    const older = seesTransfers ? olderRequestsOf(approvals).length : 0
    // A notification about an older transfer request opens it here.
    useOpenApproval('inventory', (approval) => {
        if (!snap) return false
        if (approval.section !== 'posttransfer' || !seesTransfers) return true
        setTab('transfers'); setTrView('older'); setTrOlder(String(approval.createdAt))
        return true
    })
    const me = companyRecord?.emailid || ''

    const load = async () => {
        const mine = turn.current + 1
        turn.current = mine
        const resp = await ask('inventory/snapshot')
        if (turn.current !== mine) return
        if (resp?.err || !resp?.ok) setFailed(resp?.mess || 'Inventory could not be loaded. Check the connection and try again.')
        else { setSnap(resp); setFailed('') }
    }
    const loadList = async () => {
        setListFailed('')
        const resp = await ask('inventory/productionList')
        if (resp?.err || !resp?.ok) setListFailed(resp?.mess || 'Production could not be loaded.')
        else setList(resp)
    }
    const loadVendors = async (attempt = 1) => {
        const name = company || window.localStorage.getItem('sessn-cmp')
        if (!name) return
        const resp = await ask('getDocsDetails', { database: name, collection: 'Vendors' })
        if (!resp?.err && Array.isArray(resp?.record)) { setVendors(resp.record); return }
        if (attempt < 2) setTimeout(() => loadVendors(attempt + 1), 1500)
    }
    useEffect(() => {
        const name = company || window.localStorage.getItem('sessn-cmp')
        if (!name) return
        load()
        loadVendors()
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [company])
    useEffect(() => { if (tab === 'production' && !list) loadList() }, [tab]) // eslint-disable-line react-hooks/exhaustive-deps

    // Back from adding a vendor: the product form opens again as it was.
    useEffect(() => {
        if (!draft) return
        const made = takeMade('vendor')
        setEditing({ start: draft.start, form: made ? { ...draft.form, preferredVendorId: String(made._id) } : draft.form })
        setDraft(null)
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [])

    // Asked for from another page: a product, a transfer order, a tab, or a stock line from the ledger.
    useEffect(() => {
        if (!snap) return
        if (askedProduct) { setTab('products'); setOpenId(askedProduct) }
        if (askedTransfer) {
            const order = (snap.transfers || []).find((o) => o.transferNo === askedTransfer || o._id === askedTransfer)
            if (seesTransfers) { setTab('transfers'); if (order) setTOpen(order._id) }
            doneTransfer()
        }
        if (askedTab && askedTab !== 'reconcile') { if (askedTab !== 'transfers' || seesTransfers) setTab(askedTab); doneTab() }
        const [type, rawId] = String(askedGl || '').split(':')
        const id = glRecordId(rawId)
        if (id && type === 'InventoryTransactions') {
            const around = aroundDay(askedGlDate)
            if (around) { setTab('overview'); setHighlight({ id, ...around }) } else { setTab('movements'); setMoveRef(id); setMoveFrom('2000-01-01'); setMoveTo(today()) }
            doneGl()
        }
        if (id && type === 'TransferOrders') { const order = (snap.transfers || []).find((o) => o._id === id); if (seesTransfers) { setTab('transfers'); if (order) setTOpen(order._id) } doneGl() }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [askedProduct, askedTransfer, askedTab, askedGl, !!snap])

    const expected = useExpectedCosts(!!snap)
    const rows = useMemo(() => (snap?.products || []).map((p) => ({ ...productRow(p, { categories: snap.categories, low: snap.low }), expected: Math.max(0, expected.product(p.i_d).stock) })), [snap, expected.waiting]) // eslint-disable-line react-hooks/exhaustive-deps
    const open = openId ? (snap?.products || []).find((p) => p.i_d === openId) : null
    const waiting = (snap?.transfers || []).filter((o) => o.status === 'requested').length
    // What waits for this user's approval, counted by the server with the
    // same test the decide routes use.
    const awaiting = snap?.awaiting || {}
    const forYou = (n) => (n ? `, ${n} for you` : '')

    const during = async (work) => {
        if (saving) return
        setSaving(true)
        setProblem('')
        try {
            const message = await work()
            if (message) setProblem(message)
        } catch (error) {
            setProblem(error.message || 'Something went wrong. Check the connection and try again.')
        } finally {
            setSaving(false)
        }
    }
    const answerOf = (resp, fallback) => (resp?.err || !resp?.ok ? resp?.mess || fallback : '')
    /** Calls a route, says what happened, reloads. onProblem shows a refusal somewhere other than the page's own notice. */
    const act = (path, body, fallback, after, onProblem) => during(async () => {
        const resp = await ask(path, body)
        const failedWith = answerOf(resp, fallback)
        if (failedWith) { if (onProblem) { onProblem(failedWith); return '' } return failedWith }
        if (resp.mess) say(resp.mess)
        if (after) after(resp)
        load()
        return ''
    })

    const purchaseLink = (no) => linkTo('purchase', { purchase: no }, HERE)
    const vendorLink = (id) => linkTo('business-partners', { vendor: id }, HERE)
    const settingsLink = linkTo('settings', {}, HERE)
    const startPurchase = linkTo('purchase', { restock: '1' }, HERE)
    const onRestock = may.buy && startPurchase ? (lines) => {
        const products = new Map((snap?.products || []).map((p) => [p.i_d, p]))
        const wanted = lines.map((l) => ({ productId: l.productId, location: l.location, quantity: Math.max(Number(l.reorderQty) || 0, 1), vendorId: l.preferredVendorId || products.get(l.productId)?.preferredVendorId || '' }))
        linkTo('purchase', { restock: wanted.map((w) => [w.productId, w.location, w.quantity, w.vendorId].map(encodeURIComponent).join('~')).join('|') }, HERE)()
    } : undefined
    const onOpenTab = (key, extra = {}) => {
        if (key === 'transfers' && !seesTransfers) return
        setTab(key)
        if (key === 'products' && extra.low) { setFilters({ ...NO_PRODUCT_FILTERS, low: '1' }); setFiltersOpen(true) }
        if (key === 'transfers' && extra.status) { setTrView('orders'); setTFilter(extra.status) }
        if (key === 'counts' && extra.fresh) setAdjView('new')
        if (key === 'stock' && extra.location) setStockPlace(extra.location)
        if (key === 'movements' && extra.reference) { setMoveRef(extra.reference); setMoveKind('') }
        if (key === 'production' && extra.damage) { setProdView('damage'); setDamageStart({}) }
    }
    // The list a document was opened from, for Back (openReference).
    const [returnTo, setReturnTo] = useState(null)
    const returnRef = useRef(null)
    const [docRef, setDocRef] = useState(null)
    useEffect(() => {
        const onBack = () => {
            const was = returnRef.current
            if (!was) return
            returnRef.current = null
            setReturnTo(null)
            setDocRef(null)
            setTOpen(null)
            setTab(was.tab)
        }
        window.addEventListener('popstate', onBack)
        return () => window.removeEventListener('popstate', onBack)
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [])
    const showMovements = (reference) => {
        setTab('movements')
        if (['adjustments', 'transfers', 'production', 'damage', 'sales', 'purchases'].includes(reference)) { setMoveKind(reference); setMoveRef('') } else { setMoveRef(reference); setMoveKind('') }
    }
    // A stock line's document number or reference opens the document it came
    // from, the way the General Ledger opens its entries' records. Another
    // module opens through the shared link, so Back returns here as it was.
    // A document inside Inventory opens in its tab, with a history entry of
    // its own, so the browser's Back and the Back button return to the list.
    const tell = (text) => () => { setAlertState('error'); setAlert(text); setAlertTimeout(9000) }
    const outside = (page, name, params) => linkTo(page, params, HERE)
        || tell(`This line came from ${name}, and you do not have access to ${name}. Ask a workspace admin for access to open it.`)
    const inPage = (run) => () => {
        const label = (tabs.find((item) => item.key === tab)?.label || 'Inventory').replace(/ \(\d+\)$/, '')
        returnRef.current = { tab, label }
        setReturnTo(returnRef.current)
        window.history.pushState(window.history.state, '')
        setProblem('')
        run()
    }
    const openReference = (line) => {
        const ref = line.referenceNo || ''
        if (/^CC-/i.test(ref)) return inPage(() => { setTab('corrections'); setDocRef({ kind: 'correction', ref }) })
        if (/^LC-/i.test(ref) && line.documentType === 'Landed Cost') return outside('landed-cost', 'Landed cost', { cost: ref })
        if (line.shipmentNo) return outside('business-partners', 'Customers and Vendors', { doc: line.shipmentNo })
        if (line.orderNumber && line.sessionId) return outside('pos', 'POS', { openGlSource: `Orders:${line.orderNumber}`, openGlDate: line.postingDate || '' })
        if (line.purchaseNo || line.purchaseRef) return outside('purchase', 'Purchase', { purchase: line.purchaseNo || line.purchaseRef })
        if (line.transferNo) {
            if (!seesTransfers) return tell('This line came from a transfer order. You need access to transfer orders on Team Access to open it.')
            return inPage(() => { const order = (snap.transfers || []).find((o) => o.transferNo === line.transferNo); setTab('transfers'); setTrView(order ? 'orders' : 'earlier'); if (order) setTOpen(order._id); else setDocRef({ kind: 'transfers', ref: line.transferNo, day: line.postingDate }) })
        }
        if (line.source === 'ProductionOrders' && (ref || line.productionOrderId)) return inPage(() => { setTab('production'); setDamageStart(null); setDocRef({ kind: 'order', ref, id: line.productionOrderId, day: line.postingDate }) })
        if (line.source === 'WetStockRecons' && ref) return outside('forecourt', 'Forecourt', { recon: ref })
        if (line.source === 'DamageLossNotes' && ref) return inPage(() => { setTab('production'); setDamageStart(null); setDocRef({ kind: 'note', ref, day: line.postingDate }) })
        if (/^TRF-/i.test(ref)) {
            if (!seesTransfers) return tell('This line came from a transfer. You need access to transfer orders on Team Access to open it.')
            return inPage(() => { setTab('transfers'); setTrView('earlier'); setDocRef({ kind: 'transfers', ref, day: line.postingDate }) })
        }
        if (ref) return inPage(() => { setTab('counts'); setAdjView('past'); setDocRef({ kind: 'adjustments', ref, day: line.postingDate }) })
        return undefined
    }
    const refDone = (what) => (found) => {
        setDocRef(null)
        if (!found) { setAlertState('error'); setAlert(`The ${what} this stock line came from could not be found in that day's records. It may have been removed.`); setAlertTimeout(9000) }
    }

    const saveProduct = (form) => during(async () => {
        const resp = await ask('inventory/saveProduct', { product: form })
        if (resp?.existing && !form.existing) return `${resp.mess}`
        const failedWith = answerOf(resp, 'The product could not be saved.')
        if (failedWith) return failedWith
        say(resp.mess)
        setEditing(null)
        await load()
        setTab('products')
        setOpenId(resp.record.i_d)
        return ''
    })
    const uploadImage = (file, cleared) => during(async () => {
        if (!open?.createdAt) return 'Reload the page, then try the picture again.'
        const resp = await uploadFile(file, `${company}/Product Images`, open.createdAt, company, 'Products', server)
        if (resp?.mess) return resp.mess
        if (!(resp?.downloadLink || resp?.viewLink || resp?.imgId)) return 'The picture could not be uploaded.'
        say(`Picture saved for ${open.name}.`)
        cleared()
        setEditing(null)
        load()
        return ''
    })
    const removeImage = () => during(async () => {
        const resp = await deleteFile(open.imgId, server)
        if (!resp?.success) return resp?.mess || 'The picture could not be removed.'
        say(`Picture removed from ${open.name}.`)
        setEditing(null)
        load()
        return ''
    })
    const removeProduct = () => during(async () => {
        const resp = await ask('inventory/removeProduct', { productId: open.i_d })
        const failedWith = answerOf(resp, 'The product could not be deleted.')
        if (failedWith) return failedWith
        say(resp.mess)
        setAsking('')
        setOpenId(null)
        done()
        load()
        return ''
    })

    const companyInfo = useMemo(() => ({
        name: companyRecord?.name || company || 'Company',
        address: companyRecord?.address || '',
        phone: companyRecord?.phone || companyRecord?.mobile || '',
        email: companyRecord?.email || companyRecord?.emailid || '',
        logoUrl: centralCompany?.logoUrl || null,
    }), [company, companyRecord, centralCompany])
    const priceList = () => during(async () => {
        const shown = rows.filter((r) => !filters.category || r.product.category === filters.category)
        await generatePDF(shown.map((r) => ({ ...r, onHand: r.onHand === null ? '-' : r.onHand })), [
            { name: 'ID', reference: 'id' }, { name: 'Product', reference: 'name' }, { name: 'Category', reference: 'category' }, { name: 'Unit', reference: 'unit' },
            { name: 'On hand', reference: 'onHand', numeric: true }, { name: 'Sales price', reference: 'price', numeric: true, pdfText: (v) => money(v) },
        ], companyInfo, `As at ${showDate(today())}`, 'Price list', filters.category ? { Category: rows.find((r) => r.product.category === filters.category)?.category || filters.category } : {})
        return ''
    })
    const exportChoices = [
        { key: 'products', sheet: 'Products', label: 'Products', note: countOf(rows.length, 'product', 'products'), make: () => ({ columns: [...productColumns(expected.show).map((c) => ({ name: c.key, heading: c.label, type: c.number ? 'number' : 'text' })), { name: 'unit', heading: 'Unit' }, { name: 'type', heading: 'Kind' }], rows }) },
        { key: 'low', sheet: 'Running low', label: 'Running low', note: countOf((snap?.low || []).length, 'line', 'lines'), make: () => ({ columns: [{ name: 'productId', heading: 'ID' }, { name: 'name', heading: 'Product' }, { name: 'location', heading: 'Place' }, { name: 'qty', heading: 'On hand', type: 'number' }, { name: 'level', heading: 'Restock at', type: 'number' }, { name: 'reorderQty', heading: 'Order', type: 'number' }], rows: snap?.low || [] }) },
        { key: 'transfers', sheet: 'Transfer orders', label: 'Transfer orders', note: countOf((snap?.transfers || []).length, 'order', 'orders'), make: () => ({ columns: [{ name: 'transferNo', heading: 'Order' }, { name: 'postingDate', heading: 'Date', type: 'date' }, { name: 'from', heading: 'From' }, { name: 'to', heading: 'To' }, { name: 'status', heading: 'Status' }, { name: 'createdBy', heading: 'Written by' }, { name: 'decidedBy', heading: 'Decided by' }, { name: 'value', heading: 'Value', type: 'number' }], rows: snap?.transfers || [] }) },
    ]

    // The closing count for POS places and its reports, both moved here from
    // Delivery. Each view has its own permission; the tab shows if either is held.
    const holds = (name) => companyRecord?.status === 'admin' || (companyRecord?.permissions || []).some((p) => p === 'all' || p === name)
    const mayReconcile = holds('reconcile_inventory')
    const mayReview = holds('review_inventory_reconciliation')
    const seesReconciliation = (mayReconcile || mayReview) && fit.part('inventory:reconcile')
    const shownRecView = recView === 'reports' ? (mayReview ? 'reports' : 'count') : (mayReconcile ? 'count' : 'reports')
    useEffect(() => { if (tab === 'reconcile' && !seesReconciliation) setTab('overview') }, [tab, seesReconciliation]) // eslint-disable-line react-hooks/exhaustive-deps
    // Links into Reconciliation do not wait for the Inventory snapshot, which
    // someone who only counts stock may not be allowed to load.
    useEffect(() => {
        const [type, id] = String(askedGl || '').split(':')
        if (type === 'POSSessions') {
            if (mayReview) {
                setTab('reconcile'); setRecView('reports')
                setRecLink({ sourceId: id || '', postingDate: askedGlDate || '', employeeId: askedGlHandler || '' })
                setRecLinkNo((n) => n + 1)
            } else {
                setAlertState('error')
                setAlert('This ledger entry is a stock count shortage, kept in Reconciliation reports. You need Review inventory reconciliation on Team Access to open it. Ask a workspace admin.')
                setAlertTimeout(9000)
            }
            doneGl()
            return
        }
        if (askedTab === 'reconcile') {
            if (seesReconciliation) { setTab('reconcile'); if (askedView === 'reports' || askedView === 'count') setRecView(askedView) }
            doneTab()
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [askedGl, askedTab, askedView])
    // A kept or linked Transfer orders tab falls back to the Overview for someone who may not see it.
    useEffect(() => { if (snap && tab === 'transfers' && !seesTransfers) setTab('overview') }, [snap, tab, seesTransfers]) // eslint-disable-line react-hooks/exhaustive-deps
    const tabs = [
        { key: 'overview', label: 'Overview' },
        { key: 'products', label: `Products (${rows.length})` },
        { key: 'stock', label: 'Stock' },
        { key: 'movements', label: 'Movements' },
        { key: 'counts', label: awaiting.adjustments ? `Adjustments (${awaiting.adjustments} for you)` : 'Adjustments' },
        ...(seesTransfers ? [{ key: 'transfers', label: waiting ? `Transfer orders (${waiting} waiting${forYou(awaiting.transfers)})` : 'Transfer orders' }] : []),
        { key: 'production', label: (awaiting.production || 0) + (awaiting.damage || 0) ? `Production (${(awaiting.production || 0) + (awaiting.damage || 0)} for you)` : 'Production' },
        ...(seesReconciliation ? [{ key: 'reconcile', label: 'Reconciliation' }] : []),
        { key: 'corrections', label: 'Cost corrections' },
        { key: 'units', label: 'Units and settings' },
    ]
    const keptState = {
        query, setQuery, filters, setFilters, filtersOpen, setFiltersOpen, sort, setSort, openId,
        countPlace, setCountPlace, prodView, setProdView, prodQuery, setProdQuery,
        stockFrom: backlog ? stockFrom : today(), setStockFrom, stockTo: backlog ? stockTo : today(), setStockTo, stockPlace, setStockPlace, stockQuery, setStockQuery, stockSort, setStockSort,
        moveFrom: backlog ? moveFrom : today(), setMoveFrom, moveTo: backlog ? moveTo : today(), setMoveTo, movePlace, setMovePlace, moveKind, setMoveKind, moveProduct, setMoveProduct, moveRef, setMoveRef,
    }

    const body = () => {
        // Both views read their own routes, so they do not wait for the Inventory snapshot.
        if (tab === 'reconcile' && seesReconciliation) {
            const views = [...(mayReconcile ? [['count', 'Count and save']] : []), ...(mayReview ? [['reports', 'Reports']] : [])]
            return (
                <>
                    {views.length > 1 ? <ViewSwitch label='Reconciliation' items={views} value={shownRecView} onChange={setRecView} /> : null}
                    <p className='ux-note'>{shownRecView === 'count'
                        ? 'Count the closing stock at each POS place, add a photo of the count, and save it. The records are compared at the end of the day.'
                        : 'Saved counts by day and place. Admins recompute them, '
                            + (staffDebt.on ? 'charge a shortage to the sessions of the day, post the difference as a stock adjustment, and record money recovered.' : 'and post the difference as a stock adjustment, with what is short going to the account they pick.')}</p>
                    {shownRecView === 'count' ? <ReconcileStock /> : <ReconciliationReports key={recLinkNo} linkTo={recLink} onLinkUsed={() => setRecLink(null)} />}
                </>
            )
        }
        if (failed && !snap) return <LoadFailed onRetry={load}>{failed}</LoadFailed>
        if (!snap) return <Loading label='Loading inventory' rows={6} />
        if (tab === 'products') return <ProductsTab expected={expected.show} fit={fit} rows={rows} snap={snap} may={may} kept={keptState} ask={ask} reload={load} onOpen={(id) => { setProblem(''); setOpenPlace(''); setOpenId(id) }} onNew={() => { setProblem(''); setEditing({ start: null }) }} onCost={setCostOf} onExport={() => setMoving(true)} onPriceList={priceList} onSettings={() => setTab('units')} />
        if (tab === 'stock') return <StockTab ask={ask} snap={snap} may={may} backlog={backlog} today={today()} kept={keptState} company={companyInfo} onOpenProduct={(id, location) => { setTab('products'); setOpenPlace(location || ''); setOpenId(id) }} onTransfer={(start) => { setTransferDraft(start); setTrView('orders'); setTab('transfers') }} />
        if (tab === 'movements') return <MovementsTab ask={ask} snap={snap} backlog={backlog} today={today()} kept={keptState} may={may} act={act} busy={saving} problem={problem} setProblem={setProblem} onOpenProduct={(id) => { setTab('products'); setOpenId(id) }} onOpenReference={openReference} />
        if (tab === 'counts') {
            const switcher = <ViewSwitch label='Adjustments' items={[['past', 'Past adjustments'], ['new', 'New adjustment'], ['requests', awaiting.adjustments ? `Requests (${awaiting.adjustments} for you)` : 'Requests']]} value={adjView} onChange={setAdjView} />
            if (adjView === 'requests') return <>{switcher}<AdjustmentRequests ask={ask} act={act} busy={saving} problem={problem} setProblem={setProblem} may={may} onMovements={showMovements} onCounted={load} /></>
            if (adjView === 'past') return <>{switcher}<Postings kind='adjustments' ask={ask} snap={snap} backlog={backlog} openRef={docRef?.kind === 'adjustments' ? docRef : null} onOpenRefDone={refDone('adjustment')} onOpenProduct={(id) => { setTab('products'); setOpenId(id) }} onMovements={showMovements} actions={may.count ? <Button variant='primary' onClick={() => setAdjView('new')}>New adjustment</Button> : null} /></>
            return <>{switcher}<CountsTab fit={fit} snap={snap} may={may} minDate={minDate} kept={keptState} act={act} busy={saving} problem={problem} setProblem={setProblem} onMovements={showMovements} onSent={() => setAdjView('requests')} /></>
        }
        if (tab === 'transfers') {
            const switcher = <ViewSwitch label='Transfers' items={[['orders', waiting ? `Transfer orders (${waiting} waiting)` : 'Transfer orders'], ['earlier', 'Earlier transfers'], ...(older || trView === 'older' ? [['older', `Older requests (${older})`]] : [])]} value={trView} onChange={setTrView} />
            if (trView === 'older') return <>{switcher}<OlderRequests may={may} openKey={trOlder} onOpen={setTrOlder} onPosted={load} /></>
            if (trView === 'earlier') return <>{switcher}<p className='ux-note'>Transfers posted before transfer orders were used, rebuilt from their stock lines.</p><Postings kind='transfers' ask={ask} snap={snap} backlog={backlog} openRef={docRef?.kind === 'transfers' ? docRef : null} onOpenRefDone={refDone('transfer')} onOpenProduct={(id) => { setTab('products'); setOpenId(id) }} onMovements={showMovements} /></>
            return <>{switcher}<TransfersTab draft={transferDraft} onDraftUsed={() => setTransferDraft(null)} snap={snap} me={me} may={may} minDate={minDate} kept={{ query: tQuery, setQuery: setTQuery, filter: tFilter, setFilter: setTFilter, sort: tSort, setSort: setTSort, openId: tOpen, setOpenId: setTOpen }} ask={ask} act={act} busy={saving} problem={problem} setProblem={setProblem} onMovements={showMovements} /></>
        }
        if (tab === 'production') return <ProductionTab key={damageStart ? 'damage' : 'orders'} snap={snap} list={list} listFailed={listFailed} reloadList={loadList} may={may} minDate={minDate} kept={keptState} act={act} busy={saving} problem={problem} setProblem={setProblem} onMovements={showMovements} damageStart={damageStart} openRef={docRef?.kind === 'order' || docRef?.kind === 'note' ? docRef : null} onOpenRefDone={refDone(docRef?.kind === 'note' ? 'damage note' : 'production order')} />
        if (tab === 'corrections') return <CorrectionsTab ask={ask} linkTo={linkTo} openRun={docRef?.kind === 'correction' ? docRef.ref : runAsked} />
        if (tab === 'units') return <UnitsTab fit={fit} snap={snap} may={may} ask={ask} act={act} busy={saving} settingsLink={settingsLink} />
        return <Overview ask={ask} may={may} snap={snap} backlog={backlog} company={companyInfo} waiting={waiting} highlight={highlight} onHighlightDone={() => setHighlight(null)} places={snap.places || []} onOpenProduct={(id) => { setTab('products'); setOpenId(id) }} onOpenReference={openReference} onOpenTab={onOpenTab} onRestock={onRestock} />
    }

    return (
        <main className='ux invx'>
            <SectionHead
                title='Inventory'
                description={snap ? `${countOf(rows.length, 'product', 'products')} at ${countOf((snap.places || []).length, 'place', 'places')}.${(snap.low || []).length ? ` ${countOf(new Set(snap.low.map((l) => l.productId)).size, 'product is', 'products are')} running low.` : ''}${waiting ? ` ${countOf(waiting, 'transfer waits', 'transfers wait')} for approval.` : ''}` : 'Products, stock at each place, counts, transfers and production.'}
                actions={<>{pending ? <Button disabled={syncing} onClick={sync}><IoCloudUploadOutline /> {syncing ? 'Sending...' : `Send offline changes (${pending})`}</Button> : null}{returnTo ? <Button onClick={() => window.history.back()}><IoArrowBack /> Back to {returnTo.label}</Button> : null}{from && !open && !returnTo ? <Button onClick={back}><IoArrowBack /> Back to {from}</Button> : null}</>}
            />
            <Tabs label='Inventory sections' items={tabs} value={tab} onChange={(key) => { setProblem(''); setDamageStart(null); setDocRef(null); returnRef.current = null; setReturnTo(null); setTab(key) }} />
            {snap ? (
                <ApprovalCallout
                    module='Inventory'
                    items={[
                        { key: 'transfers', label: awaiting.transfers === 1 ? 'transfer order' : 'transfer orders', count: seesTransfers ? awaiting.transfers : 0, open: 'Open transfer orders', onOpen: () => { setProblem(''); setTab('transfers'); setTrView('orders'); setTFilter('forme') } },
                        { key: 'older', label: older === 1 ? 'older transfer request' : 'older transfer requests', count: may.approve ? older : 0, open: 'Open older requests', onOpen: () => { setProblem(''); setTab('transfers'); setTrView('older') } },
                        { key: 'production', label: awaiting.production === 1 ? 'production order' : 'production orders', count: awaiting.production, open: 'Open production orders', onOpen: () => { setProblem(''); setDamageStart(null); setProdView('orders'); setTab('production') } },
                        { key: 'damage', label: awaiting.damage === 1 ? 'write-off' : 'write-offs', count: awaiting.damage, open: 'Open damage and loss', onOpen: () => { setProblem(''); setDamageStart(null); setProdView('damage'); setTab('production') } },
                        { key: 'adjustments', label: awaiting.adjustments === 1 ? 'stock count' : 'stock counts', count: awaiting.adjustments, open: 'Open count requests', onOpen: () => { setProblem(''); setAdjView('requests'); setTab('counts') } },
                    ]}
                />
            ) : null}
            {body()}

            {open && !editing && !bomFor && snap ? (
                <ProductPanel
                    product={open} snap={snap} ask={ask} may={may} vendors={vendors} purchaseLink={purchaseLink} vendorLink={vendorLink} from={from} onBack={back}
                    place={openPlace} onAllPlaces={() => setOpenPlace('')}
                    onSales={(location, day) => {
                        // The sales behind a receipt's Sold figure: this product, at that place, from the day it came in.
                        setOpenId(null); setOpenPlace(''); setTab('movements')
                        setMoveKind('sales'); setMoveRef(''); setMoveProduct(open.i_d); setMovePlace(location || '')
                        if (backlog && day) { setMoveFrom(day); setMoveTo(today()) }
                    }}
                    onEdit={() => { setProblem(''); setEditing({ start: open }) }}
                    onDelete={() => { setProblem(''); setAsking('delete') }}
                    onBom={() => { setProblem(''); setBomFor(open) }}
                    onRestock={onRestock}
                    onCost={() => setCostOf(open.i_d)}
                    onClose={() => { setProblem(''); setOpenId(null); setOpenPlace(''); done() }}
                />
            ) : null}
            {editing && snap ? (
                <ProductForm
                    fit={fit}
                    key={editing.start?.i_d || 'new'} start={editing.form ? { ...(editing.start || {}), ...editing.form, onHand: editing.start?.onHand } : editing.start} snap={snap} vendors={vendors} busy={saving} problem={problem}
                    onSave={saveProduct}
                    onAddVendor={linkTo('business-partners', { new: 'vendor' }, HERE) ? (form) => linkTo('business-partners', { new: 'vendor' }, HERE, { draft: { start: editing.start, form } })() : undefined}
                    onImage={uploadImage} onRemoveImage={removeImage}
                    onClose={() => { setProblem(''); setEditing(null) }}
                />
            ) : null}
            {bomFor && snap ? (
                <BomForm
                    product={bomFor} bom={(snap.boms || []).find((b) => b.productId === bomFor.i_d)} snap={snap} busy={saving} problem={problem}
                    onSave={(bom) => act('inventory/saveBom', { bom }, 'The bill of materials could not be saved.', () => setBomFor(null))}
                    onRemove={() => act('inventory/removeBom', { productId: bomFor.i_d }, 'The bill of materials could not be deleted.', () => setBomFor(null))}
                    onClose={() => { setProblem(''); setBomFor(null) }}
                />
            ) : null}
            {costOf ? <CostHistory productId={costOf} ask={ask} mayFix={!!may.products} purchaseLink={purchaseLink} costLink={(no) => linkTo('landed-cost', { cost: no }, HERE)} onChanged={load} onClose={() => setCostOf(null)} /> : null}
            {asking === 'delete' && open ? (
                <Dialog title={`Delete ${nameOf(open.name, open.i_d)}?`} onClose={() => setAsking('')} onSubmit={removeProduct} footer={<><Button onClick={() => setAsking('')}>Keep it</Button><Button variant='danger' type='submit' disabled={saving}>Delete the product</Button></>}>
                    {problem ? <Notice tone='warn' title='Not deleted'>{problem}</Notice> : <p>Only a product with no stock movements, purchases, orders or bill of materials can be deleted. This cannot be undone.</p>}
                </Dialog>
            ) : null}
            {moving ? <SheetExport title='Export inventory' file={today()} choices={exportChoices} onClose={() => setMoving(false)} /> : null}
        </main>
    )
}

export default withPlace(Inventory)
