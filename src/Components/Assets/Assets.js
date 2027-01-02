import { useContext, useEffect, useMemo, useRef, useState } from 'react'
import { IoAdd, IoArrowBack, IoDownloadOutline, IoFunnelOutline } from 'react-icons/io5'
import ContextProvider from '../../Resources/ContextProvider'
import { glMissingText, glRecordId } from '../../Resources/glLink'
import { canSeeBacklog, currentDayWindow } from '../../Resources/viewWindow'
import { Button, Card, Dialog, Empty, Field, LoadFailed, Loading, Notice, Paged, SearchBox, SectionHead, Stat, Tabs, Tag } from '../Shared/ui/kit'
import { takeMade, useAskedFor, useKept, useModuleLink, withPlace } from '../Shared/ui/place'
import { SortHeading, SortSelect } from '../Shared/lists/sorting'
import SheetExport from '../Shared/lists/SheetExport'
import { showDate } from '../Employees/employeeFields'
import { generatePDF } from '../../utils/exportUtils'
import AssetForm from './AssetForm'
import AssetPanel from './AssetPanel'
import GroupForm from './GroupForm'
import AssetOrders from './AssetOrders'
import { UseDialog } from './AssetOrderForms'
import AssetRequests, { decidableBy, rankOfKind } from './AssetRequests'
import ApprovalCallout from '../Shared/ui/ApprovalCallout'
import useWho from '../Inventory/useWho'
import { useMe } from '../Inventory/approvalBits'
import { twoDp } from '../../Resources/twoDp'
import { rateOf, vatOn } from '../../Resources/vatRules'
import { VatSelect, useVat } from '../Shared/vat'
import { EXPECTED_HELP } from '../Shared/expectedCosts'
import {
    COLUMNS as ALL_COLUMNS, DEPRECIATION_COLUMNS as MONTH_COLUMNS, DISPOSAL_COLUMNS as SOLD_COLUMNS, FIRST_SORT, NO_FILTERS, STATUS, assetRow, countOf, depreciationRow, disposalRow,
    inOrder, inUse, matches, methodLabel, money, monthlyOf, nameOf, round2, today, withExpected,
} from './assetFields'
import './AssetsPage.css'
import { ApplyFilters, useDraft } from '../Shared/ui/draft'

const HERE = 'Assets'

const Assets = () => {
    const {
        server, fetchServer, storePath, company, companyRecord, centralCompany, settings, paymentMethods, employees, getEmployees,
        chartOfAccounts, getChartOfAccounts, allowBacklogs, getSessionStart, setAlert, setAlertState, setAlertTimeout,
    } = useContext(ContextProvider)

    const [snap, setSnap] = useState(null)
    const [failed, setFailed] = useState('')
    const [vendors, setVendors] = useState([])
    const [tab, setTab] = useKept('tab', 'assets')
    const [query, setQuery] = useKept('query', '')
    const [filters, setFilters] = useKept('filters', NO_FILTERS)
    const [filtersOpen, setFiltersOpen] = useKept('filtersOpen', false)
    const [sort, setSort] = useKept('sort', FIRST_SORT)
    const [openId, setOpenId] = useKept('open', null)
    const [draft, setDraft] = useKept('draft', null)
    const [editing, setEditing] = useState(null) // { start } for an asset form
    const [grouping, setGrouping] = useState(null) // { start } for a group form
    const [asking, setAsking] = useState('') // depreciate, run, dispose, pay, delete
    const [moving, setMoving] = useState(false)
    const [saving, setSaving] = useState(false)
    const [problem, setProblem] = useState('')
    const [reqFilter, setReqFilter] = useKept('reqFilter', 'all')
    const [reqId, setReqId] = useKept('request', null)
    const [orders, setOrders] = useState(null)
    const [ordersFailed, setOrdersFailed] = useState('')
    const [orderId, setOrderId] = useKept('order', null)
    const [orderShow, setOrderShow] = useKept('orderShow', 'open')
    const [ordering, setOrdering] = useState('') // request, place, receive, invoice, use, paybill, close, back, unbill
    const [overBudget, setOverBudget] = useState(false)
    const turn = useRef(0)
    const who = useWho()
    const me = useMe()
    const linkTo = useModuleLink()
    const { asked: askedAsset, from, back, done } = useAskedFor('asset')
    const { asked: askedOrder, done: doneOrder } = useAskedFor('order')
    const { asked: askedGl, done: doneGl } = useAskedFor('openGlSource')

    useEffect(() => {
        storePath('assets')
        document.title = 'Assets | Enterprise Compute Central'
    }, [storePath])

    const ask = (path, body = {}) => fetchServer('POST', body, path, server)
    const say = (text) => { setAlertState('success'); setAlert(text); setAlertTimeout(3000) }
    const admin = companyRecord?.status === 'admin'
    const backlog = canSeeBacklog(companyRecord, allowBacklogs)
    const minDate = backlog ? '' : currentDayWindow(getSessionStart).start
    const may = snap?.may || { post: false, depreciate: false }
    const requests = snap?.requests || []
    const ranks = may.ranks || {}
    // At the final rank a request is approved and posted as it is sent, so
    // the buttons say so; anyone lower sends it and waits.
    const finalFor = (kind) => { const rank = rankOfKind(ranks, kind); return !!rank && rank.level >= rank.final }
    const forMe = decidableBy(requests, me, ranks)
    const waitingFor = (assetId, kind) => requests.find((request) => request.assetId === String(assetId) && request.kind === kind && ['requested', 'posting'].includes(request.status))

    const load = async () => {
        const mine = turn.current + 1
        turn.current = mine
        const resp = await ask('assets/getSnapshot')
        if (turn.current !== mine) return
        if (resp?.err || !resp?.ok) setFailed(resp?.mess || 'The assets could not be loaded. Check the connection and try again.')
        else { setSnap(resp); setFailed('') }
        loadOrders()
    }
    const loadOrders = async () => {
        const resp = await ask('assets/orders/list')
        if (resp?.ok) { setOrders(resp); setOrdersFailed('') } else setOrdersFailed(resp?.mess || 'The orders could not be loaded. Check the connection and try again.')
    }
    // Read on its own and tried once more, so a slow list elsewhere never leaves it empty.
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
        if (!employees?.length) getEmployees(name, companyRecord)
        if (!chartOfAccounts?.length) getChartOfAccounts(name)
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [company])

    // Back from adding a vendor: the asset being written opens again as it
    // was, with the new vendor chosen.
    useEffect(() => {
        if (!draft) return
        const made = takeMade('vendor')
        setEditing({ start: made ? { ...draft, vendorId: String(made._id) } : draft })
        setDraft(null)
        // Once, on coming back.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [])

    // Asked for from another page: one asset, from a vendor's records or a ledger entry.
    useEffect(() => {
        if (!snap) return
        const [type, rawId] = String(askedGl || '').split(':')
        const id = glRecordId(rawId)
        let wanted = askedAsset
        if (!wanted && id) {
            if (type === 'FixedAssets') wanted = id
            if (type === 'AssetDepreciations') wanted = (snap.depreciations || []).find((row) => String(row._id) === id)?.assetId || ''
            // A cost put right by an invoice is found once the orders are in.
            if (type === 'AssetCostChanges') { if (!orders && !ordersFailed) return; wanted = (orders?.changes || []).find((row) => row._id === id)?.assetId || '' }
            if (type === 'AssetDisposals') wanted = (snap.disposals || []).find((row) => String(row._id) === id)?.assetId || ''
        }
        // From the ledger, an asset or line that is not here is said, not
        // left as an Assets page with nothing open.
        if (!askedAsset && id && ['FixedAssets', 'AssetDepreciations', 'AssetDisposals', 'AssetCostChanges'].includes(type) && !(snap.assets || []).some((asset) => String(asset._id) === String(wanted))) {
            const what = { FixedAssets: 'asset', AssetDepreciations: 'depreciation', AssetDisposals: 'disposal', AssetCostChanges: 'cost change' }[type]
            setAlertState('error'); setAlert(glMissingText(what)); setAlertTimeout(9000)
            doneGl()
            return
        }
        if (!wanted) return
        setTab('assets')
        setOpenId(wanted)
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [askedAsset, askedGl, !!snap, !!orders])
    useEffect(() => { if (askedOrder && orders) { setTab('orders'); setOrderShow('all'); setOrderId(askedOrder) } }, [askedOrder, !!orders]) // eslint-disable-line react-hooks/exhaustive-deps

    // Orders show once an admin turns them on, and stay while any was made.
    const orderTab = !!orders?.settings?.enabled || !!orders?.orders?.length
    const expects = !!orders?.settings?.enabled || (snap?.assets || []).some((asset) => Number(asset.notInvoiced?.cost) > 0)
    const waitingCost = useMemo(() => new Map((snap?.assets || []).filter((asset) => Number(asset.notInvoiced?.cost) > 0).map((asset) => [String(asset._id), Number(asset.notInvoiced.cost)])), [snap])
    const COLUMNS = useMemo(() => withExpected(ALL_COLUMNS, 'cost', expects), [expects])
    const DEPRECIATION_COLUMNS = useMemo(() => withExpected(MONTH_COLUMNS, 'amount', expects), [expects])
    const DISPOSAL_COLUMNS = useMemo(() => withExpected(SOLD_COLUMNS, 'bookValue', expects), [expects])

    const places = useMemo(() => {
        const listed = ((settings || []).find((setting) => setting?.name === 'warehouses')?.warehouses || []).map((place) => place?.name).filter(Boolean)
        return [...new Set([...listed, ...(snap?.assets || []).map((asset) => asset.location).filter(Boolean)])].sort()
    }, [settings, snap])
    const methods = (paymentMethods || []).filter((method) => !Array.isArray(method.modules) || method.modules.includes('purchase') || method.modules.includes('expense'))
    const rows = useMemo(() => (snap?.assets || []).map((asset) => assetRow(asset, { employees })), [snap, employees])
    const shown = useMemo(() => inOrder(rows.filter((row) => matches(row, query)
        && (!filters.state || row.state === filters.state)
        && (!filters.group || row.group === filters.group)
        && (!filters.location || row.location === filters.location)
        && (!filters.due || row.due > 0)), sort, COLUMNS), [rows, query, filters, sort, COLUMNS])
    const depRows = useMemo(() => (snap?.depreciations || []).map((row) => depreciationRow(row, new Set(waitingCost.keys()))).filter((row) => matches(row, query)), [snap, query, waitingCost])
    const disRows = useMemo(() => (snap?.disposals || []).map((row) => disposalRow(row, waitingCost)).filter((row) => matches(row, query)), [snap, query, waitingCost])
    const groups = snap?.groups || []
    const open = openId ? (snap?.assets || []).find((asset) => String(asset._id) === String(openId)) : null
    const disposalOf = open ? (snap?.disposals || []).find((row) => row.assetId === String(open._id)) : null

    const totals = useMemo(() => {
        const using = rows.filter((row) => !['disposed', 'draft', 'received', 'returned'].includes(row.state))
        return {
            using: using.length,
            drafts: rows.filter((row) => row.state === 'draft').length,
            idle: rows.filter((row) => row.state === 'received').length,
            expected: round2(rows.reduce((sum, row) => sum + row.expected, 0)),
            cost: round2(using.reduce((sum, row) => sum + row.cost, 0)),
            book: round2(using.reduce((sum, row) => sum + row.bookValue, 0)),
            depreciated: round2(using.reduce((sum, row) => sum + row.depreciated, 0)),
            owed: round2(rows.reduce((sum, row) => sum + row.owed, 0)),
            dueCount: rows.filter((row) => row.due > 0).length,
            due: round2(rows.reduce((sum, row) => sum + row.due, 0)),
        }
    }, [rows])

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
    const answer = (resp, fallback) => (resp?.err || !resp?.ok ? resp?.mess || fallback : '')

    const close = () => { setProblem(''); setAsking(''); setOpenId(null); done(); doneGl() }
    const openOrder = (id) => { setProblem(''); setOpenId(null); setReqId(null); setTab('orders'); setOrderShow('all'); setOrderId(id); setOrdering('') }
    const vendorLink = (id) => linkTo('business-partners', { vendor: id }, HERE)
    const personLink = (id) => linkTo('employees', { person: id }, HERE)
    const addVendor = linkTo('business-partners', { new: 'vendor' }, HERE)
        ? (form) => linkTo('business-partners', { new: 'vendor' }, HERE, { draft: form })()
        : undefined

    const saveAsset = (form) => during(async () => {
        const resp = await ask('assets/upsertAsset', { asset: form })
        if (resp?.existing) return `${resp.mess}`
        const failedWith = answer(resp, 'The asset could not be saved.')
        if (failedWith) return failedWith
        say(resp.mess)
        setEditing(null)
        load()
        setTab('assets')
        setOpenId(String(resp.record._id))
        return ''
    })
    const saveGroup = (form) => during(async () => {
        const resp = await ask('assets/upsertGroup', { group: form })
        const failedWith = answer(resp, 'The group could not be saved.')
        if (failedWith) return failedWith
        say(resp.mess)
        setGrouping(null)
        load()
        return ''
    })
    const act = (path, body, fallback) => during(async () => {
        const resp = await ask(path, body)
        const failedWith = answer(resp, fallback)
        if (failedWith) return failedWith
        say(resp.mess)
        setAsking('')
        load()
        return ''
    })
    const run = async (path, body, fallback) => {
        if (saving) return false
        setSaving(true)
        setProblem('')
        try {
            const resp = await ask(path, body)
            const failedWith = answer(resp, fallback)
            setOverBudget(resp?.code === 'BUDGET_WARNING')
            if (failedWith) { setProblem(failedWith); return false }
            say(resp.mess || 'Saved.')
            load()
            return true
        } catch (error) {
            setProblem(error.message || 'Something went wrong. Check the connection and try again.')
            return false
        } finally {
            setSaving(false)
        }
    }
    const removeDraft = () => during(async () => {
        const resp = await ask('assets/deleteAsset', { assetId: open._id })
        const failedWith = answer(resp, 'The draft could not be deleted.')
        if (failedWith) return failedWith
        say(resp.mess)
        setAsking('')
        close()
        load()
        return ''
    })
    const pay = (form) => during(async () => {
        const resp = await ask('business-partners/postVendorPayment', { payment: { vendorId: open.vendorId, amount: form.amount, payPoint: form.method, postingDate: form.date, receiptNo: form.reference, notes: form.notes, sourceCollection: 'FixedAssets', sourceId: String(open._id) } })
        const failedWith = answer(resp, 'The payment could not be recorded.')
        if (failedWith) return failedWith
        say(`${money(form.amount)} paid to ${open.supplier} for ${open.name}.`)
        setAsking('')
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
    const sheetOf = (columns) => columns.map((column) => ({ name: column.label, reference: column.key, numeric: !!column.number, ...(column.number ? { pdfText: (value) => money(value) } : {}) }))
    const downloadAsset = () => during(async () => {
        const rowsOf = (snap?.depreciations || []).filter((row) => row.assetId === String(open._id)).map((row) => depreciationRow(row, new Set(waitingCost.keys())))
        const facts = {
            Asset: nameOf(open.name, open.assetNo), Cost: money(open.acquisitionCost), 'Book value': money(open.bookValue), Method: methodLabel(open.depreciationMethod),
            ...(open.vendorId ? { 'Bought from': nameOf(open.supplier, open.vendorNo) } : {}), ...(open.location ? { 'Where it is': open.location } : {}),
        }
        await generatePDF(rowsOf, sheetOf(DEPRECIATION_COLUMNS.filter((column) => column.key !== 'asset')), companyInfo, `Booked ${showDate(open.postingDate)}`, `Asset ${open.assetNo}, ${open.name}`, facts)
        return ''
    })
    const exportChoices = [
        { key: 'assets', sheet: 'Assets', label: 'The assets on screen', note: `${countOf(shown.length, 'asset', 'assets')}, as filtered on screen.`, make: () => ({ columns: [...COLUMNS.map((column) => ({ name: column.key, heading: column.label, type: column.number ? 'number' : column.date ? 'date' : 'text' })), { name: 'vendor', heading: 'Bought from' }, { name: 'owed', heading: 'Owed to vendor', type: 'number' }, { name: 'serial', heading: 'Serial number' }], rows: shown }) },
        { key: 'depreciation', sheet: 'Depreciation', label: 'Depreciation posted', note: `${countOf(depRows.length, 'month', 'months')} across every asset.`, make: () => ({ columns: DEPRECIATION_COLUMNS.map((column) => ({ name: column.key, heading: column.label, type: column.number ? 'number' : column.date ? 'date' : 'text' })), rows: depRows }) },
        { key: 'disposals', sheet: 'Disposals', label: 'Disposals', note: countOf(disRows.length, 'disposal', 'disposals'), make: () => ({ columns: DISPOSAL_COLUMNS.map((column) => ({ name: column.key, heading: column.label, type: column.number ? 'number' : column.date ? 'date' : 'text' })), rows: disRows }) },
    ]
    const registerPdf = () => during(async () => {
        await generatePDF(shown, sheetOf(COLUMNS), companyInfo, `As at ${showDate(today())}`, 'Asset register', filters.location ? { 'Where it is': filters.location } : {}, { totalsRow: true })
        return ''
    })

    // Dates and the filters panel wait for Apply filters; search stays instant.
    const filterDraft = useDraft(filters)
    const onFilter = (event) => { const { name, value } = event.target; filterDraft.set(name, value) }
    const applyFilters = () => {
        const picked = filterDraft.draft
        if (picked.from && picked.to && picked.from > picked.to) { setAlertState('error'); setAlert('The From date is after the To date. Pick a From date on or before the To date.'); setAlertTimeout(5000); return }
        setFilters(picked)
    }
    const filtered = Object.values(filters).some(Boolean)
    const tabs = [
        { key: 'assets', label: `Assets (${rows.length})` },
        ...(orderTab ? [{ key: 'orders', label: `Orders (${(orders.orders || []).filter((order) => ['requested', 'approved', 'ordered'].includes(order.status)).length})` }] : []),
        { key: 'depreciation', label: `Depreciation (${(snap?.depreciations || []).length})` },
        { key: 'disposals', label: `Disposals (${(snap?.disposals || []).length})` },
        { key: 'groups', label: `Groups (${groups.length})` },
        { key: 'requests', label: `Requests (${requests.filter((request) => ['requested', 'posting'].includes(request.status)).length}${forMe.length ? `, ${forMe.length} for you` : ''})` },
    ]

    const body = () => {
        if (failed && !snap) return <LoadFailed onRetry={load}>{failed}</LoadFailed>
        if (!snap) return <Loading label='Loading the assets' rows={5} />
        if (tab === 'orders' && orderTab) {
            return (
                <AssetOrders
                    data={orders} failed={ordersFailed} onRetry={loadOrders} groups={groups} vendors={vendors} employees={employees || []} places={places} methods={methods} minDate={minDate} who={who} me={me} admin={admin}
                    mayPost={may.post} mayPay={admin || may.post || ['business-partners', 'purchase'].some((name) => (companyRecord?.permissions || []).includes(name))}
                    busy={saving} problem={problem} run={run} ask={ask} query={query} show={orderShow} onShow={setOrderShow}
                    openId={orderId} onOpen={(id) => { setProblem(''); setOrderId(id); setOrdering(''); if (!id) doneOrder() }} asking={ordering} onAsk={(what) => { setProblem(''); setOverBudget(false); setOrdering(what) }} budgetWarning={overBudget}
                    onOpenAsset={(id) => { setProblem(''); setOrderId(null); setTab('assets'); setOpenId(id) }}
                    onOpenRequest={(id) => { setProblem(''); setOrderId(null); setReqId(id); setReqFilter('all'); setTab('requests') }}
                    requestOf={(order) => requests.find((request) => request.kind === 'order' && request.body?.orderId === String(order._id) && ['requested', 'posting'].includes(request.status))}
                    vendorLink={vendorLink} onAddVendor={linkTo('business-partners', { new: 'vendor' }, HERE) || undefined}
                />
            )
        }
        if (tab === 'requests') {
            return (
                <AssetRequests
                    requests={requests}
                    ranks={ranks}
                    me={me}
                    admin={admin}
                    who={who}
                    filter={reqFilter}
                    onFilter={setReqFilter}
                    openId={reqId}
                    onOpen={(id) => { setProblem(''); setReqId(id) }}
                    busy={saving}
                    problem={problem}
                    onRun={run}
                    onOpenAsset={(id) => { setProblem(''); setReqId(null); setTab('assets'); setOpenId(id) }}
                    onOpenOrder={orderTab ? openOrder : undefined}
                />
            )
        }
        if (tab === 'depreciation') {
            return depRows.length ? (
                <Card flush>
                    <Paged rows={depRows} label='months' keepAs='dep'>{(page) => (
                        <table className='ux-table'>
                            <thead><tr>{DEPRECIATION_COLUMNS.map((column) => <th key={column.key} className={column.number ? 'is-number' : undefined}>{column.label}</th>)}</tr></thead>
                            <tbody>{page.map((row) => (
                                <tr key={row.key}>
                                    <td><button type='button' className='ux-row-button ux-id' title='Open the asset' onClick={() => { setTab('assets'); setOpenId(row.assetId) }}>{row.id}</button></td>
                                    <td><button type='button' className='ux-row-button' onClick={() => { setTab('assets'); setOpenId(row.assetId) }}>{row.asset}</button></td>
                                    <td>{row.period}</td>
                                    <td><span className='ux-date'>{showDate(row.date)}</span></td>
                                    <td className='is-number'>{money(row.amount)}</td>
                                    {expects ? <td className='is-number' title={EXPECTED_HELP}>{row.expected ? money(row.expected) : '-'}</td> : null}
                                    <td>{row.how}</td>
                                    <td>{row.by ? who(row.by) : '-'}</td>
                                    <td>{row.approvedBy ? who(row.approvedBy) : 'Before approvals'}{row.approvedAt ? <small className='ast-sub'>{showDate(new Date(row.approvedAt).toISOString().slice(0, 10))}</small> : null}</td>
                                </tr>
                            ))}</tbody>
                        </table>
                    )}</Paged>
                </Card>
            ) : <Empty title='No depreciation posted yet'>{may.depreciate ? 'Run depreciation to post every month that is due.' : 'Someone who may post depreciation runs it each month.'}</Empty>
        }
        if (tab === 'disposals') {
            return disRows.length ? (
                <Card flush>
                    <Paged rows={disRows} label='disposals' keepAs='dis'>{(page) => (
                        <table className='ux-table'>
                            <thead><tr>{DISPOSAL_COLUMNS.map((column) => <th key={column.key} className={column.number ? 'is-number' : undefined}>{column.label}</th>)}</tr></thead>
                            <tbody>{page.map((row) => (
                                <tr key={row.key}>
                                    <td><button type='button' className='ux-row-button ux-id' title='Open the asset' onClick={() => { setTab('assets'); setOpenId(row.assetId) }}>{row.id}</button></td>
                                    <td><button type='button' className='ux-row-button' onClick={() => { setTab('assets'); setOpenId(row.assetId) }}>{row.asset}</button></td>
                                    <td><span className='ux-date'>{showDate(row.date)}</span></td>
                                    <td className='is-number'>{money(row.proceeds)}</td>
                                    <td className='is-number'>{money(row.bookValue)}</td>
                                    {expects ? <td className='is-number' title={EXPECTED_HELP}>{row.expected ? money(row.expected) : '-'}</td> : null}
                                    <td className='is-number'><Tag tone={row.result > 0 ? 'good' : row.result < 0 ? 'warn' : ''}>{row.result > 0 ? `Gain ${money(row.result)}` : row.result < 0 ? `Loss ${money(-row.result)}` : 'None'}</Tag></td>
                                    <td>{row.method}</td>
                                    <td>{row.approvedBy ? who(row.approvedBy) : 'Before approvals'}{row.approvedAt ? <small className='ast-sub'>{showDate(new Date(row.approvedAt).toISOString().slice(0, 10))}</small> : null}</td>
                                </tr>
                            ))}</tbody>
                        </table>
                    )}</Paged>
                </Card>
            ) : <Empty title='Nothing disposed of yet'>An asset sold or retired is disposed of from its own panel.</Empty>
        }
        if (tab === 'groups') {
            return groups.length ? (
                <Card flush>
                    <table className='ux-table'>
                        <thead><tr><th>Group</th><th>Method</th><th className='is-number'>Useful life</th><th className='is-number'>Yearly rate</th><th className='is-number'>Residual</th><th className='is-number'>Assets</th></tr></thead>
                        <tbody>{groups.map((group) => (
                            <tr key={group._id}>
                                <td>{may.post ? <button type='button' className='ux-row-button' onClick={() => { setProblem(''); setGrouping({ start: group }) }}>{group.name}</button> : group.name}</td>
                                <td>{methodLabel(group.depreciationMethod)}</td>
                                <td className='is-number'>{group.usefulLifeMonths} months</td>
                                <td className='is-number'>{group.annualDepreciationRate}%</td>
                                <td className='is-number'>{group.residualRate || 0}%</td>
                                <td className='is-number'>{rows.filter((row) => row.asset.groupId === String(group._id)).length}</td>
                            </tr>
                        ))}</tbody>
                    </table>
                </Card>
            ) : <Empty title='No groups yet'>{may.post ? 'A group shares a way of depreciating and the accounts its assets post to.' : 'Someone who may post assets sets up groups.'}</Empty>
        }
        if (!rows.length) return <Empty title='No assets yet'>Add the first one with New asset. It is saved as a draft until it is posted.</Empty>
        return (
            <Card flush>
                {shown.length ? (
                    <Paged rows={shown} label='assets' keepAs='assets' resetKey={`${query}|${JSON.stringify(filters)}|${sort.key}${sort.down}`}>{(page) => (
                        <table className='ux-table'>
                            <thead><tr>{COLUMNS.map((column) => <SortHeading key={column.key} column={column} sort={sort} onSort={setSort} className={column.number ? 'is-number' : undefined} />)}</tr></thead>
                            <tbody>{page.map((row) => (
                                <tr key={row.key} className={String(openId) === row.key ? 'is-selected' : undefined}>
                                    <td><button type='button' className='ux-row-button ux-id' onClick={() => { setProblem(''); setOpenId(row.key) }}>{row.id}</button></td>
                                    <td><button type='button' className='ux-row-button' onClick={() => { setProblem(''); setOpenId(row.key) }}>{row.name}</button>{row.serial ? <small className='ast-sub'>{row.serial}</small> : null}</td>
                                    <td>{row.group || '-'}</td>
                                    <td>{row.location || '-'}</td>
                                    <td>{row.custodian || '-'}</td>
                                    <td><span className='ux-date'>{showDate(row.bought)}</span></td>
                                    <td className='is-number'>{money(row.cost)}</td>
                                    {expects ? <td className='is-number' title={EXPECTED_HELP}>{row.expected ? money(row.expected) : '-'}</td> : null}
                                    <td className='is-number'>{money(row.depreciated)}</td>
                                    <td className='is-number'>{money(row.bookValue)}</td>
                                    <td>{row.next ? <span className='ux-date'>{showDate(row.next)}</span> : '-'}{row.due > 0 ? <small className='ast-sub is-due'>Due, {money(row.due)}</small> : null}</td>
                                    <td><Tag tone={row.tone}>{row.stateLabel}</Tag>{row.owed > 0 ? <small className='ast-sub'>{money(row.owed)} owed</small> : null}</td>
                                </tr>
                            ))}</tbody>
                        </table>
                    )}</Paged>
                ) : <Empty title='No asset matches'>{filtered || query ? <Button small onClick={() => { setFilters(NO_FILTERS); setQuery('') }}>Clear the search and filters</Button> : null}</Empty>}
            </Card>
        )
    }

    return (
        <main className='ux astx'>
            <SectionHead
                title='Assets'
                description={snap ? `${countOf(totals.using, 'asset', 'assets')} in use, worth ${money(totals.book)} in the books.${totals.drafts ? ` ${countOf(totals.drafts, 'draft', 'drafts')} waiting to be posted.` : ''}${totals.idle ? ` ${countOf(totals.idle, 'asset', 'assets')} received and not in use yet.` : ''}` : 'Equipment, vehicles, furniture and anything else the business owns and uses for more than a year.'}
                actions={(
                    <>
                        {from && !open ? <Button onClick={back}><IoArrowBack /> Back to {from}</Button> : null}
                        <Button onClick={() => setMoving(true)} disabled={!snap}><IoDownloadOutline /> Export</Button>
                        {may.depreciate ? <Button onClick={() => { setProblem(''); setAsking('run') }} disabled={!snap}>Run depreciation</Button> : null}
                        {orders?.settings?.enabled && tab !== 'groups' ? <Button variant={tab === 'orders' ? 'primary' : 'secondary'} onClick={() => { setProblem(''); setOverBudget(false); setOrderId(null); setTab('orders'); setOrdering('request') }}>Ask for an asset</Button> : null}
                        {tab === 'orders' ? null : tab === 'groups' && may.post ? <Button variant='primary' onClick={() => { setProblem(''); setGrouping({ start: null }) }}><IoAdd /> New group</Button>
                            : <Button variant='primary' onClick={() => { setProblem(''); setEditing({ start: null }) }}><IoAdd /> New asset</Button>}
                    </>
                )}
            />
            {snap ? (
                <div className='ux-stats'>
                    <Stat label='Cost of assets in use' value={money(totals.cost)} note={totals.expected ? `${money(totals.expected)} of all costs is expected, with no invoice yet` : countOf(totals.using, 'asset', 'assets')} />
                    <Stat label='Depreciated so far' value={money(totals.depreciated)} />
                    <Stat label='Book value' value={money(totals.book)} />
                    <Stat label='Due for depreciation' value={totals.dueCount ? money(totals.due) : 'Nothing'} tone={totals.dueCount ? 'warn' : ''} note={totals.dueCount ? `${countOf(totals.dueCount, 'asset', 'assets')} this month` : totals.owed > 0 ? `${money(totals.owed)} still owed to vendors` : 'Up to date'} onOpen={totals.dueCount ? () => { setTab('assets'); setFilters({ ...NO_FILTERS, due: '1' }) } : undefined} openLabel='Show them' />
                </div>
            ) : null}
            {snap && totals.dueCount && may.depreciate ? <div className='ux-message'><Notice tone='warn' title={`${countOf(totals.dueCount, 'asset is', 'assets are')} due for depreciation`} action={<Button small onClick={() => { setProblem(''); setAsking('run') }}>Run depreciation</Button>}>{finalFor('run') ? 'Running it posts every month that is due, up to the date you choose.' : 'Running it sends every month that is due, up to the date you choose, for approval. It posts once approved.'} Months already posted are skipped.</Notice></div> : null}
            {snap ? (
                <ApprovalCallout
                    module='Assets'
                    items={[{ key: 'assets', label: forMe.length === 1 ? 'asset request' : 'asset requests', count: forMe.length, open: 'Open asset requests', onOpen: () => { setProblem(''); setOpenId(null); setReqId(null); setReqFilter('forme'); setTab('requests') } }]}
                />
            ) : null}
            <Tabs label='Asset sections' items={tabs} value={tab} onChange={setTab} />
            {tab !== 'groups' && tab !== 'requests' ? (
                <div className='ux-toolbar'>
                    <SearchBox label='Search assets' placeholder={tab === 'orders' ? 'Search by order, asset, vendor, invoice or person' : 'Search by name, number, serial, place or person'} value={query} onChange={(event) => setQuery(event.target.value)} />
                    {tab === 'assets' ? <Button onClick={() => setFiltersOpen(!filtersOpen)}><IoFunnelOutline /> Filters{filtered ? ' (on)' : ''}</Button> : null}
                    {tab === 'assets' ? <SortSelect label='Order' columns={COLUMNS} sort={sort} onSort={setSort} /> : null}
                    {tab === 'assets' ? <Button onClick={registerPdf} disabled={saving || !shown.length}>Register as PDF</Button> : null}
                    <span className='ux-muted ux-push'>{tab === 'assets' ? `${shown.length} of ${countOf(rows.length, 'asset', 'assets')}` : ''}</span>
                </div>
            ) : null}
            {tab === 'assets' && filtersOpen ? (
                <Card className='ast-filters'>
                    <div className='ast-fields'>
                        <Field label='State'><select name='state' value={filterDraft.draft.state} onChange={onFilter}><option value=''>Any state</option>{Object.values(STATUS).map((state) => <option key={state.key} value={state.key}>{state.label}</option>)}</select></Field>
                        <Field label='Group'><select name='group' value={filterDraft.draft.group} onChange={onFilter}><option value=''>Any group</option>{groups.map((group) => <option key={group._id} value={group.name}>{group.name}</option>)}</select></Field>
                        <Field label='Where it is'><select name='location' value={filterDraft.draft.location} onChange={onFilter}><option value=''>Anywhere</option>{places.map((place) => <option key={place} value={place}>{place}</option>)}</select></Field>
                        <Field label='Depreciation'><select name='due' value={filterDraft.draft.due} onChange={onFilter}><option value=''>Due or not</option><option value='1'>Due now</option></select></Field>
                    </div>
                    <div className='ux-actions'><ApplyFilters changed={filterDraft.changed} onApply={applyFilters} clearable={filtered} onClear={() => setFilters(NO_FILTERS)} /></div>
                </Card>
            ) : null}
            {body()}

            {open && !editing ? (
                <AssetPanel
                    asset={open}
                    depreciations={snap?.depreciations || []}
                    disposal={disposalOf}
                    may={may}
                    who={who}
                    finalPost={finalFor('post')}
                    waiting={waitingFor(open._id, 'post')}
                    waitingOther={waitingFor(open._id, 'dispose') || waitingFor(open._id, 'depreciate')}
                    onOpenRequest={(id) => { setProblem(''); setOpenId(null); setReqId(id); setReqFilter('all'); setTab('requests') }}
                    busy={saving}
                    problem={asking ? '' : problem}
                    from={from}
                    onBack={back}
                    vendorLink={vendorLink}
                    personLink={personLink}
                    onEdit={() => { setProblem(''); setEditing({ start: open }) }}
                    onDelete={() => { setProblem(''); setAsking('delete') }}
                    onPost={() => act('assets/postAsset', { assetId: open._id }, 'The asset could not be sent.')}
                    onDepreciate={() => { setProblem(''); setAsking('depreciate') }}
                    onDispose={() => { setProblem(''); setAsking('dispose') }}
                    onPay={open.status !== 'draft' && (admin || may.post || (companyRecord?.permissions || []).includes('business-partners')) ? () => { setProblem(''); setAsking('pay') } : undefined}
                    onDownload={downloadAsset}
                    onOpenOrder={orderTab ? openOrder : undefined}
                    onUse={may.post ? () => { setProblem(''); setAsking('use') } : undefined}
                    costChanges={(orders?.changes || []).filter((row) => row.assetId === String(open._id))}
                    onClose={close}
                />
            ) : null}
            {editing ? (
                <AssetForm
                    start={editing.start}
                    groups={groups}
                    vendors={vendors}
                    employees={employees || []}
                    places={places}
                    methods={methods}
                    minDate={minDate}
                    busy={saving}
                    problem={problem}
                    onSave={saveAsset}
                    onAddVendor={addVendor}
                    onAddGroup={may.post ? () => { setProblem(''); setGrouping({ start: null }) } : undefined}
                    onClose={() => { setProblem(''); setEditing(null) }}
                />
            ) : null}
            {grouping ? <GroupForm start={grouping.start} chartOfAccounts={chartOfAccounts} busy={saving} problem={problem} onSave={saveGroup} onClose={() => { setProblem(''); setGrouping(null) }} /> : null}
            {asking === 'delete' && open ? (
                <Dialog title={`Delete the draft ${open.name} (${open.assetNo})?`} onClose={() => setAsking('')} onSubmit={removeDraft} footer={<><Button onClick={() => setAsking('')}>Keep it</Button><Button variant='danger' type='submit' disabled={saving}>Delete draft</Button></>}>
                    {problem ? <Notice tone='warn' title='Not deleted'>{problem}</Notice> : <p>It was never posted, so nothing in the books changes. This cannot be undone.</p>}
                </Dialog>
            ) : null}
            {asking === 'depreciate' && open ? <DepreciateDialog asset={open} final={finalFor('depreciate')} minDate={minDate} busy={saving} problem={problem} onClose={() => setAsking('')} onSave={(form) => act('assets/postDepreciation', { assetId: open._id, ...form }, 'The depreciation could not be posted.')} /> : null}
            {asking === 'use' && open ? <UseDialog assets={[open]} employees={employees || []} places={places} minDate={minDate} busy={saving} problem={problem} onClose={() => setAsking('')} onSave={(form) => act('assets/orders/startUse', form, 'It could not be put into use.')} /> : null}
            {asking === 'run' ? <RunDialog assets={snap?.assets || []} final={finalFor('run')} minDate={minDate} busy={saving} problem={problem} onClose={() => setAsking('')} onSave={(toDate) => act('assets/runDepreciation', { toDate }, 'The depreciation run could not finish.')} /> : null}
            {asking === 'dispose' && open ? <DisposeDialog asset={open} final={finalFor('dispose')} methods={paymentMethods || []} minDate={minDate} busy={saving} problem={problem} onClose={() => setAsking('')} onSave={(form) => act('assets/disposeAsset', { assetId: open._id, ...form }, 'The disposal could not be posted.')} /> : null}
            {asking === 'pay' && open ? <PayDialog asset={open} methods={methods} minDate={minDate} busy={saving} problem={problem} onClose={() => setAsking('')} onSave={pay} /> : null}
            {moving ? <SheetExport title='Export assets' file={today()} choices={exportChoices} onClose={() => setMoving(false)} /> : null}
        </main>
    )
}

const dateHint = (minDate, floor) => (minDate ? 'Without backlog access only today can be used.' : floor ? `From ${showDate(floor)} to today.` : 'Up to today.')

const DepreciateDialog = ({ asset, final, minDate, busy, problem, onClose, onSave }) => {
    const floor = [minDate, asset.postingDate].filter(Boolean).sort().pop()
    const [date, setDate] = useState(today())
    const [amount, setAmount] = useState('')
    const [notes, setNotes] = useState('')
    const worked = monthlyOf(asset, Number(asset.depreciated) || 0)
    const left = round2(Math.max((Number(asset.acquisitionCost) || 0) - (Number(asset.depreciated) || 0) - (Number(asset.residualValue) || 0), 0))
    const value = amount === '' ? worked : round2(amount)
    const wrong = !(value > 0) ? (amount === '' ? 'Nothing is worked out for this asset. Enter the amount.' : 'Enter an amount more than zero.') : value > left + 0.005 ? `Only ${money(left)} is left to depreciate.` : date < floor || date > today() ? 'Choose a date in the range shown.' : ''
    return (
        <Dialog title={`Post depreciation for ${asset.name}`} onClose={onClose} onSubmit={() => { if (!wrong && !busy) onSave({ postingDate: date, amount: amount === '' ? '' : value, notes }) }} footer={<><Button onClick={onClose}>Cancel</Button><Button variant='primary' type='submit' disabled={busy || !!wrong}>{busy ? 'Sending...' : final ? (value > 0 ? `Approve and post ${money(value)}` : 'Approve and post') : (value > 0 ? `Send ${money(value)} for approval` : 'Send for approval')}</Button></>}>
            {problem ? <div className='ux-message'><Notice tone='warn' title='Not posted'>{problem}</Notice></div> : null}
            <Field label='Month it is for' hint={dateHint(minDate, asset.postingDate)}><input type='date' value={date} min={floor} max={today()} onChange={(event) => setDate(event.target.value)} /></Field>
            <Field label='Amount' hint={worked > 0 ? `Leave blank to post ${money(worked)}, worked out by ${methodLabel(asset.depreciationMethod).toLowerCase()}.` : `${methodLabel(asset.depreciationMethod)}: enter the amount. ${money(left)} is left.`}><input type='number' min='0' step='any' inputMode='decimal' value={twoDp(amount)} placeholder={worked > 0 ? String(worked) : ''} onChange={(event) => setAmount(event.target.value)} /></Field>
            <Field label='Notes'><input value={notes} maxLength={500} onChange={(event) => setNotes(event.target.value)} /></Field>
            {wrong && (amount !== '' || !(worked > 0)) ? <p className='ast-error' role='alert'>{wrong}</p> : null}
        </Dialog>
    )
}

const RunDialog = ({ assets, final, minDate, busy, problem, onClose, onSave }) => {
    const [date, setDate] = useState(today())
    const due = assets.filter((asset) => inUse(asset) && asset.nextDepreciationDate && asset.nextDepreciationDate <= date)
    return (
        <Dialog title='Run depreciation' onClose={onClose} onSubmit={() => { if (!busy && due.length) onSave(date) }} footer={<><Button onClick={onClose}>Cancel</Button><Button variant='primary' type='submit' disabled={busy || !due.length}>{busy ? 'Sending...' : final ? `Approve and post for ${countOf(due.length, 'asset', 'assets')}` : `Send ${countOf(due.length, 'asset', 'assets')} for approval`}</Button></>}>
            {problem ? <div className='ux-message'><Notice tone='warn' title='The run stopped'>{problem}</Notice></div> : null}
            <p>{final ? 'You are the final approver, so it posts now.' : 'It is sent for approval and posts once the final approver agrees.'} Every month due up to this date is posted for every asset in use, each by its own method. Months already posted are skipped, and nothing goes below an asset's residual value.</p>
            <Field label='Up to' hint={dateHint(minDate)}><input type='date' value={date} min={minDate || undefined} max={today()} onChange={(event) => setDate(event.target.value)} /></Field>
            {due.length ? <p className='ux-note'>{due.slice(0, 6).map((asset) => nameOf(asset.name, asset.assetNo)).join(', ')}{due.length > 6 ? ` and ${due.length - 6} more` : ''}.</p> : <Notice title='Nothing is due up to that date'>Choose a later date, or come back next month.</Notice>}
            {due.some((asset) => asset.depreciationMethod === 'manual') ? <p className='ux-note'>Assets on manual depreciation are left out. Post theirs from each asset.</p> : null}
        </Dialog>
    )
}

const DisposeDialog = ({ asset, final, methods, minDate, busy, problem, onClose, onSave }) => {
    const floor = [minDate, asset.postingDate, asset.lastDepreciationDate].filter(Boolean).sort().pop()
    const [form, setForm] = useState({ postingDate: today(), saleProceeds: '', paymentMethod: '', buyer: '', buyerTaxId: '', vatType: '', notes: '' })
    const set = (name) => (event) => setForm((was) => ({ ...was, [name]: event.target.value }))
    const typed = round2(form.saleProceeds)
    // The buyer is charged VAT on an asset sold, and the gain leaves it out.
    const { settings: vatSettings, runs } = useVat()
    const taxable = typed > 0 && runs(form.postingDate)
    const vat = taxable && form.vatType ? { ...vatOn(typed, form.vatType, rateOf(vatSettings)), rate: rateOf(vatSettings) } : null
    const proceeds = vat ? vat.gross : typed
    const book = round2(asset.bookValue)
    const result = round2((vat ? vat.net : proceeds) - book)
    const wrong = taxable && !form.vatType ? 'Choose the VAT on the sale.' : proceeds < 0 ? 'What it was sold for cannot be below zero.' : proceeds > 0 && !form.paymentMethod ? 'Choose where the sale money went.' : form.postingDate < floor || form.postingDate > today() ? 'Choose a date in the range shown.' : ''
    return (
        <Dialog title={`Dispose of ${asset.name}`} onClose={onClose} onSubmit={() => { if (!wrong && !busy) onSave({ ...form, saleProceeds: typed }) }} footer={<><Button onClick={onClose}>Cancel</Button><Button variant='danger' type='submit' disabled={busy || !!wrong}>{busy ? 'Sending...' : !final ? 'Send for approval' : proceeds > 0 ? `Approve the sale for ${money(proceeds)}` : 'Approve and retire it'}</Button></>}>
            {problem ? <div className='ux-message'><Notice tone='warn' title='Not posted'>{problem}</Notice></div> : null}
            <p>{final ? 'You are the final approver, so it posts now. ' : 'It is sent for approval first. Once approved, '}it leaves the books: its cost and the depreciation so far are taken off, and any gain or loss is posted. It cannot be undone from here.</p>
            <Field label='Date' hint={dateHint(minDate, floor)}><input type='date' value={form.postingDate} min={floor} max={today()} onChange={set('postingDate')} /></Field>
            <Field label='Sold for' hint='Leave blank if it was thrown away or given away.'><input type='number' min='0' step='any' inputMode='decimal' value={twoDp(form.saleProceeds)} onChange={set('saleProceeds')} /></Field>
            <Field label='Money went into'>
                <select value={form.paymentMethod} onChange={set('paymentMethod')} disabled={!(proceeds > 0)}>
                    <option value=''>{proceeds > 0 ? 'Choose a payment method' : 'Nothing received'}</option>
                    {methods.map((method) => <option key={method.i_d || method.name} value={method.name}>{method.name}</option>)}
                </select>
            </Field>
            {taxable ? <VatSelect label='VAT on the sale' value={form.vatType} hint='Land and buildings are exempt. Most other assets carry VAT.' onChange={(vatType) => setForm((was) => ({ ...was, vatType }))} /> : null}
            <Field label='Sold to'><input value={form.buyer} maxLength={120} onChange={set('buyer')} /></Field>
            {taxable ? <Field label='Their tax ID' hint='Optional. Shown on the VAT return.'><input value={form.buyerTaxId} maxLength={40} onChange={set('buyerTaxId')} /></Field> : null}
            <Field label='Notes'><input value={form.notes} maxLength={1000} onChange={set('notes')} /></Field>
            <div className='ux-stats is-headline ast-totals'>
                <Stat label='Book value now' value={money(book)} />
                <Stat label='Sold for' value={money(proceeds)} note={vat?.tax ? `${money(vat.tax)} of it is VAT` : undefined} />
                <Stat label={result >= 0 ? 'Gain' : 'Loss'} value={money(Math.abs(result))} tone={result < 0 ? 'warn' : ''} />
            </div>
            {wrong && (form.saleProceeds || form.paymentMethod) ? <p className='ast-error' role='alert'>{wrong}</p> : null}
        </Dialog>
    )
}

const PayDialog = ({ asset, methods, minDate, busy, problem, onClose, onSave }) => {
    const owed = round2(asset.owed)
    const [form, setForm] = useState({ amount: String(owed), method: methods.length === 1 ? methods[0].name : '', date: today(), reference: '', notes: '' })
    const set = (name) => (event) => setForm((was) => ({ ...was, [name]: event.target.value }))
    const amount = round2(form.amount)
    const wrong = !(amount > 0) ? 'Enter an amount more than zero.' : amount > owed + 0.005 ? `Only ${money(owed)} is owed.` : !form.method ? 'Choose where the money came from.' : ''
    return (
        <Dialog title={`Pay ${asset.supplier} for ${asset.name}`} onClose={onClose} onSubmit={() => { if (!wrong && !busy) onSave({ ...form, amount }) }} footer={<><Button onClick={onClose}>Cancel</Button><Button variant='primary' type='submit' disabled={busy || !!wrong}>{busy ? 'Paying...' : `Pay ${money(amount)}`}</Button></>}>
            {problem ? <div className='ux-message'><Notice tone='warn' title='Not paid'>{problem}</Notice></div> : null}
            <p>{money(owed)} is still owed on {nameOf(asset.name, asset.assetNo)}. The payment shows on {asset.supplier}'s account under Customers and Vendors.</p>
            <Field label='Amount'><input type='number' min='0' step='any' inputMode='decimal' value={twoDp(form.amount)} onChange={set('amount')} /></Field>
            {amount > owed + 0.005 ? <Notice tone='warn' title={`More than the ${money(owed)} owed`} action={<Button small onClick={() => setForm((was) => ({ ...was, amount: String(owed) }))}>{`Use ${money(owed)}`}</Button>}>A payment cannot be more than what is owed on the asset.</Notice> : null}
            <Field label='Paid from'>
                <select value={form.method} onChange={set('method')}>
                    <option value=''>Choose a payment method</option>
                    {methods.map((method) => <option key={method.i_d || method.name} value={method.name}>{method.name}</option>)}
                </select>
            </Field>
            <Field label='Date' hint={dateHint(minDate)}><input type='date' value={form.date} min={minDate || undefined} max={today()} onChange={set('date')} /></Field>
            <Field label='Reference' hint='A transfer or receipt number, if there is one.'><input value={form.reference} maxLength={80} onChange={set('reference')} /></Field>
            <Field label='Notes'><input value={form.notes} maxLength={1000} onChange={set('notes')} /></Field>
        </Dialog>
    )
}

export default withPlace(Assets)
