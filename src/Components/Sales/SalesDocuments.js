import { useContext, useEffect, useMemo, useRef, useState } from 'react'
import { IoAdd, IoDownloadOutline, IoFunnelOutline } from 'react-icons/io5'
import ContextProvider from '../../Resources/ContextProvider'
import { canSeeBacklog, currentDayWindow } from '../../Resources/viewWindow'
import { sellsNow } from '../../Resources/locations'
import { deleteFile, uploadFile } from '../../Resources/ClientServerAPIConn/API/fileCrudApi'
import { Button, Card, Empty, Field, LoadFailed, Loading, Notice, Paged, SearchBox, Tag } from '../Shared/ui/kit'
import { useKept, useModuleLink } from '../Shared/ui/place'
import { SortHeading, SortSelect } from '../Shared/lists/sorting'
import SheetExport from '../Shared/lists/SheetExport'
import { showDate } from '../Employees/employeeFields'
import { exportPartnerDocumentToPDF } from '../DashView/pdfUtils'
import PartnerForm from '../BusinessPartners/PartnerForm'
import SalesDocForm from '../BusinessPartners/SalesDocForm'
import PaymentForm from '../BusinessPartners/PaymentForm'
import DocPanel from '../BusinessPartners/DocPanel'
import PartnerReports from '../BusinessPartners/PartnerReports'
import {
    DOCS, FIRST_SORT, NO_DOC_FILTERS, PAYMENT_COLUMNS, SALES_COLUMNS, STATE_CHOICES,
    accountsIn, choicesOf, countOf, inOrder, keyOf, matches, money, nameOf, paidByDocument, paymentRow, salesRow, today,
} from '../BusinessPartners/partnerFields'
import '../BusinessPartners/BusinessPartnersPage.css'
import { ApplyFilters, useDraft } from '../Shared/ui/draft'

const HERE = 'Sales'
const KINDS = ['quote', 'order', 'invoice', 'shipment', 'received']
const PRINT_TITLES = { quote: 'SALES QUOTE', order: 'SALES ORDER', invoice: 'SALES INVOICE', shipment: 'DELIVERY NOTE', received: 'PAYMENT RECEIPT' }
const PROOF_FOLDER = 'Business Partner Payment Proofs'
const isHeic = (file) => /heic|heif/i.test(file.type || '') || /\.(heic|heif)$/i.test(file.name || '')
const EMPTY = { customers: [], quotes: [], orders: [], invoices: [], shipments: [], customerPayments: [], purchases: [] }
// Payments share the list, so the Against column is added to the sales one.
const COLUMNS = [...SALES_COLUMNS.slice(0, 6), PAYMENT_COLUMNS.find((column) => column.key === 'method'), ...SALES_COLUMNS.slice(6)]

/**
 * Quotes, sales orders, invoices, shipments and money received from
 * customers, the same documents the Customers and Vendors page keeps. They
 * are written through the same routes, so the server checks the
 * business-partners permission for every read and write; this tab is only
 * shown to people who hold it.
 */
const SalesDocuments = ({ askRef = '', onAsked = () => {} }) => {
    const {
        server, fetchServer, company, companyRecord, settings, products, getProducts, paymentMethods,
        chartOfAccounts, getChartOfAccounts, intervalPeriod, allowBacklogs, getSessionStart, fileSrc, setAlert, setAlertState, setAlertTimeout,
    } = useContext(ContextProvider)

    const [snap, setSnap] = useState(null)
    const [failed, setFailed] = useState('')
    const [query, setQuery] = useKept('docQuery', '')
    const [filters, setFilters] = useKept('docFilters', NO_DOC_FILTERS)
    const [filtersOpen, setFiltersOpen] = useKept('docFiltersOpen', false)
    const [sort, setSort] = useKept('docSort', FIRST_SORT)
    const [openKey, setOpenKey] = useKept('docOpen', null)
    const [trail, setTrail] = useKept('docTrail', [])
    const [editing, setEditing] = useState(null)
    const [adding, setAdding] = useState(null)
    const [made, setMade] = useState('')
    const [twin, setTwin] = useState(null)
    const [moving, setMoving] = useState(false)
    const [saving, setSaving] = useState(false)
    const [problem, setProblem] = useState('')
    const turn = useRef(0)
    const linkTo = useModuleLink()

    const ask = (path, body = {}) => fetchServer('POST', body, path, server)
    const say = (text) => { setAlertState('success'); setAlert(text); setAlertTimeout(3500) }
    // Without backlog access the server takes today only, so the forms do too.
    const minDate = canSeeBacklog(companyRecord, allowBacklogs) ? '' : currentDayWindow(getSessionStart).start

    const load = async () => {
        if (!company) return
        const mine = turn.current + 1
        turn.current = mine
        const resp = await ask('business-partners/getSnapshot')
        if (turn.current !== mine) return
        if (resp?.err || !resp?.ok) { setFailed(resp?.mess || 'The quotes, orders and invoices could not be loaded. Check the connection and try again.'); return }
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

    const sellers = useMemo(() => (((settings || []).find((setting) => setting?.name === 'warehouses') || {}).warehouses || []).filter(sellsNow), [settings])
    const revenueAccounts = useMemo(() => accountsIn(chartOfAccounts, ['Revenue']), [chartOfAccounts])
    // A method with no module list is offered everywhere, as Settings has always treated it.
    const methods = (paymentMethods || []).filter((method) => !Array.isArray(method.modules) || method.modules.some((key) => ['productSales', 'accommodationSales', 'rentalSales'].includes(key)))

    const data = snap || EMPTY
    const ctx = useMemo(() => ({
        shipments: data.shipments,
        invoices: data.invoices,
        purchases: data.purchases,
        receipts: data.customerPayments,
        vendorPayments: [],
        invoicePaid: paidByDocument(data.customerPayments, 'invoiceNo'),
        billPaid: {},
    }), [data])
    const all = useMemo(() => [
        ...data.quotes.map((doc) => salesRow('quote', doc, ctx)),
        ...data.orders.map((doc) => salesRow('order', doc, ctx)),
        ...data.invoices.map((doc) => salesRow('invoice', doc, ctx)),
        ...data.shipments.map((doc) => salesRow('shipment', doc, ctx)),
        ...data.customerPayments.map((doc) => paymentRow('received', doc, ctx)),
    ], [data, ctx])

    const words = keyOf(query).split(/\s+/).filter(Boolean)
    const rows = useMemo(() => inOrder(all.filter((row) => {
        if (!matches(row, words)) return false
        if (filters.kind && row.kind !== filters.kind) return false
        if (filters.state && row.state !== filters.state) return false
        if (filters.partner && row.partner !== filters.partner) return false
        if (filters.method && row.method !== filters.method) return false
        if (filters.from && row.date < filters.from) return false
        if (filters.to && row.date > filters.to) return false
        return true
    }), sort), [all, query, filters, sort]) // eslint-disable-line react-hooks/exhaustive-deps
    const narrowed = !!query.trim() || Object.values(filters).some(Boolean)
    const clear = () => { setQuery(''); setFilters(NO_DOC_FILTERS) }
    // Dates and the filters panel wait for Apply filters; search stays instant.
    const filterDraft = useDraft(filters)
    const onFilter = (event) => { const { name, value } = event.target; filterDraft.set(name, value) }
    const applyFilters = () => {
        const picked = filterDraft.draft
        if (picked.from && picked.to && picked.from > picked.to) { setAlertState('error'); setAlert('The From date is after the To date. Pick a From date on or before the To date.'); setAlertTimeout(5000); return }
        setFilters(picked)
    }

    // ---------- what is open ----------
    const openRow = openKey ? all.find((row) => row.key === openKey) || null : null
    const missing = !!openKey && !!snap && !openRow
    const labelOf = (key) => { const row = all.find((entry) => entry.key === key); return row ? `${DOCS[row.kind].label} ${row.id}`.trim() : 'the last document' }
    const openFresh = (key) => { setProblem(''); setTrail([]); setOpenKey(key) }
    const openFrom = (key) => { setProblem(''); if (openKey) setTrail((was) => [...was, openKey]); setOpenKey(key) }
    const stepBack = () => { setProblem(''); const last = trail[trail.length - 1]; setTrail((was) => was.slice(0, -1)); setOpenKey(last) }
    const close = () => { setProblem(''); setOpenKey(null); setTrail([]) }
    const openRef = (kind, number) => {
        const found = all.find((row) => row.id === number && (!kind || row.kind === kind))
        if (found) { openFrom(found.key); return }
        setProblem(`${number} is not on this page. It may be older than what is loaded, or a vendor document, which Customers and Vendors shows.`)
    }
    // A customer's own page lives in Customers and Vendors; Back returns here.
    const openPartner = (kind, id) => {
        const go = linkTo('business-partners', { [kind]: id }, HERE)
        if (go) go()
        else setProblem('Their page is in Customers and Vendors, which you cannot open.')
    }

    // A document number chosen in a report on the Reports tab.
    useEffect(() => {
        if (!askRef || !snap) return
        openRef(null, askRef)
        onAsked()
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [askRef, !!snap])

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
    const saveSales = (type, document) => during(async () => {
        const resp = await ask('business-partners/upsertSalesDocument', { type, document })
        if (resp?.err || !resp?.ok) return resp?.mess || 'It could not be saved. Check the connection and try again.'
        say(resp.mess || 'Saved.')
        setEditing(null)
        await load()
        openFrom(`${type}:${resp.record._id}`)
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
    const savePayment = (payment, file) => during(async () => {
        let proof = {}
        if (file) {
            let blob = file
            if (isHeic(file)) {
                try {
                    const { default: heic2any } = await import('heic2any')
                    blob = await heic2any({ blob: file, toType: 'image/jpeg', quality: 0.9 })
                } catch { return 'That iPhone photo could not be turned into a JPEG. Take it again, or choose another picture.' }
            }
            const sent = await uploadFile(blob, `${company}/${PROOF_FOLDER}`, Date.now(), company, 'CustomerPayments', server)
            if (sent?.mess || !sent?.downloadLink) return sent?.mess || 'The proof could not be uploaded, so nothing was recorded. Try again, or record it without the proof.'
            proof = { proofImgId: sent.imgId, proofViewLink: sent.viewLink, proofDownloadLink: sent.downloadLink }
        }
        const { partnerId, ...rest } = payment
        const resp = await ask('business-partners/postCustomerPayment', { payment: { ...rest, ...proof, customerId: partnerId } })
        if (resp?.err || !resp?.ok) {
            // Nothing points at the file, so it goes rather than sitting in storage.
            if (proof.proofImgId) deleteFile(proof.proofImgId, server).catch(() => {})
            return resp?.mess || 'The payment could not be recorded. Check the connection and try again.'
        }
        say(resp.mess || 'Payment recorded.')
        setEditing(null)
        await load()
        if (resp.record?._id) openFrom(`received:${resp.record._id}`)
        return ''
    })
    const saveCustomer = (payload) => during(async () => {
        setTwin(null)
        const resp = await ask('business-partners/upsertCustomer', { customer: payload })
        if (resp?.existing) { setTwin({ ...resp.existing, kind: 'customer' }); return '' }
        if (resp?.err || !resp?.ok) return resp?.mess || 'The customer could not be saved. Check the connection and try again.'
        say(resp.mess || `${resp.record.name} saved.`)
        await load()
        setAdding(null)
        setMade(String(resp.record._id))
        return ''
    })

    const printDoc = (row) => during(async () => {
        const { kind, doc } = row
        const facts = [
            ['Customer', nameOf(doc.customerName, doc.customerNo)],
            ['Due', kind !== 'shipment' && kind !== 'received' ? showDate(doc.dueDate) : ''],
            ['Made from', doc.sourceOrderNo || doc.sourceQuoteNo || ''],
            ['Paid by', kind === 'received' ? doc.payPoint : ''],
            ['Reference', doc.reference || ''],
            ['Status', row.stateLabel || ''],
        ]
        const madeIt = await exportPartnerDocumentToPDF({ title: doc.creditNote ? 'CREDIT NOTE' : doc.vat && kind === 'invoice' ? 'VAT INVOICE' : PRINT_TITLES[kind], companyRecord, doc, documentNo: row.id, facts, payment: kind === 'received', server, fetchServer })
        if (madeIt !== false) say('Document downloaded.')
        return ''
    })

    const exportRows = () => ({
        columns: COLUMNS.map((column) => ({ name: column.key, heading: column.label, type: column.number ? 'number' : column.date ? 'date' : 'text' })),
        rows: rows.map((row) => ({ ...row, kind: DOCS[row.kind]?.label || row.kind })),
    })
    const openInvoices = all.filter((row) => row.kind === 'invoice' && row.state !== 'cancelled').map((row) => ({ id: row.id, partnerId: row.partnerId, owed: row.owed }))

    const cell = (column, row) => {
        const value = row[column.key]
        if (column.key === 'stateLabel') return <Tag tone={row.tone}>{value}</Tag>
        if (column.key === 'kind') return DOCS[value]?.label || value
        if (column.key === 'partner') return <button type='button' className='ux-row-button'>{value || '-'}</button>
        if (column.date) return showDate(value) || '-'
        if (column.number) return money(value)
        return value || '-'
    }

    return (
        <>
            {failed && snap ? <div className='ux-message'><Notice tone='warn' title='This may be out of date' action={<Button small onClick={load}>Try again</Button>}>{failed}</Notice></div> : null}
            {problem && !openRow && !editing ? <div className='ux-message'><Notice tone='warn' title='This needs your attention' action={<Button small onClick={() => setProblem('')}>Dismiss</Button>}><span role='alert'>{problem}</span></Notice></div> : null}
            {missing ? <div className='ux-message'><Notice tone='warn' title='That document is not here' action={<Button small onClick={close}>Close</Button>}>It may have been deleted, or it is older than what is loaded.</Notice></div> : null}

            <div className='ux-toolbar'>
                <SearchBox label='Search by number, customer or reference' value={query} onChange={(event) => setQuery(event.target.value)} />
                <Button aria-expanded={filtersOpen} onClick={() => setFiltersOpen((was) => !was)}><IoFunnelOutline /> Filters</Button>
                <SortSelect label='Sort documents' columns={COLUMNS} sort={sort} onSort={setSort} />
                <ApplyFilters changed={filterDraft.changed} onApply={applyFilters} clearable={narrowed} onClear={clear} />
                <span className='ux-count' role='status'>{`${countOf(rows.length, 'document', 'documents')} of ${all.length}`}</span>
                <Button disabled={!rows.length} onClick={() => setMoving(true)}><IoDownloadOutline /> Export</Button>
                <Button onClick={() => { setProblem(''); setEditing({ form: 'payment' }) }}>Payment from a customer</Button>
                <Button variant='primary' onClick={() => { setProblem(''); setEditing({ form: 'sales', type: 'quote' }) }}><IoAdd /> New quote, order or invoice</Button>
            </div>
            {filtersOpen ? (
                <div className='ux-filters'>
                    <Field label='Kind'>
                        <select name='kind' value={filterDraft.draft.kind} onChange={onFilter}>
                            <option value=''>Any kind</option>
                            {KINDS.map((key) => <option key={key} value={key}>{DOCS[key].label}</option>)}
                        </select>
                    </Field>
                    <Field label='State'>
                        <select name='state' value={filterDraft.draft.state} onChange={onFilter}>
                            <option value=''>Any state</option>
                            {STATE_CHOICES.sales.map((entry) => <option key={entry.key} value={entry.key}>{entry.label}</option>)}
                        </select>
                    </Field>
                    <Field label='Customer'>
                        <select name='partner' value={filterDraft.draft.partner} onChange={onFilter}>
                            <option value=''>Anyone</option>
                            {choicesOf(all, 'partner').map((name) => <option key={name} value={name}>{name}</option>)}
                        </select>
                    </Field>
                    <Field label='Paid by'>
                        <select name='method' value={filterDraft.draft.method} onChange={onFilter}>
                            <option value=''>Any method</option>
                            {choicesOf(all, 'method').map((name) => <option key={name} value={name}>{name}</option>)}
                        </select>
                    </Field>
                    <Field label='From'><input type='date' name='from' value={filterDraft.draft.from} max={filterDraft.draft.to || undefined} onChange={onFilter} /></Field>
                    <Field label='To'><input type='date' name='to' value={filterDraft.draft.to} min={filterDraft.draft.from || undefined} onChange={onFilter} /></Field>
                </div>
            ) : null}

            <Card flush>
                {!snap && failed ? <LoadFailed onRetry={() => { setFailed(''); load() }}>{failed}</LoadFailed>
                    : !snap ? <Loading label='Loading quotes, orders and invoices' rows={6} />
                        : !rows.length ? (
                            <Empty title={narrowed ? 'Nothing matches' : 'No quotes, orders or invoices yet'}>
                                {narrowed ? <Button small onClick={clear}>Clear search and filters</Button> : 'Press New quote, order or invoice to start. Documents made in Customers and Vendors show here too.'}
                            </Empty>
                        ) : (
                            <Paged rows={rows} label='documents' keepAs='sales-documents' resetKey={`${query}|${Object.values(filters).join('|')}|${sort.key}|${sort.down}`}>{(page) => (
                                <table className='ux-table'>
                                    <thead><tr>{COLUMNS.map((column) => <SortHeading key={column.key} column={column} sort={sort} onSort={setSort} className={column.number ? 'is-number' : undefined} />)}</tr></thead>
                                    <tbody>
                                        {page.map((row) => (
                                            <tr key={row.key} className={`is-link${openKey === row.key ? ' is-selected' : ''}`} onClick={() => openFresh(row.key)}>
                                                {COLUMNS.map((column) => (
                                                    <td key={column.key} data-label={column.label} className={column.number ? 'is-number' : column.date ? 'ux-date' : column.key === 'id' ? 'ux-id' : undefined}>{cell(column, row)}</td>
                                                ))}
                                            </tr>
                                        ))}
                                    </tbody>
                                </table>
                            )}</Paged>
                        )}
            </Card>

            {openRow && !editing ? (
                <DocPanel
                    key={openRow.key}
                    row={openRow}
                    ctx={ctx}
                    mayPrint
                    minDate={minDate}
                    busy={saving}
                    problem={problem}
                    from={trail.length ? labelOf(trail[trail.length - 1]) : ''}
                    fileSrc={fileSrc}
                    onBack={trail.length ? stepBack : undefined}
                    onOpenPartner={openPartner}
                    onOpenRef={openRef}
                    onEdit={() => { setProblem(''); setEditing({ form: 'sales', type: openRow.kind, doc: openRow.doc }) }}
                    onMake={(type) => { setProblem(''); setEditing({ form: 'sales', type, source: { kind: openRow.kind, doc: openRow.doc } }) }}
                    onShip={(date) => ship(openRow, date)}
                    onCancel={() => cancelDoc(openRow)}
                    onPay={() => { setProblem(''); setEditing({ form: 'payment', partnerId: openRow.partnerId, against: openRow.id }) }}
                    onPrint={() => printDoc(openRow)}
                    onCredited={async (resp) => { say(resp.mess); await load() }}
                    onClose={close}
                />
            ) : null}
            {editing?.form === 'sales' ? (
                <SalesDocForm
                    type={editing.type}
                    doc={editing.doc || null}
                    source={editing.source || null}
                    customerId=''
                    madeId={made}
                    customers={data.customers}
                    products={products || []}
                    places={sellers}
                    accounts={revenueAccounts}
                    minDate={minDate}
                    busy={saving}
                    problem={adding ? '' : problem}
                    onSave={saveSales}
                    onAddCustomer={() => { setProblem(''); setTwin(null); setAdding(true) }}
                    onClose={() => { setProblem(''); setEditing(null) }}
                />
            ) : null}
            {editing?.form === 'payment' ? (
                <PaymentForm
                    kind='received'
                    partners={data.customers}
                    partnerId={editing.partnerId || ''}
                    against={editing.against || ''}
                    openDocs={openInvoices}
                    methods={methods}
                    minDate={minDate}
                    busy={saving}
                    problem={problem}
                    onSave={savePayment}
                    onClose={() => { setProblem(''); setEditing(null) }}
                />
            ) : null}
            {adding ? (
                <PartnerForm
                    kind='customer'
                    busy={saving}
                    problem={problem}
                    twin={twin}
                    onSave={saveCustomer}
                    onUseTwin={() => { setAdding(null); setMade(String(twin._id)); setTwin(null) }}
                    onClose={() => { setTwin(null); setProblem(''); setAdding(null) }}
                />
            ) : null}
            {moving ? (
                <SheetExport
                    title='Export quotes, orders and invoices'
                    file={today()}
                    choices={[{ key: 'documents', sheet: 'Sales documents', label: 'The documents on screen', note: `${countOf(rows.length, 'document', 'documents')}, as filtered on screen.`, make: exportRows }]}
                    onClose={() => setMoving(false)}
                />
            ) : null}
        </>
    )
}

/**
 * The customer reports from Customers and Vendors (aged receivables, ledger,
 * balances). The server works them out and checks the same permission.
 */
export const SalesPartnerReports = ({ onOpenRef }) => {
    const { server, fetchServer, company, companyRecord, centralCompany } = useContext(ContextProvider)
    const [customers, setCustomers] = useState(null)
    const [failed, setFailed] = useState('')
    const ask = (path, body = {}) => fetchServer('POST', body, path, server)
    const load = async () => {
        setFailed('')
        const resp = await ask('business-partners/getSnapshot')
        if (resp?.err || !resp?.ok) { setFailed(resp?.mess || 'The customers could not be loaded. Check the connection and try again.'); return }
        setCustomers(resp.customers || [])
    }
    useEffect(() => {
        if (company) load()
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [company])
    const companyInfo = {
        name: companyRecord?.name || company || 'Company',
        address: companyRecord?.address || '',
        phone: companyRecord?.phone || companyRecord?.mobile || '',
        email: companyRecord?.email || companyRecord?.emailid || '',
        logoUrl: centralCompany?.logoUrl || null,
    }
    if (failed && !customers) return <Card title='Customer reports'><LoadFailed onRetry={load}>{failed}</LoadFailed></Card>
    if (!customers) return <Card title='Customer reports'><Loading label='Loading the customers' rows={3} /></Card>
    return <PartnerReports side='customer' title='Customer reports' ask={ask} customers={customers} companyInfo={companyInfo} onOpenRef={(kind, number) => onOpenRef(number)} />
}

export default SalesDocuments
