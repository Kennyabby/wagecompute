import ApprovalCallout from '../Shared/ui/ApprovalCallout'
import { useContext, useEffect, useMemo, useRef, useState } from 'react'
import { IoAdd, IoArrowBack, IoCloudUploadOutline, IoDocumentTextOutline, IoDownloadOutline, IoFunnelOutline } from 'react-icons/io5'
import ContextProvider from '../../Resources/ContextProvider'
import useOpenApproval from '../../Resources/useOpenApproval'
import { canSeeBacklog, currentDayWindow } from '../../Resources/viewWindow'
import { getQueueSummary, syncPendingChanges } from '../../Resources/offlineSync'
import { deleteFile, uploadFile } from '../../Resources/ClientServerAPIConn/API/fileCrudApi'
import ApprovalBox from '../../Resources/ApprovalBox/ApprovalBox'
import { Button, Card, Empty, Field, LoadFailed, Loading, Notice, Paged, SearchBox, SectionHead, Stat, Tabs, Tag } from '../Shared/ui/kit'
import { ApplyFilters, useDraft } from '../Shared/ui/draft'
import { takeMade, useAskedFor, useKept, useModuleLink, withPlace } from '../Shared/ui/place'
import { SortHeading, SortSelect } from '../Shared/lists/sorting'
import SheetExport from '../Shared/lists/SheetExport'
import { showDate } from '../Employees/employeeFields'
import { exportPurchaseDocumentToPDF } from '../DashView/pdfUtils'
import PurchaseReport from './PurchaseReport/PurchaseReport'
import PurchaseForm from './PurchaseForm'
import useBudgetCheck from '../Shared/budgetCheck'
import PurchasePanel from './PurchasePanel'
import PurchasePayment from './PurchasePayment'
import PurchaseInvoice from './PurchaseInvoice'
import { useVat } from '../Shared/vat'
import {
    COLUMNS, DATE_KINDS, FIRST_REQUEST_SORT, FIRST_SORT, GOODS, INVOICES, MODULE, NO_FILTERS, PAYMENTS, REQUEST_COLUMNS, SECTION, STATES,
    choicesOf, countOf, inOrder, isPurchaseRequest, keyOf, matches, money, paidBeforeTracking, purchaseRow, requestRow, stageOf, stateOf, today, whoIs,
} from './purchaseFields'
import { buysNow } from '../../Resources/locations'
import './Purchase.css'
import './PurchasePage.css'

// The list loads the last 60 days by when each purchase was recorded, as it
// always has. A start date older than that loads everything instead.
const RECENT_DAYS = 60
const recentFrom = () => new Date(Date.now() - RECENT_DAYS * 86400000).toISOString().slice(0, 10)
const NO_REQUEST_FILTERS = { state: '' }
// Admins and backlog users open on the current month, as the page always
// has. Everyone else sees today only, whatever is kept here.
const monthStart = () => { const now = new Date(); return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-01` }
const firstFilters = () => ({ ...NO_FILTERS, from: monthStart(), to: today() })
const TITLES = { purchaseOrder: 'PURCHASE ORDER', grn: 'GOODS RECEIVED NOTE', purchaseInvoice: 'PURCHASE INVOICE' }
const WAYBILL_NAME = /\.(heic|heif|pdf|jpe?g|png|webp|gif)$/i
const isHeic = (file) => /heic|heif/i.test(file.type || '') || /\.(heic|heif)$/i.test(file.name || '')

const Purchase = () => {
    const {
        storePath, server, intervalPeriod, fetchServer, posSettings, companyRecord, allowBacklogs, getSessionStart, company, getDate,
        products, getProducts, getProductsWithStock, employees, getEmployees, purchase, getPurchase, settings,
        setAlert, setAlertState, setAlertTimeout, setCurApproval, approvals, getApprovals, postApprovalUpdate,
        requestApproval, removeApproval, canApproveSection, postsDirectly, approvalWaitsForMe, isOwnApproval, setApprovalStatus, setApprovalMessage, paymentMethods, fileSrc,
    } = useContext(ContextProvider)

    const [records, setRecords] = useState(null)
    // A purchase named by a link from another module (a product's receipts,
    // the ledger) may be older than what these dates load. It is read on its
    // own and kept here, so it opens whatever dates the list is showing.
    const [linked, setLinked] = useState([])
    const [failed, setFailed] = useState('')
    const [vendors, setVendors] = useState([])
    const [paid, setPaid] = useState({ totals: {}, methods: {}, last: {} })
    const [pending, setPending] = useState(0)
    const [tab, setTab] = useKept('tab', 'purchases')
    const [query, setQuery] = useKept('query', '')
    const [filters, setFilters] = useKept('filters', firstFilters())
    const [requestFilters, setRequestFilters] = useKept('requestFilters', NO_REQUEST_FILTERS)
    const [filtersOpen, setFiltersOpen] = useKept('filtersOpen', false)
    const [sort, setSort] = useKept('sort', FIRST_SORT)
    const [requestSort, setRequestSort] = useKept('requestSort', FIRST_REQUEST_SORT)
    const [openKey, setOpenKey] = useKept('open', null)
    // A purchase half written when someone went to add its vendor.
    const [draft, setDraft] = useKept('draft', null)
    const [wantedNo, setWantedNo] = useState('')
    const [editing, setEditing] = useState(null)
    // true for a purchase owed by itself, or the invoice being paid.
    const [paying, setPaying] = useState(false)
    const [invoicing, setInvoicing] = useState(false)
    const [steps, setSteps] = useState(null)
    const { on: vatOn } = useVat()
    const [answering, setAnswering] = useState(false)
    const [moving, setMoving] = useState('') // 'export' or 'report' while that window is open
    const [saving, setSaving] = useState(false)
    const [syncing, setSyncing] = useState(false)
    const [problem, setProblem] = useState('')
    const turn = useRef(0)
    const { asked, from, back, done } = useAskedFor('purchase')
    const { asked: restock, done: doneRestock } = useAskedFor('restock')
    const linkTo = useModuleLink()
    const { guard, budgetDialog } = useBudgetCheck()

    useEffect(() => {
        storePath('purchase')
        document.title = 'Purchases | Enterprise Compute Central'
    }, [storePath])

    const ask = (path, body = {}) => fetchServer('POST', body, path, server)
    const say = (text) => { setAlertState('success'); setAlert(text); setAlertTimeout(3000) }
    const email = companyRecord?.emailid
    const admin = companyRecord?.status === 'admin'
    const held = companyRecord?.permissions || []
    const seesAll = admin || companyRecord?.access === 'admin' || held.includes('all')
    const approver = canApproveSection(MODULE, SECTION)
    // Records straight away: the final rank only. A lower rank sees and
    // approves requests but sends their own for approval.
    const postsNow = postsDirectly(MODULE, SECTION)
    // Stock on purchases is for workspace admins, as the owner decided.
    const seesStock = admin
    const mayPrint = admin || held.includes('print_purchase_doc')
    const backlog = canSeeBacklog(companyRecord, allowBacklogs)

    // Without backlog access only the current day shows (Resources/viewWindow.js).
    const window_ = backlog ? { start: filters.from, end: filters.to } : currentDayWindow(getSessionStart)
    // Which date the From and To dates go by. Saved filters from before this
    // choice existed have none, so they go by the order date.
    const dateBy = DATE_KINDS.some((kind) => kind.key === filters.dateBy) ? filters.dateBy : 'date'
    // Goods received or paid in these dates may belong to an older order, so
    // going by those dates loads every purchase.
    const wide = backlog && !!filters.from && (filters.from < recentFrom() || dateBy !== 'date')

    const load = async () => {
        const name = company || window.localStorage.getItem('sessn-cmp')
        if (!name) return
        const mine = turn.current + 1
        turn.current = mine
        const resp = await ask('getDocsDetails', {
            database: name, collection: 'Purchase',
            prop: wide ? {} : { createdAt: { $gte: Date.now() - RECENT_DAYS * 86400000 } },
        })
        if (turn.current !== mine) return
        if (resp?.err || !Array.isArray(resp?.record)) setFailed(resp?.mess || 'Purchases could not be loaded. Check the connection and try again.')
        else { setRecords(resp.record); setFailed('') }
    }
    // Paid totals live in VendorPayments. Grouped by purchase and method so a
    // split payment shows what each method paid.
    const loadPaid = async () => {
        const name = company || window.localStorage.getItem('sessn-cmp')
        if (!name) return
        const resp = await ask('aggregateDocs', {
            database: name, collection: 'VendorPayments',
            prop: [
                { $match: { sourceCollection: 'Purchase' } },
                { $group: { _id: { sourceId: '$sourceId', payPoint: '$payPoint' }, amount: { $sum: '$amount' }, last: { $max: '$postingDate' } } },
                { $group: { _id: '$_id.sourceId', paid: { $sum: '$amount' }, last: { $max: '$last' }, methods: { $push: { payPoint: '$_id.payPoint', amount: '$amount' } } } },
            ],
        })
        if (resp?.err || !Array.isArray(resp?.record)) return
        const totals = {}
        const methods = {}
        const last = {}
        resp.record.forEach((row) => { totals[row._id] = Number(row.paid) || 0; methods[row._id] = (row.methods || []).filter((entry) => entry?.payPoint); last[row._id] = row.last || '' })
        setPaid({ totals, methods, last })
    }
    // Read on its own and tried once more, so a slow stock count elsewhere
    // never leaves the vendor list empty.
    const loadVendors = async (attempt = 1) => {
        const name = company || window.localStorage.getItem('sessn-cmp')
        if (!name) return
        const resp = await ask('getDocsDetails', { database: name, collection: 'Vendors' })
        if (!resp?.err && Array.isArray(resp?.record)) { setVendors(resp.record); return }
        if (attempt < 2) setTimeout(() => loadVendors(attempt + 1), 1500)
    }
    const loadSteps = async () => {
        const resp = await ask('purchase/steps/setup')
        if (resp?.ok) setSteps(resp)
    }
    // Asked again when an admin changes the steps.
    const stepSetting = JSON.stringify((settings || []).find((setting) => setting.name === 'purchaseSteps') || null)
    useEffect(() => { if (company) loadSteps() }, [company, stepSetting]) // eslint-disable-line react-hooks/exhaustive-deps
    const countPending = async () => {
        const name = company || window.localStorage.getItem('sessn-cmp')
        if (!name || !email) return
        try { setPending((await getQueueSummary(name, email)).pending || 0) } catch { setPending(0) }
    }

    // Again when someone else changes a purchase: the live update changes `purchase`.
    useEffect(() => {
        if (company) load()
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [company, purchase, wide])
    useEffect(() => {
        const name = company || window.localStorage.getItem('sessn-cmp')
        if (!name) return undefined
        const refresh = () => {
            loadVendors()
            loadPaid()
            countPending()
            getApprovals(name, companyRecord)
            getEmployees(name, companyRecord)
            if (products.length) getProductsWithStock(name, products)
        }
        refresh()
        const timer = setInterval(() => { refresh(); load() }, intervalPeriod)
        return () => clearInterval(timer)
        // The helpers are remade on every render; these are what it depends on.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [company, intervalPeriod])
    useEffect(() => {
        if (!products.length && company) getProducts(company)
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [products.length, company])

    // Posted by the server the moment it was finally approved (Settings,
    // Approval Rules), so it shows up straight away.
    useEffect(() => {
        const refresh = (event) => {
            if (event.detail?.module !== MODULE) return
            load()
            getApprovals(company, companyRecord)
        }
        window.addEventListener('wc:approval-auto-posted', refresh)
        return () => window.removeEventListener('wc:approval-auto-posted', refresh)
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [company, companyRecord])
    // Back from adding a vendor: the purchase being written opens again as it
    // was, with the new vendor chosen.
    useEffect(() => {
        if (!draft?.start) return
        const made = takeMade('vendor')
        setEditing({ mode: 'new', previous: draft.previous || null, start: made ? { ...draft.start, fields: { ...draft.start.fields, vendorId: String(made._id) } } : draft.start })
        setDraft(null)
        // Once, on coming back.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [])
    useOpenApproval(MODULE, (approval) => { setTab('requests'); setOpenKey(`r:${approval.createdAt}`) })
    useEffect(() => () => setCurApproval(null), []) // eslint-disable-line react-hooks/exhaustive-deps

    const settingOf = (name) => (settings || []).find((setting) => setting.name === name) || {}
    const uoms = useMemo(() => settingOf('uom').mearsures || [], [settings]) // eslint-disable-line react-hooks/exhaustive-deps

    // From Inventory's restock button: a new request with what is running low.
    // Each item is productId~place~quantity in base units~vendorId. The form
    // lists one category at a time, so the first product's category is used.
    useEffect(() => {
        if (!restock || !products.length) return
        const wanted = restock.split('|').map((part) => part.split('~').map((bit) => { try { return decodeURIComponent(bit) } catch (error) { return '' } }))
            .map(([productId, location, quantity, vendorId]) => ({ productId, location, quantity: Number(quantity) || 1, vendorId }))
            .filter((w) => products.some((p) => p.i_d === w.productId))
        doneRestock()
        if (!wanted.length) return
        const first = products.find((p) => p.i_d === wanted[0].productId)
        const lines = wanted
            .map((w) => ({ ...w, product: products.find((p) => p.i_d === w.productId) }))
            .filter((w) => keyOf(w.product.category) === keyOf(first.category))
            .map((w) => {
                const multiple = Number(uoms.find((entry) => keyOf(entry.code) === keyOf(w.product.purchaseUom))?.multiple) || 1
                const quantity = Math.ceil(w.quantity / multiple)
                return { productId: w.productId, quantity, baseQuantity: quantity * multiple }
            })
        setTab('purchases')
        setEditing({ mode: 'new', start: { fields: { itemCategory: first.category || '', location: locations.includes(wanted[0].location) ? wanted[0].location : defaultLocation, ...(wanted[0].vendorId ? { vendorId: wanted[0].vendorId } : {}) }, lines } })
        // Once, when the request arrives and the products are there.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [restock, products.length])
    const categories = useMemo(() => settingOf('product_categories').categories || [], [settings]) // eslint-disable-line react-hooks/exhaustive-deps
    const warehouses = useMemo(() => settingOf('warehouses').warehouses || [], [settings]) // eslint-disable-line react-hooks/exhaustive-deps
    const defaultLocation = warehouses.find((entry) => entry.purchase)?.name || ''
    const locations = warehouses.filter(buysNow).map((entry) => entry.name)
    const activePos = (posSettings?.posSettings || []).find((entry) => entry.active)
    const departments = activePos?.type === 'restaurant' ? ['Bar', 'Kitchen'] : ['Purchase']
    // A method with no module list is offered everywhere, as Settings has always treated it.
    const methods = (paymentMethods || []).filter((method) => !Array.isArray(method.modules) || method.modules.includes('purchase'))

    const withLinked = useMemo(() => (records ? [...records, ...linked.filter((one) => !records.some((record) => record.createdAt === one.createdAt))] : null), [records, linked])
    const allRows = useMemo(() => (withLinked || []).map((record) => purchaseRow(record, { paidTotals: paid.totals, paidLast: paid.last, employees, categories })), [withLinked, paid, employees, categories])
    const inRange = (date) => (!window_.start || date >= window_.start) && (!window_.end || date <= window_.end)
    const dated = useMemo(() => allRows.filter((row) => inRange(row[dateBy])), [allRows, dateBy, window_.start, window_.end]) // eslint-disable-line react-hooks/exhaustive-deps
    const words = keyOf(query).split(/\s+/).filter(Boolean)
    const rows = useMemo(() => inOrder(dated.filter((row) => (
        (!filters.vendor || row.vendor === filters.vendor) && (!filters.department || row.department === filters.department)
        && (!filters.category || row.category === filters.category) && (!filters.handler || row.handler === filters.handler)
        && (!filters.goods || row.goods === filters.goods) && (!filters.invoice || row.invoice === filters.invoice) && (!filters.payment || row.payment === filters.payment)
        && matches(row, words)
    )), sort), [dated, filters, query, sort]) // eslint-disable-line react-hooks/exhaustive-deps

    const visibleRequests = useMemo(() => (approvals || []).filter(isPurchaseRequest)
        // Anyone here may know a request is waiting. The rest is for whoever
        // sent it and whoever can act on it.
        .filter((approval) => stateOf(approval).key === 'waiting' || seesAll || approver || isOwnApproval(approval))
        .map((approval) => requestRow(approval, { employees, categories })),
    // isOwnApproval only reads the signed-in person.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [approvals, seesAll, approver, email, employees, categories])
    const requestRows = useMemo(() => {
        const { key, down } = requestSort
        return visibleRequests
            // Waiting for you shows every one, whatever the dates, so none is missed.
            .filter((row) => (requestFilters.state === 'forme' || inRange(row.date)) && (!requestFilters.state || (requestFilters.state === 'forme' ? !!approvalWaitsForMe?.(row.approval) : row.state === requestFilters.state))
                && (!filters.vendor || row.vendor === filters.vendor) && (!filters.department || row.department === filters.department) && matches(row, words))
            .sort((a, b) => { const order = typeof a[key] === 'number' ? a[key] - b[key] : String(a[key]).localeCompare(String(b[key]), undefined, { numeric: true }); return (down ? -order : order) || b.createdAt - a.createdAt })
    }, [visibleRequests, requestFilters, filters.vendor, filters.department, query, requestSort, window_.start, window_.end]) // eslint-disable-line react-hooks/exhaustive-deps

    // A link from another module names the purchase by its number or createdAt.
    useEffect(() => {
        if (!asked || !records) return
        const found = allRows.find((row) => row.id === asked || String(row.createdAt) === String(asked))
        setTab('purchases')
        if (found) { setOpenKey(found.key); return undefined }
        let gone = false
        const name = company || window.localStorage.getItem('sessn-cmp')
        const at = Number(asked)
        ask('getDocsDetails', { database: name, collection: 'Purchase', prop: Number.isFinite(at) && at > 0 ? { createdAt: at } : { documentNo: String(asked) } }).then((resp) => {
            if (gone) return
            const record = Array.isArray(resp?.record) ? resp.record[0] : null
            if (record) setLinked((was) => [...was.filter((one) => one.createdAt !== record.createdAt), record])
            setOpenKey(`p:${record ? record.createdAt : asked}`)
        })
        return () => { gone = true }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [asked, !!records])
    // After posting a request the new purchase is opened once it has loaded.
    useEffect(() => {
        if (!wantedNo) return
        const found = allRows.find((row) => row.id === wantedNo)
        if (found) { setOpenKey(found.key); setWantedNo('') }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [wantedNo, allRows])

    const openRow = !openKey ? null : openKey.startsWith('r:')
        ? visibleRequests.find((row) => row.key === openKey) || null
        : allRows.find((row) => row.key === openKey) || null
    const missing = !!openKey && !openRow && (openKey.startsWith('r:') || !!records)
    const request = openRow?.approval || null
    const record = openRow?.record || null

    // A part of an order from before the dates shown is read on its own.
    const openPart = async (part) => {
        const resp = await ask('getDocsDetails', { database: company, collection: 'Purchase', prop: { createdAt: part.createdAt } })
        const found = Array.isArray(resp?.record) ? resp.record[0] : null
        if (found) setLinked((was) => [...was.filter((one) => one.createdAt !== found.createdAt), found])
        setOpenKey(`p:${part.createdAt}`)
    }
    const open = (row) => { setProblem(''); setOpenKey(row.key) }
    const close = () => { setProblem(''); setOpenKey(null); setPaying(false); setInvoicing(false); setAnswering(false); done() }
    const changed = async () => { getPurchase(company); getApprovals(company, companyRecord); loadPaid(); await load() }
    const during = async (work) => {
        if (saving) return
        setSaving(true)
        setProblem('')
        let problemWith
        try { problemWith = await work() } catch (error) { problemWith = error?.message || 'Something went wrong. Check the connection and try again.' }
        setSaving(false)
        if (problemWith) setProblem(problemWith)
    }
    // New costs feed the products' cost and, where Settings says so, their prices.
    const costs = async (lines) => {
        const resp = await ask('updateProductCost', { collection: 'ProductCostLogs', markUp: activePos?.useMarkUp || false, markUpValue: 30, prop: lines.map((line) => line.productId) })
        if (!resp?.err) getProducts(company)
        if (products.length) getProductsWithStock(company, products)
    }

    const loadLines = async (row) => {
        if (row.approval) return row.approval.data?.validEntries || []
        const found = row.record
        if (stageOf(found) !== 'posted') return found.data?.validEntries || []
        if (!found.productsRef) return []
        const resp = await ask('getDocsDetails', { database: company, collection: 'InventoryTransactions', prop: { createdAt: found.productsRef } })
        if (resp?.err || !Array.isArray(resp?.record)) throw new Error(resp?.mess || 'The products could not be loaded. Check the connection and try again.')
        // Older receipts also wrote a transfer from the purchase location to
        // where the goods went. Those legs are left out by their kind, not by
        // today's warehouse settings, so changing the settings leaves old
        // purchases as they were.
        return resp.record.filter((line) => !/transfer/i.test(String(line.documentType || '')) && Number(line.baseQuantity) > 0)
    }

    const loadTrack = async (row) => {
        const resp = await ask('purchase/lineTrack', { purchaseCreatedAt: row.record.createdAt })
        if (resp?.err || !resp?.ok) throw new Error(resp?.mess || 'The stock could not be worked out. Check the connection and try again.')
        return resp
    }
    const loadMoves = async (row, productId) => {
        const resp = await ask('purchase/lineMoves', { purchaseCreatedAt: row.record.createdAt, productId })
        if (resp?.err || !resp?.ok) throw new Error(resp?.mess || 'The stock changes could not be loaded. Check the connection and try again.')
        return resp
    }
    const send = async ({ fields, lines, date }, previous) => {
        const createdAt = Date.now()
        const resp = await guard((extra) => requestApproval(company, MODULE, SECTION, {
            data: { purchaseFields: fields, validEntries: lines, ...extra }, createdAt, postingDate: date, isApproval: true, handlerId: email,
            messages: previous ? [...(Array.isArray(previous.messages) ? previous.messages : []), { message: previous.message, createdAt: Date.now() }] : [],
        }), `Purchase of ${money(fields.purchaseAmount)}`)
        if (!resp?.completed) return resp?.mess || 'The request could not be sent. Please try again.'
        if (previous) await removeApproval(company, MODULE, SECTION, { createdAt: previous.createdAt, postingDate: previous.postingDate })
        setEditing(null)
        setOpenKey(null)
        getApprovals(company, companyRecord)
        setTab('requests')
        say('Sent for approval. Once approved, post it to record the order.')
        return ''
    }
    const record_ = async ({ fields, lines, date }, previous) => {
        const createdAt = Date.now()
        const resp = await guard((extra) => ask('createDoc', {
            database: company, collection: 'Purchase',
            update: { ...fields, stage: 'receipt', data: { purchaseFields: fields, validEntries: lines }, postingDate: date, productsRef: createdAt, createdAt, ...extra },
        }), `Purchase of ${money(fields.purchaseAmount)}`)
        if (resp?.err) return resp.mess || 'The purchase could not be recorded. Nothing was saved. Please try again.'
        if (previous) await removeApproval(company, MODULE, SECTION, { createdAt: previous.createdAt, postingDate: previous.postingDate })
        setEditing(null)
        setTab('purchases')
        setOpenKey(`p:${createdAt}`)
        await changed()
        say('Purchase recorded. Receive the goods from it when they arrive.')
        return ''
    }
    const receive = async ({ lines, date, keepRest, invoice }, order) => {
        const resp = await ask('purchase/postPurchaseReceipt', {
            purchaseCreatedAt: order.createdAt, entries: lines, postingDate: date, location: order.location || defaultLocation, handlerId: order.purchaseHandler, keepRest, ...(invoice ? { invoice } : {}),
        })
        if (resp?.err || !resp?.isDelivered) return resp?.mess || 'The goods could not be received. Nothing was changed. Please try again.'
        setEditing(null)
        await changed()
        costs(lines)
        if (resp.invoiceProblem) return resp.invoiceProblem
        say(`${resp.rest ? `What is left is on order as ${resp.rest.documentNo}. ` : ''}${resp.billNo ? `${resp.mess} ` : ''}Goods received on ${order.documentNo || 'the purchase'}, ${countOf(resp.count || lines.length, 'line', 'lines')}.${resp.correcting ? ' They were entered late, so the cost of anything sold or used since is being corrected. See Inventory, Cost corrections.' : ''}`)
        return ''
    }
    const save = (form) => during(() => {
        if (editing.mode === 'receive') return receive(form, editing.record)
        return postsNow ? record_(form, editing.previous) : send(form, editing.previous)
    })

    const postRequest = () => during(async () => {
        const resp = await ask('approvals/postApproved', { module: MODULE, section: SECTION, createdAt: request.createdAt })
        if (resp?.err || !resp?.posted) return resp?.mess || 'It could not be posted. Please try again.'
        setOpenKey(null)
        setTab('purchases')
        if (resp.documentNo) setWantedNo(resp.documentNo)
        await changed()
        say(`Posted as ${resp.documentNo || 'a purchase'}. Receive the goods from it when they arrive.`)
        return ''
    })
    const removeRequest = () => during(async () => {
        const resp = await removeApproval(company, MODULE, SECTION, { createdAt: request.createdAt, postingDate: request.postingDate })
        if (!resp?.completed) return resp?.mess || 'The request could not be removed. Please try again.'
        close()
        getApprovals(company, companyRecord)
        say('Request removed.')
        return ''
    })
    const pay = ({ rows: parts, date, receiptNo, notes }) => during(async () => {
        const done_ = []
        // One at a time: each payment re-adds what the purchase has been paid,
        // and two at once could both read the old figure.
        for (const part of parts) {
            // eslint-disable-next-line no-await-in-loop
            const resp = await ask('business-partners/postVendorPayment', {
                payment: { vendorId: record.vendorId, amount: part.amount, payPoint: part.payPoint, postingDate: date, receiptNo, notes, ...(paying?.billNo ? { billNo: paying.billNo } : { sourceCollection: 'Purchase', sourceId: record.createdAt }) },
            })
            if (resp?.err || !resp?.ok) {
                await changed()
                const why = resp?.mess || 'It could not be paid. Please try again.'
                return done_.length ? `${done_.map((entry) => `${money(entry.amount)} from ${entry.payPoint}`).join(' and ')} went through. The ${money(part.amount)} from ${part.payPoint} did not: ${why}` : why
            }
            done_.push(part)
        }
        setPaying(false)
        await changed()
        say(`Paid ${money(parts.reduce((sum, part) => sum + part.amount, 0))} to ${record.vendorName || record.purchaseVendor || 'the vendor'}.`)
        return ''
    })
    const loadDetail = async (row) => {
        const resp = await ask('purchase/steps/detail', { purchase: row.record.createdAt })
        if (!resp?.ok) throw new Error(resp?.mess || 'The invoices could not be loaded. Check the connection and try again.')
        return resp
    }
    const step = (path, body, failedWords, after = () => {}) => during(async () => {
        const resp = await ask(`purchase/steps/${path}`, body)
        if (!resp?.ok) return resp?.mess || failedWords
        after()
        await changed()
        if (products.length) getProductsWithStock(company, products)
        say(resp.mess)
        return ''
    })
    const postInvoice = (body) => step('invoice', body, 'The invoice could not be posted. Check the connection and try again.', () => setInvoicing(false))
    const reverseInvoice = (bill, reason) => step('reverseInvoice', { id: bill._id, reason }, 'The invoice could not be reversed. Nothing was changed.')
    const closeOrder = (reason, reopen) => step('close', { purchase: record.createdAt, reason, reopen }, 'The order could not be changed. Try again.')
    const reverse = () => during(async () => {
        const resp = await ask('purchase/reversePurchaseReceipt', { purchaseCreatedAt: record.createdAt })
        if (resp?.err || !resp?.isDelivered) return resp?.mess || 'The receipt could not be reversed. Nothing was changed. Please try again.'
        await changed()
        if (products.length) getProductsWithStock(company, products)
        say(`Receipt of ${record.documentNo || 'the purchase'} reversed. It waits for its goods again.`)
        return ''
    })
    const remove = () => during(async () => {
        const resp = await ask('removeDoc', { database: company, collection: 'Purchase', update: { createdAt: record.createdAt } })
        if (resp?.err) return resp.mess || 'It could not be deleted. Please try again.'
        const name = record.documentNo || 'The order'
        close()
        await changed()
        say(`${name} deleted.`)
        return ''
    })
    const upload = async (file) => {
        let ok = false
        await during(async () => {
            if (!(String(file.type).startsWith('image/') || file.type === 'application/pdf' || WAYBILL_NAME.test(file.name || ''))) return 'Choose a photo or a PDF. Other files cannot be used as a waybill.'
            let blob = file
            if (isHeic(file)) {
                try {
                    const { default: heic2any } = await import('heic2any')
                    blob = await heic2any({ blob: file, toType: 'image/jpeg', quality: 0.9 })
                } catch { return 'That iPhone photo could not be turned into a JPEG. Take it again, or choose another picture.' }
            }
            const sent = await uploadFile(blob, `${company}/Purchase Waybills`, record.createdAt, company, 'Purchase', server)
            if (sent?.mess || !sent?.downloadLink) return sent?.mess || 'The waybill could not be uploaded. Please try again.'
            const resp = await ask('updateOneDoc', {
                database: company, collection: 'Purchase',
                prop: [{ createdAt: record.createdAt }, { waybillImgId: sent.imgId, waybillViewLink: sent.viewLink, waybillDownloadLink: sent.downloadLink, waybillLastUploadedBy: email }],
            })
            if (!resp?.updated) return resp?.mess || 'The picture was uploaded, and could not be put on the purchase. Please try again.'
            ok = true
            await changed()
            say('Waybill uploaded.')
            return ''
        })
        return ok
    }
    const removeWaybill = () => during(async () => {
        const gone = await deleteFile(record.waybillImgId, server)
        if (!gone?.success) return gone?.mess || 'The waybill could not be removed. Check the connection and try again.'
        const resp = await ask('updateOneDoc', {
            database: company, collection: 'Purchase',
            prop: [{ createdAt: record.createdAt }, { waybillImgId: null, waybillViewLink: null, waybillDownloadLink: null, waybillLastDeletedBy: email }],
        })
        if (!resp?.updated) return resp?.mess || 'The picture was deleted, and the purchase still points to it. Press Remove waybill again.'
        await changed()
        say('Waybill removed.')
        return ''
    })
    const print = (type, lines) => during(async () => {
        const fields = record || { ...(request.data?.purchaseFields || {}) }
        const entries = type === 'purchaseOrder' && fields.data?.validEntries?.length ? fields.data.validEntries : lines
        const who = (login) => whoIs(employees || [], login)
        const moreFacts = record ? [
            ['Handled by', openRow.handler],
            ['Ordered', showDate(openRow.date)],
            ['Approved', openRow.approved ? `${showDate(openRow.approved)}${record.approvedBy ? ` by ${who(record.approvedBy)}` : ''}` : ''],
            ['Received', openRow.received ? `${showDate(openRow.received)}${record.receivedBy || record.updatedBy ? ` by ${who(record.receivedBy || record.updatedBy)}` : ''}` : ''],
            ['Goods went to', openRow.received ? openRow.location : ''],
        ] : [['Handled by', openRow?.handler || ''], ['Sent by', who(request?.handlerId)]]
        // A goods received note is dated by the receipt, the order by its order date.
        const purchaseDate = record ? (type === 'grn' && openRow.received ? openRow.received : openRow.date) : request?.postingDate
        const made = await exportPurchaseDocumentToPDF({
            type, title: TITLES[type], companyRecord, fields, entries, purchaseDate,
            curApproval: request ? { ...request, approvedBy: (request.approvers || []).map(who).join(', ') || who(request.approvedBy) } : request, getDate, server, fetchServer, moreFacts,
        })
        if (made !== false) say('Document downloaded.')
        return ''
    })
    const sync = async () => {
        if (syncing || !company || !email) return
        setSyncing(true)
        try {
            const results = await syncPendingChanges(company, email, fetchServer, server)
            const bad = Array.isArray(results) ? results.filter((result) => result.status === 'error').length : 0
            await changed()
            if (bad) { setAlertState('error'); setAlert(`${countOf(bad, 'change', 'changes')} could not be sent. They are tried again on their own.`); setAlertTimeout(6000) }
            else say('Offline changes sent.')
        } catch {
            setAlertState('error'); setAlert('The offline changes could not be sent. Check the connection and try again.'); setAlertTimeout(5000)
        } finally {
            setSyncing(false)
            countPending()
        }
    }

    // Dates and the filters panel wait for Apply filters; search stays instant.
    const filterDraft = useDraft({ ...filters, state: requestFilters.state })
    const onFilter = (event) => { const { name, value } = event.target; filterDraft.set(name, value) }
    const applyFilters = () => {
        const { state, ...picked } = filterDraft.draft
        if (picked.from && picked.to && picked.from > picked.to) { setAlertState('error'); setAlert('The From date is after the To date. Pick a From date on or before the To date.'); setAlertTimeout(5000); return }
        setFilters(picked)
        setRequestFilters({ state })
    }
    const asking = tab === 'requests'
    const first = firstFilters()
    const narrowed = !!query.trim() || Object.entries(filters).some(([key, value]) => (key === 'from' || key === 'to' ? backlog && value !== first[key] : key === 'dateBy' ? !!value && value !== 'date' : !!value)) || (asking && !!requestFilters.state)
    const clear = () => { setFilters(first); setRequestFilters(NO_REQUEST_FILTERS); setQuery('') }
    const waitingGoods = dated.filter((row) => row.goods === 'receipt')
    const waitingInvoice = dated.filter((row) => ['none', 'part'].includes(row.invoice))
    const owed = dated.reduce((sum, row) => sum + row.owed, 0)
    const bought = dated.reduce((sum, row) => sum + row.amount, 0)
    const waitingRequests = visibleRequests.filter((row) => row.state === 'waiting').length
    const forMe = visibleRequests.filter((row) => approvalWaitsForMe?.(row.approval))
    const approvedRequests = visibleRequests.filter((row) => row.state === 'approved').length
    const dateWord = dateBy === 'date' ? '' : `${DATE_KINDS.find((kind) => kind.key === dateBy).label.toLowerCase()} `
    const range = !backlog ? 'today' : window_.start || window_.end ? `${dateWord}from ${showDate(window_.start) || 'the start'} to ${showDate(window_.end) || 'today'}` : `in the last ${RECENT_DAYS} days`
    const handlerLink = (id) => (id ? linkTo('employees', { person: id }, 'Purchase') : undefined)
    const methodsLabel = record ? (paidBeforeTracking(record) ? 'in cash, before payments were tracked' : (paid.methods[record.createdAt] || []).map((entry) => `${entry.payPoint} ${money(entry.amount)}`).join(', ')) : ''

    const columnsShown = COLUMNS
    const exportRows = () => ({
        columns: [
            ...COLUMNS.map((column) => ({ name: column.key, heading: column.label, type: column.number ? 'number' : column.date ? 'date' : 'text' })),
            { name: 'paid', heading: 'Paid', type: 'number' }, { name: 'location', heading: 'Goods go to' }, { name: 'waybill', heading: 'Waybill' },
        ],
        rows: rows.map((row) => ({ ...row, goods: GOODS[row.goods].label, invoice: INVOICES[row.invoice].label, payment: PAYMENTS[row.payment].label, waybill: row.waybill ? 'Yes' : 'No', location: row.location || (row.goods === 'receipt' ? defaultLocation : '') })),
    })
    const exportRequests = () => ({
        columns: [...REQUEST_COLUMNS.map((column) => ({ name: column.key, heading: column.label, type: column.number ? 'number' : column.date ? 'date' : 'text' })), { name: 'category', heading: 'Category' }, { name: 'handler', heading: 'Handled by' }, { name: 'lines', heading: 'Products', type: 'number' }],
        rows: requestRows.map((row) => ({ ...row, createdAt: new Date(row.createdAt).toISOString().slice(0, 10), state: STATES[row.state].label })),
    })

    return (
        <main className='ux pur'>
            <SectionHead
                title='Purchases'
                description={records ? `${money(bought)} bought ${range}, ${money(owed)} still owed to vendors.` : 'Goods bought from vendors, from the order to the goods arriving and the vendor being paid.'}
                actions={(
                    <>
                        {asked && from ? <Button onClick={back}><IoArrowBack /> Back to {from}</Button> : null}
                        {pending ? <Button disabled={syncing} onClick={sync}><IoCloudUploadOutline /> {syncing ? 'Sending...' : `Send offline changes (${pending})`}</Button> : null}
                        <Button disabled={asking ? !requestRows.length : !rows.length} onClick={() => setMoving('export')}><IoDownloadOutline /> Export</Button>
                        {admin ? <Button disabled={!dated.length} onClick={() => setMoving('report')}><IoDocumentTextOutline /> Print report</Button> : null}
                        <Button variant='primary' onClick={() => { setProblem(''); setEditing({ mode: 'new' }) }}><IoAdd /> New purchase</Button>
                    </>
                )}
            />
            {failed && records ? <div className='ux-message'><Notice tone='warn' title='This may be out of date' action={<Button small onClick={load}>Try again</Button>}>{failed}</Notice></div> : null}
            {missing ? <div className='ux-message'><Notice tone='warn' title={openKey.startsWith('r:') ? 'That request is no longer there' : 'That purchase is not in the dates shown'} action={<Button small onClick={close}>Close</Button>}>{openKey.startsWith('r:') ? 'It may have been posted or removed.' : 'It may have been deleted, or it is older than the dates loaded. Set an earlier From date to look for it.'}</Notice></div> : null}

            <div className='ux-stats'>
                <Stat label='Bought' value={money(bought)} loading={!records} note={`${countOf(dated.length, 'purchase', 'purchases')} ${range}`} />
                <Stat label='Waiting for goods' value={countOf(waitingGoods.length, 'order', 'orders')} loading={!records} tone={waitingGoods.length ? 'warn' : ''} note={money(waitingGoods.reduce((sum, row) => sum + row.amount, 0))} onOpen={waitingGoods.length ? () => { setTab('purchases'); setFilters((current) => ({ ...current, goods: 'receipt' })); setFiltersOpen(true) } : undefined} openLabel='Show the orders waiting for goods' />
                {waitingInvoice.length || steps?.settings?.enabled ? <Stat label='Waiting for invoice' value={countOf(waitingInvoice.length, 'purchase', 'purchases')} loading={!records} tone={waitingInvoice.length ? 'warn' : ''} note='Received at the expected cost' onOpen={waitingInvoice.length ? () => { setTab('purchases'); setFilters({ ...filters, invoice: waitingInvoice.some((row) => row.invoice === 'none') ? 'none' : 'part' }); setFiltersOpen(true) } : undefined} openLabel='List them' /> : null}
                <Stat label='Still owed to vendors' value={money(owed)} loading={!records} tone={owed > 0 ? 'warn' : ''} note='For the purchases shown' onOpen={owed > 0 ? () => { setTab('purchases'); setSort({ key: 'owed', down: true }) } : undefined} openLabel='List the most owed first' />
                <Stat label='Requests' value={countOf(waitingRequests, 'waiting', 'waiting')} note={approvedRequests ? `${approvedRequests} approved, not yet posted` : 'For approval'} onOpen={visibleRequests.length ? () => setTab('requests') : undefined} openLabel='Show the requests' />
            </div>

            <ApprovalCallout
                module='Purchases'
                items={[{ key: 'requests', label: forMe.length === 1 ? 'purchase request' : 'purchase requests', count: forMe.length, open: 'Open the requests for you', onOpen: () => { setTab('requests'); setRequestFilters({ state: 'forme' }); setFiltersOpen(true) } }]}
            />
            <Tabs label='Purchases or requests' items={[{ key: 'purchases', label: `Purchases (${dated.length})` }, { key: 'requests', label: `Requests (${visibleRequests.length}${forMe.length ? `, ${forMe.length} for you` : ''})` }]} value={asking ? 'requests' : 'purchases'} onChange={(key) => setTab(key)} />
            <div className='ux-toolbar'>
                <SearchBox label={asking ? 'Search by vendor, department or sender' : 'Search by ID, vendor, department or person'} value={query} onChange={(event) => setQuery(event.target.value)} />
                {!asking ? (
                    <label className='pur-date'><span>Dates by</span>
                        <select className='ux-input' name='dateBy' aria-label='Which date the From and To dates go by' value={filterDraft.draft.dateBy || 'date'} onChange={onFilter}>
                            {DATE_KINDS.map((kind) => <option key={kind.key} value={kind.key}>{kind.label}</option>)}
                        </select>
                    </label>
                ) : null}
                <label className='pur-date' title={backlog ? undefined : 'Only today shows without backlog access.'}><span>From</span><input className='ux-input' type='date' name='from' max={filterDraft.draft.to || today()} disabled={!backlog} value={backlog ? filterDraft.draft.from : window_.start} onChange={onFilter} /></label>
                <label className='pur-date' title={backlog ? undefined : 'Only today shows without backlog access.'}><span>To</span><input className='ux-input' type='date' name='to' min={filterDraft.draft.from || undefined} max={today()} disabled={!backlog} value={backlog ? filterDraft.draft.to : window_.end} onChange={onFilter} /></label>
                <Button aria-expanded={filtersOpen} onClick={() => setFiltersOpen((was) => !was)}><IoFunnelOutline /> Filters</Button>
                {asking ? <SortSelect label='Sort requests' columns={REQUEST_COLUMNS} sort={requestSort} onSort={setRequestSort} /> : <SortSelect label='Sort purchases' columns={columnsShown} sort={sort} onSort={setSort} />}
                <ApplyFilters changed={filterDraft.changed} onApply={applyFilters} clearable={narrowed} onClear={clear} />
                <span className='ux-count' role='status'>{asking ? `${countOf(requestRows.length, 'request', 'requests')} of ${visibleRequests.length}` : `${countOf(rows.length, 'purchase', 'purchases')} of ${dated.length}`}</span>
            </div>
            {filtersOpen ? (
                <div className='ux-filters'>
                    <Field label='Vendor'>
                        <select name='vendor' value={filterDraft.draft.vendor} onChange={onFilter}>
                            <option value=''>Any vendor</option>
                            {choicesOf([...allRows, ...visibleRequests], 'vendor').map((name) => <option key={name} value={name}>{name}</option>)}
                        </select>
                    </Field>
                    <Field label='Department'>
                        <select name='department' value={filterDraft.draft.department} onChange={onFilter}>
                            <option value=''>Any department</option>
                            {choicesOf([...allRows, ...visibleRequests], 'department').map((name) => <option key={name} value={name}>{name}</option>)}
                        </select>
                    </Field>
                    {asking ? (
                        <Field label='State'>
                            <select value={filterDraft.draft.state} onChange={(event) => filterDraft.set('state', event.target.value)}>
                                <option value=''>Any state</option>
                                <option value='forme'>{`For you to approve (${forMe.length})`}</option>
                                {Object.values(STATES).map((state) => <option key={state.key} value={state.key}>{state.label}</option>)}
                            </select>
                        </Field>
                    ) : (
                        <>
                            <Field label='Category'>
                                <select name='category' value={filterDraft.draft.category} onChange={onFilter}>
                                    <option value=''>Any category</option>
                                    {choicesOf(allRows, 'category').map((name) => <option key={name} value={name}>{name}</option>)}
                                </select>
                            </Field>
                            <Field label='Handled by'>
                                <select name='handler' value={filterDraft.draft.handler} onChange={onFilter}>
                                    <option value=''>Anyone</option>
                                    {choicesOf(allRows, 'handler').map((name) => <option key={name} value={name}>{name}</option>)}
                                </select>
                            </Field>
                            <Field label='Goods'>
                                <select name='goods' value={filterDraft.draft.goods} onChange={onFilter}>
                                    <option value=''>Either</option>
                                    {Object.entries(GOODS).map(([key, { label }]) => <option key={key} value={key}>{label}</option>)}
                                </select>
                            </Field>
                            <Field label='Invoice'>
                                <select name='invoice' value={filterDraft.draft.invoice || ''} onChange={onFilter}>
                                    <option value=''>Any</option>
                                    {Object.entries(INVOICES).map(([key, { label }]) => <option key={key} value={key}>{label}</option>)}
                                </select>
                            </Field>
                            <Field label='Payment'>
                                <select name='payment' value={filterDraft.draft.payment} onChange={onFilter}>
                                    <option value=''>Any</option>
                                    {Object.entries(PAYMENTS).map(([key, { label }]) => <option key={key} value={key}>{label}</option>)}
                                </select>
                            </Field>
                        </>
                    )}
                </div>
            ) : null}

            <Card flush>
                {asking ? (
                    !requestRows.length ? <Empty title={narrowed ? 'Nothing matches' : 'No requests'}>{narrowed ? 'Try another word or fewer filters.' : approver ? 'Purchases sent for approval show here.' : 'A new purchase is sent here for approval first.'}</Empty> : (
                        <Paged rows={requestRows} label='requests' keepAs='requests' resetKey={`${query}|${Object.values(filters).join('|')}|${requestFilters.state}|${requestSort.key}|${requestSort.down}`}>{(page) => (
                            <table className='ux-table'>
                                <thead><tr>{REQUEST_COLUMNS.map((column) => <SortHeading key={column.key} column={column} sort={requestSort} onSort={setRequestSort} className={column.number ? 'is-number' : undefined} />)}</tr></thead>
                                <tbody>
                                    {page.map((row) => {
                                        const state = stateOf(row.approval)
                                        return (
                                            <tr key={row.key} className={`is-link${openKey === row.key ? ' is-selected' : ''}`} onClick={() => open(row)}>
                                                <td data-label='Sent' className='ux-date'>{showDate(row.createdAt)}</td>
                                                <td data-label='Date' className='ux-date'>{showDate(row.date) || '-'}</td>
                                                <td><button type='button' className='ux-row-button'>{row.vendor || 'No vendor'}</button><span className='pur-sub'>{countOf(row.lines, 'product', 'products')}{row.category ? `, ${row.category}` : ''}</span></td>
                                                <td data-label='Department'>{row.department || '-'}</td>
                                                <td data-label='Amount' className='is-number'>{money(row.amount)}</td>
                                                <td data-label='Sent by'>{whoIs(employees || [], row.sentBy) || '-'}</td>
                                                <td data-label='State'><span className='pur-tags'><Tag tone={state.tone}>{state.label}</Tag>{state.key === 'waiting' && row.approval.approvers?.length ? <Tag tone='info'>Verified once</Tag> : null}</span></td>
                                            </tr>
                                        )
                                    })}
                                </tbody>
                            </table>
                        )}</Paged>
                    )
                ) : !records && failed ? <LoadFailed onRetry={() => { setFailed(''); load() }}>{failed}</LoadFailed>
                    : !records ? <Loading label='Loading purchases' rows={6} />
                        : !rows.length ? (
                            <Empty title={narrowed ? 'Nothing matches' : 'No purchases yet'}>
                                {narrowed ? 'Try another word or fewer filters.' : backlog ? `Nothing was ${{ date: 'recorded', approved: 'approved', received: 'received', paidOn: 'paid' }[dateBy]} ${range.replace(dateWord, '')}. Press New purchase to record one, or set an earlier From date.` : 'Nothing was recorded today. Press New purchase to record one.'}
                                {narrowed ? <div className='att-more'><Button small onClick={clear}>Clear search and filters</Button></div> : null}
                            </Empty>
                        ) : (
                            <Paged rows={rows} label='purchases' keepAs='list' resetKey={`${query}|${Object.values(filters).join('|')}|${sort.key}|${sort.down}`}>{(page) => (
                                <table className='ux-table'>
                                    <thead><tr>{columnsShown.map((column) => <SortHeading key={column.key} column={column} sort={sort} onSort={setSort} className={column.number ? 'is-number' : undefined} />)}</tr></thead>
                                    <tbody>
                                        {page.map((row) => (
                                            <tr key={row.key} className={`is-link${openKey === row.key ? ' is-selected' : ''}`} onClick={() => open(row)}>
                                                <td data-label='ID' className='ux-id'>{row.id || '-'}</td>
                                                <td data-label='Ordered' className='ux-date'>{showDate(row.date) || '-'}</td>
                                                <td data-label='Approved' className='ux-date'>{showDate(row.approved) || '-'}</td>
                                                <td data-label='Received' className='ux-date'>{row.received ? showDate(row.received) : 'Not yet'}</td>
                                                <td data-label='Last paid' className='ux-date'>{row.paidOn ? showDate(row.paidOn) : row.payment === 'none' ? '-' : 'Not yet'}</td>
                                                <td><button type='button' className='ux-row-button'>{row.vendor || 'No vendor'}</button></td>
                                                <td data-label='Department'>{row.department || '-'}</td>
                                                <td data-label='Category'>{row.category || 'Every category'}</td>
                                                <td data-label='Handled by'>{row.handler || '-'}</td>
                                                <td data-label='Amount' className='is-number'>{money(row.amount)}</td>
                                                <td data-label='Still owed to vendor' className='is-number'>{row.payment === 'none' ? '-' : money(row.owed)}</td>
                                                <td data-label='Goods'><Tag tone={GOODS[row.goods].tone}>{GOODS[row.goods].label}</Tag></td>
                                                <td data-label='Invoice'><Tag tone={INVOICES[row.invoice].tone}>{INVOICES[row.invoice].label}</Tag></td>
                                                <td data-label='Payment'><Tag tone={PAYMENTS[row.payment].tone}>{PAYMENTS[row.payment].label}</Tag></td>
                                            </tr>
                                        ))}
                                    </tbody>
                                </table>
                            )}</Paged>
                        )}
            </Card>

            {openRow && !editing ? (
                <PurchasePanel
                    key={openRow.key}
                    row={openRow}
                    loadLines={loadLines}
                    loadTrack={loadTrack}
                    loadMoves={loadMoves}
                    onReconcile={linkTo('inventory', { tab: 'reconcile' }, 'Purchase', null, ['reconcile_inventory'])}
                    products={products}
                    uoms={uoms}
                    fileSrc={fileSrc}
                    admin={admin}
                    approver={approver}
                    mine={!!request && isOwnApproval(request)}
                    seesStock={seesStock}
                    mayPrint={mayPrint}
                    methodsLabel={methodsLabel}
                    handlerLink={handlerLink}
                    vendorLink={(id) => linkTo('business-partners', { vendor: id }, 'Purchase')}
                    productLink={(id) => (id ? linkTo('inventory', { product: id }, 'Purchase') : undefined)}
                    whoIs={(login) => whoIs(employees || [], login)}
                    from={asked ? from : ''}
                    onBack={back}
                    busy={saving}
                    problem={paying || invoicing ? '' : problem}
                    steps={steps}
                    loadDetail={loadDetail}
                    billLink={(number) => linkTo('business-partners', { doc: number }, 'Purchase')}
                    onInvoice={() => { setProblem(''); setInvoicing(true) }}
                    onReverseInvoice={reverseInvoice}
                    onCloseOrder={closeOrder}
                    onOpenPart={(part) => { setProblem(''); if (!allRows.some((row) => row.createdAt === part.createdAt)) openPart(part); else setOpenKey(`p:${part.createdAt}`) }}
                    onReceive={() => { setProblem(''); setEditing({ mode: 'receive', record }) }}
                    onPay={(bill) => { setProblem(''); setPaying(bill?.billNo ? bill : true) }}
                    onReverse={reverse}
                    onDelete={remove}
                    onPrint={print}
                    onUpload={upload}
                    onRemoveWaybill={removeWaybill}
                    onApprove={() => { setProblem(''); setApprovalStatus(true); setApprovalMessage(''); setAnswering(true) }}
                    onPost={postRequest}
                    onResend={() => { setProblem(''); setEditing({ mode: 'new', previous: request, start: { fields: request.data?.purchaseFields || {}, lines: request.data?.validEntries || [], date: request.postingDate } }) }}
                    onRemoveRequest={removeRequest}
                    onClose={close}
                />
            ) : null}
            {budgetDialog}
            {editing ? (
                <PurchaseForm
                    mode={editing.mode}
                    record={editing.record || null}
                    start={editing.start || null}
                    tracksExpiry={!!settingOf('stockControl').expiryTracking}
                    approver={postsNow}
                    steps={steps}
                    vatOn={vatOn}
                    admin={admin}
                    seesStock={seesStock}
                    departments={departments}
                    vendors={vendors}
                    employees={employees || []}
                    categories={categories}
                    locations={locations}
                    defaultLocation={defaultLocation}
                    uoms={uoms}
                    products={products}
                    busy={saving}
                    problem={problem}
                    onSave={save}
                    onClose={() => { setProblem(''); setEditing(null) }}
                    onAddVendor={linkTo('business-partners', { new: 'vendor' }, 'Purchase') ? (form) => linkTo('business-partners', { new: 'vendor' }, 'Purchase', { draft: { previous: editing.previous || null, start: form } })() : undefined}
                    onSetLocations={admin ? linkTo('settings', {}, 'Purchase') : undefined}
                />
            ) : null}
            {paying && record ? (
                <PurchasePayment record={record} bill={paying.billNo ? paying : null} owed={paying.billNo ? paying.owed : openRow.owed} methods={methods} minDate={backlog ? '' : currentDayWindow(getSessionStart).start} busy={saving} problem={problem} onPay={pay} onClose={() => { if (!saving) { setPaying(false); setProblem('') } }} />
            ) : null}
            {invoicing && record ? <PurchaseInvoice record={record} ask={ask} vatOn={vatOn} minDate={backlog ? '' : currentDayWindow(getSessionStart).start} busy={saving} problem={problem} onPost={postInvoice} onClose={() => { setProblem(''); setInvoicing(false) }} /> : null}
            {answering && request ? (
                <ApprovalBox
                    module={MODULE}
                    section={SECTION}
                    title={`Approve or reject the purchase from ${openRow.vendor || 'this vendor'}`}
                    details={[['Vendor', openRow.vendor], ['Amount', money(openRow.amount)], ['Products', String(openRow.lines)], ['Sent by', openRow.sentBy], ['Date', showDate(openRow.date)]]}
                    waits
                    busy={saving}
                    postApprovalUpdate={() => during(async () => { await postApprovalUpdate(company, MODULE, SECTION, request); setAnswering(false); getApprovals(company, companyRecord); return '' })}
                    onClose={() => { if (!saving) setAnswering(false) }}
                />
            ) : null}
            {moving === 'export' ? (
                <SheetExport
                    title={asking ? 'Export purchase requests' : 'Export purchases'}
                    file={today()}
                    choices={asking
                        ? [{ key: 'requests', sheet: 'Purchase requests', label: 'The requests on screen', note: `${countOf(requestRows.length, 'request', 'requests')}, as filtered on screen.`, make: exportRequests }]
                        : [{ key: 'shown', sheet: 'Purchases', label: 'The purchases on screen', note: `${countOf(rows.length, 'purchase', 'purchases')}, as filtered on screen. Open a purchase to download its documents.`, make: exportRows }]}
                    onClose={() => setMoving('')}
                />
            ) : null}
            {moving === 'report' ? (
                <PurchaseReport
                    reportPurchases={[...rows].map((row) => row.record).sort((a, b) => String(b.postingDate).localeCompare(String(a.postingDate)))}
                    multiple
                    fromDate={window_.start || [...rows].map((row) => row.date).sort()[0] || today()}
                    toDate={window_.end || today()}
                    setShowReport={(value) => { if (!value) setMoving('') }}
                />
            ) : null}
        </main>
    )
}

export default withPlace(Purchase)
