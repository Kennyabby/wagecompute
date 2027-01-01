import { useContext, useEffect, useMemo, useRef, useState } from 'react'
import { IoAdd, IoArrowBack, IoDownloadOutline, IoFunnelOutline, IoLinkOutline } from 'react-icons/io5'
import ContextProvider from '../../Resources/ContextProvider'
import { canSeeBacklog, currentDayWindow } from '../../Resources/viewWindow'
import { sellsNow } from '../../Resources/locations'
import { deleteFile, uploadFile } from '../../Resources/ClientServerAPIConn/API/fileCrudApi'
import { Button, Card, Dialog, Empty, Field, LoadFailed, Loading, Notice, Paged, SearchBox, SectionHead, Stat, Tabs, Tag } from '../Shared/ui/kit'
import { handBack, useAskedFor, useKept, useModuleLink, withPlace } from '../Shared/ui/place'
import { SortHeading, SortSelect } from '../Shared/lists/sorting'
import SheetExport from '../Shared/lists/SheetExport'
import { showDate } from '../Employees/employeeFields'
import { exportPartnerDocumentToPDF } from '../DashView/pdfUtils'
import { generatePDF } from '../../utils/exportUtils'
import PartnerForm from './PartnerForm'
import PartnerPanel from './PartnerPanel'
import SalesDocForm from './SalesDocForm'
import BillForm from './BillForm'
import useBudgetCheck from '../Shared/budgetCheck'
import PaymentForm from './PaymentForm'
import DocPanel from './DocPanel'
import PartnerReports from './PartnerReports'
import { layoutOfCompany, wordFor } from '../Shared/industryLayout'
import CreditLimits from './CreditLimits'
import CreditAskDialog from './CreditAskDialog'
import { glRecordId } from '../../Resources/glLink'
import {
    BILL_COLUMNS, DOCS, FIRST_SORT, NO_DOC_FILTERS, NO_PARTNER_FILTERS, PARTNERS, PAYMENT_COLUMNS, SALES_COLUMNS, STATE_CHOICES, STATUS,
    REPORTS, accountsIn, billRow, choicesOf, countOf, inOrder, keyOf, matches, money, nameOf, paidByDocument, partnerColumns, partnerRow, paymentRow, salesRow, reportColumns, reportRows, today,
} from './partnerFields'
import './BusinessPartnersPage.css'
import { ApplyFilters, useDraft } from '../Shared/ui/draft'

const HERE = 'Customers and Vendors'
const TABS = ['customers', 'vendors', 'sales', 'bills', 'payments', 'credit', 'reports']
const TAB_OF = { customer: 'customers', vendor: 'vendors', quote: 'sales', order: 'sales', invoice: 'sales', shipment: 'sales', bill: 'bills', received: 'payments', paid: 'payments' }
// Where a General Ledger line came from, as Journals links here.
const GL_SOURCES = { SalesInvoices: 'invoice', CustomerPayments: 'received', VendorBills: 'bill', VendorPayments: 'paid' }
const PRINT_TITLES = { quote: 'SALES QUOTE', order: 'SALES ORDER', invoice: 'SALES INVOICE', shipment: 'DELIVERY NOTE', bill: 'VENDOR BILL', received: 'PAYMENT RECEIPT', paid: 'PAYMENT VOUCHER' }
const PROOF_FOLDER = 'Business Partner Payment Proofs'
const isHeic = (file) => /heic|heif/i.test(file.type || '') || /\.(heic|heif)$/i.test(file.name || '')
const EMPTY = { vendors: [], customers: [], quotes: [], orders: [], invoices: [], shipments: [], customerPayments: [], vendorBills: [], vendorPayments: [], purchases: [], customerSummaries: {}, vendorSummaries: {} }

const BusinessPartners = () => {
    const {
        server, fetchServer, storePath, company, companyRecord, centralCompany, settings, products, getProducts, paymentMethods,
        chartOfAccounts, getChartOfAccounts, intervalPeriod, allowBacklogs, getSessionStart, fileSrc, setAlert, setAlertState, setAlertTimeout,
    } = useContext(ContextProvider)

    const [snap, setSnap] = useState(null)
    const [failed, setFailed] = useState('')
    const [tab, setTab] = useKept('tab', 'customers')
    const [query, setQuery] = useKept('query', '')
    const [partnerFilters, setPartnerFilters] = useKept('partnerFilters', NO_PARTNER_FILTERS)
    const [docFilters, setDocFilters] = useKept('docFilters', NO_DOC_FILTERS)
    const [filtersOpen, setFiltersOpen] = useKept('filtersOpen', false)
    const [sorts, setSorts] = useKept('sorts', {})
    const [openKey, setOpenKey] = useKept('open', null)
    // Records opened one from another, so Back in a panel returns to the last.
    const [trail, setTrail] = useKept('trail', [])
    const [editing, setEditing] = useState(null)
    // A customer or vendor being added from inside another form.
    const [adding, setAdding] = useState(null)
    const [made, setMade] = useState({ customer: '', vendor: '' })
    const [twin, setTwin] = useState(null)
    const [asking, setAsking] = useState('')
    const [moving, setMoving] = useState(false)
    const [saving, setSaving] = useState(false)
    const [problem, setProblem] = useState('')
    // Credit limits for the list column and the customer panel
    // (customer-credit/limits). Shown only while the funds check is on.
    const [credit, setCredit] = useState(null)
    const [creditFor, setCreditFor] = useState('')
    const turn = useRef(0)
    const linkTo = useModuleLink()
    const { asked: askedNew, from, back, done } = useAskedFor('new')
    const { asked: askedVendor, done: doneVendor } = useAskedFor('vendor')
    const { asked: askedCustomer, done: doneCustomer } = useAskedFor('customer')
    const { asked: askedGl, done: doneGl } = useAskedFor('openGlSource')
    // A document by its number, such as a shipment from Inventory's stock lines.
    const { asked: askedDoc } = useAskedFor('doc')
    const linked = !!(askedNew || askedVendor || askedCustomer || askedGl || askedDoc)

    useEffect(() => {
        storePath('business-partners')
        document.title = 'Customers and Vendors | Enterprise Compute Central'
    }, [storePath])

    const ask = (path, body = {}) => fetchServer('POST', body, path, server)
    const say = (text) => { setAlertState('success'); setAlert(text); setAlertTimeout(3500) }
    const admin = companyRecord?.status === 'admin'
    const backlog = canSeeBacklog(companyRecord, allowBacklogs)
    // Without backlog access the server takes today only, so the forms do too.
    const minDate = backlog ? '' : currentDayWindow(getSessionStart).start

    const load = async () => {
        if (!company) return
        const mine = turn.current + 1
        turn.current = mine
        const [resp, limits] = await Promise.all([ask('business-partners/getSnapshot'), ask('customer-credit/limits')])
        if (turn.current !== mine) return
        // A failed credit read leaves the column and buttons off; the rest of
        // the page does not depend on it.
        setCredit(limits?.ok ? limits : null)
        if (resp?.err || !resp?.ok) { setFailed(resp?.mess || 'Customers and vendors could not be loaded. Check the connection and try again.'); return }
        setFailed('')
        setSnap(Object.fromEntries(Object.keys(EMPTY).map((key) => [key, resp[key] || EMPTY[key]])))
    }
    useEffect(() => {
        if (!company) return undefined
        load()
        const timer = setInterval(load, intervalPeriod || 60000)
        return () => clearInterval(timer)
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [company, intervalPeriod])
    useEffect(() => {
        if (company && !products?.length) getProducts(company)
        if (company && !chartOfAccounts?.length) getChartOfAccounts(company)
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [company])

    // Asked for from another page: a new vendor or customer from Purchases or
    // Expenses, or one record from a link.
    useEffect(() => {
        if (PARTNERS[askedNew]) { setProblem(''); setTwin(null); setEditing({ form: 'partner', kind: askedNew, asked: true }) }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [askedNew])
    useEffect(() => {
        if (!snap) return
        const [glType, glRaw] = String(askedGl || '').split(':')
        const glId = glRecordId(glRaw)
        const byNumber = askedDoc ? everyRow.find((row) => !PARTNERS[row.kind] && row.id === askedDoc) : null
        const key = askedVendor ? `vendor:${askedVendor}` : askedCustomer ? `customer:${askedCustomer}` : GL_SOURCES[glType] && glId ? `${GL_SOURCES[glType]}:${glId}`
            : askedDoc ? (byNumber ? byNumber.key : `shipment:${askedDoc}`) : ''
        if (!key) return
        setTab(TAB_OF[key.split(':')[0]])
        setTrail([])
        setOpenKey(key)
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [askedVendor, askedCustomer, askedGl, askedDoc, !!snap])

    const settingOf = (name) => (settings || []).find((setting) => setting?.name === name) || {}
    const sellers = useMemo(() => (settingOf('warehouses').warehouses || []).filter(sellsNow), [settings]) // eslint-disable-line react-hooks/exhaustive-deps
    const revenueAccounts = useMemo(() => accountsIn(chartOfAccounts, ['Revenue']), [chartOfAccounts])
    const costAccounts = useMemo(() => accountsIn(chartOfAccounts, ['Expenses', 'Cost of Goods Sold']), [chartOfAccounts])
    // A method with no module list is offered everywhere, as Settings has always treated it.
    const offered = (modules) => (paymentMethods || []).filter((method) => !Array.isArray(method.modules) || method.modules.some((key) => modules.includes(key)))
    const companyInfo = useMemo(() => ({
        name: companyRecord?.name || company || 'Company',
        address: companyRecord?.address || '',
        phone: companyRecord?.phone || companyRecord?.mobile || '',
        email: companyRecord?.email || companyRecord?.emailid || '',
        logoUrl: centralCompany?.logoUrl || null,
    }), [company, companyRecord, centralCompany])

    const data = snap || EMPTY
    const ctx = useMemo(() => ({
        shipments: data.shipments,
        invoices: data.invoices,
        purchases: data.purchases,
        receipts: data.customerPayments,
        vendorPayments: data.vendorPayments,
        invoicePaid: paidByDocument(data.customerPayments, 'invoiceNo'),
        billPaid: paidByDocument(data.vendorPayments, 'billNo'),
    }), [data])
    const all = useMemo(() => ({
        customers: data.customers.map((partner) => {
            const row = partnerRow('customer', partner, data.customerSummaries[partner._id])
            const limit = credit?.limits?.[partner._id] || {}
            return { ...row, creditOn: !!limit.creditOn, creditLimit: limit.creditOn ? Number(limit.creditLimit) || 0 : 0, creditWaiting: limit.waiting || '' }
        }),
        vendors: data.vendors.map((partner) => partnerRow('vendor', partner, data.vendorSummaries[partner._id])),
        sales: [
            ...data.quotes.map((doc) => salesRow('quote', doc, ctx)),
            ...data.orders.map((doc) => salesRow('order', doc, ctx)),
            ...data.invoices.map((doc) => salesRow('invoice', doc, ctx)),
            ...data.shipments.map((doc) => salesRow('shipment', doc, ctx)),
        ],
        bills: data.vendorBills.map((doc) => billRow(doc, ctx)),
        payments: [
            ...data.customerPayments.map((doc) => paymentRow('received', doc, ctx)),
            ...data.vendorPayments.map((doc) => paymentRow('paid', doc, ctx)),
        ],
    }), [data, ctx, credit])
    const everyRow = useMemo(() => [...all.customers, ...all.vendors, ...all.sales, ...all.bills, ...all.payments], [all])

    // ---------- the list on screen ----------
    const partnersTab = tab === 'customers' || tab === 'vendors'
    const creditOn = !!credit?.fundsCheck
    const customerColumns = useMemo(() => {
        const list = partnerColumns('customer')
        if (!creditOn) return list
        const at = list.findIndex((column) => column.key === 'status')
        return [...list.slice(0, at), { key: 'creditLimit', label: 'Credit limit', number: true }, ...list.slice(at)]
    }, [creditOn])
    const columns = tab === 'customers' ? customerColumns : tab === 'vendors' ? partnerColumns('vendor') : tab === 'sales' ? SALES_COLUMNS : tab === 'bills' ? BILL_COLUMNS : PAYMENT_COLUMNS
    const sort = sorts[tab] || FIRST_SORT
    const setSort = (next) => setSorts((was) => ({ ...was, [tab]: next }))
    const words = keyOf(query).split(/\s+/).filter(Boolean)
    const tabRows = all[tab] || []
    const rows = useMemo(() => {
        if (tab === 'reports') return []
        const kept = tabRows.filter((row) => {
            if (!matches(row, words)) return false
            if (partnersTab) {
                if (partnerFilters.status && row.status !== partnerFilters.status) return false
                if (partnerFilters.owing === 'owes' && !(row.balance > 0.005)) return false
                if (partnerFilters.owing === 'clear' && row.balance > 0.005) return false
                return true
            }
            if (docFilters.kind && row.kind !== docFilters.kind) return false
            if (docFilters.state && row.state !== docFilters.state) return false
            if (docFilters.partner && row.partner !== docFilters.partner) return false
            if (docFilters.method && row.method !== docFilters.method) return false
            if (docFilters.from && row.date < docFilters.from) return false
            if (docFilters.to && row.date > docFilters.to) return false
            return true
        })
        return inOrder(kept, sort)
    }, [tabRows, query, partnerFilters, docFilters, sort, tab]) // eslint-disable-line react-hooks/exhaustive-deps
    const narrowed = !!query.trim() || (partnersTab ? Object.values(partnerFilters).some(Boolean) : Object.values(docFilters).some(Boolean))
    const clear = () => { setQuery(''); setPartnerFilters(NO_PARTNER_FILTERS); setDocFilters(NO_DOC_FILTERS) }
    // The filters panel waits for Apply filters; search stays instant.
    const filterDraft = useDraft({ partner: partnerFilters, doc: docFilters })
    const onPartnerFilter = (event) => { const { name, value } = event.target; filterDraft.set('partner', { ...filterDraft.draft.partner, [name]: value }) }
    const onDocFilter = (event) => { const { name, value } = event.target; filterDraft.set('doc', { ...filterDraft.draft.doc, [name]: value }) }
    const applyFilters = () => {
        const { partner, doc } = filterDraft.draft
        if (doc.from && doc.to && doc.from > doc.to) { setAlertState('error'); setAlert('The From date is after the To date. Pick a From date on or before the To date.'); setAlertTimeout(5000); return }
        setPartnerFilters(partner)
        setDocFilters(doc)
    }
    const changeTab = (key) => { setTab(key); setDocFilters(NO_DOC_FILTERS) }

    const owedToUs = all.customers.reduce((sum, row) => sum + Math.max(0, row.balance), 0)
    const owedByUs = all.vendors.reduce((sum, row) => sum + Math.max(0, row.balance), 0)
    const openOrders = all.sales.filter((row) => row.kind === 'order' && ['open', 'toShip', 'toInvoice'].includes(row.state))
    const overdue = all.sales.filter((row) => row.state === 'overdue')

    // ---------- what is open ----------
    const openRow = openKey ? everyRow.find((row) => row.key === openKey) || null : null
    const missing = !!openKey && !!snap && !openRow
    const labelOf = (key) => {
        const row = everyRow.find((entry) => entry.key === key)
        if (!row) return 'the last record'
        return PARTNERS[row.kind] ? row.name : `${DOCS[row.kind].label} ${row.id}`.trim()
    }
    const openFresh = (key) => { setProblem(''); setTrail([]); setOpenKey(key) }
    const openFrom = (key) => { setProblem(''); if (openKey) setTrail((was) => [...was, openKey]); setOpenKey(key) }
    const stepBack = () => { setProblem(''); const last = trail[trail.length - 1]; setTrail((was) => was.slice(0, -1)); setOpenKey(last) }
    // Whichever link opened it leaves the address, so a reload does not open it again.
    const close = () => { setProblem(''); setOpenKey(null); setTrail([]); done(); doneVendor(); doneCustomer(); doneGl() }
    const openRef = (kind, number) => {
        const found = everyRow.find((row) => row.id === number && (!kind || row.kind === kind))
        if (found) { openFrom(found.key); return }
        const purchase = data.purchases.find((entry) => entry.documentNo === number || `PUR-${entry.createdAt}` === number)
        const go = purchase && linkTo('purchase', { purchase: purchase.documentNo || purchase.createdAt }, HERE)
        if (go) go()
        else setProblem(`${number} is not on this page. It may be older than what is loaded, or in a module you cannot open.`)
    }
    // Back in a panel: to the record it was opened from, or to the page that linked here.
    const panelBack = trail.length ? stepBack : linked && from ? back : undefined
    const panelFrom = trail.length ? labelOf(trail[trail.length - 1]) : linked ? from : ''

    const during = async (work) => {
        if (saving) return
        setSaving(true)
        setProblem('')
        let trouble
        try { trouble = await work() } catch (error) { trouble = error?.message || 'Something went wrong. Check the connection and try again.' }
        setSaving(false)
        if (trouble) setProblem(trouble)
    }

    // ---------- saving ----------
    const savePartner = (form, payload) => during(async () => {
        setTwin(null)
        const resp = await ask(PARTNERS[form.kind].route, { [form.kind]: payload })
        if (resp?.existing) { setTwin({ ...resp.existing, kind: form.kind }); return '' }
        if (resp?.err || !resp?.ok) return resp?.mess || 'It could not be saved. Check the connection and try again.'
        const record = resp.record
        if (form.asked) { handBack(form.kind, record); setEditing(null); back(); return '' }
        say(resp.mess || `${record.name} saved.`)
        await load()
        if (form.inside) { setAdding(null); setMade((was) => ({ ...was, [form.kind]: String(record._id) })); return '' }
        setEditing(null)
        setTab(TAB_OF[form.kind])
        openFresh(`${form.kind}:${record._id}`)
        return ''
    })
    const takeTwin = (form) => {
        if (form.asked) { handBack(form.kind, { _id: twin._id, name: twin.name }); setEditing(null); back(); return }
        if (form.inside) { setAdding(null); setMade((was) => ({ ...was, [form.kind]: String(twin._id) })) }
    }
    const openTwin = (form) => { const key = `${form.kind}:${twin._id}`; setTwin(null); setEditing(null); setAdding(null); setTab(TAB_OF[form.kind]); openFresh(key) }
    const closePartnerForm = (form) => {
        setTwin(null)
        setProblem('')
        if (form.asked) { setEditing(null); back(); return }
        if (form.inside) setAdding(null)
        else setEditing(null)
    }

    const toggleUse = (row) => during(async () => {
        const next = row.status === 'active' ? 'inactive' : 'active'
        const resp = await ask(PARTNERS[row.kind].route, { [row.kind]: { _id: row.partner._id, status: next } })
        if (resp?.err || !resp?.ok) return resp?.mess || 'It could not be changed. Check the connection and try again.'
        say(next === 'active' ? `${row.name} is in use again.` : `${row.name} is marked as no longer used.`)
        await load()
        return ''
    })
    const removePartner = (row) => during(async () => {
        const resp = await ask('business-partners/removePartner', { kind: row.kind, id: row.partner._id })
        if (resp?.err || !resp?.ok) return resp?.mess || 'It could not be deleted. Check the connection and try again.'
        say(resp.mess || `${row.name} deleted.`)
        close()
        await load()
        return ''
    })

    const saveSales = (type, document) => during(async () => {
        const resp = await ask('business-partners/upsertSalesDocument', { type, document })
        if (resp?.err || !resp?.ok) return resp?.mess || 'It could not be saved. Check the connection and try again.'
        say(resp.mess || 'Saved.')
        setEditing(null)
        await load()
        setTab('sales')
        openFrom(`${type}:${resp.record._id}`)
        return ''
    })
    const { guard, budgetDialog } = useBudgetCheck()
    const saveBill = (bill) => during(async () => {
        const resp = await guard((extra) => ask('business-partners/upsertVendorBill', { bill: { ...bill, ...extra } }), `Bill ${bill.vendorInvoiceNo || ''}`.trim())
        if (resp?.err || !resp?.ok) return resp?.mess || 'The bill could not be posted. Check the connection and try again.'
        say(resp.mess || 'Bill posted.')
        setEditing(null)
        await load()
        setTab('bills')
        openFrom(`bill:${resp.record._id}`)
        return ''
    })
    const ship = (row, postingDate) => during(async () => {
        const resp = await ask('business-partners/postSalesShipment', { orderId: row.doc._id, postingDate })
        if (resp?.err || !resp?.ok) return resp?.mess || 'The goods could not be shipped. Check the connection and try again.'
        say(resp.mess || 'Shipped.')
        await load()
        return ''
    })
    const cancelDoc = (row) => during(async () => {
        const resp = await ask('business-partners/cancelSalesDocument', { type: row.kind, id: row.doc._id })
        if (resp?.err || !resp?.ok) return resp?.mess || 'It could not be cancelled. Check the connection and try again.'
        say(resp.mess || 'Cancelled.')
        await load()
        return ''
    })
    const savePayment = (form, payment, file) => during(async () => {
        const vendor = form.kind === 'paid'
        const collection = vendor ? 'VendorPayments' : 'CustomerPayments'
        let proof = {}
        if (file) {
            let blob = file
            if (isHeic(file)) {
                try {
                    const { default: heic2any } = await import('heic2any')
                    blob = await heic2any({ blob: file, toType: 'image/jpeg', quality: 0.9 })
                } catch { return 'That iPhone photo could not be turned into a JPEG. Take it again, or choose another picture.' }
            }
            const sent = await uploadFile(blob, `${company}/${PROOF_FOLDER}`, Date.now(), company, collection, server)
            if (sent?.mess || !sent?.downloadLink) return sent?.mess || 'The proof could not be uploaded, so nothing was recorded. Try again, or record it without the proof.'
            proof = { proofImgId: sent.imgId, proofViewLink: sent.viewLink, proofDownloadLink: sent.downloadLink }
        }
        const { partnerId, ...rest } = payment
        const resp = await ask(vendor ? 'business-partners/postVendorPayment' : 'business-partners/postCustomerPayment', { payment: { ...rest, ...proof, [vendor ? 'vendorId' : 'customerId']: partnerId } })
        if (resp?.err || !resp?.ok) {
            // Nothing points at the file, so it goes rather than sitting in storage.
            if (proof.proofImgId) deleteFile(proof.proofImgId, server).catch(() => {})
            return resp?.mess || 'The payment could not be recorded. Check the connection and try again.'
        }
        say(resp.mess || 'Payment recorded.')
        setEditing(null)
        await load()
        if (resp.record?._id) { setTab('payments'); openFrom(`${form.kind}:${resp.record._id}`) }
        return ''
    })
    const migrate = () => during(async () => {
        setAsking('')
        const resp = await ask('business-partners/migrateVendors')
        if (resp?.err || !resp?.ok) return resp?.mess || 'Old purchases could not be linked. Check the connection and try again.'
        say(resp.mess || 'Old purchases linked to vendors.')
        await load()
        return ''
    })

    // ---------- printing ----------
    const printDoc = (row) => during(async () => {
        const { kind, doc } = row
        const sales = ['quote', 'order', 'invoice', 'shipment', 'received'].includes(kind)
        const facts = [
            [sales ? 'Customer' : 'Vendor', sales ? nameOf(doc.customerName, doc.customerNo) : nameOf(doc.vendorName, doc.vendorNo)],
            ['Due', kind !== 'shipment' && kind !== 'received' && kind !== 'paid' ? showDate(doc.dueDate) : ''],
            ['Made from', doc.sourceOrderNo || doc.sourceQuoteNo || ''],
            ['Their invoice number', doc.vendorInvoiceNo || ''],
            ['Paid by', kind === 'received' || kind === 'paid' ? doc.payPoint : ''],
            ['Reference', (kind === 'paid' ? doc.receiptNo : doc.reference) || ''],
            ['Status', row.stateLabel || ''],
        ]
        const madeIt = await exportPartnerDocumentToPDF({ title: doc.creditNote ? 'CREDIT NOTE' : doc.vat && kind === 'invoice' ? 'VAT INVOICE' : PRINT_TITLES[kind], companyRecord, doc, documentNo: row.id, facts, payment: kind === 'received' || kind === 'paid', server, fetchServer })
        if (madeIt !== false) say('Document downloaded.')
        return ''
    })
    const statement = (row) => during(async () => {
        const report = REPORTS.find((entry) => entry.key === (row.kind === 'customer' ? 'customer-ledger' : 'vendor-ledger'))
        const resp = await ask('business-partners/getLedger', { ...report.body, partnerId: row.partner._id, fromDate: '1970-01-01', toDate: today() })
        if (resp?.err || !resp?.ok) return resp?.mess || 'The statement could not be made. Check the connection and try again.'
        const sheet = reportColumns(report).map((column) => ({ name: column.label, reference: column.key, numeric: !!column.number, ...(column.money ? { pdfText: (value) => (value === '' || value === undefined || value === null ? '' : money(value)) } : {}) }))
        await generatePDF(reportRows(report, resp), sheet, companyInfo, `To ${today()}`, `Statement for ${nameOf(row.name, row.id)}`, { [PARTNERS[row.kind].title]: nameOf(row.name, row.id) })
        return ''
    })

    // ---------- links to other modules ----------
    const purchaseLink = (purchase) => linkTo('purchase', { purchase: purchase.documentNo || purchase.createdAt }, HERE)
    const expenseLink = (expense) => linkTo('expenses', { expense: expense.documentNo || expense.createdAt }, HERE)
    const assetLink = (asset) => linkTo('assets', { asset: String(asset._id) }, HERE)
    const loadActivity = async (kind, id) => {
        const resp = await ask('business-partners/partnerActivity', { kind, id })
        if (resp?.err || !resp?.ok) throw new Error(resp?.mess || 'Their records could not be loaded. Check the connection and try again.')
        return resp
    }

    // ---------- export ----------
    const exportRows = () => ({
        columns: columns.map((column) => ({ name: column.key, heading: column.label, type: column.number ? 'number' : column.date ? 'date' : 'text' })),
        rows: rows.map((row) => ({
            ...row,
            ...(row.status ? { status: STATUS[row.status]?.label || row.status } : {}),
            ...(row.kind && DOCS[row.kind] ? { kind: DOCS[row.kind].label } : {}),
        })),
    })

    const openDocs = (kind) => (kind === 'paid' ? all.bills : all.sales.filter((row) => row.kind === 'invoice' && row.state !== 'cancelled')).map((row) => ({ id: row.id, partnerId: row.partnerId, owed: row.owed }))
    const words_ = { customers: 'customers', vendors: 'vendors', sales: 'documents', bills: 'bills', payments: 'payments' }
    const newButton = {
        customers: <Button variant='primary' onClick={() => { setProblem(''); setTwin(null); setEditing({ form: 'partner', kind: 'customer' }) }}><IoAdd /> New customer</Button>,
        vendors: <Button variant='primary' onClick={() => { setProblem(''); setTwin(null); setEditing({ form: 'partner', kind: 'vendor' }) }}><IoAdd /> New vendor</Button>,
        sales: <Button variant='primary' onClick={() => { setProblem(''); setEditing({ form: 'sales', type: 'quote' }) }}><IoAdd /> New quote, order or invoice</Button>,
        bills: <Button variant='primary' onClick={() => { setProblem(''); setEditing({ form: 'bill' }) }}><IoAdd /> New bill</Button>,
        payments: (
            <>
                <Button onClick={() => { setProblem(''); setEditing({ form: 'payment', kind: 'paid' }) }}>Pay a vendor</Button>
                <Button variant='primary' onClick={() => { setProblem(''); setEditing({ form: 'payment', kind: 'received' }) }}><IoAdd /> Payment from a customer</Button>
            </>
        ),
    }[tab]

    const cell = (column, row) => {
        const value = row[column.key]
        if (column.key === 'status') return <Tag tone={STATUS[value]?.tone}>{STATUS[value]?.label || value}</Tag>
        if (column.key === 'stateLabel') return <Tag tone={row.tone}>{value}</Tag>
        if (column.key === 'kind') return DOCS[value]?.label || value
        if (column.key === 'creditLimit') return row.creditOn ? money(row.creditLimit) : row.creditWaiting ? <Tag tone='warn'>{`${row.creditWaiting} waiting`}</Tag> : <span className='ux-muted'>None</span>
        if (column.key === 'terms') return `${value} ${value === 1 ? 'day' : 'days'}`
        if (column.key === 'name' || column.key === 'partner') return <button type='button' className='ux-row-button'>{value || '-'}</button>
        if (column.date) return showDate(value) || '-'
        if (column.number) return money(value)
        return value || '-'
    }
    const filterChoices = (key) => choicesOf(tabRows, key)

    return (
        <main className='ux bpx'>
            <SectionHead
                title={wordFor(layoutOfCompany(centralCompany), 'business-partners', 'Customers & Vendors').replace(' & ', ' and ')}
                description={snap ? `${countOf(all.customers.length, 'customer', 'customers')} owe ${money(owedToUs)}. We owe ${countOf(all.vendors.length, 'vendor', 'vendors')} ${money(owedByUs)}.` : 'Who we sell to and buy from, their documents, payments and balances.'}
                actions={(
                    <>
                        {linked && from && !openRow && !editing ? <Button onClick={back}><IoArrowBack /> Back to {from}</Button> : null}
                        {admin && tab === 'vendors' ? <Button disabled={saving || !snap} onClick={() => setAsking('migrate')}><IoLinkOutline /> Link old purchases to vendors</Button> : null}
                        {tab !== 'reports' && tab !== 'credit' ? <Button disabled={!rows.length} onClick={() => setMoving(true)}><IoDownloadOutline /> Export</Button> : null}
                        {newButton}
                    </>
                )}
            />
            {failed && snap ? <div className='ux-message'><Notice tone='warn' title='This may be out of date' action={<Button small onClick={load}>Try again</Button>}>{failed}</Notice></div> : null}
            {problem && !openRow && !editing ? <div className='ux-message'><Notice tone='warn' title='This needs your attention' action={<Button small onClick={() => setProblem('')}>Dismiss</Button>}><span role='alert'>{problem}</span></Notice></div> : null}
            {missing ? <div className='ux-message'><Notice tone='warn' title='That record is not here' action={<Button small onClick={close}>Close</Button>}>It may have been deleted, or it belongs to another workspace.</Notice></div> : null}

            <div className='ux-stats'>
                <Stat label='Customers' value={String(all.customers.length)} loading={!snap} note={`${all.customers.filter((row) => row.status === 'active').length} in use`} onOpen={snap ? () => changeTab('customers') : undefined} openLabel='Show the customers' />
                <Stat label='Customers owe us' value={money(owedToUs)} loading={!snap} tone={overdue.length ? 'warn' : ''} note={overdue.length ? `${countOf(overdue.length, 'invoice', 'invoices')} overdue` : 'Nothing overdue'} onOpen={overdue.length ? () => { changeTab('sales'); setDocFilters({ ...NO_DOC_FILTERS, state: 'overdue' }); setFiltersOpen(true) } : undefined} openLabel='Show the overdue invoices' />
                <Stat label='We owe vendors' value={money(owedByUs)} loading={!snap} tone={owedByUs > 0 ? 'warn' : ''} note='Purchases and bills not yet paid' onOpen={owedByUs > 0 ? () => { changeTab('vendors'); setPartnerFilters({ ...NO_PARTNER_FILTERS, owing: 'owes' }); setFiltersOpen(true) } : undefined} openLabel='Show the vendors we owe' />
                <Stat label='Open sales orders' value={String(openOrders.length)} loading={!snap} note={openOrders.length ? money(openOrders.reduce((sum, row) => sum + row.amount, 0)) : 'None waiting'} onOpen={openOrders.length ? () => { changeTab('sales'); setDocFilters({ ...NO_DOC_FILTERS, kind: 'order' }); setFiltersOpen(true) } : undefined} openLabel='Show the sales orders' />
            </div>

            <Tabs
                label='What to show'
                items={TABS.map((key) => ({ key, label: key === 'reports' ? 'Reports' : key === 'credit' ? 'Credit limits' : `${{ customers: 'Customers', vendors: 'Vendors', sales: 'Sales documents', bills: 'Bills', payments: 'Payments' }[key]} (${(all[key] || []).length})` }))}
                value={tab}
                onChange={changeTab}
            />

            {tab === 'reports' ? (
                <PartnerReports ask={ask} customers={data.customers} vendors={data.vendors} companyInfo={companyInfo} onOpenRef={openRef} />
            ) : tab === 'credit' ? (
                <CreditLimits ask={ask} say={say} onChanged={load} onOpenCustomer={(id) => openFresh(`customer:${id}`)} />
            ) : (
                <>
                    <div className='ux-toolbar'>
                        <SearchBox label={partnersTab ? 'Search by name, number, contact or phone' : 'Search by number, customer or vendor'} value={query} onChange={(event) => setQuery(event.target.value)} />
                        <Button aria-expanded={filtersOpen} onClick={() => setFiltersOpen((was) => !was)}><IoFunnelOutline /> Filters</Button>
                        <SortSelect label={`Sort ${words_[tab]}`} columns={columns} sort={sort} onSort={setSort} />
                        <ApplyFilters changed={filterDraft.changed} onApply={applyFilters} clearable={narrowed} onClear={clear} />
                        <span className='ux-count' role='status'>{`${countOf(rows.length, words_[tab].replace(/s$/, ''), words_[tab])} of ${tabRows.length}`}</span>
                    </div>
                    {filtersOpen ? (
                        <div className='ux-filters'>
                            {partnersTab ? (
                                <>
                                    <Field label='Status'>
                                        <select name='status' value={filterDraft.draft.partner.status} onChange={onPartnerFilter}>
                                            <option value=''>Any</option>
                                            {Object.values(STATUS).map((entry) => <option key={entry.key} value={entry.key}>{entry.label}</option>)}
                                        </select>
                                    </Field>
                                    <Field label='Balance'>
                                        <select name='owing' value={filterDraft.draft.partner.owing} onChange={onPartnerFilter}>
                                            <option value=''>Any</option>
                                            <option value='owes'>{tab === 'customers' ? 'Still owe us' : 'We still owe'}</option>
                                            <option value='clear'>Nothing owed</option>
                                        </select>
                                    </Field>
                                </>
                            ) : (
                                <>
                                    {tab !== 'bills' ? (
                                        <Field label='Kind'>
                                            <select name='kind' value={filterDraft.draft.doc.kind} onChange={onDocFilter}>
                                                <option value=''>Any kind</option>
                                                {(tab === 'sales' ? ['quote', 'order', 'invoice', 'shipment'] : ['received', 'paid']).map((key) => <option key={key} value={key}>{DOCS[key].label}</option>)}
                                            </select>
                                        </Field>
                                    ) : null}
                                    {tab !== 'payments' ? (
                                        <Field label='State'>
                                            <select name='state' value={filterDraft.draft.doc.state} onChange={onDocFilter}>
                                                <option value=''>Any state</option>
                                                {STATE_CHOICES[tab === 'sales' ? 'sales' : 'bills'].map((entry) => <option key={entry.key} value={entry.key}>{entry.label}</option>)}
                                            </select>
                                        </Field>
                                    ) : (
                                        <Field label='Method'>
                                            <select name='method' value={filterDraft.draft.doc.method} onChange={onDocFilter}>
                                                <option value=''>Any method</option>
                                                {filterChoices('method').map((name) => <option key={name} value={name}>{name}</option>)}
                                            </select>
                                        </Field>
                                    )}
                                    <Field label={tab === 'sales' ? 'Customer' : tab === 'bills' ? 'Vendor' : 'Customer or vendor'}>
                                        <select name='partner' value={filterDraft.draft.doc.partner} onChange={onDocFilter}>
                                            <option value=''>Anyone</option>
                                            {filterChoices('partner').map((name) => <option key={name} value={name}>{name}</option>)}
                                        </select>
                                    </Field>
                                    <Field label='From'><input type='date' name='from' value={filterDraft.draft.doc.from} max={filterDraft.draft.doc.to || undefined} onChange={onDocFilter} /></Field>
                                    <Field label='To'><input type='date' name='to' value={filterDraft.draft.doc.to} min={filterDraft.draft.doc.from || undefined} onChange={onDocFilter} /></Field>
                                </>
                            )}
                        </div>
                    ) : null}

                    <Card flush>
                        {!snap && failed ? <LoadFailed onRetry={() => { setFailed(''); load() }}>{failed}</LoadFailed>
                            : !snap ? <Loading label='Loading customers and vendors' rows={6} />
                                : !rows.length ? (
                                    <Empty title={narrowed ? 'Nothing matches' : `No ${words_[tab]} yet`}>
                                        {narrowed ? 'Try another word or fewer filters.' : {
                                            customers: 'Press New customer to add the first one.',
                                            vendors: 'Press New vendor to add one. Vendors added in Purchases and Expenses show here too.',
                                            sales: 'Quotes, sales orders, invoices and shipments show here. Press New quote, order or invoice to start.',
                                            bills: 'Bills for rent, repairs and services show here. Stock bought goes through Purchases.',
                                            payments: 'Money received from customers and paid to vendors shows here, payments for purchases included.',
                                        }[tab]}
                                        {narrowed ? <div className='bpx-more'><Button small onClick={clear}>Clear search and filters</Button></div> : null}
                                    </Empty>
                                ) : (
                                    <Paged rows={rows} label={words_[tab]} keepAs={`list-${tab}`} resetKey={`${tab}|${query}|${Object.values(partnerFilters).join('|')}|${Object.values(docFilters).join('|')}|${sort.key}|${sort.down}`}>{(page) => (
                                        <table className='ux-table'>
                                            <thead><tr>{columns.map((column) => <SortHeading key={column.key} column={column} sort={sort} onSort={setSort} className={column.number ? 'is-number' : undefined} />)}</tr></thead>
                                            <tbody>
                                                {page.map((row) => (
                                                    <tr key={row.key} className={`is-link${openKey === row.key ? ' is-selected' : ''}`} onClick={() => openFresh(row.key)}>
                                                        {columns.map((column) => (
                                                            <td key={column.key} data-label={column.label} className={column.number ? 'is-number' : column.date ? 'ux-date' : column.key === 'id' ? 'ux-id' : undefined}>{cell(column, row)}</td>
                                                        ))}
                                                    </tr>
                                                ))}
                                            </tbody>
                                        </table>
                                    )}</Paged>
                                )}
                    </Card>
                </>
            )}

            {openRow && !editing && PARTNERS[openRow.kind] ? (
                <PartnerPanel
                    key={openRow.key}
                    kind={openRow.kind}
                    row={openRow}
                    loadActivity={loadActivity}
                    admin={admin}
                    busy={saving}
                    problem={problem}
                    from={panelBack ? panelFrom : ''}
                    onBack={panelBack}
                    onEdit={() => { setProblem(''); setTwin(null); setEditing({ form: 'partner', kind: openRow.kind, partner: openRow.partner }) }}
                    onNewDoc={(type) => { setProblem(''); setEditing(type === 'bill' ? { form: 'bill', vendorId: openRow.partner._id } : { form: 'sales', type, customerId: openRow.partner._id }) }}
                    onPayment={() => { setProblem(''); setEditing({ form: 'payment', kind: openRow.kind === 'vendor' ? 'paid' : 'received', partnerId: openRow.partner._id }) }}
                    onOpenDoc={(kind, doc) => openFrom(`${kind}:${doc._id}`)}
                    purchaseLink={purchaseLink}
                    expenseLink={expenseLink}
                    assetLink={assetLink}
                    credit={openRow.kind === 'customer' && creditOn ? { on: openRow.creditOn, limit: openRow.creditLimit, waiting: openRow.creditWaiting, final: !!credit.final, mayAsk: !!credit.mayAsk } : null}
                    onCredit={() => setCreditFor(openRow.partner._id)}
                    onStatement={() => statement(openRow)}
                    onToggleUse={() => toggleUse(openRow)}
                    onDelete={() => setAsking('delete')}
                    onClose={close}
                />
            ) : null}
            {openRow && !editing && !PARTNERS[openRow.kind] ? (
                <DocPanel
                    key={openRow.key}
                    row={openRow}
                    ctx={ctx}
                    mayPrint
                    minDate={minDate}
                    busy={saving}
                    problem={problem}
                    from={panelBack ? panelFrom : ''}
                    fileSrc={fileSrc}
                    onBack={panelBack}
                    onOpenPartner={(kind, id) => openFrom(`${kind}:${id}`)}
                    onOpenRef={openRef}
                    onOpenPricing={(requestNo) => linkTo('price-lists', { pricingRequest: requestNo }, HERE)}
                    onEdit={() => { setProblem(''); setEditing({ form: 'sales', type: openRow.kind, doc: openRow.doc }) }}
                    onMake={(type) => { setProblem(''); setEditing({ form: 'sales', type, source: { kind: openRow.kind, doc: openRow.doc } }) }}
                    onShip={(date) => ship(openRow, date)}
                    onCancel={() => cancelDoc(openRow)}
                    onPay={() => { setProblem(''); setEditing({ form: 'payment', kind: openRow.kind === 'bill' ? 'paid' : 'received', partnerId: openRow.partnerId, against: openRow.id }) }}
                    onPrint={() => printDoc(openRow)}
                    onCredited={async (resp) => { say(resp.mess); await load(); openFrom(`received:${resp.record._id}`) }}
                    onClose={close}
                />
            ) : null}

            {creditFor && credit ? (
                <CreditAskDialog
                    customers={all.customers.map((row) => ({ customerId: row.partner._id, name: row.name, customerNo: row.id, creditOn: row.creditOn, creditLimit: row.creditLimit, waiting: row.creditWaiting }))}
                    only={creditFor}
                    final={!!credit.final}
                    ask={ask}
                    say={say}
                    onClose={() => setCreditFor('')}
                    onDone={() => { setCreditFor(''); load() }}
                />
            ) : null}
            {editing?.form === 'partner' ? (
                <PartnerForm
                    kind={editing.kind}
                    partner={editing.partner || null}
                    asked={editing.asked ? (from === 'Expenses' ? 'expense' : from === 'Purchase' ? 'purchase' : from.toLowerCase()) : ''}
                    busy={saving}
                    problem={problem}
                    twin={twin?.kind === editing.kind ? twin : null}
                    onSave={(payload) => savePartner(editing, payload)}
                    onUseTwin={editing.asked ? () => takeTwin(editing) : undefined}
                    onOpenTwin={() => openTwin(editing)}
                    onClose={() => closePartnerForm(editing)}
                />
            ) : null}
            {editing?.form === 'sales' ? (
                <SalesDocForm
                    type={editing.type}
                    doc={editing.doc || null}
                    source={editing.source || null}
                    customerId={editing.customerId || ''}
                    madeId={made.customer}
                    customers={data.customers}
                    products={products || []}
                    places={sellers}
                    accounts={revenueAccounts}
                    minDate={minDate}
                    busy={saving}
                    problem={adding ? '' : problem}
                    onSave={saveSales}
                    onQuote={(body) => ask('price-lists/quote', body)}
                    onAddCustomer={() => { setProblem(''); setTwin(null); setAdding({ form: 'partner', kind: 'customer', inside: true }) }}
                    onClose={() => { setProblem(''); setEditing(null) }}
                />
            ) : null}
            {budgetDialog}
            {editing?.form === 'bill' ? (
                <BillForm
                    vendors={data.vendors}
                    vendorId={editing.vendorId || ''}
                    madeId={made.vendor}
                    accounts={costAccounts}
                    minDate={minDate}
                    busy={saving}
                    problem={adding ? '' : problem}
                    onSave={saveBill}
                    onAddVendor={() => { setProblem(''); setTwin(null); setAdding({ form: 'partner', kind: 'vendor', inside: true }) }}
                    onClose={() => { setProblem(''); setEditing(null) }}
                />
            ) : null}
            {editing?.form === 'payment' ? (
                <PaymentForm
                    kind={editing.kind}
                    partners={editing.kind === 'paid' ? data.vendors : data.customers}
                    partnerId={editing.partnerId || ''}
                    against={editing.against || ''}
                    openDocs={openDocs(editing.kind)}
                    methods={offered(editing.kind === 'paid' ? ['purchase', 'expense'] : ['productSales', 'accommodationSales', 'rentalSales'])}
                    minDate={minDate}
                    busy={saving}
                    problem={problem}
                    onSave={(payment, file) => savePayment(editing, payment, file)}
                    onClose={() => { setProblem(''); setEditing(null) }}
                />
            ) : null}
            {adding ? (
                <PartnerForm
                    kind={adding.kind}
                    busy={saving}
                    problem={problem}
                    twin={twin?.kind === adding.kind ? twin : null}
                    onSave={(payload) => savePartner(adding, payload)}
                    onUseTwin={() => takeTwin(adding)}
                    onClose={() => closePartnerForm(adding)}
                />
            ) : null}

            {asking === 'delete' && openRow && PARTNERS[openRow.kind] ? (
                <Dialog
                    title={`Delete ${openRow.name}?`}
                    onClose={() => setAsking('')}
                    onSubmit={() => { setAsking(''); removePartner(openRow) }}
                    footer={<><Button onClick={() => setAsking('')}>Keep</Button><Button variant='danger' type='submit'>Delete {PARTNERS[openRow.kind].noun}</Button></>}
                >
                    <p>Only a {PARTNERS[openRow.kind].noun} with nothing recorded against them can be deleted. One with history is refused; mark them as no longer used instead, so old records still show who they were with.</p>
                </Dialog>
            ) : null}
            {asking === 'migrate' ? (
                <Dialog
                    title='Link old purchases to vendors?'
                    onClose={() => setAsking('')}
                    onSubmit={migrate}
                    footer={<><Button onClick={() => setAsking('')}>Not now</Button><Button variant='primary' type='submit'>Link purchases</Button></>}
                >
                    <p>Purchases recorded before vendors were kept here only carry the vendor's name as typed. Each one is linked to the vendor with the same or a very similar name, and a vendor is added where none is close. Check the list of vendors afterwards for any that should be one. Amounts, stock and the accounts do not change.</p>
                </Dialog>
            ) : null}
            {moving ? (
                <SheetExport
                    title={`Export ${words_[tab]}`}
                    file={today()}
                    choices={[{ key: tab, sheet: { customers: 'Customers', vendors: 'Vendors', sales: 'Sales documents', bills: 'Bills', payments: 'Payments' }[tab], label: `The ${words_[tab]} on screen`, note: `${countOf(rows.length, words_[tab].replace(/s$/, ''), words_[tab])}, as filtered on screen.`, make: exportRows }]}
                    onClose={() => setMoving(false)}
                />
            ) : null}
        </main>
    )
}

export default withPlace(BusinessPartners)
