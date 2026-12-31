import ApprovalCallout from '../Shared/ui/ApprovalCallout'
import { useContext, useEffect, useMemo, useRef, useState } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { IoAdd, IoArrowBack, IoCloudUploadOutline, IoDocumentTextOutline, IoDownloadOutline, IoFunnelOutline } from 'react-icons/io5'
import ContextProvider from '../../Resources/ContextProvider'
import useOpenApproval from '../../Resources/useOpenApproval'
import { glRecordId } from '../../Resources/glLink'
import { canSeeBacklog, currentDayWindow } from '../../Resources/viewWindow'
import { getQueueSummary, syncPendingChanges } from '../../Resources/offlineSync'
import ApprovalBox from '../../Resources/ApprovalBox/ApprovalBox'
import { Button, Card, Empty, Field, LoadFailed, Loading, Notice, Paged, SearchBox, SectionHead, Stat, Tabs, Tag } from '../Shared/ui/kit'
import { ApplyFilters, useDraft } from '../Shared/ui/draft'
import { takeMade, useAskedFor, useKept, useModuleLink, withPlace } from '../Shared/ui/place'
import { SortHeading, SortSelect } from '../Shared/lists/sorting'
import SheetExport from '../Shared/lists/SheetExport'
import { showDate } from '../Employees/employeeFields'
import { exportExpenseDocumentToPDF } from '../DashView/pdfUtils'
import ExpensesReport from './ExpensesReport/ExpensesReport'
import ExpenseForm from './ExpenseForm'
import useBudgetCheck from '../Shared/budgetCheck'
import ExpensePanel from './ExpensePanel'
import ExpenseAccount from './ExpenseAccount'
import {
    COLUMNS, DATE_KINDS, FIRST_REQUEST_SORT, FIRST_SORT, KINDS, MODULE, NO_FILTERS, REQUEST_COLUMNS, SECTION, STATES,
    choicesOf, countOf, expenseAccounts, expenseRow, inOrder, isExpenseRequest, keyOf, legsOf, linesOf, matches, money, personName, requestRow, salaryRows, stateOf, today, whoIs,
} from './expenseFields'
// Expenses.css stays imported: the Dashboard loads this page on every screen,
// and Sales, Delivery and Accommodation still borrow its global rules until
// they are redesigned.
import './Expenses.css'
import './ExpensesPage.css'

// The list loads the last 60 days by when each expense was recorded. A start
// date older than that, or going by another date, loads everything instead.
const RECENT_DAYS = 60
const recentFrom = () => new Date(Date.now() - RECENT_DAYS * 86400000).toISOString().slice(0, 10)
const NO_REQUEST_FILTERS = { state: '' }
const monthStart = () => { const now = new Date(); return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-01` }
const firstFilters = () => ({ ...NO_FILTERS, from: monthStart(), to: today() })
const TITLES = { expensePO: 'PURCHASE ORDER', expenseInvoice: 'PAYMENT INVOICE' }
const DEPARTMENTS = ['Admin']

const Expenses = () => {
    const {
        storePath, server, intervalPeriod, fetchServer, companyRecord, allowBacklogs, getSessionStart, company, getDate,
        expenses, getExpenses, employees, getEmployees, attendance, getAttendance, months, monthDays, chartOfAccounts, getChartOfAccounts,
        setAlert, setAlertState, setAlertTimeout, setCurApproval, approvals, getApprovals, postApprovalUpdate,
        requestApproval, removeApproval, canApproveSection, postsDirectly, approvalWaitsForMe, isOwnApproval, setApprovalStatus, setApprovalMessage, paymentMethods,
    } = useContext(ContextProvider)

    const [records, setRecords] = useState(null)
    const [failed, setFailed] = useState('')
    const [pending, setPending] = useState(0)
    const [tab, setTab] = useKept('tab', 'expenses')
    const [query, setQuery] = useKept('query', '')
    const [filters, setFilters] = useKept('filters', firstFilters())
    const [requestFilters, setRequestFilters] = useKept('requestFilters', NO_REQUEST_FILTERS)
    const [filtersOpen, setFiltersOpen] = useKept('filtersOpen', false)
    const [sort, setSort] = useKept('sort', FIRST_SORT)
    const [requestSort, setRequestSort] = useKept('requestSort', FIRST_REQUEST_SORT)
    const [openKey, setOpenKey] = useKept('open', null)
    // An expense half written when someone went to add its vendor.
    const [draft, setDraft] = useKept('draft', null)
    const [vendors, setVendors] = useState([])
    const [wantedNo, setWantedNo] = useState('')
    const [editing, setEditing] = useState(null)
    const [answering, setAnswering] = useState(false)
    const [adding, setAdding] = useState(false)
    const [moving, setMoving] = useState('') // 'export' or 'report' while that window is open
    const [saving, setSaving] = useState(false)
    const [syncing, setSyncing] = useState(false)
    const [problem, setProblem] = useState('')
    const turn = useRef(0)
    const { asked, from, back, done } = useAskedFor('expense')
    const linkTo = useModuleLink()
    // The General Ledger opens the expense an entry came from with
    // ?openGlSource=Expenses:<_id>.
    const location = useLocation()
    const navigate = useNavigate()
    const glSource = new URLSearchParams(location.search).get('openGlSource') || ''
    const glId = glSource.startsWith('Expenses:') ? glRecordId(glSource.slice('Expenses:'.length)) : ''

    useEffect(() => {
        storePath('expenses')
        document.title = 'Expenses | Enterprise Compute Central'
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
    const mayPrint = admin || held.includes('print_purchase_doc')
    const mayAddAccount = admin || held.includes('add_expense_category')
    const backlog = canSeeBacklog(companyRecord, allowBacklogs)

    const window_ = backlog ? { start: filters.from, end: filters.to } : currentDayWindow(getSessionStart)
    const dateBy = DATE_KINDS.some((kind) => kind.key === filters.dateBy) ? filters.dateBy : 'date'
    const wide = !!glId || !!asked || (backlog && !!filters.from && (filters.from < recentFrom() || dateBy !== 'date'))

    const load = async () => {
        const name = company || window.localStorage.getItem('sessn-cmp')
        if (!name) return
        const mine = turn.current + 1
        turn.current = mine
        const resp = await ask('getDocsDetails', {
            database: name, collection: 'Expenses',
            prop: wide ? {} : { createdAt: { $gte: Date.now() - RECENT_DAYS * 86400000 } },
        })
        if (turn.current !== mine) return
        if (resp?.err || !Array.isArray(resp?.record)) setFailed(resp?.mess || 'Expenses could not be loaded. Check the connection and try again.')
        else { setRecords(resp.record); setFailed('') }
    }
    // Read on its own and tried once more, so a slow list elsewhere never
    // leaves the vendors empty.
    const loadVendors = async (attempt = 1) => {
        const name = company || window.localStorage.getItem('sessn-cmp')
        if (!name) return
        const resp = await ask('getDocsDetails', { database: name, collection: 'Vendors' })
        if (!resp?.err && Array.isArray(resp?.record)) { setVendors(resp.record); return }
        if (attempt < 2) setTimeout(() => loadVendors(attempt + 1), 1500)
    }
    const countPending = async () => {
        const name = company || window.localStorage.getItem('sessn-cmp')
        if (!name || !email) return
        try { setPending((await getQueueSummary(name, email)).pending || 0) } catch { setPending(0) }
    }

    // Again when someone else changes an expense: the live update changes `expenses`.
    useEffect(() => {
        if (company) load()
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [company, expenses, wide])
    useEffect(() => {
        const name = company || window.localStorage.getItem('sessn-cmp')
        if (!name) return undefined
        const refresh = () => {
            loadVendors()
            countPending()
            getApprovals(name, companyRecord)
            getEmployees(name, companyRecord)
            getAttendance(name)
        }
        refresh()
        const timer = setInterval(() => { refresh(); load() }, intervalPeriod)
        return () => clearInterval(timer)
        // The helpers are remade on every render; these are what it depends on.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [company, intervalPeriod])

    // Back from adding a vendor: the expense being written opens again as it
    // was, with the new vendor chosen.
    useEffect(() => {
        if (!draft?.start) return
        const made = takeMade('vendor')
        setEditing({ previous: draft.previous || null, start: made ? { ...draft.start, fields: { ...draft.start.fields, vendorId: String(made._id) } } : draft.start })
        setDraft(null)
        // Once, on coming back.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [])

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
    useOpenApproval(MODULE, (approval) => { setTab('requests'); setOpenKey(`r:${approval.createdAt}`) })
    useEffect(() => () => setCurApproval(null), []) // eslint-disable-line react-hooks/exhaustive-deps

    // A method with no module list is offered everywhere, as Settings has always treated it.
    const methods = (paymentMethods || []).filter((method) => !Array.isArray(method.modules) || method.modules.includes('expense'))
    const accounts = useMemo(() => expenseAccounts(chartOfAccounts), [chartOfAccounts])

    const expenseRows = useMemo(() => (records || []).map((record) => expenseRow(record, { employees })), [records, employees])
    // Salary months follow the dates chosen, as they always did on this page.
    const salaries = useMemo(() => (dateBy === 'date' ? salaryRows(attendance, { from: window_.start, to: window_.end, months, monthDays }) : []),
        [attendance, window_.start, window_.end, dateBy]) // eslint-disable-line react-hooks/exhaustive-deps
    const allRows = useMemo(() => [...expenseRows, ...salaries], [expenseRows, salaries])
    const inRange = (date) => !!date && (!window_.start || date >= window_.start) && (!window_.end || date <= window_.end)
    const dated = useMemo(() => allRows.filter((row) => inRange(row[dateBy])), [allRows, dateBy, window_.start, window_.end]) // eslint-disable-line react-hooks/exhaustive-deps
    const words = keyOf(query).split(/\s+/).filter(Boolean)
    const rows = useMemo(() => inOrder(dated.filter((row) => (
        (!filters.kind || row.kind === filters.kind) && (!filters.category || row.category === filters.category)
        && (!filters.department || row.department === filters.department) && (!filters.handler || row.handler === filters.handler)
        && (!filters.paidFrom || row.paidFrom.split(', ').includes(filters.paidFrom))
        && matches(row, words)
    )), sort), [dated, filters, query, sort]) // eslint-disable-line react-hooks/exhaustive-deps

    const visibleRequests = useMemo(() => (approvals || []).filter(isExpenseRequest)
        // Anyone here may know a request is waiting. The rest is for whoever
        // sent it and whoever can act on it.
        .filter((approval) => stateOf(approval).key === 'waiting' || seesAll || approver || isOwnApproval(approval))
        .map((approval) => requestRow(approval, { employees })),
    // isOwnApproval only reads the signed-in person.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [approvals, seesAll, approver, email, employees])
    const requestRows = useMemo(() => {
        const { key, down } = requestSort
        return visibleRequests
            // Waiting for you shows every one, whatever the dates, so none is missed.
            .filter((row) => (requestFilters.state === 'forme' || inRange(row.date)) && (!requestFilters.state || (requestFilters.state === 'forme' ? !!approvalWaitsForMe?.(row.approval) : row.state === requestFilters.state))
                && (!filters.category || row.category === filters.category) && matches(row, words))
            .sort((a, b) => { const order = typeof a[key] === 'number' ? a[key] - b[key] : String(a[key]).localeCompare(String(b[key]), undefined, { numeric: true }); return (down ? -order : order) || b.createdAt - a.createdAt })
    }, [visibleRequests, requestFilters, filters.category, query, requestSort, window_.start, window_.end]) // eslint-disable-line react-hooks/exhaustive-deps

    // A link from another module names the expense by its number or createdAt,
    // and the General Ledger by its _id.
    useEffect(() => {
        if ((!asked && !glId) || !records) return
        const found = expenseRows.find((row) => (asked && (row.id === asked || String(row.createdAt) === String(asked))) || (glId && String(row.record._id) === glId))
        setTab('expenses')
        setOpenKey(found ? found.key : `e:${asked || glId}`)
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [asked, glId, !!records])
    useEffect(() => {
        if (!wantedNo) return
        const found = expenseRows.find((row) => row.id === wantedNo)
        if (found) { setOpenKey(found.key); setWantedNo('') }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [wantedNo, expenseRows])

    const openRow = !openKey ? null : openKey.startsWith('r:')
        ? visibleRequests.find((row) => row.key === openKey) || null
        : allRows.find((row) => row.key === openKey) || null
    const missing = !!openKey && !openRow && (openKey.startsWith('r:') || (openKey.startsWith('e:') && !!records))
    const request = openRow?.approval || null
    const record = openRow?.record || null

    const open = (row) => { setProblem(''); setOpenKey(row.key) }
    // A ledger link is dropped from the address once its expense is closed,
    // so it does not open again.
    const close = () => { setProblem(''); setOpenKey(null); setAnswering(false); done(); if (glId) navigate(location.pathname, { replace: true, state: location.state }) }
    const changed = async () => { getExpenses(company); getApprovals(company, companyRecord); await load() }
    const { guard, budgetDialog } = useBudgetCheck()
    const during = async (work) => {
        if (saving) return
        setSaving(true)
        setProblem('')
        let problemWith
        try { problemWith = await work() } catch (error) { problemWith = error?.message || 'Something went wrong. Check the connection and try again.' }
        setSaving(false)
        if (problemWith) setProblem(problemWith)
    }

    const send = async ({ fields, date }, previous) => {
        const createdAt = Date.now()
        const resp = await guard((extra) => requestApproval(company, MODULE, SECTION, {
            data: { ...fields, postingDate: date, createdAt, ...extra }, createdAt, postingDate: date, isApproval: true, handlerId: email,
            messages: previous ? [...(Array.isArray(previous.messages) ? previous.messages : []), { message: previous.message, createdAt: Date.now() }] : [],
        }), `Expense of ${money(fields.expensesAmount)}`)
        if (!resp?.completed) return resp?.mess || 'The request could not be sent. Please try again.'
        if (previous) await removeApproval(company, MODULE, SECTION, { createdAt: previous.createdAt, postingDate: previous.postingDate })
        setEditing(null)
        setOpenKey(null)
        getApprovals(company, companyRecord)
        setTab('requests')
        say('Sent for approval. Once approved, post it to record the expense.')
        return ''
    }
    const record_ = async ({ fields, date }, previous) => {
        const createdAt = Date.now()
        const resp = await guard((extra) => ask('createDoc', { database: company, collection: 'Expenses', update: { ...fields, postingDate: date, createdAt, ...extra } }), `Expense of ${money(fields.expensesAmount)}`)
        if (resp?.err) return resp.mess || 'The expense could not be recorded. Nothing was saved. Please try again.'
        if (previous) await removeApproval(company, MODULE, SECTION, { createdAt: previous.createdAt, postingDate: previous.postingDate })
        setEditing(null)
        setTab('expenses')
        setOpenKey(`e:${createdAt}`)
        await changed()
        say(`Expense of ${money(fields.expensesAmount)} recorded and paid.`)
        return ''
    }
    const save = (form) => during(() => (postsNow ? record_(form, editing.previous) : send(form, editing.previous)))

    // The server posts it, with the figures that were approved.
    const postRequest = () => during(async () => {
        const resp = await ask('approvals/postApproved', { module: MODULE, section: SECTION, createdAt: request.createdAt })
        if (resp?.err || !resp?.posted) return resp?.mess || 'It could not be posted. Please try again.'
        setOpenKey(null)
        setTab('expenses')
        if (resp.documentNo) setWantedNo(resp.documentNo)
        await changed()
        say(`Posted as ${resp.documentNo || 'an expense'}.`)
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
    // A posted expense is in the books, so it is reversed and kept, never
    // deleted. The server reverses its entries (records/reverse).
    const reverse = (reason) => during(async () => {
        const resp = await ask('records/reverse', { database: company, collection: 'Expenses', id: record._id, createdAt: record.createdAt, reason })
        if (resp?.err) return resp.mess || 'It could not be reversed. Nothing was changed. Please try again.'
        const name = record.documentNo || 'The expense'
        close()
        await changed()
        say(`${name} reversed. It stays in the list, marked Reversed.`)
        return ''
    })
    const addAccount = (account) => during(async () => {
        const resp = await ask('updateOneDoc', { database: company, collection: 'ChartOfAccounts', prop: [{ name: 'Expenses' }, { accounts: [...accounts.all, account] }] })
        if (resp?.err || resp?.updated === false) return resp?.mess || 'The account could not be added. Please try again.'
        setAdding(false)
        getChartOfAccounts(company)
        say(`${account.name} added. It can be chosen as a category now.`)
        return ''
    })
    const print = (type) => during(async () => {
        const fields = record || { ...(request.data || {}) }
        const who = (login) => whoIs(employees || [], login)
        const date = record ? record.postingDate : request?.postingDate
        const moreFacts = [
            ['Handled by', personName(employees || [], fields.expensesHandler)],
            ...(record ? [
                ['Approved', openRow.approved ? `${showDate(openRow.approved)}${record.approvedBy ? ` by ${who(record.approvedBy)}` : ''}` : ''],
                ['Recorded', showDate(openRow.recorded)],
                ['Paid from', legsOf(record).map((leg) => `${leg.payPoint} ${money(leg.amount)}`).join(', ')],
            ] : [['Sent by', who(request?.handlerId)]]),
        ]
        const made = await exportExpenseDocumentToPDF({
            type, title: TITLES[type], companyRecord, fields, entries: linesOf(fields), expenseDate: date,
            curApproval: request ? { ...request, approvedBy: (request.approvers || []).map(who).join(', ') || who(request.approvedBy) } : null,
            getDate, server, fetchServer, moreFacts,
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
    const spent = dated.filter((row) => row.kind === 'expense')
    const spentTotal = spent.reduce((sum, row) => sum + row.amount, 0)
    const salaryTotal = salaries.filter((row) => inRange(row.date)).reduce((sum, row) => sum + row.amount, 0)
    const byCategory = Object.entries(spent.reduce((all, row) => ({ ...all, [row.category || 'No category']: (all[row.category || 'No category'] || 0) + row.amount }), {})).sort((a, b) => b[1] - a[1])
    const waitingRequests = visibleRequests.filter((row) => row.state === 'waiting').length
    const forMe = visibleRequests.filter((row) => approvalWaitsForMe?.(row.approval))
    const approvedRequests = visibleRequests.filter((row) => row.state === 'approved').length
    const dateWord = dateBy === 'date' ? '' : `${DATE_KINDS.find((kind) => kind.key === dateBy).label.toLowerCase()} `
    const range = !backlog ? 'today' : window_.start || window_.end ? `${dateWord}from ${showDate(window_.start) || 'the start'} to ${showDate(window_.end) || 'today'}` : `in the last ${RECENT_DAYS} days`
    const handlerLink = (id) => (id ? linkTo('employees', { person: id }, 'Expenses') : undefined)
    const minDate = backlog ? '' : currentDayWindow(getSessionStart).start

    const exportRows = () => ({
        columns: [
            { name: 'kind', heading: 'Kind' },
            ...COLUMNS.map((column) => ({ name: column.key, heading: column.label, type: column.number ? 'number' : column.date ? 'date' : 'text' })),
            { name: 'lines', heading: 'What it was for' },
        ],
        rows: rows.map((row) => ({ ...row, kind: KINDS[row.kind].label, lines: row.record ? (linesOf(row.record).map((line) => line.description).join(', ') || row.record.expensesDescription || '') : `Pay on the attendance posts for ${row.month}` })),
    })
    const exportRequests = () => ({
        columns: [...REQUEST_COLUMNS.map((column) => ({ name: column.key, heading: column.label, type: column.number ? 'number' : column.date ? 'date' : 'text' })), { name: 'handler', heading: 'Handled by' }],
        rows: requestRows.map((row) => ({ ...row, createdAt: new Date(row.createdAt).toISOString().slice(0, 10), state: STATES[row.state].label })),
    })
    // The report keeps the shape it always printed, salary months included.
    const reportRows = () => rows.map((row) => row.record || {
        expensesDepartment: row.department, expenseCategory: row.category, expensesHandler: '', expensesVendor: 'EMPLOYEES / STAFFS',
        expensesDescription: `Salary and Wages for ${row.month}`, expensesAmount: row.amount, postingDate: row.date,
    })

    return (
        <main className='ux exp'>
            <SectionHead
                title='Expenses'
                description={records ? `${money(spentTotal)} spent ${range}${salaryTotal ? `, and ${money(salaryTotal)} in salaries from attendance` : ''}.` : 'Money spent on running the business, from the request to the payment.'}
                actions={(
                    <>
                        {(asked || glId) && from ? <Button onClick={back}><IoArrowBack /> Back to {from}</Button> : null}
                        {pending ? <Button disabled={syncing} onClick={sync}><IoCloudUploadOutline /> {syncing ? 'Sending...' : `Send offline changes (${pending})`}</Button> : null}
                        <Button disabled={asking ? !requestRows.length : !rows.length} onClick={() => setMoving('export')}><IoDownloadOutline /> Export</Button>
                        {admin ? <Button disabled={!rows.length} onClick={() => setMoving('report')}><IoDocumentTextOutline /> Print report</Button> : null}
                        <Button variant='primary' onClick={() => { setProblem(''); setEditing({}) }}><IoAdd /> New expense</Button>
                    </>
                )}
            />
            {failed && records ? <div className='ux-message'><Notice tone='warn' title='This may be out of date' action={<Button small onClick={load}>Try again</Button>}>{failed}</Notice></div> : null}
            {missing ? <div className='ux-message'><Notice tone='warn' title={openKey.startsWith('r:') ? 'That request is no longer there' : 'That expense was not found'} action={<Button small onClick={close}>Close</Button>}>{openKey.startsWith('r:') ? 'It may have been posted or removed.' : 'It may have been deleted. Its ledger entries were reversed when it was.'}</Notice></div> : null}

            <div className='ux-stats'>
                <Stat label='Spent' value={money(spentTotal)} loading={!records} note={`${countOf(spent.length, 'expense', 'expenses')} ${range}`} />
                <Stat label='Biggest category' value={byCategory[0]?.[0] || '-'} loading={!records} note={byCategory[0] ? `${money(byCategory[0][1])} ${range}` : 'Nothing spent in these dates'} onOpen={byCategory[0] ? () => { setTab('expenses'); setFilters((current) => ({ ...current, category: byCategory[0][0] })); setFiltersOpen(true) } : undefined} openLabel='Show only that category' />
                <Stat label='Salaries from attendance' value={money(salaryTotal)} note={dateBy === 'date' ? 'Worked out from the attendance posts' : 'Shown when going by expense date'} onOpen={salaryTotal ? () => { setTab('expenses'); setFilters((current) => ({ ...current, kind: 'salary' })); setFiltersOpen(true) } : undefined} openLabel='Show the salary months' />
                <Stat label='Requests' value={countOf(waitingRequests, 'waiting', 'waiting')} tone={waitingRequests && approver ? 'warn' : ''} note={approvedRequests ? `${approvedRequests} approved, not yet posted` : 'For approval'} onOpen={visibleRequests.length ? () => setTab('requests') : undefined} openLabel='Show the requests' />
            </div>

            <ApprovalCallout
                module='Expenses'
                items={[{ key: 'requests', label: forMe.length === 1 ? 'expense request' : 'expense requests', count: forMe.length, open: 'Open the requests for you', onOpen: () => { setTab('requests'); setRequestFilters({ state: 'forme' }); setFiltersOpen(true) } }]}
            />
            <Tabs label='Expenses or requests' items={[{ key: 'expenses', label: `Expenses (${dated.length})` }, { key: 'requests', label: `Requests (${visibleRequests.length}${forMe.length ? `, ${forMe.length} for you` : ''})` }]} value={asking ? 'requests' : 'expenses'} onChange={(key) => setTab(key)} />
            <div className='ux-toolbar'>
                <SearchBox label={asking ? 'Search by payee, category or sender' : 'Search by ID, payee, category, person or what it was for'} value={query} onChange={(event) => setQuery(event.target.value)} />
                {!asking ? (
                    <label className='exp-date'><span>Dates by</span>
                        <select className='ux-input' name='dateBy' aria-label='Which date the From and To dates go by' value={filterDraft.draft.dateBy || 'date'} onChange={onFilter}>
                            {DATE_KINDS.map((kind) => <option key={kind.key} value={kind.key}>{kind.label}</option>)}
                        </select>
                    </label>
                ) : null}
                <label className='exp-date' title={backlog ? undefined : 'Only today shows without backlog access.'}><span>From</span><input className='ux-input' type='date' name='from' max={filterDraft.draft.to || today()} disabled={!backlog} value={backlog ? filterDraft.draft.from : window_.start} onChange={onFilter} /></label>
                <label className='exp-date' title={backlog ? undefined : 'Only today shows without backlog access.'}><span>To</span><input className='ux-input' type='date' name='to' min={filterDraft.draft.from || undefined} max={today()} disabled={!backlog} value={backlog ? filterDraft.draft.to : window_.end} onChange={onFilter} /></label>
                <Button aria-expanded={filtersOpen} onClick={() => setFiltersOpen((was) => !was)}><IoFunnelOutline /> Filters</Button>
                {asking ? <SortSelect label='Sort requests' columns={REQUEST_COLUMNS} sort={requestSort} onSort={setRequestSort} /> : <SortSelect label='Sort expenses' columns={COLUMNS} sort={sort} onSort={setSort} />}
                <ApplyFilters changed={filterDraft.changed} onApply={applyFilters} clearable={narrowed} onClear={clear} />
                <span className='ux-count' role='status'>{asking ? `${countOf(requestRows.length, 'request', 'requests')} of ${visibleRequests.length}` : `${countOf(rows.length, 'entry', 'entries')} of ${dated.length}`}</span>
            </div>
            {filtersOpen ? (
                <div className='ux-filters'>
                    <Field label='Category'>
                        <select name='category' value={filterDraft.draft.category} onChange={onFilter}>
                            <option value=''>Any category</option>
                            {choicesOf([...allRows, ...visibleRequests], 'category').map((name) => <option key={name} value={name}>{name}</option>)}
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
                            <Field label='Kind'>
                                <select name='kind' value={filterDraft.draft.kind} onChange={onFilter}>
                                    <option value=''>Both</option>
                                    {Object.values(KINDS).map((kind) => <option key={kind.key} value={kind.key}>{kind.label}</option>)}
                                </select>
                            </Field>
                            <Field label='Department'>
                                <select name='department' value={filterDraft.draft.department} onChange={onFilter}>
                                    <option value=''>Any department</option>
                                    {choicesOf(allRows, 'department').map((name) => <option key={name} value={name}>{name}</option>)}
                                </select>
                            </Field>
                            <Field label='Handled by'>
                                <select name='handler' value={filterDraft.draft.handler} onChange={onFilter}>
                                    <option value=''>Anyone</option>
                                    {choicesOf(allRows, 'handler').map((name) => <option key={name} value={name}>{name}</option>)}
                                </select>
                            </Field>
                            <Field label='Paid from'>
                                <select name='paidFrom' value={filterDraft.draft.paidFrom} onChange={onFilter}>
                                    <option value=''>Any method</option>
                                    {[...new Set(expenseRows.flatMap((row) => legsOf(row.record).map((leg) => leg.payPoint)).filter(Boolean))].sort().map((name) => <option key={name} value={name}>{name}</option>)}
                                </select>
                            </Field>
                        </>
                    )}
                </div>
            ) : null}

            <Card flush>
                {asking ? (
                    !requestRows.length ? <Empty title={narrowed ? 'Nothing matches' : 'No requests'}>{narrowed ? 'Try another word or fewer filters.' : approver ? 'Expenses sent for approval show here.' : 'A new expense is sent here for approval first.'}</Empty> : (
                        <Paged rows={requestRows} label='requests' keepAs='requests' resetKey={`${query}|${Object.values(filters).join('|')}|${requestFilters.state}|${requestSort.key}|${requestSort.down}`}>{(page) => (
                            <table className='ux-table'>
                                <thead><tr>{REQUEST_COLUMNS.map((column) => <SortHeading key={column.key} column={column} sort={requestSort} onSort={setRequestSort} className={column.number ? 'is-number' : undefined} />)}</tr></thead>
                                <tbody>
                                    {page.map((row) => {
                                        const state = stateOf(row.approval)
                                        return (
                                            <tr key={row.key} className={`is-link${openKey === row.key ? ' is-selected' : ''}`} onClick={() => open(row)}>
                                                <td data-label='Sent' className='ux-date'>{showDate(row.createdAt)}</td>
                                                <td data-label='Expense date' className='ux-date'>{showDate(row.date) || '-'}</td>
                                                <td><button type='button' className='ux-row-button'>{row.vendor || 'No payee'}</button></td>
                                                <td data-label='Category'>{row.category || '-'}</td>
                                                <td data-label='Amount' className='is-number'>{money(row.amount)}</td>
                                                <td data-label='Sent by'>{row.sentBy || '-'}</td>
                                                <td data-label='State'><span className='exp-tags'><Tag tone={state.tone}>{state.label}</Tag>{state.key === 'waiting' && row.approval.approvers?.length ? <Tag tone='info'>Verified once</Tag> : null}</span></td>
                                            </tr>
                                        )
                                    })}
                                </tbody>
                            </table>
                        )}</Paged>
                    )
                ) : !records && failed ? <LoadFailed onRetry={() => { setFailed(''); load() }}>{failed}</LoadFailed>
                    : !records ? <Loading label='Loading expenses' rows={6} />
                        : !rows.length ? (
                            <Empty title={narrowed ? 'Nothing matches' : 'No expenses yet'}>
                                {narrowed ? 'Try another word or fewer filters.' : backlog ? `Nothing was ${{ date: 'spent', approved: 'approved', recorded: 'recorded' }[dateBy]} ${range.replace(dateWord, '')}. Press New expense to record one, or set an earlier From date.` : 'Nothing was spent today. Press New expense to record one.'}
                                {narrowed ? <div className='exp-more'><Button small onClick={clear}>Clear search and filters</Button></div> : null}
                            </Empty>
                        ) : (
                            <Paged rows={rows} label='expenses' keepAs='list' resetKey={`${query}|${Object.values(filters).join('|')}|${sort.key}|${sort.down}`}>{(page) => (
                                <table className='ux-table'>
                                    <thead><tr>{COLUMNS.map((column) => <SortHeading key={column.key} column={column} sort={sort} onSort={setSort} className={column.number ? 'is-number' : undefined} />)}</tr></thead>
                                    <tbody>
                                        {page.map((row) => (
                                            <tr key={row.key} className={`is-link${openKey === row.key ? ' is-selected' : ''}${row.kind === 'salary' ? ' exp-salary' : ''}`} onClick={() => open(row)}>
                                                <td data-label='ID' className='ux-id'>{row.kind === 'salary' ? <Tag tone='info'>Salaries</Tag> : row.id || '-'}{row.record?.reversed ? <> <Tag>Reversed</Tag></> : null}</td>
                                                <td data-label='Expense date' className='ux-date'>{showDate(row.date) || '-'}</td>
                                                <td data-label='Approved' className='ux-date'>{row.kind === 'salary' ? '-' : showDate(row.approved) || 'Not recorded'}</td>
                                                <td data-label='Recorded' className='ux-date'>{showDate(row.recorded) || '-'}</td>
                                                <td><button type='button' className='ux-row-button'>{row.kind === 'salary' ? `Salaries and wages, ${row.month}` : row.vendor || 'No payee'}</button></td>
                                                <td data-label='Category'>{row.category || '-'}</td>
                                                <td data-label='Department'>{row.department || '-'}</td>
                                                <td data-label='Handled by'>{row.handler || '-'}</td>
                                                <td data-label='Paid from'>{row.paidFrom || '-'}</td>
                                                <td data-label='Amount' className='is-number'>{money(row.amount)}</td>
                                            </tr>
                                        ))}
                                    </tbody>
                                </table>
                            )}</Paged>
                        )}
            </Card>

            {openRow && !editing ? (
                <ExpensePanel
                    key={openRow.key}
                    row={openRow}
                    whoIs={(login) => whoIs(employees || [], login)}
                    handlerLink={handlerLink}
                    vendorLink={(id) => linkTo('business-partners', { vendor: id }, 'Expenses')}
                    admin={admin}
                    approver={approver}
                    mine={!!request && isOwnApproval(request)}
                    mayPrint={mayPrint}
                    busy={saving}
                    problem={problem}
                    from={asked || glId ? from : ''}
                    onBack={back}
                    onReverse={reverse}
                    onPrint={print}
                    onApprove={() => { setProblem(''); setApprovalStatus(true); setApprovalMessage(''); setAnswering(true) }}
                    onPost={postRequest}
                    onResend={() => { setProblem(''); setEditing({ previous: request, start: { fields: request.data || {}, date: request.postingDate } }) }}
                    onRemoveRequest={removeRequest}
                    onOpenAttendance={linkTo('attendance', {}, 'Expenses')}
                    onClose={close}
                />
            ) : null}
            {editing ? (
                <ExpenseForm
                    start={editing.start || null}
                    approver={postsNow}
                    departments={DEPARTMENTS}
                    employees={employees || []}
                    vendors={vendors}
                    onAddVendor={linkTo('business-partners', { new: 'vendor' }, 'Expenses') ? (form) => linkTo('business-partners', { new: 'vendor' }, 'Expenses', { draft: { previous: editing.previous || null, start: form } })() : undefined}
                    accounts={accounts.usable}
                    methods={methods}
                    minDate={minDate}
                    busy={saving}
                    problem={adding ? '' : problem}
                    onSave={save}
                    onClose={() => { setProblem(''); setEditing(null) }}
                    onAddAccount={mayAddAccount ? () => { setProblem(''); setAdding(true) } : undefined}
                    onSetMethods={admin ? linkTo('settings', {}, 'Expenses') : undefined}
                />
            ) : null}
            {budgetDialog}
            {adding ? (
                <ExpenseAccount code={accounts.code} accounts={accounts.all} subHeaders={accounts.subHeaders} busy={saving} problem={problem} onSave={addAccount} onClose={() => { if (!saving) { setAdding(false); setProblem('') } }} />
            ) : null}
            {answering && request ? (
                <ApprovalBox
                    module={MODULE}
                    section={SECTION}
                    title={`Approve or reject the expense paid to ${openRow.vendor || 'this payee'}`}
                    details={[['Paid to', openRow.vendor], ['Amount', money(openRow.amount)], ['Category', openRow.category], ['Sent by', openRow.sentBy], ['Expense date', showDate(openRow.date)]]}
                    waits
                    busy={saving}
                    postApprovalUpdate={() => during(async () => { await postApprovalUpdate(company, MODULE, SECTION, request); setAnswering(false); getApprovals(company, companyRecord); return '' })}
                    onClose={() => { if (!saving) setAnswering(false) }}
                />
            ) : null}
            {moving === 'export' ? (
                <SheetExport
                    title={asking ? 'Export expense requests' : 'Export expenses'}
                    file={today()}
                    choices={asking
                        ? [{ key: 'requests', sheet: 'Expense requests', label: 'The requests on screen', note: `${countOf(requestRows.length, 'request', 'requests')}, as filtered on screen.`, make: exportRequests }]
                        : [{ key: 'shown', sheet: 'Expenses', label: 'The expenses on screen', note: `${countOf(rows.length, 'entry', 'entries')}, as filtered on screen, salary months included. Open an expense to download its documents.`, make: exportRows }]}
                    onClose={() => setMoving('')}
                />
            ) : null}
            {moving === 'report' ? (
                <ExpensesReport
                    reportExpense={reportRows()}
                    multiple
                    fromDate={window_.start || [...rows].map((row) => row.date).sort()[0] || today()}
                    toDate={window_.end || today()}
                    setShowReport={(value) => { if (!value) setMoving('') }}
                />
            ) : null}
        </main>
    )
}

export default withPlace(Expenses)
