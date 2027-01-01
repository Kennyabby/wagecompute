import './Sales.css'
import PaymentReceiptsModal, { useReopenReceipts } from '../DashView/PaymentReceiptsModal';
import { currentDayWindow } from '../../Resources/viewWindow';
import heic2any from "heic2any";
import { useState, useEffect, useContext, useRef, useMemo } from 'react'
import { useNavigate, useLocation } from 'react-router-dom';
import useOpenApproval from '../../Resources/useOpenApproval'
import { glMissingText, glRecordId } from '../../Resources/glLink'
import { useTillProducts } from '../Shared/vat'
import { ShortageAccounts, linesInWords, nameOfAccount, useShortageAccounts, useStaffDebt } from '../Shared/staffDebt'
import { fitsIndustry } from '../Shared/industryFit'
import WaitingApprovals from '../Shared/ui/WaitingApprovals'
import ContextProvider from '../../Resources/ContextProvider'
import ApprovalBox from '../../Resources/ApprovalBox/ApprovalBox';
import { IoAdd, IoArrowBack, IoChevronDown, IoChevronUp, IoCloudUploadOutline, IoDocumentTextOutline, IoDownloadOutline, IoFunnelOutline, IoReceiptOutline } from 'react-icons/io5'
import html2pdf from 'html2pdf.js';
import { withReportAddress } from '../../utils/exportAddress';
import SalesReport from './SalesReport/SalesReport';
import RentalReceipt from './RentalReceipt/RentalReceipt';
import { uploadFile, deleteFile, UPLOAD_ACCEPT } from '../../Resources/ClientServerAPIConn/API/fileCrudApi';
import { findUsedReceipt, usedReceiptDetails } from '../../Resources/receiptMatch';
import UploadPreview from '../Shared/UploadPreview';
import DebtReport from './DebtReport/DebtReport';
import Notify from '../../Resources/Notify/Notify';
import { postWithResumability, usePostingOperationProgress } from '../../Resources/postingOperations';
import ApprovalDatesPanel from '../../Resources/ApprovalDatesPanel/ApprovalDatesPanel';
import { sellsNow, soldFrom } from '../../Resources/locations'
import { Button, Card, Check, Dialog, Empty, Field, Loading, Notice, Paged, SearchBox, SectionHead, SlideOver, Stat, TableRoom, Tabs, Tag } from '../Shared/ui/kit'
import { useKept, withPlace } from '../Shared/ui/place'
import { ApplyFilters, useApplying, useDraft } from '../Shared/ui/draft'
import { SortHeading, SortSelect } from '../Shared/lists/sorting'
import SheetExport from '../Shared/lists/SheetExport'
import SalesDocuments, { SalesPartnerReports } from './SalesDocuments'
import { twoDp } from '../../Resources/twoDp';
import {
    FIRST_SORT, RECOVERY_COLUMNS, RENT_COLUMNS, saleColumns, STATES,
    countOf, inDates, inOrder, keyOf, matches, money, movedOf, personLabel, cents, productsRefOf, recoveryFlags, round2, recoveryRow, rentRow, requestState, saleFigures, saleRow, today,
} from './salesFields'
import './SalesPage.css'

// The recovery point for paying a debt from the debtor's own staff credit;
// the server matches it without regard to case (staffDebt.js isStaffCredit).
const STAFF_CREDIT = 'Staff credit'

const Sales = () => {
    const { storePath,
        fetchServer, paymentMethods,
        server, intervalPeriod,
        companyRecord, centralCompany, posSettings,
        company, recoveryVal, allowBacklogs, getSessionStart,
        employees, getEmployees, getPendingSalesDates,
        sales, reversedSales, setSales, getSales, months, years, initialYear,
        allSessions, getSessionEnd, fetchAllSessions, mergeAndPersistSessions,
        sessionManagers, sessionManagerRequired,
        accommodations, getAccommodations,
        rentals, setRentals, getRentals,
        products, getProductsWithStock,
        getDate, removeComma, settings, formatDateToDefault,
        saleFrom, saleTo,
        setSaleFrom, setSaleTo, loadFrom,
        alert, alertState, alertTimeout, actionMessage,
        setAlert, setAlertState, setAlertTimeout, setActionMessage,
        curApproval, setCurApproval, showApprovalBox, setShowApprovalBox,
        approvals, getApprovals, postApprovalUpdate, runApprovalWorkFlow, removeApproval, canApproveSection, postsDirectly, isOwnApproval,
        setApprovalStatus, setApprovalMessage,
        paymentReceipts, fileSrc, enabledModules,
    } = useContext(ContextProvider)

    // The dates a user without backlog access sees (Resources/viewWindow.js):
    // the current business day and today, nothing earlier.
    // Kitchen sales delivered by someone other than the order's cashier are
    // credited to whoever delivered them (the kitchen). The cashier is
    // credited only with kitchen items they delivered themselves. The kitchen
    // share of a mixed order used to go to both, which overstated the day's
    // sales by that share (2026-10-25 at one workspace: 55,400).
    const staffDebt = useStaffDebt()
    const shortageAccounts = useShortageAccounts(!staffDebt.on)
    const shortSessionLine = (session, points) => ({
        isSession: true, employeeId: session.employee_id, totalSales: 0, cashSales: 0, bankSales: 0, debt: 0, unAccountedSales: 0, inventoryShortageDue: 0,
        shortage: '', debtRecovered: '', salesPoint: points.includes(session.wrh) ? session.wrh : points[0], salesSessions: [session.i_d ?? session.start], deliverySessions: [],
        ...structuredClone(salesUnits),
    })
    const deliveredByAnother = (sessionOrder, employeeId, wh) => (
        wh === 'kitchen' && !!sessionOrder?.lastDeliveredBy && sessionOrder.lastDeliveredBy !== employeeId
    )

    // The inventory shortage each day's reconciliation charged to staff, by
    // posting date. A sales day's card shows this, the same figure the
    // Session Manager reconciliation shows. The total stored on the sales
    // day added a session's shortage once per row it had (one per employee
    // and sales point), and left out sessions with no sales row.
    const [reconShortageByDate, setReconShortageByDate] = useState({})
    useEffect(() => {
        const dates = [...new Set((sales || []).map((sale) => sale?.postingDate).filter(Boolean))]
        if (!company || !dates.length) return
        let cancelled = false
        fetchServer('POST', { database: company, collection: 'InventoryReconciliations', prop: { postingDate: { $in: dates } } }, 'getDocsDetails', server)
            .then((resp) => {
                if (cancelled || !Array.isArray(resp?.record)) return
                const byDate = {}
                resp.record.forEach((rec) => {
                    const charged = (rec.locations || []).reduce((sum, loc) => sum + (loc.shortagePostings || []).reduce((s, p) => s + Number(p.amountCharged || 0), 0), 0)
                    byDate[rec.postingDate] = (byDate[rec.postingDate] || 0) + charged
                })
                setReconShortageByDate(byDate)
            })
            .catch(() => {})
        return () => { cancelled = true }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [company, sales])

    const getViewDays = () => {
        const { start, end } = currentDayWindow(getSessionStart);
        return { today: end, dayStart: start };
    };

    const recoveryReasons = [
        {
            i_d: 1,
            value: 'Sales Debt',
        },
        {
            i_d: 2,
            value: 'Unpresented POS Receipt',
        },
        {
            i_d: 3,
            value: 'Mismatched POS Pay Point',
        }
    ]

    const Navigate = useNavigate()
    const rentalSpaces = ['Suya Space', 'Shisha Space', 'Snooker Space', 'Shawarma Space', 'Birthday Space', 'Other Programme Space']

    const [payPoints, setPayPoints] = useState({})
    const [salesUnits, setSalesUnits] = useState({})
    const [payPointAccounts, setPayPointAccounts] = useState({})
    const [showReport, setShowReport] = useState(false)
    const [showDebtReport, setShowDebtReport] = useState(false)
    const [showReceipt, setShowReceipt] = useState(false)
    const [showReceiptsModal, setShowReceiptsModal] = useState(false)
    useReopenReceipts(() => setShowReceiptsModal(true))
    const [reportSales, setReportSales] = useState(null)
    const [isMultiple, setIsMultiple] = useState(false)
    const [saleEmployee, setSaleEmployee] = useState('')
    const [addEmployeeId, setAddEmployeeId] = useState('')
    const [addKitchenEmployeeId, setAddKitchenEmployeeId] = useState('')

    const [isDebtSales, setIsDebtSales] = useState(false)
    const [debtCalculated, setDebtCalculated] = useState(false)

    const [recoveryEmployeeId, setRecoveryEmployeeId] = useState('')
    const [isProductView, setIsProductView] = useState(false)
    const [productAdd, setProductAdd] = useState(false)
    const [addingProducts, setAddingProducts] = useState(false)
    const [postedProducts, setPostedProducts] = useState([])
    const [, setPostCount] = useState(0)
    const [uoms, setUoms] = useState([])
    const [categories, setCategories] = useState([])
    const [wrhs, setWrhs] = useState([])
    const [salesEntries, setSalesEntries] = useState({})
    const [recoveryMonth, setRecoveryMonth] = useState(months[new Date(Date.now()).getMonth()])
    const [recoveryYear, setRecoveryYear] = useState(new Date(Date.now()).getFullYear())
    const [addTotalSales, setAddTotalSales] = useState('')
    const [deleteCount, setDeleteCount] = useState(0)
    const [salesOpts, setSalesOpts] = useState('sales')
    // Kept in step with salesOpts for code that still sets it.
    const [, setSalesOpts1] = useState('sales')
    const [postStatus, setPostStatus] = useState('Post Sales')
    const [salesPostingOperationId, setSalesPostingOperationId] = useState(null)
    const salesPostingProgress = usePostingOperationProgress(salesPostingOperationId)
    const [rentalsStatus, setRentalsStatus] = useState('Post Rentals')
    const [rentalPostingOperationId, setRentalPostingOperationId] = useState(null)
    const rentalPostingProgress = usePostingOperationProgress(rentalPostingOperationId)
    const [recoveryStatus, setRecoveryStatus] = useState('Post Recovery')
    const [postingDate, setPostingDate] = useState('')
    const [curSale, setCurSale] = useState(null)
    const [curRent, setCurRent] = useState(null)

    // Deep-link from the General Ledger table (Journals module):
    // ?openGlSource=Rentals:<rentalId> opens that rental's existing view
    // panel; ?openGlSource=Sales:<saleId>-debt-<n> or -recovery-<n> (the
    // legacy debt/recovery collection's composite sourceId) opens the
    // session it belongs to, there's no stable per-row id for one debt/
    // recovery line today, so the session view is as precise as this gets.
    const glLocation = useLocation()
    const glDeepLinkAppliedRef = useRef(false)
    // false, then 'loading' while older records are fetched, then 'done'.
    const glReachRef = useRef(false)
    const [glRetry, setGlRetry] = useState(0)
    // A sales day, recovery, rental or product list the server posted the
    // moment it was finally approved (Settings > Approval Rules) shows up
    // straight away, with the stock and debts it changed.
    useEffect(() => {
        const refresh = (event) => {
            if (event.detail?.module !== 'sales' || !company) return
            getSales(company)
            getRentals(company)
            getEmployees(company)
            getProductsWithStock(company, products)
        }
        window.addEventListener('wc:approval-auto-posted', refresh)
        return () => window.removeEventListener('wc:approval-auto-posted', refresh)
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [company, products])
    // Payment lines carry the rental's id with a suffix, and debt and
    // recovery lines the sale's (glLink.js). Only recent records are loaded
    // here, so an older one is fetched back to its date before giving up, and
    // the person is told when it is not there at all.
    useEffect(() => {
        if (glDeepLinkAppliedRef.current) return;
        const params = new URLSearchParams(glLocation.search)
        const openGlSource = params.get('openGlSource') || ''
        const rental = openGlSource.startsWith('Rentals:')
        if (!rental && !openGlSource.startsWith('Sales:')) return
        const targetId = glRecordId(openGlSource.slice(openGlSource.indexOf(':') + 1))
        const list = (rental ? rentals : sales) || []
        const match = list.find((entry) => String(entry._id) === targetId)
        if (match) {
            glDeepLinkAppliedRef.current = true
            if (rental) handleRentalViewClick(match); else handleViewClick(match)
            return
        }
        // Nothing loaded yet means the first load is still on its way.
        if (!company || !list.length || glReachRef.current === 'loading') return
        if (glReachRef.current === 'done') {
            glDeepLinkAppliedRef.current = true
            setAlertState('error')
            setAlert(glMissingText(rental ? 'rental' : 'sales day'))
            setAlertTimeout(9000)
            return
        }
        glReachRef.current = 'loading'
        Promise.resolve(rental ? getRentals(company, 'all') : loadFrom('sales', params.get('openGlDate') || '1970-01-01'))
            .catch(() => null)
            .finally(() => { glReachRef.current = 'done'; setGlRetry((n) => n + 1) })
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [rentals, sales, company, glRetry])

    const [, setIsApprover] = useState(false)
    const [, setIsProductApprover] = useState(false)
    // Admin status or the approve_ box alone no longer makes someone an
    // approver here: with a workflow, only its listing and rank count, as the
    // server checks (owner's rule, 2026-12-20). The old flags stay set by
    // the code below but are not read.
    // The same rule the posting itself follows (see getApprovalConfig in
    // App.js), so the button never says one thing and does another. Each tab
    // of this screen posts under its own section.
    const approvalSection = salesOpts === 'rentals' ? 'postrentals' : (salesOpts === 'recovery' ? 'postrecovery' : 'postsales')
    const isApprover = canApproveSection('sales', approvalSection)
    const isProductApprover = canApproveSection('sales', 'addSalesProduct')
    // A new posting goes through at once only for the final rank; anyone
    // else, lower ranks included, sends it for approval.
    const postsNow = postsDirectly('sales', approvalSection)
    const [, setFtrApprovals] = useState([])
    const [productsApprovals, setProductsApprovals] = useState([])
    const [salesApprovals, setSalesApprovals] = useState([])
    const [rentalsApprovals, setRentalsApprovals] = useState([])
    const [recoveryApprovals, setRecoveryApprovals] = useState([])
    // Green "approved" counterparts to the three red pending-badge arrays
    // above, same per-section split (sales/rentals/recovery), but visible
    // only to whoever raised the request plus admins (never just any
    // approver), matching SideNav's badge visibility rule exactly.
    const [salesApproved, setSalesApproved] = useState([])
    const [rentalsApproved, setRentalsApproved] = useState([])
    const [recoveryApproved, setRecoveryApproved] = useState([])

    const [, setCurSaleDate] = useState(null)
    const [activeSessions, setActiveSessions] = useState([])
    const [pendingSales, setPendingSales] = useState([])
    const getEntriesController = useRef(null)

    const [imageUpload, setImageUpload] = useState(null)
    const [rentalReceiptUpload, setRentalReceiptUpload] = useState(null)
    const [uploadingReceipt, setUploadingReceipt] = useState(false)
    const [deletingReceipt, setDeletingReceipt] = useState(false)

    const defaultFields = {
        employeeId: '',
        totalSales: '',
        cashSales: '',
        bankSales: '',
        debt: '',
        salesPoint: '',
        shortage: '',
        debtRecovered: '',
        ...salesUnits
    }

    const defaultRecoveryFields = {
        recoveryReceipt: '',
        recoverySales: '',
        recoveryReason: '',
        imgId: '',
        viewLink: '',
        recoveryAmount: '',
        recoveryLocation: '',
        recoveryPoint: '',
        recoveryDate: '',
        recoveryTransferId: ''
    }
    // Physical-inventory-reconciliation shortage recovery is a distinct kind
    // of recovery from sales debt (not tied to a specific `recoverySales`
    // record, not classified by `recoveryReasons` which are all about missing
    // sales accounting), kept as its own flag + card rather than overloading
    // the existing reason list with an unrelated meaning.
    const defaultShortageRecoveryFields = {
        isInventoryShortage: true,
        recoveryReceipt: '',
        imgId: '',
        viewLink: '',
        downloadLink: '',
        recoveryAmount: '',
        recoveryPoint: '',
        recoveryTransferId: '',
    }

    const defaultRentalFields = {
        paymentDate: new Date(Date.now()).toISOString().slice(0, 10),
        receivedFrom: '',
        rentalAmount: '',
        rentalSpace: '',
        paymentMonth: months[new Date(Date.now()).getMonth() - 1],
        payPoint: '',
        amountPaid: '',
        rentalReceipt: '',
        imgId: '',
        viewLink:'',
        rentalDebt: 0,
        expectedPayment: '',
        paymentAmount: '',
        balanceRemaining: 0
    }
    const [kitchenRecords, setKitchenRecords] = useState([])
    const [accommodationRecords, setAccommodationRecords] = useState([])
    const [sessionSalesRecords, setSessionSalesRecords] = useState([])
    const [wrhCategories, setWrhCategories] = useState({})
    const [fields, setFields] = useState([])
    const [recoveryFields, setRecoveryFields] = useState([])
    const [outstandingInventoryShortage, setOutstandingInventoryShortage] = useState(0)
    const [rentalFields, setRentalFields] = useState({
        ...defaultRentalFields
    })
    const [isView, setIsView] = useState(false)
    const [isSyncing, setIsSyncing] = useState(false)
    const [autoPostSales, setAutoPostSales] = useState(false)
    const [pendingSalesDates, setPendingSalesDates] = useState([])
    const [autoPostLog, setAutoPostLog] = useState([])
    const [autoPostRunning, setAutoPostRunning] = useState(false)
    const autoPostRunningRef = useRef(false)
    const autoPostStopRef = useRef(false)

    const [postingRecovery, setPostingRecovery] = useState(false)
    // Which tab is shown, and which record panel is open over it.
    // A business with no till sells on quotes, orders and invoices, so the page opens there.
    const hasTill = fitsIndustry(centralCompany, enabledModules).part('till')
    const [view, setView] = useKept('view', hasTill ? 'sales' : 'documents')
    const [panel, setPanel] = useState(null)
    const [query, setQuery] = useKept('query', '')
    const [sorts, setSorts] = useKept('sorts', {})
    const [stateFilter, setStateFilter] = useKept('stateFilter', '')
    const [filtersOpen, setFiltersOpen] = useKept('filtersOpen', false)
    const [asking, setAsking] = useState(null)
    const [exporting, setExporting] = useState(false)
    // The Reports tab asks for its own debt report, apart from a recovery being typed.
    const [debtAsk, setDebtAsk] = useState({ employeeId: '', month: months[new Date().getMonth()], year: new Date().getFullYear() })
    const [docAsk, setDocAsk] = useState('')
    // useEffect(()=>{
    //     const divElement = scrollRef.current;
    //     const handleScroll = () => {
    //         if (divElement && loadRef.current) {
    //             const topPosition = loadRef.current.offsetTop - divElement.scrollTop;
    //             const scrollDivHeight = divElement.offsetHeight;
    //             const scrollElementHeight = loadRef.current.offsetHeight; 
    //             console.log(topPosition, scrollDivHeight, scrollElementHeight)
    //             if (topPosition <= scrollDivHeight - scrollElementHeight + 500) {
    //                 if (nextSales?.length){
    //                     // console.log('getting more sales...')
    //                     const lastCreatedAt = nextSales[nextSales.length - 1].createdAt
    //                     // console.log('fetching next sales from ', lastCreatedAt, 'which should be converted to:', new Date(lastCreatedAt).getTime())
    //                     getSales(company, 'next', saleFrom, lastCreatedAt, 10)
    //                 }
    //             }
    //         }
    //     };

    //     if (divElement) {
    //         divElement.addEventListener('scroll', handleScroll);
    //         return () => {
    //             divElement.removeEventListener('scroll', handleScroll);
    //         };
    //     }

    // },[loadRef.current, nextSales, salesLoadCount])

    // useEffect(()=>{
    //     setNextSales(null)
    //     setSalesLoadCount(0)    
    //     getSales(company, 'first', saleFrom, saleTo, 10)
    // },[saleFrom, saleTo])

    useEffect(() => {
        storePath('sales')
        document.title = 'Sales | Enterprise Compute Central'
    }, [storePath])

    const storedAutoSales = window.localStorage.getItem('auto-sales')
    useEffect(()=>{
        const pendingDays = getPendingSalesDates()
        setPendingSalesDates(pendingDays)
        // Automatic sales posting belongs to the Session Manager: it is what
        // starting a new day's manager sets off. A workspace that does not use
        // the Session Manager posts its sales by hand, so a request left over
        // from before the setting was switched off is dropped, not run.
        if (!sessionManagerRequired) {
            window.localStorage.removeItem('auto-sales')
            return
        }
        if (pendingDays.length && window.localStorage.getItem('auto-sales') && !autoPostSales) {
            setPostingDate('')
            setAlertState('info')
            setAlert(window.localStorage.getItem('auto-sales'))
            setAlertTimeout(100000)
            setTimeout(()=>{
                setAutoPostSales(true)
            }, 2000)
        }
        // Reacts to a one-off flag in local storage; the values it reads are only
        // needed at that moment.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    },[storedAutoSales, sessionManagerRequired, setAlert, setAlertState, setAlertTimeout])

    const storedCompany = window.localStorage.getItem('sessn-cmp')
    useEffect(() => {
        refreshSalesData();
        const intervalId = setInterval(() => { refreshSalesData(); }, intervalPeriod)
        return () => clearInterval(intervalId);
        // refreshSalesData is remade on every render, so listing it would rerun this
        // each render. The listed values are the real triggers.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [storedCompany, intervalPeriod])

    useEffect(() => {
        const payAccounts = paymentMethods.reduce((obj, method) => {
            if (method.name !== 'cash') {
                obj[method.name] = `${method.i_d}-${method.account}`
            } else {
                obj[method.name] = `${method.i_d}`
            }
            return obj
        }, {})
        const payPointz = paymentMethods.reduce((obj, method) => {
            obj[method.name] = ''
            return obj
        }, {})
        setPayPointAccounts({ ...payAccounts, 'Employee': 'EMPLOYEE' })
        setPayPoints({ ...payPointz })

        const sunits = wrhs.filter(soldFrom).reduce((sunit, wrh) => {
            sunit[wrh.name] = { ...payPointz };
            return sunit;
        }, {})
        setSalesUnits(sunits)
    }, [paymentMethods, wrhs])

    const refreshSalesData = async () => {
        var cmp_val = window.localStorage.getItem('sessn-cmp')
        if (!cmp_val) return;
        try {
            await Promise.all([
                getApprovals(cmp_val, companyRecord),
                fetchAllSessions({ company: cmp_val, companyRecord }),
                getSales(cmp_val),
                getEmployees(cmp_val),
                getRentals(cmp_val),
                getAccommodations(cmp_val),
            ]);
        } catch (e) { }
    }

    const handleSyncOfflineSales = async () => {
        if (!company || !companyRecord?.emailid) return;
        setIsSyncing(true);
        setAlertState('info');
        setAlert('Syncing offline Sales changes...');
        setAlertTimeout(10000);
        try {
            const results = await await refreshSalesData();

            if (Array.isArray(results)) {
                const failed = results.filter(r => r.status === 'error');
                if (failed.length) {
                    setAlertState('error');
                    setAlert(`${failed.length} change(s) failed to sync; retry later.`);
                    setAlertTimeout(5000);
                } else {
                    setAlertState('success');
                    setAlert('Offline Sales Sync complete');
                    setAlertTimeout(1000);
                }
            } else {
                setAlertState('success');
                setAlert('Offline Sales Sync complete');
                setAlertTimeout(1000);
            }
        } catch (e) {
            setAlertState('error');
            setAlert('Offline Sales Sync failed. Please try again.');
            setAlertTimeout(3000);
        } finally {
            setIsSyncing(false);
        }
    }


    useEffect(() => {
        const ftrsales = sales.sort((a, b) => { return new Date(b.postingDate).getTime() > new Date(a.postingDate) })
        const pendings = ftrsales.slice(1, 20).filter((sl) => {
            let unAccountedSalesDebt = 0
            let countedSalesDebt = 0
            const record = sl.record
            record.forEach((rec) => {
                unAccountedSalesDebt += Number(rec.unAccountedSales || 0)
                if (rec.isDebtSales) {
                    countedSalesDebt += 1
                }
            })
            return ((!sl.productsRef && unAccountedSalesDebt >= 200 && countedSalesDebt) && sl.postingDate < postingDate)
        })
        setPendingSales(pendings)
    }, [sales, postingDate])

    useEffect(() => {
        if (wrhs.length) {
            setWrhCategories((wrhCategories) => {
                const cat = {}
                wrhs.forEach((wrh) => {
                    if (soldFrom(wrh)) {
                        cat[wrh.name] = wrh.productCategories
                    }
                })
                return { ...cat }
            })
        }
    }, [wrhs])

    useEffect(() => {
        calculateAccommodationSales(accommodations, postingDate, isView, saleEmployee)
        // calculateAccommodationSales is remade on every render, so listing it would
        // rerun this each render. The listed values are the real triggers.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [accommodations, postingDate, isView, saleEmployee])

    // The session lists the app keeps carry no orders: with them a month of
    // sessions was several megabytes and starting or ending a till waited for
    // it. The day being posted is read here in full. It is read again when one
    // of that day's sessions starts, ends or changes state, so orders taken
    // after the page opened are counted.
    const dayWindow = useMemo(() => {
        if (!postingDate || typeof getSessionEnd !== 'function') return null
        const salesEndDate = new Date(postingDate)
        salesEndDate.setDate(salesEndDate.getDate() + 1)
        const end = getSessionEnd(salesEndDate)
        // Two days back from the day's end is wider than any session day, so
        // a session the calculation below counts is never missed.
        return { from: end - 2 * 24 * 60 * 60 * 1000, to: end }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [postingDate, posSettings])
    const daySignature = useMemo(() => (dayWindow ? (allSessions || [])
        .filter((session) => Number(session?.start) >= dayWindow.from && Number(session?.start) < dayWindow.to)
        .map((session) => `${session.start}:${session.active ? 1 : 0}:${session.end || ''}`)
        .sort()
        .join('|') : ''), [allSessions, dayWindow])
    const [fullDay, setFullDay] = useState({ key: '', state: 'idle', tries: 0 })
    const fullDayKey = dayWindow ? `${company}:${dayWindow.from}:${dayWindow.to}` : ''
    useEffect(() => {
        if (!company || !dayWindow || isView) return undefined
        let cancelled = false
        setFullDay((prev) => ({ ...prev, key: fullDayKey, state: 'loading' }))
        fetchServer('POST', { database: company, collection: 'POSSessions', prop: { start: { $gte: dayWindow.from, $lt: dayWindow.to } } }, 'getDocsDetails', server)
            .then(async (resp) => {
                if (cancelled) return
                if (!resp || resp.err || !Array.isArray(resp.record)) {
                    setFullDay((prev) => ({ ...prev, key: fullDayKey, state: 'failed' }))
                    return
                }
                if (resp.record.length) await mergeAndPersistSessions(resp.record)
                if (!cancelled) setFullDay((prev) => ({ ...prev, key: fullDayKey, state: 'ready' }))
            })
            .catch(() => { if (!cancelled) setFullDay((prev) => ({ ...prev, key: fullDayKey, state: 'failed' })) })
        return () => { cancelled = true }
        // fetchServer and mergeAndPersistSessions are remade on every render.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [company, fullDayKey, daySignature, isView, fullDay.tries])
    const dayReady = isView || (fullDay.key === fullDayKey && fullDay.state === 'ready')
    // Stops a post or approval request built from sessions without their
    // orders, which would leave the POS sales out of the day.
    const sessionDayNotReady = () => {
        if (dayReady) return false
        setAlertState(fullDay.state === 'failed' ? 'error' : 'info')
        setAlert(fullDay.state === 'failed'
            ? 'The POS sessions for this day could not be loaded. Press Try again under the posting date, then post.'
            : 'Still loading the POS sessions for this day. Post again in a moment.')
        setAlertTimeout(5000)
        return true
    }

    useEffect(() => {
        calculatePOSSessionSales(allSessions, postingDate, isView, saleEmployee)
        // calculatePOSSessionSales is remade on every render, so listing it would
        // rerun this each render. The listed values are the real triggers.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [allSessions, postingDate, isView, saleEmployee])

    useEffect(() => {
        if (autoPostSales && !autoPostRunning && !autoPostRunningRef.current) {
            if (!Object.keys(payPoints || {}).length || !Object.keys(salesUnits || {}).length) {
                setAlertState('info')
                setAlert('Preparing sales automation settings...')
                setAlertTimeout(5000)
                return
            }
            // console.log('************autoPostSales triggered, running automatic sales posting...***************')
            if (!sessionManagerRequired) { setAutoPostSales(false); return }
            runAutomaticSalesPosting()            
        }
        // runAutomaticSalesPosting is remade on every render, so listing it would
        // rerun this each render. The listed values are the real triggers.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [autoPostRunning, autoPostSales, payPoints, salesUnits, sessionManagerRequired, setAlert, setAlertState, setAlertTimeout])

    const calculateAccommodationSales = (accommodations, postingDate, isView, saleEmployee)=>{
        var accommodationRecord = []
        const postingDate1 = postingDate
        var ct = 0
        sales.forEach((sale) => {
            if (getDate(sale.postingDate) === getDate(postingDate1)) {
                ct++
            }
            if (ct) {
                return
            }
        })
        if (!isView && !saleEmployee && !ct) {
            var accommodationEmployees = []
            accommodations.forEach((accommodation) => {
                const employeeId = accommodation.employeeId
                if (!accommodationEmployees.includes(employeeId)) {
                    accommodationEmployees = accommodationEmployees.concat(employeeId)
                }
            })
            accommodationEmployees.forEach((employeeId) => {
                const saleRecord = {}
                saleRecord.isAccommodation = true
                var totalAccommodationAmount = 0
                var totalPaymentAmount = 0
                var totalCashSales = 0
                var totalBankSales = 0
                const allPayPoints = { ...payPoints }
                var postingDates = []
                accommodations.forEach((accommodation) => {
                    if (employeeId === accommodation.employeeId) {
                        const { postingDate, payPoint, accommodationAmount, paymentAmount } = accommodation
                        if (!postingDates.includes(getDate(postingDate)) && postingDate1 === postingDate) {
                            postingDates = postingDate.concat(getDate(postingDate))
                        }
                        if (postingDate1 === postingDate) {
                            // A stay booked with nothing paid yet has no paymentAmount. Read as
                            // NaN it turned the day's cash, bank and debt into null, so the
                            // unpaid amount was never recorded as debt.
                            const charged = Number(accommodationAmount) || 0
                            const paid = Number(paymentAmount) || 0
                            totalAccommodationAmount += charged
                            totalPaymentAmount += paid
                            if (payPoint) {
                                allPayPoints[payPoint] = (Number(allPayPoints[payPoint]) || 0) + paid
                            }
                            totalCashSales += payPoint === 'cash' ? paid : 0
                            totalBankSales += payPoint !== 'cash' ? paid : 0
                        }
                    }
                })
                if (postingDates.length) {
                    const salesUnits1 = { ...salesUnits }
                    salesUnits1['accomodation'] = { ...allPayPoints }
                    saleRecord.employeeId = employeeId
                    saleRecord.totalSales = round2(totalAccommodationAmount)
                    saleRecord.cashSales = round2(totalCashSales)
                    saleRecord.bankSales = round2(totalBankSales)
                    saleRecord.debt = round2(Number(totalAccommodationAmount) - Number(totalPaymentAmount))
                    saleRecord.shortage = ''
                    saleRecord.debtRecovered = ''
                    saleRecord.salesPoint = 'accomodation'
                    Object.keys(salesUnits1).forEach((saleUnit) => {
                        saleRecord[saleUnit] = salesUnits1[saleUnit]
                    })
                    accommodationRecord = accommodationRecord.concat(saleRecord)
                }
            })
        }
        if (accommodationRecords !== accommodationRecord) {
            setAccommodationRecords(accommodationRecord)
        }
        return accommodationRecord
    }
    
    const autoCalculateAccommodationSales = async(accommodations, postingDate, isView, saleEmployee)=>{
        var accommodationRecord = []
        const postingDate1 = postingDate
        var ct = 0
        sales.forEach((sale) => {
            if (getDate(sale.postingDate) === getDate(postingDate1)) {
                ct++
            }
            if (ct) {
                return
            }
        })        
        if (!isView && !saleEmployee && !ct) {
            var accommodationEmployees = []
            accommodations.forEach((accommodation) => {
                const employeeId = accommodation.employeeId
                if (!accommodationEmployees.includes(employeeId)) {
                    accommodationEmployees = accommodationEmployees.concat(employeeId)
                }
            })
            accommodationEmployees.forEach((employeeId) => {
                const saleRecord = {}
                saleRecord.isAccommodation = true
                var totalAccommodationAmount = 0
                var totalPaymentAmount = 0
                var totalCashSales = 0
                var totalBankSales = 0
                const allPayPoints = { ...payPoints }
                var postingDates = []
                accommodations.forEach((accommodation) => {
                    if (employeeId === accommodation.employeeId) {
                        const { postingDate, payPoint, accommodationAmount, paymentAmount } = accommodation
                        if (!postingDates.includes(getDate(postingDate)) && postingDate1 === postingDate) {
                            postingDates = postingDate.concat(getDate(postingDate))
                        }
                        if (postingDate1 === postingDate) {
                            // A stay booked with nothing paid yet has no paymentAmount. Read as
                            // NaN it turned the day's cash, bank and debt into null, so the
                            // unpaid amount was never recorded as debt.
                            const charged = Number(accommodationAmount) || 0
                            const paid = Number(paymentAmount) || 0
                            totalAccommodationAmount += charged
                            totalPaymentAmount += paid
                            if (payPoint) {
                                allPayPoints[payPoint] = (Number(allPayPoints[payPoint]) || 0) + paid
                            }
                            totalCashSales += payPoint === 'cash' ? paid : 0
                            totalBankSales += payPoint !== 'cash' ? paid : 0
                        }
                    }
                })
                if (postingDates.length) {
                    const salesUnits1 = { ...salesUnits }
                    salesUnits1['accomodation'] = { ...allPayPoints }
                    saleRecord.employeeId = employeeId
                    saleRecord.totalSales = round2(totalAccommodationAmount)
                    saleRecord.cashSales = round2(totalCashSales)
                    saleRecord.bankSales = round2(totalBankSales)
                    saleRecord.debt = round2(Number(totalAccommodationAmount) - Number(totalPaymentAmount))
                    saleRecord.shortage = ''
                    saleRecord.debtRecovered = ''
                    saleRecord.salesPoint = 'accomodation'
                    Object.keys(salesUnits1).forEach((saleUnit) => {
                        saleRecord[saleUnit] = salesUnits1[saleUnit]
                    })
                    accommodationRecord = accommodationRecord.concat(saleRecord)
                }
            })
        }
        if (accommodationRecords !== accommodationRecord) {
            // setAccommodationRecords(accommodationRecord)
        }
        return accommodationRecord
    }
    
    const calculatePOSSessionSales = (allSessions, postingDate, isView, saleEmployee)=>{        
        var sessionSalesRecord = []
        var wrhPoints = []
        wrhs.forEach((wh) => {
            if (soldFrom(wh)) {
                wrhPoints.push(wh.name)
            }
        })

        const postingDate1 = postingDate
        var ct = 0

        sales.forEach((sale) => {
            if (getDate(sale.postingDate) === getDate(postingDate1)) {
                ct++
            }
            if (ct) {
                return
            }
        })

        if (!isView && !saleEmployee && !ct) {
            var sessionEmployees = []
            var activeSessions = []
            const salesEndDate = new Date(postingDate1)
            salesEndDate.setDate(salesEndDate.getDate() + 1)
            let multSessions = []
            allSessions.forEach((session) => {
                let bmultSessions = {}
                let kmultSessions = {}
                let ordersToSkip = []
                let foundMult = false
                if (getSessionEnd(session.start) === getSessionEnd(salesEndDate)) {
                    const employeeId = session.employee_id
                    if (!sessionEmployees.includes(employeeId)) {
                        sessionEmployees = sessionEmployees.concat(employeeId)
                    }
                    session?.orders?.forEach((sessionOrders) => {
                        const employeeId = sessionOrders.lastDeliveredBy
                        if (employeeId && !sessionEmployees.includes(employeeId)) {
                            sessionEmployees = sessionEmployees.concat(employeeId)
                        }
                    })
                    if (!sessionEmployees.includes("1")) {
                        sessionEmployees = sessionEmployees.concat("1")
                    }
                    if (!session.end) {
                        activeSessions.push(session.i_d)
                    }
                    if (session.type === 'sales') {
                        const sessionOrders = session?.orders || []
                        sessionOrders.forEach((sessionOrder) => {
                            const salesPostsPay = Object.keys(sessionOrder?.salesPosts || {})
                            salesPostsPay.forEach((pay) => {
                                if (sessionOrder.salesPosts[pay] !== 'multiple') {
                                    ordersToSkip.push(sessionOrder)
                                }
                            })
                        })
                    }

                    const sessionCopy = (structuredClone({ session })).session
                    if (sessionCopy.type === 'sales') {
                        const sessionOrders = sessionCopy?.orders || []
                        sessionOrders.forEach((sessionOrder) => {
                            const salesPostsPay = Object.keys(sessionOrder?.salesPosts || {})
                            let multTotalPayment = 0
                            let multTotalSales = 0
                            salesPostsPay.forEach((pay) => {
                                if (sessionOrder.salesPosts[pay] === 'multiple') {
                                    foundMult = true
                                    let splitPayment = {}
                                    const totalOrderPayment = Number(sessionOrder?.totalPayment || 0)
                                    const totalOrderSales = Number(sessionOrder?.totalSales || 0)
                                    let kct = 0
                                    let bct = 0
                                    const warehouse = sessionOrder.wrh
                                    let blastDeliveredBy = ''
                                    sessionOrder.items.forEach((item) => {
                                        const totalItemPrice = (Number(item.deliveredQuantity || 0) * (warehouse === 'vip' ? Number(item.vipPrice || item.salesPrice) : Number(item.salesPrice)))
                                        if (wrhCategories[warehouse].includes(item.category)) {
                                            bct += totalItemPrice
                                            blastDeliveredBy = item.lastDeliveredBy
                                        } else if (wrhCategories['kitchen']?.includes(item.category)) {
                                            kct += totalItemPrice
                                        }
                                        const employeeId = item.lastDeliveredBy
                                        if (employeeId && !sessionEmployees.includes(employeeId)) {
                                            sessionEmployees = sessionEmployees.concat(employeeId)
                                        }
                                    })
                                    splitPayment[warehouse] = (totalOrderPayment ? (Number(bct) / totalOrderSales) : 0)
                                    splitPayment['kitchen'] = (totalOrderPayment ? (Number(kct) / totalOrderSales) : 0)
                                    sessionOrder.salesPosts[pay] = warehouse
                                    const orderPay = structuredClone({ orderPay: sessionOrder[pay] }).orderPay
                                    sessionOrder[pay] = (splitPayment[warehouse] * orderPay)
                                    multTotalPayment += splitPayment[warehouse] * orderPay
                                    multTotalSales += splitPayment[warehouse] * orderPay
                                    sessionOrder.lastDeliveredBy = blastDeliveredBy
                                }
                            })
                            sessionOrder.totalPayment = multTotalPayment
                            sessionOrder.totalSales = multTotalSales
                        })
                    }
                    bmultSessions = (structuredClone({ sessionCopy })).sessionCopy

                    const sessionCopy1 = (structuredClone({ session })).session
                    if (sessionCopy1.type === 'sales') {
                        const sessionOrders = sessionCopy1?.orders || []
                        sessionOrders.forEach((sessionOrder) => {
                            const salesPostsPay = Object.keys(sessionOrder?.salesPosts || {})
                            let multTotalPayment = 0
                            let multTotalSales = 0
                            salesPostsPay.forEach((pay) => {
                                if (sessionOrder.salesPosts[pay] === 'multiple') {
                                    foundMult = true
                                    let splitPayment = {}
                                    const totalOrderPayment = Number(sessionOrder?.totalPayment || 0)
                                    const totalOrderSales = Number(sessionOrder?.totalSales || 0)
                                    let kct = 0
                                    let bct = 0
                                    const warehouse = sessionOrder.wrh
                                    let klastDeliveredBy = ''
                                    sessionOrder.items.forEach((item) => {
                                        const totalItemPrice = (Number(item.deliveredQuantity || 0) * (warehouse === 'vip' ? Number(item.vipPrice || item.salesPrice) : Number(item.salesPrice)))
                                        if (wrhCategories[warehouse].includes(item.category)) {
                                            bct += totalItemPrice
                                        } else if (wrhCategories['kitchen']?.includes(item.category)) {
                                            kct += totalItemPrice
                                            klastDeliveredBy = item.lastDeliveredBy
                                        }
                                        const employeeId = item.lastDeliveredBy
                                        if (employeeId && !sessionEmployees.includes(employeeId)) {
                                            sessionEmployees = sessionEmployees.concat(employeeId)
                                        }
                                    })
                                    splitPayment[warehouse] = (totalOrderPayment ? (Number(bct) / totalOrderSales) : 0)
                                    splitPayment['kitchen'] = (totalOrderPayment ? (Number(kct) / totalOrderSales) : 0)

                                    sessionOrder.salesPosts[pay] = 'kitchen'
                                    const orderPay = structuredClone({ orderPay: sessionOrder[pay] }).orderPay
                                    sessionOrder[pay] = (splitPayment['kitchen'] * orderPay)
                                    multTotalPayment += splitPayment['kitchen'] * orderPay
                                    multTotalSales += splitPayment['kitchen'] * orderPay
                                    sessionOrder.lastDeliveredBy = klastDeliveredBy
                                }
                            })
                            sessionOrder.totalPayment = multTotalPayment
                            sessionOrder.totalSales = multTotalSales
                        })
                    }
                    kmultSessions = (structuredClone({ sessionCopy1 })).sessionCopy1
                    // The kitchen-split clone must be tagged as belonging to
                    // 'kitchen' at the session level too, otherwise, when the
                    // session's own cashier (session.employee_id) is the one
                    // whose totals are being tallied for wh==='kitchen', the
                    // `session.wrh === wh` check below (used to avoid
                    // double-counting session-level debt/unaccounted totals)
                    // never matches (session.wrh is still the order's home
                    // warehouse, e.g. 'bar'), so that employee's kitchen
                    // portion of the split silently drops out of the total.
                    // Kitchen sales attributed to a *different* delivering
                    // employee already bypass this check entirely, which is
                    // why the gap only shows up for self-handled sessions.
                    kmultSessions.wrh = 'kitchen'
                }

                if (foundMult) {
                    const ordersToSkipCopy = (structuredClone({ ordersToSkip })).ordersToSkip
                    const ordersToSkipCopy1 = (structuredClone({ ordersToSkip })).ordersToSkip
                    bmultSessions.orders = bmultSessions.orders?.filter((sessionOr) => { return !ordersToSkipCopy.find((order) => { return order.orderNumber === sessionOr.orderNumber }) })
                    kmultSessions.orders = kmultSessions.orders?.filter((sessionOr) => { return !ordersToSkipCopy1.find((order) => { return order.orderNumber === sessionOr.orderNumber }) })
                    if (!multSessions.includes(kmultSessions) && !multSessions.includes(bmultSessions)) {
                        multSessions = multSessions.concat([kmultSessions, bmultSessions])
                    }
                }
            })
            let activeSessionManager = []
            sessionManagers.forEach((sessionManager)=>{
                if (sessionManager.active){
                    activeSessionManager.push(sessionManager)
                }
            })
            // console.log(multSessions)
            setActiveSessions(activeSessions)
            // A session's inventory shortage, debt and unaccounted money are its
            // own, counted once however many rows (employees and sales points)
            // its orders are spread over. Debt and unaccounted money go on the
            // session's own sales point, and the people who ran sessions go
            // first so they land on the till that owes them, not on someone who
            // only delivered orders.
            const shortageCounted = new Set()
            const debtCounted = new Set()
            const sessionOwners = new Set(allSessions.map((session) => session.employee_id))
            sessionEmployees = [...sessionEmployees.filter((id) => sessionOwners.has(id)), ...sessionEmployees.filter((id) => !sessionOwners.has(id))]
            sessionEmployees.forEach((employeeId) => {
                if (employeeId !== null) {
                    let totalWrhTransactions = {}
                    wrhPoints.forEach((wh) => {
                        const payPointsClone = structuredClone({ payPoints })
                        const allPayPoints = { ...(payPointsClone.payPoints) }
                        totalWrhTransactions[wh] = {
                            totalSales: 0,
                            cashSales: 0,
                            bankSales: 0,
                            debt: 0,
                            unAccountedSales: 0,
                            inventoryShortageDue: 0,
                            shortfall: 0,
                            allPayPoints,
                            postingDates: []
                        }
                    })

                    let deliverySessions = []
                    let salesSessions = []
                    wrhPoints.forEach((wh) => {
                        let wrhSessionOrders = []
                        const saleRecord = {}
                        saleRecord.isSession = true
                        const updatedAllSessions = [...multSessions, ...allSessions]
                        updatedAllSessions.forEach((session) => {
                            const salesEndDate = new Date(postingDate1)
                            salesEndDate.setDate(salesEndDate.getDate() + 1);
                            const sessionOrders = session?.orders || []                            
                            sessionOrders.forEach((sessionOrder) => {
                                // if ((sessionOrder.lastDeliveredBy === '1' || sessionOrder.handlerId === '1')
                                //     && session.type === 'sales' && session.end && !['cancelled'].includes(sessionOrder.status)
                                //      && (
                                //         session.totalSalesAmount || session.debtDue ||
                                //         session.unAccountedSales || sessionOrder.status === 'completed' || session.totalPendingSales
                                //     )
                                // ){
                                //     console.log(new Date(session.start), new Date(salesEndDate))
                                //     console.log(getSessionEnd(session.start) === getSessionEnd(salesEndDate))
                                //     console.log('7', getSessionEnd(session.start), getSessionEnd(salesEndDate), session, sessionOrder)
                                // }
                                if ((sessionOrder.lastDeliveredBy === employeeId || sessionOrder.handlerId === employeeId)
                                    && session.type === 'sales' && session.end && !['cancelled'].includes(sessionOrder.status)
                                    && (
                                        session.totalSalesAmount || session.debtDue || session.shortfall ||
                                        session.unAccountedSales || sessionOrder.status === 'completed' || session.totalPendingSales
                                    ) 
                                    && getSessionEnd(session.start) === getSessionEnd(salesEndDate)
                                ) {
                                    // console.log(sessionOrder)
                                    const salesPostsPay = Object.keys(sessionOrder?.salesPosts || {})
                                    let wct = 0
                                    if (sessionOrder?.salesPosts){
                                        salesPostsPay.forEach((pay) => {
                                            let splitPayment = {}
                                            if (sessionOrder?.salesPosts[pay] === wh) {
                                                wct++
                                                splitPayment[wh] = 1
                                                if (wct > 1) {
                                                    splitPayment['exclude'] = true
                                                }
    
                                                if (sessionOrder.handlerId === employeeId && !deliveredByAnother(sessionOrder, employeeId, wh)) {
                                                    wrhSessionOrders.push({ session, sessionOrder, splitPayment })
                                                } else {
                                                    if (session.employee_id !== employeeId && wh === 'kitchen') {
                                                        wrhSessionOrders.push({ session, sessionOrder, splitPayment })
                                                    }
                                                }
                                                sessionOrder?.deliverySessions?.forEach((deliverySession) => {
                                                    if (!deliverySessions.includes(deliverySession)) {
                                                        deliverySessions.push(deliverySession)
                                                    }
                                                })
    
                                                if (!salesSessions.includes(sessionOrder.sessionId)) {
                                                    salesSessions.push(sessionOrder.sessionId)
                                                }
                                            }
                                        })
                                    }else{
                                        let splitPayment = {}
                                        if (sessionOrder.wrh === wh || sessionOrder?.deliverySessions?.length) {
                                            // console.log('yes')
                                            wct++
                                            splitPayment[wh] = 1
                                            if (wct > 1) {
                                                splitPayment['exclude'] = true
                                            }

                                            if (sessionOrder.handlerId === employeeId && !deliveredByAnother(sessionOrder, employeeId, wh)) {
                                                wrhSessionOrders.push({ session, sessionOrder, splitPayment })
                                            } else {
                                                if (session.employee_id !== employeeId && wh === 'kitchen') {
                                                    wrhSessionOrders.push({ session, sessionOrder, splitPayment })
                                                }
                                            }
                                            sessionOrder?.deliverySessions?.forEach((deliverySession) => {
                                                if (!deliverySessions.includes(deliverySession)) {
                                                    deliverySessions.push(deliverySession)
                                                }
                                            })

                                            if (!salesSessions.includes(sessionOrder.sessionId)) {
                                                salesSessions.push(sessionOrder.sessionId)
                                            }
                                        }
                                    }
                                }
                            })

                        })
                        if (wrhSessionOrders.length){
                            // console.log('for warehouse:',wh,'by',employeeId,'wrhSessionOrders is:',wrhSessionOrders)
                        }
                        wrhSessionOrders.forEach(({ session, sessionOrder, splitPayment }, index) => {
                            if (session.employee_id !== employeeId && wh === 'kitchen') {

                                let tcashSales = 0
                                let tbankSales = 0
                                Object.keys(totalWrhTransactions[wh].allPayPoints).forEach((payPoint) => {
                                    if (sessionOrder[payPoint] && sessionOrder.status === 'completed') {
                                        totalWrhTransactions[wh].allPayPoints[payPoint] = (Number(totalWrhTransactions[wh].allPayPoints[payPoint]) + (Number(sessionOrder[payPoint]) * (splitPayment['exclude'] ? 0 : splitPayment[wh])))
                                        totalWrhTransactions[wh].cashSales += (payPoint === 'cash' ? (Number(sessionOrder['cash']) * (splitPayment['exclude'] ? 0 : splitPayment[wh])) : 0)
                                        totalWrhTransactions[wh].bankSales += (payPoint !== 'cash' ? (Number(sessionOrder[payPoint]) * (splitPayment['exclude'] ? 0 : splitPayment[wh])) : 0)
                                        tbankSales += (payPoint !== 'cash' ? (Number(sessionOrder[payPoint]) * (splitPayment['exclude'] ? 0 : Number(splitPayment[wh] || 0))) : 0)
                                        tcashSales += (payPoint === 'cash' ? (Number(sessionOrder['cash']) * (splitPayment['exclude'] ? 0 : Number(splitPayment[wh] || 0))) : 0)
                                    }
                                })

                                totalWrhTransactions[wh].totalSales += (tbankSales + tcashSales)
                            } else {
                                if (session.wrh === wh) {
                                    let tcashSales = 0
                                    let tbankSales = 0
                                    Object.keys(totalWrhTransactions[wh].allPayPoints).forEach((payPoint) => {
                                        if (sessionOrder[payPoint] && sessionOrder.status === 'completed') {
                                            totalWrhTransactions[wh].allPayPoints[payPoint] = Number(totalWrhTransactions[wh].allPayPoints[payPoint] || 0) + (Number(sessionOrder[payPoint] || 0) * (splitPayment['exclude'] ? 0 : splitPayment[wh]))
                                            totalWrhTransactions[wh].cashSales += (payPoint === 'cash' ? (Number(sessionOrder['cash'] || 0) * (splitPayment['exclude'] ? 0 : splitPayment[wh])) : 0)
                                            totalWrhTransactions[wh].bankSales += (payPoint !== 'cash' ? (Number(sessionOrder[payPoint] || 0) * (splitPayment['exclude'] ? 0 : splitPayment[wh])) : 0)

                                            tbankSales += (payPoint !== 'cash' ? (Number(sessionOrder[payPoint] || 0) * (splitPayment['exclude'] ? 0 : Number(splitPayment[wh] || 0))) : 0)
                                            tcashSales += (payPoint === 'cash' ? (Number(sessionOrder['cash'] || 0) * (splitPayment['exclude'] ? 0 : Number(splitPayment[wh] || 0))) : 0)
                                        }
                                    })

                                    totalWrhTransactions[wh].totalSales += (tbankSales + tcashSales)
                                    if (index === wrhSessionOrders.length - 1) {
                                        const { debtDue, unAccountedSales, inventoryShortageDue } = session
                                        if (!shortageCounted.has(session.start)) {
                                            shortageCounted.add(session.start)
                                            totalWrhTransactions[wh].inventoryShortageDue += Number(inventoryShortageDue || 0)
                                        }
                                        // The till the session was run from owns its debt and any
                                        // money no order explains, so they go on that sales point.
                                        const home = wrhPoints.includes(session.wrh) ? session.wrh : null
                                        const sessionKey = session.i_d ?? session.start
                                        if ((home === null || home === wh) && !debtCounted.has(sessionKey)) {
                                            debtCounted.add(sessionKey)
                                            // A session closed outside the POS end-of-session screen may not carry
                                            // these, and NaN here saved the line's debt as null.
                                            totalWrhTransactions[wh].debt += Number(debtDue || 0)
                                            totalWrhTransactions[wh].shortfall += Number(session.shortfall || 0)
                                            totalWrhTransactions[wh].unAccountedSales += Number(unAccountedSales || 0)
                                            totalWrhTransactions[wh].totalSales += Number(unAccountedSales || 0)
                                        }
                                    }
                                }

                            }

                        })
                        // console.log(wrhSessionOrders.length, wh, totalWrhTransactions[wh].totalSales)
                        const sessionDebtAmount = Number(totalWrhTransactions[wh].debt || 0)
                        const sessionUnaccountedAmount = Number(totalWrhTransactions[wh].unAccountedSales || 0)
                        if (wrhSessionOrders.length && (totalWrhTransactions[wh].totalSales || sessionDebtAmount || sessionUnaccountedAmount || totalWrhTransactions[wh].shortfall)) {
                            const salesUnits1 = { ...salesUnits }
                            salesUnits1[wh] = Object.fromEntries(Object.entries(totalWrhTransactions[wh].allPayPoints || {}).map(([point, amount]) => [point, typeof amount === 'number' ? round2(amount) : amount]))
                            saleRecord.employeeId = employeeId
                            saleRecord.totalSales = round2(totalWrhTransactions[wh].totalSales)
                            saleRecord.cashSales = round2(totalWrhTransactions[wh].cashSales)
                            saleRecord.bankSales = round2(totalWrhTransactions[wh].bankSales)
                            saleRecord.debt = round2(totalWrhTransactions[wh].debt)
                            if (totalWrhTransactions[wh].shortfall) saleRecord.shortfall = round2(totalWrhTransactions[wh].shortfall)
                            saleRecord.unAccountedSales = round2(totalWrhTransactions[wh].unAccountedSales)
                            saleRecord.inventoryShortageDue = round2(totalWrhTransactions[wh].inventoryShortageDue)
                            saleRecord.shortage = ''
                            saleRecord.debtRecovered = ''
                            saleRecord.salesPoint = wh
                            saleRecord.salesSessions = salesSessions
                            saleRecord.deliverySessions = deliverySessions
                            Object.keys(salesUnits1).forEach((saleUnit) => {
                                saleRecord[saleUnit] = salesUnits1[saleUnit]
                            })
                            sessionSalesRecord.push(saleRecord)
                        }
                    })
                }
            })
            // A session with no line at its own sales point still owes what it
            // owes, so it goes on the first line that lists the session.
            allSessions.forEach((session) => {
                const sessionKey = session.i_d ?? session.start
                const debtDue = Number(session.debtDue || 0)
                const unAccountedSales = Number(session.unAccountedSales || 0)
                const shortfall = Number(session.shortfall || 0)
                if (debtCounted.has(sessionKey) || (!debtDue && !unAccountedSales && !shortfall)) return
                let row = sessionSalesRecord.find((record) => (record.salesSessions || []).includes(session.i_d))
                // Short with nothing sold: no line lists the session, and the
                // shortage still has to reach the ledger.
                if (!row && shortfall && session.end) {
                    row = shortSessionLine(session, wrhPoints)
                    sessionSalesRecord.push(row)
                }
                if (!row) return
                debtCounted.add(sessionKey)
                if (shortfall) row.shortfall = round2(Number(row.shortfall || 0) + shortfall)
                row.debt = round2(Number(row.debt || 0) + debtDue)
                row.unAccountedSales = round2(Number(row.unAccountedSales || 0) + unAccountedSales)
                row.totalSales = round2(Number(row.totalSales || 0) + unAccountedSales)
            })
        } else {
            setActiveSessions([])
        }
        if (sessionSalesRecords !== sessionSalesRecord) {
            setSessionSalesRecords(sessionSalesRecord)
        }
        return { records: sessionSalesRecord, activeSessions: activeSessions || [] }
    }    
    
    const autoCalculatePOSSessionSales = async (allSessions, sales, postingDate, isView, saleEmployee)=>{
        // console.log('auto Post Running Value:', autoPostRunning)
        // console.log('all sessions for posting date:', postingDate, allSessions)
        
        var sessionSalesRecord = []
        var wrhPoints = []
        wrhs.forEach((wh) => {
            if (soldFrom(wh)) {
                wrhPoints.push(wh.name)
            }
        })
        // console.log('comparing session sales for posting date:', postingDate)
        
        const postingDate1 = postingDate
        var ct = 0
        // console.log('sales to compare for session sales:', sales, 'all sessions:', allSessions)

        sales.forEach((sale) => {
            if (getDate(sale.postingDate) === getDate(postingDate1)) {
                ct++
            }
            if (ct) {
                return
            }
        })

        // console.log('session sales count for posting date:', postingDate, ct)

        if (!isView && !saleEmployee && !ct) {
            const curPosSetting = posSettings?.posSettings?.find((sett) => {
                return sett.active
            })            
            const currClosingHour = curPosSetting?.sessHour || 0
            var sessionEmployees = []
            var activeSessions = []
            const salesEndDate = new Date(postingDate1)
            salesEndDate.setDate(salesEndDate.getDate() + 1)
            salesEndDate.setHours(currClosingHour, 0, 0, 0)
            const sessionEndTime = salesEndDate.getTime()
           
            let multSessions = []
            allSessions.forEach((session) => {
                let bmultSessions = {}
                let kmultSessions = {}
                let ordersToSkip = []
                let foundMult = false
                if (getSessionEnd(session.start) === sessionEndTime) {
                    const employeeId = session.employee_id
                    if (!sessionEmployees.includes(employeeId)) {
                        sessionEmployees = sessionEmployees.concat(employeeId)
                    }
                    session?.orders?.forEach((sessionOrders) => {
                        const employeeId = sessionOrders.lastDeliveredBy
                        if (employeeId && !sessionEmployees.includes(employeeId)) {
                            sessionEmployees = sessionEmployees.concat(employeeId)
                        }
                    })
                    if (!sessionEmployees.includes("1")) {
                        sessionEmployees = sessionEmployees.concat("1")
                    }
                    if (!session.end) {
                        activeSessions.push(session.i_d)
                    }
                    if (session.type === 'sales') {
                        const sessionOrders = session?.orders || []
                        sessionOrders.forEach((sessionOrder) => {
                            const salesPostsPay = Object.keys(sessionOrder?.salesPosts || {})
                            salesPostsPay.forEach((pay) => {
                                if (sessionOrder.salesPosts[pay] !== 'multiple') {
                                    ordersToSkip.push(sessionOrder)
                                }
                            })
                        })
                    }

                    const sessionCopy = (structuredClone({ session })).session
                    if (sessionCopy.type === 'sales') {
                        const sessionOrders = sessionCopy?.orders || []
                        sessionOrders.forEach((sessionOrder) => {
                            const salesPostsPay = Object.keys(sessionOrder?.salesPosts || {})
                            let multTotalPayment = 0
                            let multTotalSales = 0
                            salesPostsPay.forEach((pay) => {
                                if (sessionOrder.salesPosts[pay] === 'multiple') {
                                    foundMult = true
                                    let splitPayment = {}
                                    const totalOrderPayment = Number(sessionOrder?.totalPayment || 0)
                                    const totalOrderSales = Number(sessionOrder?.totalSales || 0)
                                    let kct = 0
                                    let bct = 0
                                    const warehouse = sessionOrder.wrh
                                    let blastDeliveredBy = ''
                                    sessionOrder.items.forEach((item) => {
                                        const totalItemPrice = (Number(item.deliveredQuantity || 0) * (warehouse === 'vip' ? Number(item.vipPrice || item.salesPrice) : Number(item.salesPrice)))
                                        if (wrhCategories[warehouse].includes(item.category)) {
                                            bct += totalItemPrice
                                            blastDeliveredBy = item.lastDeliveredBy
                                        } else if (wrhCategories['kitchen']?.includes(item.category)) {
                                            kct += totalItemPrice
                                        }
                                        const employeeId = item.lastDeliveredBy
                                        if (employeeId && !sessionEmployees.includes(employeeId)) {
                                            sessionEmployees = sessionEmployees.concat(employeeId)
                                        }
                                    })
                                    splitPayment[warehouse] = (totalOrderPayment ? (Number(bct) / totalOrderSales) : 0)
                                    splitPayment['kitchen'] = (totalOrderPayment ? (Number(kct) / totalOrderSales) : 0)
                                    sessionOrder.salesPosts[pay] = warehouse
                                    const orderPay = structuredClone({ orderPay: sessionOrder[pay] }).orderPay
                                    sessionOrder[pay] = (splitPayment[warehouse] * orderPay)
                                    multTotalPayment += splitPayment[warehouse] * orderPay
                                    multTotalSales += splitPayment[warehouse] * orderPay
                                    sessionOrder.lastDeliveredBy = blastDeliveredBy
                                }
                            })
                            sessionOrder.totalPayment = multTotalPayment
                            sessionOrder.totalSales = multTotalSales
                        })
                    }
                    bmultSessions = (structuredClone({ sessionCopy })).sessionCopy

                    const sessionCopy1 = (structuredClone({ session })).session
                    if (sessionCopy1.type === 'sales') {
                        const sessionOrders = sessionCopy1?.orders || []
                        sessionOrders.forEach((sessionOrder) => {
                            const salesPostsPay = Object.keys(sessionOrder?.salesPosts || {})
                            let multTotalPayment = 0
                            let multTotalSales = 0
                            salesPostsPay.forEach((pay) => {
                                if (sessionOrder.salesPosts[pay] === 'multiple') {
                                    foundMult = true
                                    let splitPayment = {}
                                    const totalOrderPayment = Number(sessionOrder?.totalPayment || 0)
                                    const totalOrderSales = Number(sessionOrder?.totalSales || 0)
                                    let kct = 0
                                    let bct = 0
                                    const warehouse = sessionOrder.wrh
                                    let klastDeliveredBy = ''
                                    sessionOrder.items.forEach((item) => {
                                        const totalItemPrice = (Number(item.deliveredQuantity || 0) * (warehouse === 'vip' ? Number(item.vipPrice || item.salesPrice) : Number(item.salesPrice)))
                                        if (wrhCategories[warehouse].includes(item.category)) {
                                            bct += totalItemPrice
                                        } else if (wrhCategories['kitchen']?.includes(item.category)) {
                                            kct += totalItemPrice
                                            klastDeliveredBy = item.lastDeliveredBy
                                        }
                                        const employeeId = item.lastDeliveredBy
                                        if (employeeId && !sessionEmployees.includes(employeeId)) {
                                            sessionEmployees = sessionEmployees.concat(employeeId)
                                        }
                                    })
                                    splitPayment[warehouse] = (totalOrderPayment ? (Number(bct) / totalOrderSales) : 0)
                                    splitPayment['kitchen'] = (totalOrderPayment ? (Number(kct) / totalOrderSales) : 0)

                                    sessionOrder.salesPosts[pay] = 'kitchen'
                                    const orderPay = structuredClone({ orderPay: sessionOrder[pay] }).orderPay
                                    sessionOrder[pay] = (splitPayment['kitchen'] * orderPay)
                                    multTotalPayment += splitPayment['kitchen'] * orderPay
                                    multTotalSales += splitPayment['kitchen'] * orderPay
                                    sessionOrder.lastDeliveredBy = klastDeliveredBy
                                }
                            })
                            sessionOrder.totalPayment = multTotalPayment
                            sessionOrder.totalSales = multTotalSales
                        })
                    }
                    kmultSessions = (structuredClone({ sessionCopy1 })).sessionCopy1
                    // The kitchen-split clone must be tagged as belonging to
                    // 'kitchen' at the session level too, otherwise, when the
                    // session's own cashier (session.employee_id) is the one
                    // whose totals are being tallied for wh==='kitchen', the
                    // `session.wrh === wh` check below (used to avoid
                    // double-counting session-level debt/unaccounted totals)
                    // never matches (session.wrh is still the order's home
                    // warehouse, e.g. 'bar'), so that employee's kitchen
                    // portion of the split silently drops out of the total.
                    // Kitchen sales attributed to a *different* delivering
                    // employee already bypass this check entirely, which is
                    // why the gap only shows up for self-handled sessions.
                    kmultSessions.wrh = 'kitchen'
                }

                if (foundMult) {
                    const ordersToSkipCopy = (structuredClone({ ordersToSkip })).ordersToSkip
                    const ordersToSkipCopy1 = (structuredClone({ ordersToSkip })).ordersToSkip
                    bmultSessions.orders = bmultSessions.orders?.filter((sessionOr) => { return !ordersToSkipCopy.find((order) => { return order.orderNumber === sessionOr.orderNumber }) })
                    kmultSessions.orders = kmultSessions.orders?.filter((sessionOr) => { return !ordersToSkipCopy1.find((order) => { return order.orderNumber === sessionOr.orderNumber }) })
                    if (!multSessions.includes(kmultSessions) && !multSessions.includes(bmultSessions)) {
                        multSessions = multSessions.concat([kmultSessions, bmultSessions])
                    }
                }
            })
            let activeSessionManager = []
            sessionManagers.forEach((sessionManager)=>{
                if (sessionManager.active){
                    activeSessionManager.push(sessionManager)
                }
            })

            // console.log('session employees with sales for posting date:', postingDate, sessionEmployees)
            
            // A session's inventory shortage, debt and unaccounted money are its
            // own, counted once however many rows (employees and sales points)
            // its orders are spread over. Debt and unaccounted money go on the
            // session's own sales point, and the people who ran sessions go
            // first so they land on the till that owes them, not on someone who
            // only delivered orders.
            const shortageCounted = new Set()
            const debtCounted = new Set()
            const sessionOwners = new Set(allSessions.map((session) => session.employee_id))
            sessionEmployees = [...sessionEmployees.filter((id) => sessionOwners.has(id)), ...sessionEmployees.filter((id) => !sessionOwners.has(id))]
            sessionEmployees.forEach((employeeId) => {
                if (employeeId !== null) {
                    let totalWrhTransactions = {}
                    wrhPoints.forEach((wh) => {
                        const payPointsClone = structuredClone({ payPoints })
                        const allPayPoints = { ...(payPointsClone.payPoints) }
                        totalWrhTransactions[wh] = {
                            totalSales: 0,
                            cashSales: 0,
                            bankSales: 0,
                            debt: 0,
                            unAccountedSales: 0,
                            inventoryShortageDue: 0,
                            shortfall: 0,
                            allPayPoints,
                            postingDates: []
                        }
                    })

                    let deliverySessions = []
                    let salesSessions = []
                    wrhPoints.forEach((wh) => {
                        let wrhSessionOrders = []
                        const saleRecord = {}
                        saleRecord.isSession = true
                        const updatedAllSessions = [...multSessions, ...allSessions]
                        // console.log('All sessions for wh:',wh, 'showing:',updatedAllSessions)
                        updatedAllSessions.forEach((session) => {
                            const salesEndDate = new Date(postingDate1)
                            salesEndDate.setDate(salesEndDate.getDate() + 1);
                            salesEndDate.setHours(currClosingHour, 0, 0, 0)
                            const sessionEndTime = salesEndDate.getTime()
                            const sessionOrders = session?.orders || []                            
                            sessionOrders.forEach((sessionOrder) => {                                
                                if ((sessionOrder.lastDeliveredBy === employeeId || sessionOrder.handlerId === employeeId)
                                    && session.type === 'sales' && session.end && !['cancelled'].includes(sessionOrder.status)
                                    && (
                                        session.totalSalesAmount || session.debtDue || session.shortfall ||
                                        session.unAccountedSales || sessionOrder.status === 'completed' || session.totalPendingSales
                                    ) 
                                    && getSessionEnd(session.start) === sessionEndTime
                                ) {
                                    // console.log('Showing Session order for employee:',employeeId,'order:',sessionOrder)
                                    const salesPostsPay = Object.keys(sessionOrder?.salesPosts || {})
                                    let wct = 0
                                    if (sessionOrder?.salesPosts){
                                        salesPostsPay.forEach((pay) => {
                                            let splitPayment = {}
                                            if (sessionOrder?.salesPosts[pay] === wh) {
                                                wct++
                                                splitPayment[wh] = 1
                                                if (wct > 1) {
                                                    splitPayment['exclude'] = true
                                                }
    
                                                if (sessionOrder.handlerId === employeeId && !deliveredByAnother(sessionOrder, employeeId, wh)) {
                                                    wrhSessionOrders.push({ session, sessionOrder, splitPayment })
                                                } else {
                                                    if (session.employee_id !== employeeId && wh === 'kitchen') {
                                                        wrhSessionOrders.push({ session, sessionOrder, splitPayment })
                                                    }
                                                }
                                                sessionOrder?.deliverySessions?.forEach((deliverySession) => {
                                                    if (!deliverySessions.includes(deliverySession)) {
                                                        deliverySessions.push(deliverySession)
                                                    }
                                                })
    
                                                if (!salesSessions.includes(sessionOrder.sessionId)) {
                                                    salesSessions.push(sessionOrder.sessionId)
                                                }
                                            }
                                        })
                                    }else{
                                        let splitPayment = {}
                                        if (sessionOrder.wrh === wh || sessionOrder?.deliverySessions?.length) {
                                            // console.log('yes')
                                            wct++
                                            splitPayment[wh] = 1
                                            if (wct > 1) {
                                                splitPayment['exclude'] = true
                                            }

                                            if (sessionOrder.handlerId === employeeId && !deliveredByAnother(sessionOrder, employeeId, wh)) {
                                                wrhSessionOrders.push({ session, sessionOrder, splitPayment })
                                            } else {
                                                if (session.employee_id !== employeeId && wh === 'kitchen') {
                                                    wrhSessionOrders.push({ session, sessionOrder, splitPayment })
                                                }
                                            }
                                            sessionOrder?.deliverySessions?.forEach((deliverySession) => {
                                                if (!deliverySessions.includes(deliverySession)) {
                                                    deliverySessions.push(deliverySession)
                                                }
                                            })

                                            if (!salesSessions.includes(sessionOrder.sessionId)) {
                                                salesSessions.push(sessionOrder.sessionId)
                                            }
                                        }
                                    }
                                }
                            })

                        })
                        if (wrhSessionOrders.length){
                            // console.log('for warehouse:',wh,'by',employeeId,'wrhSessionOrders is:',wrhSessionOrders)
                        }
                        wrhSessionOrders.forEach(({ session, sessionOrder, splitPayment }, index) => {
                            if (session.employee_id !== employeeId && wh === 'kitchen') {

                                let tcashSales = 0
                                let tbankSales = 0
                                Object.keys(totalWrhTransactions[wh].allPayPoints).forEach((payPoint) => {
                                    if (sessionOrder[payPoint] && sessionOrder.status === 'completed') {
                                        totalWrhTransactions[wh].allPayPoints[payPoint] = (Number(totalWrhTransactions[wh].allPayPoints[payPoint]) + (Number(sessionOrder[payPoint]) * (splitPayment['exclude'] ? 0 : splitPayment[wh])))
                                        totalWrhTransactions[wh].cashSales += (payPoint === 'cash' ? (Number(sessionOrder['cash']) * (splitPayment['exclude'] ? 0 : splitPayment[wh])) : 0)
                                        totalWrhTransactions[wh].bankSales += (payPoint !== 'cash' ? (Number(sessionOrder[payPoint]) * (splitPayment['exclude'] ? 0 : splitPayment[wh])) : 0)
                                        tbankSales += (payPoint !== 'cash' ? (Number(sessionOrder[payPoint]) * (splitPayment['exclude'] ? 0 : Number(splitPayment[wh] || 0))) : 0)
                                        tcashSales += (payPoint === 'cash' ? (Number(sessionOrder['cash']) * (splitPayment['exclude'] ? 0 : Number(splitPayment[wh] || 0))) : 0)
                                    }
                                })

                                totalWrhTransactions[wh].totalSales += (tbankSales + tcashSales)
                            } else {
                                if (session.wrh === wh) {
                                    let tcashSales = 0
                                    let tbankSales = 0
                                    Object.keys(totalWrhTransactions[wh].allPayPoints).forEach((payPoint) => {
                                        if (sessionOrder[payPoint] && sessionOrder.status === 'completed') {
                                            totalWrhTransactions[wh].allPayPoints[payPoint] = Number(totalWrhTransactions[wh].allPayPoints[payPoint] || 0) + (Number(sessionOrder[payPoint] || 0) * (splitPayment['exclude'] ? 0 : splitPayment[wh]))
                                            totalWrhTransactions[wh].cashSales += (payPoint === 'cash' ? (Number(sessionOrder['cash'] || 0) * (splitPayment['exclude'] ? 0 : splitPayment[wh])) : 0)
                                            totalWrhTransactions[wh].bankSales += (payPoint !== 'cash' ? (Number(sessionOrder[payPoint] || 0) * (splitPayment['exclude'] ? 0 : splitPayment[wh])) : 0)

                                            tbankSales += (payPoint !== 'cash' ? (Number(sessionOrder[payPoint] || 0) * (splitPayment['exclude'] ? 0 : Number(splitPayment[wh] || 0))) : 0)
                                            tcashSales += (payPoint === 'cash' ? (Number(sessionOrder['cash'] || 0) * (splitPayment['exclude'] ? 0 : Number(splitPayment[wh] || 0))) : 0)
                                        }
                                    })

                                    totalWrhTransactions[wh].totalSales += (tbankSales + tcashSales)
                                    if (index === wrhSessionOrders.length - 1) {
                                        const { debtDue, unAccountedSales, inventoryShortageDue } = session
                                        if (!shortageCounted.has(session.start)) {
                                            shortageCounted.add(session.start)
                                            totalWrhTransactions[wh].inventoryShortageDue += Number(inventoryShortageDue || 0)
                                        }
                                        // The till the session was run from owns its debt and any
                                        // money no order explains, so they go on that sales point.
                                        const home = wrhPoints.includes(session.wrh) ? session.wrh : null
                                        const sessionKey = session.i_d ?? session.start
                                        if ((home === null || home === wh) && !debtCounted.has(sessionKey)) {
                                            debtCounted.add(sessionKey)
                                            // A session closed outside the POS end-of-session screen may not carry
                                            // these, and NaN here saved the line's debt as null.
                                            totalWrhTransactions[wh].debt += Number(debtDue || 0)
                                            totalWrhTransactions[wh].shortfall += Number(session.shortfall || 0)
                                            totalWrhTransactions[wh].unAccountedSales += Number(unAccountedSales || 0)
                                            totalWrhTransactions[wh].totalSales += Number(unAccountedSales || 0)
                                        }
                                    }
                                }

                            }

                        })
                        // console.log('converging info:', wrhSessionOrders.length, wh, totalWrhTransactions[wh].totalSales)
                        const sessionDebtAmount = Number(totalWrhTransactions[wh].debt || 0)
                        const sessionUnaccountedAmount = Number(totalWrhTransactions[wh].unAccountedSales || 0)
                        if (wrhSessionOrders.length && (totalWrhTransactions[wh].totalSales || sessionDebtAmount || sessionUnaccountedAmount || totalWrhTransactions[wh].shortfall)) {
                            const salesUnits1 = { ...salesUnits }
                            salesUnits1[wh] = Object.fromEntries(Object.entries(totalWrhTransactions[wh].allPayPoints || {}).map(([point, amount]) => [point, typeof amount === 'number' ? round2(amount) : amount]))
                            saleRecord.employeeId = employeeId
                            saleRecord.totalSales = round2(totalWrhTransactions[wh].totalSales)
                            saleRecord.cashSales = round2(totalWrhTransactions[wh].cashSales)
                            saleRecord.bankSales = round2(totalWrhTransactions[wh].bankSales)
                            saleRecord.debt = round2(totalWrhTransactions[wh].debt)
                            if (totalWrhTransactions[wh].shortfall) saleRecord.shortfall = round2(totalWrhTransactions[wh].shortfall)
                            saleRecord.unAccountedSales = round2(totalWrhTransactions[wh].unAccountedSales)
                            saleRecord.inventoryShortageDue = round2(totalWrhTransactions[wh].inventoryShortageDue)
                            saleRecord.shortage = ''
                            saleRecord.debtRecovered = ''
                            saleRecord.salesPoint = wh
                            saleRecord.salesSessions = salesSessions
                            saleRecord.deliverySessions = deliverySessions
                            Object.keys(salesUnits1).forEach((saleUnit) => {
                                saleRecord[saleUnit] = salesUnits1[saleUnit]
                            })
                            sessionSalesRecord.push(saleRecord)
                        }
                    })
                }
            })
            // A session with no line at its own sales point still owes what it
            // owes, so it goes on the first line that lists the session.
            allSessions.forEach((session) => {
                const sessionKey = session.i_d ?? session.start
                const debtDue = Number(session.debtDue || 0)
                const unAccountedSales = Number(session.unAccountedSales || 0)
                const shortfall = Number(session.shortfall || 0)
                if (debtCounted.has(sessionKey) || (!debtDue && !unAccountedSales && !shortfall)) return
                let row = sessionSalesRecord.find((record) => (record.salesSessions || []).includes(session.i_d))
                // Short with nothing sold: no line lists the session, and the
                // shortage still has to reach the ledger.
                if (!row && shortfall && session.end) {
                    row = shortSessionLine(session, wrhPoints)
                    sessionSalesRecord.push(row)
                }
                if (!row) return
                debtCounted.add(sessionKey)
                if (shortfall) row.shortfall = round2(Number(row.shortfall || 0) + shortfall)
                row.debt = round2(Number(row.debt || 0) + debtDue)
                row.unAccountedSales = round2(Number(row.unAccountedSales || 0) + unAccountedSales)
                row.totalSales = round2(Number(row.totalSales || 0) + unAccountedSales)
            })
        } else {
            // setActiveSessions([])
        }
        if (sessionSalesRecords !== sessionSalesRecord) {
            // setSessionSalesRecords(sessionSalesRecord)
        }
        return { records: sessionSalesRecord, activeSessions: activeSessions || [] }
    }    

    const appendAutoPostLog = (message, state = 'info') => {
        const row = {
            message,
            state,
            createdAt: Date.now(),
        }
        setAutoPostLog((log) => [row, ...log].slice(0, 20))
        setAlertState(state === 'error' ? 'error' : state === 'success' ? 'success' : 'info')
        setAlert(message)
        setAlertTimeout(state === 'error' ? 8000 : state === 'success'? 3000: 100000)
    }

    const fetchAutomationSourceData = async (targetDate) => {
        const targetTime = new Date(targetDate).getTime()
        const targetEndDate = new Date(targetDate)
        targetEndDate.setDate(targetEndDate.getDate() + 1)
        const targetTimeEnd = targetEndDate.getTime()
        var defaultEndPoint = 'getDocsDetails'
        const salesDays = 60 * 24 * 60 * 60 * 1000
        const sessionDays = 2 * 24 * 60 * 60 * 1000
        const allowedSalesFromDays = targetTime - salesDays
        const allowedSessionFromDays = targetTime - sessionDays
        const body = {
            database: company,
            collection: "Sales",
            prop: { createdAt: { $gte: allowedSalesFromDays } }
        }
        const sessionBody = {
            database: company,
            collection: "POSSessions",
            prop: { start: { $gte: allowedSessionFromDays, $lte: targetTimeEnd }}
        }
        
        const [salesResp, accommodationResp, sessionResp] = await Promise.all([
            fetchServer("POST", {
                ...body
            }, defaultEndPoint, server),
            fetchServer("POST", {
                database: company,
                collection: "Accommodations",
                prop: { postingDate: formatDateToDefault(targetDate) }
            }, "getDocsDetails", server),
            fetchServer("POST", {
                ...sessionBody
            }, defaultEndPoint, server)
        ])

        const failed = [salesResp, accommodationResp, sessionResp].find((resp) => resp?.err)
        if (failed) {
            throw new Error(failed.mess || `Could not load source data for ${targetDate}`)
        }

        const allData = {
            salesRecords: Array.isArray(salesResp?.record) ? salesResp.record : [],
            accommodationRecords: Array.isArray(accommodationResp?.record) ? accommodationResp.record : [],
            sessionRecords: Array.isArray(sessionResp?.record) ? sessionResp.record : [],
        }
        console.log('Fetched automation source data for', targetDate, allData)
        return allData
    }

    const salesDateAlreadyPosted = (targetDate, salesList = []) => {
        return (salesList || []).some((sale) => sale.postingDate === targetDate)
    }

    const acceptPositiveDifferencesAsDebt = (records = []) => {
        return records.map((record) => {
            const field = structuredClone({ record }).record
            let netTotal = Number(field.cashSales) + Number(field.bankSales) + Number(field.debt) + Number(field.shortage)
            if (field.isSession) {
                netTotal -= Number(field.debt)
            }
            const debtDue = Math.round(Number(field.totalSales)) - Math.round(netTotal)
            if (debtDue > 0) {
                field.debt = Number(field.debt || 0) + debtDue
                field.debtAccepted = true
                field.autoDebtAccepted = true
            }
            return field
        })
    }

    const validateAutomaticSalesRecords = (records = [], targetDate, activeSessionIds = []) => {
        if (activeSessionIds.length) {
            return {
                ok: false,
                message: `Automatic posting stopped for ${targetDate}. There are still active POS sessions for this date: ${activeSessionIds.join(', ')}.`,
            }
        }

        let negativeCount = 0
        records.forEach((field) => {
            let enteredSales = Number(field.cashSales) + Number(field.bankSales) + Number(field.debt) + Number(field.shortage)
            if (field.isSession) {
                if (field.debtAccepted) {
                    if (field.unAccountedSales) {
                        enteredSales -= (Number(field.debt) - Number(field.unAccountedSales))
                    }
                } else {
                    enteredSales -= Number(field.debt)
                }
            }

            if (Math.round(enteredSales) > Math.round(Number(field.totalSales))) {
                negativeCount += 1
            }
        })

        if (negativeCount) {
            return {
                ok: false,
                message: `Automatic posting stopped for ${targetDate}. ${negativeCount} record(s) have negative differences and must be reviewed manually.`,
            }
        }

        return { ok: true }
    }

    const buildAutomaticSalesDocument = (targetDate, records = []) => {
        let totalCashSales = 0
        let totalDebt = 0
        let totalSalesDebt = 0
        let totalShortage = 0
        let totalBankSales = 0
        let totalInventoryShortageDue = 0
        const deliverySessions = []
        const salesSessions = []

        records.forEach((field) => {
            totalCashSales += Number(field.cashSales)
            totalDebt += Number(field.debt)
            // Only a session's debt is already inside its cash and bank.
            if (field.isSession) totalSalesDebt += Number(field.debt) - Number(field.unAccountedSales || 0)
            totalShortage += Number(field.shortage)
            totalBankSales += Number(field.bankSales)
            totalInventoryShortageDue += Number(field.inventoryShortageDue || 0)
            if (field.isSession) {
                field.deliverySessions?.forEach((deliverySession) => {
                    if (!deliverySessions.includes(deliverySession)) {
                        deliverySessions.push(deliverySession)
                    }
                })
                field.salesSessions?.forEach((salesSession) => {
                    if (!salesSessions.includes(salesSession)) {
                        salesSessions.push(salesSession)
                    }
                })
            }
        })

        return {
            postingDate: targetDate,
            createdAt: new Date().getTime(),
            totalCashSales: round2(totalCashSales),
            totalBankSales: round2(totalBankSales),
            totalDebt: round2(totalDebt),
            totalSalesDebt: round2(totalSalesDebt),
            totalShortage: round2(totalShortage),
            totalInventoryShortageDue: round2(totalInventoryShortageDue),
            deliverySessions,
            salesSessions,
            approvedBy: companyRecord?.emailid,
            // Every line here comes from POS sessions or stays, whose items the POS
            // already took out of stock, so the day starts with its products.
            productsRef: 'auto-generated',
            autoPosted: true,
            automationMeta: {
                source: 'session-manager-auto-sales',
                autoDebtAccepted: records.some((record) => record.autoDebtAccepted),
                postedBy: companyRecord?.emailid,
                createdAt: Date.now(),
            },
            record: records,
        }
    }

    const postAutomaticSalesDate = async (targetDate, records, currentSalesList) => {
        if (salesDateAlreadyPosted(targetDate, currentSalesList)) {
            return { skipped: true, reason: 'already-posted' }
        }

        const saleDoc = buildAutomaticSalesDocument(targetDate, records)
        const resps = await fetchServer("POST", {
            database: company,
            collection: "Sales",
            update: saleDoc
        }, "createDoc", server)

        if (resps.err) {
            throw new Error(resps.mess || `Could not post automatic sales for ${targetDate}`)
        }

        return { saleDoc }
    }

    const runAutomaticSalesPosting = async () => {
        if (!company || !companyRecord?.emailid || autoPostRunningRef.current) return
        autoPostRunningRef.current = true
        autoPostStopRef.current = false
        console.log('Starting automatic sales posting...')
        setAutoPostRunning(true)
        setSalesOpts('sales')
        setSalesOpts1('sales')
        setSaleEmployee('')
        setIsView(false)
        setCurSale(null)
        setCurApproval(null)
        setFields([])
        setAutoPostLog([])

        try {
            appendAutoPostLog('Automatic sales posting started. Loading pending days...')
            let currSalesList = Array.isArray(sales) ? [...sales] : []
            if (!currSalesList.length) {
                const { salesRecords } = await fetchAutomationSourceData(new Date(Date.now()).toISOString().slice(0, 10))
                currSalesList = salesRecords
            }

            let datesToProcess = getPendingSalesDates(currSalesList).reverse()
            if (pendingSalesDates.length) {
                datesToProcess = [...pendingSalesDates].reverse()
            }

            if (!datesToProcess.length) {
                appendAutoPostLog('No pending sales dates found. You can start the POS session manager now.', 'success')
                window.localStorage.removeItem('auto-sales')
                setAutoPostSales(false)
                setAutoPostRunning(false)
                setAutoPostLog([])
                return
            }
            // console.log('dates to process:', datesToProcess)
            for (const targetDate of datesToProcess) {
                let currentSalesList = []
                if (autoPostStopRef.current) {
                    appendAutoPostLog('Automatic sales posting stopped by user before the next pending day.', 'info')
                    break
                }
                appendAutoPostLog(`Preparing sales posting for ${targetDate}...`)
                const source = await fetchAutomationSourceData(formatDateToDefault(targetDate))
                currentSalesList = source.salesRecords

                // if (salesDateAlreadyPosted(targetDate, currentSalesList)) {
                //     console.log('sales already posted for',targetDate)
                //     appendAutoPostLog(`${targetDate} already has a sales posting. Skipping...`, 'success')
                //     console.log('Skipped.')
                //     continue
                // }

                setPostingDate(formatDateToDefault(targetDate))
                // console.log('Source data for', formatDateToDefault(targetDate), source)
                const accommodationResult = await autoCalculateAccommodationSales(source.accommodationRecords, formatDateToDefault(targetDate), false, '')
                const sessionResult = await autoCalculatePOSSessionSales(source.sessionRecords, source.salesRecords, formatDateToDefault(targetDate), false, '')
                // console.log('Calculated accommodation sales for', formatDateToDefault(targetDate), accommodationResult)
                // console.log('Calculated session sales for', formatDateToDefault(targetDate), sessionResult)
                const records = acceptPositiveDifferencesAsDebt([
                    ...(accommodationResult || []),
                    ...((sessionResult && sessionResult.records) || []),
                ])

                setAccommodationRecords(accommodationResult || [])
                setSessionSalesRecords((sessionResult && sessionResult.records) || [])
                setFields(records)

                const validation = validateAutomaticSalesRecords(records, targetDate, (sessionResult && sessionResult.activeSessions) || [])
                if (!validation.ok) {
                    throw new Error(validation.message)
                }

                if (!records.length) {
                    appendAutoPostLog(`No sales activity found for ${targetDate}. Posting a zero-activity marker so the day is cleared.`)
                } else {
                    appendAutoPostLog(`Posting ${records.length} sales detail record(s) for ${targetDate}...`)
                }

                const posted = await postAutomaticSalesDate(formatDateToDefault(targetDate), records, currentSalesList)
                if (posted?.saleDoc) {
                    currentSalesList = [posted.saleDoc, ...currentSalesList]
                    setSales((existingSales) => [posted.saleDoc, ...existingSales])
                    setCurSale(posted.saleDoc)
                    setCurSaleDate(formatDateToDefault(posted.saleDoc.postingDate))
                    setIsView(true)
                    setFields([...(posted.saleDoc.record || [])])
                    appendAutoPostLog(`Automatic sales posting completed for ${targetDate}.`, 'success')
                    // Settings > Payment Methods > "Automatic Account Clearing".
                    // Sweeps any auto-clear-enabled method's balance to its
                    // receiving account for THIS day, once its automatic sales
                    // posting is done. Fire-and-forget, deliberately NOT awaited.
                    // This is a best-effort side effect (errors are swallowed
                    // either way, and it's safe to also fire from
                    // PointOfSales.js's Session Manager stop, idempotent per
                    // day/method), so it must never add its own network round
                    // trip to the critical path of posting each pending day.
                    // That's real, avoidable latency in a loop that can run
                    // across a multi-day backlog.
                    fetchServer("POST", { postingDate: formatDateToDefault(targetDate) }, "accounting/runPaymentMethodClearing", server).catch(() => {})
                }
            }

            setAutoPostSales(false)
            setPendingSalesDates([])
            if (!autoPostStopRef.current) {
                appendAutoPostLog('Automatic sales posting finished. Pending days have been cleared.', 'success')
            }
            window.localStorage.removeItem('auto-sales')
            window.localStorage.setItem('back-to-pos', 'true')
            setTimeout(()=>{
                Navigate('/pos')
            },2000)
            getSales(company)
            fetchAllSessions({ company, companyRecord })
            getAccommodations(company)
        } catch (error) {
            const message = error?.message || 'Automatic sales posting stopped because an unexpected error occurred.'
            appendAutoPostLog(message, 'error')
            setAutoPostSales(false)
        } finally {
            autoPostRunningRef.current = false
            autoPostStopRef.current = false
            setAutoPostRunning(false)
            setAutoPostLog([])
            setPostStatus('Post Sales')           
        }
    }

    useEffect(() => {
        const findKitchenField = fields.find((field) => { return field.isSplit })
        if (findKitchenField) {
            const kitchenRecords1 = []
            const kitchenSalesPersons = []
            fields.forEach((record) => {
                if (!kitchenSalesPersons.includes(record.kitchenEmployeeId)) {
                    kitchenSalesPersons.push(record.kitchenEmployeeId)
                }
            })

            kitchenSalesPersons.forEach((employeeId) => {
                const kitchenRecord = {}
                let totalKitchenAmount = 0
                let totalCashSales = 0
                let totalBankSales = 0
                const allPayPoints = { ...payPoints }
                fields.forEach((field) => {
                    if (field.kitchenEmployeeId === employeeId) {
                        totalKitchenAmount += Number(field.kitchenCashSales || 0) + Number(field.kitchenBankSales || 0)
                        totalCashSales += Number(field.kitchenCashSales || 0)
                        totalBankSales += Number(field.kitchenBankSales || 0)
                        Object.keys(salesUnits).forEach((salesUnit) => {
                            Object.keys(payPoints).forEach((payPoint) => {
                                allPayPoints[payPoint] = Number(allPayPoints[payPoint]) + Number(field[`Kitchen-${salesUnit}`]?.[payPoint] || 0)
                            })
                        })
                    }
                })
                const salesUnits1 = { ...salesUnits }
                salesUnits1['kitchen'] = { ...allPayPoints }
                kitchenRecord.isKitchen = true
                kitchenRecord.employeeId = employeeId
                kitchenRecord.totalSales = totalKitchenAmount
                kitchenRecord.cashSales = totalCashSales
                kitchenRecord.bankSales = totalBankSales
                kitchenRecord.debt = ''
                kitchenRecord.shortage = ''
                kitchenRecord.debtRecovered = ''
                kitchenRecord.salesPoint = 'kitchen'
                Object.keys(salesUnits1).forEach((saleUnit) => {
                    kitchenRecord[saleUnit] = salesUnits1[saleUnit]
                })
                kitchenRecords1.push(kitchenRecord)
            })
            if (kitchenRecords.length !== kitchenRecords1) {
                setKitchenRecords(kitchenRecords1)
            }
        }
        // Rebuilds the kitchen records when the fields change. payPoints and
        // salesUnits can be new objects on every render, and this sets state, so
        // listing them could loop.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [fields])

    useEffect(() => {
        if (settings.length) {
            const uomSetFilt = settings.filter((setting) => {
                return setting.name === 'uom'
            })
            delete uomSetFilt[0]?._id
            setUoms(uomSetFilt[0].name ? [...uomSetFilt[0].mearsures] : [])

            const catSetFilt = settings.filter(setting => setting.name === 'product_categories');
            delete catSetFilt[0]?._id;
            setCategories(catSetFilt[0].name ? [...catSetFilt[0].categories] : []);

            const wrhSetFilt = settings.filter((setting) => {
                return setting.name === 'warehouses'
            })

            delete wrhSetFilt[0]?._id
            setWrhs(wrhSetFilt[0].name ? [...wrhSetFilt[0].warehouses] : [])
        }
    }, [settings])

    useEffect(() => {
        if (!recoveryVal) {
            setSalesOpts('sales')
        }
    }, [recoveryVal])

    useEffect(() => {
        let cancelled = false
        setOutstandingInventoryShortage(0)
        if (!recoveryEmployeeId) return
        const loadOutstandingShortage = async () => {
            const response = await fetchServer('POST', {}, 'inventoryReconciliation/getOutstandingShortage', server)
            if (cancelled || response?.err) return
            setOutstandingInventoryShortage(Number(response?.outstandingByEmployee?.[recoveryEmployeeId]) || 0)
        }
        loadOutstandingShortage()
        return () => { cancelled = true }
    }, [recoveryEmployeeId, fetchServer, server])

    useEffect(() => {
        // console.log(fields)
    }, [fields])

    useEffect(() => {
        setCurApproval(null)
        setKitchenRecords([])
        if (salesOpts !== 'sales') {
            setIsView(false)
            setFields([])
            setRecoveryFields([])
            setAddEmployeeId('')
            setAddKitchenEmployeeId('')
            setIsDebtSales(false)
            setCurSale(null)
        } else {
            setIsView(false)
            setCurRent(null)
            setRentalFields({ ...defaultRentalFields })
            setRecoveryFields([])
        }
        // defaultRentalFields is remade on every render, so listing it would rerun
        // this each render. The listed values are the real triggers.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [salesOpts, setCurApproval])

    useEffect(() => {
        if (Array.isArray(approvals)) {
            setFtrApprovals(approvals.filter((appr) => { return appr.section.toUpperCase() === `post${salesOpts}`.toUpperCase() }))
            setProductsApprovals(approvals.filter((appr) => { return appr.section === 'addSalesProduct' }))
        }
    }, [approvals, salesOpts])

    useEffect(() => {
        setSalesApprovals(approvals.filter((appr) => {
            return (
                (appr.section.toUpperCase() === `postSales`.toUpperCase()
                    || appr.section.toUpperCase() === `addSalesProduct`.toUpperCase())
                && (!appr.approved && !appr.message)
            )
        }))
        setRentalsApprovals(approvals.filter((appr) => {
            return (
                appr.section.toUpperCase() === 'postRentals'.toUpperCase()
                && (!appr.approved && !appr.message)
            )
        }))
        setRecoveryApprovals(approvals.filter((appr) => {
            return (
                appr.section.toUpperCase() === 'postRecovery'.toUpperCase()
                && (!appr.approved && !appr.message)
            )
        }))

        // Green badges: only the requester (via handlerId) or an admin should
        // see these, never just any employee who happens to hold the
        // approve permission for that section, since a plain approver isn't
        // who's waiting on the outcome. Disappears on its own the moment the
        // Approvals doc is posted or deleted, same as the red badges above.
        // Both are pure live counts of the shared approvals array.
        const isMine = (appr) => (
            companyRecord?.status === 'admin'
            || companyRecord?.access === 'admin'
            || companyRecord?.permissions?.includes('all')
            || appr.handlerId === companyRecord?.emailid
        )
        setSalesApproved(approvals.filter((appr) => (
            (appr.section.toUpperCase() === 'postSales'.toUpperCase()
                || appr.section.toUpperCase() === 'addSalesProduct'.toUpperCase())
            && appr.approved && isMine(appr)
        )))
        setRentalsApproved(approvals.filter((appr) => (
            appr.section.toUpperCase() === 'postRentals'.toUpperCase()
            && appr.approved && isMine(appr)
        )))
        setRecoveryApproved(approvals.filter((appr) => (
            appr.section.toUpperCase() === 'postRecovery'.toUpperCase()
            && appr.approved && isMine(appr)
        )))
    }, [approvals, companyRecord?.emailid, companyRecord?.status, companyRecord?.access, companyRecord?.permissions])

    useEffect(() => {
        if (curSale) {
            setPostingDate(curSale.postingDate)
            setIsView(true)
        } else {
            if (!curApproval) {
                setPostingDate(new Date(Date.now()).toISOString().slice(0, 10))
            } else {
                setActiveSessions([])
                setPostingDate(curApproval.postingDate)
            }
            setAddingProducts(false)
        }
    }, [curSale, curApproval])

    useEffect(() => {
        if (curRent === null) {
            var previousRental = null
            rentals.forEach((rental) => {
                if (rental.rentalSpace === rentalFields.rentalSpace &&
                    rental.paymentMonth === months[months.indexOf(rentalFields.paymentMonth) - 1]) {
                    previousRental = rental
                }
            })
            if (previousRental !== null) {
                setRentalFields((rentalFields) => {
                    return { ...rentalFields, rentalDebt: previousRental.balanceRemaining }
                })
            } else {
                setRentalFields((rentalFields) => {
                    return { ...rentalFields, rentalDebt: defaultRentalFields.rentalDebt }
                })
            }
        }
        // Brings forward the previous month's balance when the space or month
        // changes. Listing rentals would overwrite a debt the user edited whenever
        // rentals refresh.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [rentalFields.rentalSpace, rentalFields.paymentMonth])

    useEffect(() => {
            // Treat non-admins without the `allowBacklogs` permission as restricted
            const isNonAdmin = companyRecord?.status !== 'admin' && !allowBacklogs;
            if (companyRecord) {
                if (isNonAdmin) {
                    const { today, dayStart } = getViewDays();
                    setSaleFrom(dayStart);
                    setSaleTo(today);
                } else {
                    // admin or users with allowBacklogs: default to first of month if no backlogs allowed
                    if (!allowBacklogs) {
                        setSaleFrom(new Date(new Date().getFullYear(), new Date().getMonth(), 2).toISOString().slice(0, 10));
                    }
                }
            }
        if (companyRecord?.permissions.includes('approve_postsales') || companyRecord?.status === 'admin') {
            setIsApprover(true)
        }
        // getViewDays is remade on every render, so listing it would rerun this each
        // render. The listed values are the real triggers.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [companyRecord, allowBacklogs, setSaleFrom, setSaleTo])

    useEffect(() => {
        setCurApproval(null)
        if (saleEmployee) {
            calculateReportSales()
        } else {
            setReportSales(null)
            setFields([])
            setAddEmployeeId('')
            setAddKitchenEmployeeId('')
            setIsDebtSales(false)
            setCurSale(null)
            setIsView(false)
        }
        // calculateReportSales is remade on every render, so listing it would rerun
        // this each render. The listed values are the real triggers.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [saleEmployee, setCurApproval])

    useEffect(() => {
        if (reportSales) {
            handleViewClick(reportSales)
        }
        // handleViewClick is remade on every render, so listing it would rerun this
        // each render. The listed values are the real triggers.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [reportSales])

    const handleFieldChange = (prop) => {
        const { e } = prop
        var index = prop.index
        if (accommodationRecords.length) {
            index = prop.index - accommodationRecords.length
        }
        if (sessionSalesRecords.length) {
            index = index - sessionSalesRecords.length
        }
        if (kitchenRecords.length && !isView) {
            index = index - kitchenRecords.length
        }
        // console.log('changed index to:', index)
        const name = e.target.getAttribute('name')
        const isSplit = name.split('-').includes('Kitchen')
        const category = e.target.getAttribute('category')
        const value = e.target.value
        setFields((fields) => {
            if (category && category !== 'cash') {
                var ct = 0
                Object.keys(salesUnits).forEach((salesUnit) => {
                    var ct1 = 0
                    Object.keys(fields[index]?.[salesUnit] || {}).forEach((payPoint) => {
                        if (category !== payPoint && payPoint !== 'cash') {
                            ct1 += Number(fields[index][salesUnit][payPoint])
                        } else {
                            if (salesUnit !== name && payPoint !== 'cash') {
                                ct1 += Number(fields[index][salesUnit][payPoint])
                            }
                        }
                    })
                    ct += Number(ct1)
                })
                var kct = 0
                Object.keys(salesUnits).forEach((salesUnit) => {
                    const salesUnit1 = `Kitchen-${salesUnit}`
                    var kct1 = 0
                    Object.keys(fields[index]?.[salesUnit1] || {}).forEach((payPoint) => {
                        if (category !== payPoint && payPoint !== 'cash') {
                            kct1 += Number(fields[index]?.[salesUnit1]?.[payPoint] || 0)
                        } else {
                            if (salesUnit1 !== name && payPoint !== 'cash') {
                                kct1 += Number(fields[index]?.[salesUnit1]?.[payPoint] || 0)
                            }
                        }
                    })
                    kct += Number(kct1)
                })
                fields[index] = {
                    ...fields[index],
                    ...(!isSplit && { bankSales: ((ct + Number(value)) && !isSplit) ? ct + Number(value) : '' }),
                    ...(isSplit && { kitchenBankSales: ((kct + Number(value)) && isSplit) ? kct + Number(value) : '' }),
                    [name]: {
                        ...fields[index][name],
                        [category]: value
                    }
                }
            } else if (category && category === 'cash') {
                ct = 0
                Object.keys(salesUnits).forEach((salesUnit) => {
                    var ct1 = 0
                    Object.keys(fields[index]?.[salesUnit] || {}).forEach((payPoint) => {
                        if (salesUnit !== name && payPoint === category) {
                            ct1 += Number(fields[index][salesUnit][payPoint])
                        }
                    })
                    ct += Number(ct1)
                })

                kct = 0
                Object.keys(salesUnits).forEach((salesUnit) => {
                    const salesUnit1 = `Kitchen-${salesUnit}`
                    var kct1 = 0
                    Object.keys(fields[index]?.[salesUnit1] || {}).forEach((payPoint) => {
                        if (salesUnit1 !== name && payPoint === category) {
                            kct1 += Number(fields[index]?.[salesUnit1]?.[payPoint] || 0)
                        }
                    })
                    kct += Number(kct1)
                })
                fields[index] = {
                    ...fields[index],
                    ...(!isSplit && { cashSales: ((ct + Number(value)) && !isSplit) ? ct + Number(value) : '' }),
                    ...(isSplit && { kitchenCashSales: ((kct + Number(value)) && isSplit) ? kct + Number(value) : '' }),
                    [name]: {
                        ...fields[index][name],
                        [category]: value
                    }
                }
            }
            else {
                if (name === 'salesPoint') {
                    if (!['accomodation', 'vip', 'open bar1', 'open bar2', 'kitchen'].includes(value) || companyRecord?.status === 'admin') {
                        fields[index] = { ...fields[index], [name]: value }
                    } else {
                        switch (value) {
                            case 'accomodation':
                                if (companyRecord?.permissions.includes('override_accomodation') || fields[index]?.isDebtSales) {
                                    fields[index] = { ...fields[index], [name]: value }
                                } else {
                                    setAlertState('error')
                                    setAlert('You are not allowed to enter ACCOMMODATION Sales!')
                                    setAlertTimeout(5000)
                                }
                                break
                            case 'vip':
                                if (companyRecord?.permissions.includes('override_vip') || fields[index]?.isDebtSales) {
                                    fields[index] = { ...fields[index], [name]: value }
                                } else {
                                    setAlertState('error')
                                    setAlert('You are not allowed to enter VIP Sales!')
                                    setAlertTimeout(5000)
                                }
                                break
                            case 'open bar1':
                                if (companyRecord?.permissions.includes('override_open bar1') || fields[index]?.isDebtSales) {
                                    fields[index] = { ...fields[index], [name]: value }
                                } else {
                                    setAlertState('error')
                                    setAlert('You are not allowed to enter OPEN BAR1 Sales!')
                                    setAlertTimeout(5000)
                                }
                                break
                            case 'open bar2':
                                if (companyRecord?.permissions.includes('override_open bar2') || fields[index]?.isDebtSales) {
                                    fields[index] = { ...fields[index], [name]: value }
                                } else {
                                    setAlertState('error')
                                    setAlert('You are not allowed to enter OPEN BAR2 Sales!')
                                    setAlertTimeout(5000)
                                }
                                break
                            case 'kitchen':
                                if (companyRecord?.permissions.includes('override_kitchen') || fields[index]?.isDebtSales) {
                                    fields[index] = { ...fields[index], [name]: value }
                                } else {
                                    setAlertState('error')
                                    setAlert('You are not allowed to enter KITCHEN Sales!')
                                    setAlertTimeout(5000)
                                }
                                break
                            default:
                                break
                        }

                    }
                } else {
                    fields[index] = { ...fields[index], [name]: value }
                }
            }
            return [...fields]
        })
    }

    const handleRecoveryFieldChange = ({ index, e, res }) => {
        const name = e.target.getAttribute('name')
        const value = e.target.value
        if (name === 'recoverySales' && value) {
            const selectedText = e.target.selectedOptions[0].text
            setRecoveryFields((fields) => {
                fields[index] = {
                    ...fields[index], [name]: value,
                    recoveryAmount: removeComma(selectedText.split('₦')[1]),
                    recoveryMaxAmount: removeComma(selectedText.split('₦')[1])
                }
                return [...fields]
            })
        } else if (name === 'recoveryAmount' && value) {
            setRecoveryFields((fields) => {
                if (value <= fields[index]['recoveryMaxAmount']) {
                    fields[index] = { ...fields[index], [name]: value }
                }
                return [...fields]
            })
        } else {
            if (name === 'recoverySales') {
                const selectedText = e.target.selectedOptions[0].value
                setRecoveryFields((fields) => {
                    fields[index] = { ...fields[index], [name]: value, recoveryAmount: selectedText }
                    return [...fields]
                })
            } else if (name === 'recoveryPoint') {
                if (value !== 'Employee' || (companyRecord?.status === 'admin' || companyRecord?.permissions.includes('enable_employee_debt_recovery'))) {
                    setRecoveryFields((fields) => {
                        fields[index] = { ...fields[index], [name]: value, recoveryTransferId: '', recoveryReceipt: '' }
                        return [...fields]
                    })
                } else {
                    setAlertState('error')
                    setAlert('Recovery to Employee is not enabled for you!')
                    setAlertTimeout(5000)
                }
            } else if (name === 'recoveryTransferId') {
                setRecoveryFields((fields) => {
                    fields[index] = { ...fields[index], [name]: value, recoveryReceipt: value ? `TRANSFER TO ID:${value}` : '' }
                    return [...fields]
                })
            } else if (name === 'imgId') {
                setRecoveryFields((fields) => {
                    fields[index] = { ...fields[index], ...res }
                    return [...fields]
                })
            } else {
                setRecoveryFields((fields) => {
                    fields[index] = { ...fields[index], [name]: value }
                    return [...fields]
                })
            }
        }
    }

    const acceptSalesDebt = () => {
        setDebtCalculated(true)
        setFields((fields) => {
            const newFields = [...accommodationRecords, ...sessionSalesRecords, ...kitchenRecords, ...fields].map((field) => {
                let netTotal = Number(field.cashSales) + Number(field.bankSales) + Number(field.debt) + Number(field.shortage)
                if (field.isSession) {
                    if (curSale === null) {
                        netTotal -= Number(field.debt)
                    } else {
                        if (field.unAccountedSales) {
                            netTotal -= (Number(field.debt) - Number(field.unAccountedSales))
                        }
                    }
                }
                const debtDue = Math.round(Number(field.totalSales)) - Math.round(netTotal)
                if (debtDue) {
                    field.debt = Number(field.debt) + debtDue
                    field.debtAccepted = true
                }
                return field
            })
            return [...newFields]
        })
        setTimeout(() => {
            setAccommodationRecords([])
            setSessionSalesRecords([])
            setKitchenRecords([])
        }, 500)
    }

    const isProductAvailable = (validEntries) => {
        var noAvailableProducts = 0
        const insufficientProducts = []
        Object.keys(validEntries).forEach((entryWrh) => {
            for (const entry of validEntries[entryWrh]) {
                const product = products.find(p => p.i_d === entry.productId);
                if (product) {
                    let countBaseQuantity = 0;
                    const { quantity } = product.locationStock?.[entryWrh] || { cost: 0, quantity: 0 }
                    countBaseQuantity = Number(quantity || 0);
                    if (countBaseQuantity < Math.abs(Number(entry.baseQuantity))) {
                        insufficientProducts.push(`[${entry.productId}] ${entry.name} (${countBaseQuantity.toLocaleString()}) in ${entryWrh}`);
                    }
                }
            }

            if (insufficientProducts.length > 0) {
                noAvailableProducts += 1
            }
        })
        return { value: noAvailableProducts === 0, message: insufficientProducts }
    }

    const executeProductsPost = (validEntries, entriesLength, timestamp) => {
        const makePost = () => {
            setAlertState('info')
            setAlert('Posting Product Sales...')
            setAlertTimeout(100000)

            Object.keys(validEntries).forEach((entryWrh) => {
                postProductsSales(entryWrh, validEntries[entryWrh], timestamp, entriesLength)
            })
        }
        const allProductsAvailable = isProductAvailable(validEntries)
        if (!allProductsAvailable.value) {
            setAlertState('error');
            setAlert(`Insufficient quantity in store, for the following product(s): ${allProductsAvailable.message.join(', ')}`);
            setAlertTimeout(8000);
            setAddingProducts(false)
            setPostCount(0)
            return;
        } else {
            if (pendingSales.length) {
                setAlertState('error');
                setAlert(`You have ${pendingSales.length} pending sales reconciliation, please link products for the following days: ${pendingSales.map(p => p.postingDate).join(', ')}`);
                setAlertTimeout(8000);
                setAddingProducts(false)
                setPostCount(0)
                return;
            }
            if (curSale.approval && curSale.approval?.approved) {
                if (companyRecord?.status !== 'admin' && !companyRecord?.permissions.includes('allow_add_sales_products') && !isOwnApproval(curSale.approval)) {
                    setAlertState('error')
                    setAlert('You are not allowed to add sales product!')
                    setAlertTimeout(3000)
                    return
                }
            }
            runApprovalWorkFlow(postingDate, curSale.approval, 'sales', 'addSalesProduct', validEntries, makePost, curSale.createdAt)
        }
    }

    const handleProductSales = async () => {
        if (curSale === null && sessionDayNotReady()) { setAddingProducts(false); return }
        const timestamp = Date.now()
        setPostCount(postedProducts.length)
        var totalAmount = 0
        var entriesLength = 0
        const validEntries = {}
        Object.keys(salesEntries).forEach((wh) => {
            validEntries[wh] = []
            salesEntries[wh].forEach((entry) => {
                if (entry.totalSales) {
                    entriesLength += 1
                    totalAmount += Number(entry.totalSales)
                    entry.location = wh
                    entry.createdAt = timestamp
                    entry.postingDate = postingDate
                    validEntries[wh].push(entry)
                }
            })
        })
        if (curSale !== null) {
            const { totalCashSales, totalDebt, record,
                totalShortage, totalBankSales
            } = curSale
            var accommodationAmount = 0
            var sessionSalesAmount = 0
            record.forEach((saleRecord) => {
                if (saleRecord.salesPoint === 'accomodation') {
                    accommodationAmount += Number(saleRecord.totalSales)
                }
                if (saleRecord.isSession) {
                    if (saleRecord.isSession) {
                        sessionSalesAmount += Number(saleRecord.cashSales) + Number(saleRecord.bankSales) + Number(saleRecord.debt) + Number(saleRecord.shortage)
                        sessionSalesAmount -= (Number(saleRecord.unAccountedSales ? saleRecord.unAccountedSales : 0) + Number(saleRecord.shortage))
                    }
                }
            })
            const totalSalesAmount = Number(totalCashSales) + Number(totalBankSales) + Number(totalDebt) + Number(totalShortage) + movedOf(record) - accommodationAmount - sessionSalesAmount
            // console.log(totalSalesAmount, totalAmount)                
            if (Math.round(totalSalesAmount) === totalAmount) {
                executeProductsPost(validEntries, entriesLength, timestamp)
            } else {
                setAlertState('error')
                setAlert('Total Product Sales Must Be Equal to Total Sales On This Card (Excluding Accommodation and POS Sales)!')
                setAlertTimeout(3000)
                setAddingProducts(false)
            }
        } else {
            var totalCashSales = 0
            var totalDebt = 0
            var totalShortage = 0
            var totalBankSales = 0
            const fields1 = [...fields]
            fields1.forEach((field) => {
                totalCashSales += Number(field.cashSales)
                totalDebt += Number(field.debt)
                totalShortage += Number(field.shortage)
                totalBankSales += Number(field.bankSales)
            })
            const totalSalesAmount = totalCashSales + totalBankSales + totalDebt + totalShortage
            if (totalSalesAmount === totalAmount) {
                executeProductsPost(validEntries, entriesLength, timestamp)
            } else {
                setAlertState('error')
                setAlert('Total Product Sales Must Be Equal to Total Sales On This Card (Excluding Accommodation)!')
                setAlertTimeout(3000)
                setAddingProducts(false)
                return;
            }
        }
    }


    const postProductsSales = async (entryWrh, validEntries, timestamp, entriesLength) => {
        const createdAt = timestamp;

        // console.log(entryWrh, 'validEntries: ', validEntries.length)
        validEntries.forEach(async (entry, index) => {

            if (!postedProducts.includes(`${entry.productId} ${entryWrh}`)) {
                setAlertState('info')
                setAlert('Checking for duplicates...')
                setAlertTimeout(100000)

                const isDuplicate = false // await checkDuplicateTransaction(company, {

                if (!isDuplicate) {
                    setAlertState('info')
                    setAlert(`Posting Transaction... ${entry.productId} ${entryWrh}`)
                    setAlertTimeout(100000)

                    const newTransaction = {
                        ...entry,
                        location: entryWrh,
                        productId: entry.productId || entry.i_d,
                        quantity: Math.abs(Number(entry.quantity)) * -1,
                        baseQuantity: Math.abs(Number(entry.baseQuantity)) * -1,
                        totalCost: Math.abs(Number(entry.costPrice)) * Math.abs(Number(entry.baseQuantity)) * -1,
                        totalSales: Math.abs(Number(entry.totalSales)) * -1,
                        postingDate: postingDate,
                        postingStamp: new Date(postingDate),
                        createdAt: createdAt,
                    };

                    const resps = await fetchServer("POST", {
                        database: company,
                        collection: "InventoryTransactions",
                        update: newTransaction
                    }, "createDoc", server);

                    if (resps.err) {
                        console.log(resps.mess);
                        setAlertState('error');
                        setAlert(resps.mess);
                        setAlertTimeout(5000);
                        setAddingProducts(false)
                        // return;
                    } else {
                        setPostCount(prevCount => {
                            if (!postedProducts.includes(`${entry.productId} ${entryWrh}`)) {
                                setPostedProducts((products) => {
                                    return [...products, `${entry.productId} ${entryWrh}`]
                                })
                            }
                            const newCount = prevCount + 1;
                            if (newCount === entriesLength) {
                                setProductAdd(false);
                                setAlertState('success');
                                setAlert(`${entriesLength} Inventory Updated Successfully!`);
                                getProductsWithStock(company, products);
                                setProductAdd(false);
                                if (curSale === null) {
                                    setTimeout(() => addSales(createdAt), 500);
                                } else {
                                    setTimeout(async () => {
                                        setAlertState('info');
                                        setAlert('Linking to Posted Sales...');
                                        const resps1 = await fetchServer("POST", {
                                            database: company,
                                            collection: "Sales",
                                            prop: [{ createdAt: curSale.createdAt }, { productsRef: createdAt }]
                                        }, "updateOneDoc", server);

                                        if (resps1.err) {
                                            console.log(resps1.mess);
                                            setAlertState('info');
                                            setAlert(resps1.mess);
                                            setAlertTimeout(5000);
                                            setAddingProducts(false)
                                            return
                                        } else {
                                            localStorage.removeItem(`sales-${curSale?.createdAt}`)
                                            setAlertState('success');
                                            setAlert('Products Linked Successfully!');
                                            setAlertTimeout(1000);
                                            setAddingProducts(false)
                                            setPostedProducts([])
                                            getProductsWithStock(company, products);
                                            getSales(company);
                                        }
                                    }, 1000);
                                }
                            } else {
                                setAlertState('success');
                                setAlert(`${newCount} / ${entriesLength} Inventory Updated to ${entryWrh} Successfully!`);
                            }

                            return newCount;
                        });
                    }
                } else {
                    setPostedProducts((products) => {
                        const newProducts = [...products, `${entry.productId} ${entryWrh}`]
                        setPostCount((prevCount) => {
                            return (prevCount + 1)
                        })
                        return newProducts
                    })
                }
            }

        });

    };

    const addSales = async (reference) => {
        if (sessionDayNotReady()) return
        if (postingDate) {
            setAlertState('info')
            setAlert('Posting Sales...')
            setAlertTimeout(100000)
            setPostStatus('Posting Sales...')
            var totalCashSales = 0
            var totalDebt = 0
            var totalSalesDebt = 0
            var totalShortage = 0
            var totalBankSales = 0
            let deliverySessions = []
            let salesSessions = []
            const fields1 = [...accommodationRecords, ...sessionSalesRecords, ...(isApprover ? (curApproval ? [] : kitchenRecords) : []), ...fields]
            let dct = 0
            fields1.forEach((field) => {
                // delete field.isSplit
                totalCashSales += Number(field.cashSales)
                totalDebt += Number(field.debt)
                // Only a session's debt is already inside its cash and bank.
                if (field.isSession) totalSalesDebt += Number(field.debt) - Number(field.unAccountedSales || 0)
                totalShortage += Number(field.shortage)
                totalBankSales += Number(field.bankSales)
                if ((field.debt || field.shortage) && !field.unAccountedSales) {
                    dct++
                }
                if (field.isSession) {
                    field.deliverySessions?.forEach((deliverySession) => {
                        if (!deliverySessions.includes(deliverySession)) {
                            deliverySessions.push(deliverySession)
                        }
                    })
                    field.salesSessions?.forEach((salesSession) => {
                        if (!salesSessions.includes(salesSession)) {
                            salesSessions.push(salesSession)
                        }
                    })
                }
            })
            const newSale = {
                postingDate: postingDate,
                createdAt: new Date().getTime(),
                totalCashSales: round2(totalCashSales),
                totalBankSales: round2(totalBankSales),
                totalDebt: round2(totalDebt),
                totalSalesDebt: round2(totalSalesDebt),
                totalShortage: round2(totalShortage),
                deliverySessions,
                salesSessions,
                approvedBy: curApproval?.approvedBy || companyRecord?.emailid,
                ...(dct === 0 && { productsRef: 'auto-generated' }),
                record: [...fields1]
            }
            if (curSale === null) {
                newSale.productsRef = reference
            }

            // Session posting + GL debt entries (Dr Employee Receivable, Cr
            // Revenue for any row with a shortfall) now post together,
            // server-side, in one atomic request, previously a bare
            // createDoc insert with no documentNo/idempotency protection and
            // no ledger entry for the debt at all.
            const resps = await postWithResumability({
                sale: newSale,
            }, "sales/postSalesSession", server)
            setSalesPostingOperationId(resps.operationId || null)

            if (resps.err || !resps.ok) {
                console.log(resps.mess)
                setAlertState('info')
                setAlert(resps.mess)
                setAlertTimeout(5000)
                setPostStatus('Post Sales')
                return true
            } else {
                const savedSale = resps.record
                const newSales = [savedSale, ...sales]
                setSales(newSales)
                setCurApproval(null)
                getApprovals(company, companyRecord)
                setKitchenRecords([])
                setCurSale(savedSale)
                setCurSaleDate(savedSale.postingDate)
                setIsView(true)
                setFields([...(savedSale.record)])
                getSales(company)
                setAlertState('success')
                setAlert('Sales Posted Successfully!')
                setAlertTimeout(1000)
                setPostStatus('Post Sales')
                // const transactions = await getSalesProducts(company, newSale); 
                // if (transactions.length){
                //     const validEntries = {}
                //     wrhs.forEach(async(wh)=>{   
                //         var ctent = 0
                //         validEntries[wh.name]=[] 
                //         transactions.forEach((transaction)=>{
                //             if (transaction.location === wh.name){
                //                 ctent++
                //                 validEntries[wh.name].push(transaction)
                //             }
                //         })        
                //         if (!ctent){
                //             delete validEntries[wh.name]
                //         }
                //     })               
                //     setSalesEntries({...validEntries})
                // }                            
                return true
            }
        }
    }

    const getSalesProducts = async (company, sale) => {
        if (getEntriesController.current) {
            getEntriesController.current.abort(); // Abort any ongoing fetch
            setSalesEntries({}); // Reset sales entries
        }

        const controller = new AbortController();
        getEntriesController.current = controller;

        let propFilter = {
            createdAt: sale.productsRef
        }
        if (sale.salesSessions?.length) {
            propFilter = {
                $or: [
                    { sessionId: { $in: [...sale.salesSessions, ...(sale?.deliverySessions || [])] } },
                    { createdAt: sale.productsRef }
                ]
            }
        }
        const { signal } = controller;
        const response = await fetchServer("POST", {
            database: company,
            collection: "InventoryTransactions",
            prop: propFilter
        }, "getDocsDetails", server, signal); // plural version that returns an array

        return (Array.isArray(response.record) && response.record.length > 0) ? response.record : [];
    };

    const handleApprovalViewClick = (approval) => {
        if (salesOpts === 'sales') {
            if (companyRecord?.permissions.includes('approve_sales') || companyRecord?.status === 'admin') {
                setIsApprover(true)
            }
            setKitchenRecords([])
            setCurSale(null)
            setCurApproval(approval)
            setFields([...approval.data])
            setPostingDate(approval.postingDate)
            if (approval.message) {
                setIsView(false)
            } else {
                setIsView(true)
            }
        } else if (salesOpts === 'rentals') {
            if (companyRecord?.permissions.includes('approve_postrentals') || companyRecord?.status === 'admin') {
                setIsApprover(true)
            }
            setCurRent(null)
            setCurApproval(approval)
            setPostingDate(approval.postingDate)
            setRentalFields({ ...approval.data })
            if (approval.message) {
                setIsView(false)
            } else {
                setIsView(true)
            }
        } else if (salesOpts === 'recovery') {
            if (companyRecord?.permissions.includes('approve_postrecovery') || companyRecord?.status === 'admin') {
                setIsApprover(true)
            }
            setCurApproval(approval)
            setPostingDate(approval.postingDate)
            setRecoveryEmployeeId(approval.data.recoveryEmployeeId)
            setRecoveryMonth(approval.data.recoveryMonth)
            setRecoveryYear(approval.data.recoveryYear || initialYear)
            setRecoveryFields([...approval.data.recoveryFields])
            if (approval.message) {
                setIsView(false)
            } else {
                setIsView(true)
            }
        }
    }

    const handleViewClick = async (sale) => {
        setKitchenRecords([])
        setCurSale(sale)
        setCurApproval(null)
        setCurSaleDate(sale.postingDate)
        setSalesOpts('sales')
        setIsView(true)
        setFields([...(sale.record)])
        setIsView(true)
        setIsProductApprover(false)
        const productsApprovals = approvals.filter((appr) => { return appr.section === 'addSalesProduct' })
        if (sale.productsRef) {
            const transactions = await getSalesProducts(company, sale);
            if (transactions.length) {
                const validEntries = {}
                wrhs.forEach(async (wh) => {
                    var ctent = 0
                    validEntries[wh.name] = []
                    transactions.forEach((transaction) => {
                        if (transaction.location === wh.name) {
                            ctent++
                            validEntries[wh.name].push(transaction)
                        }
                    })
                    if (!ctent) {
                        delete validEntries[wh.name]
                    }
                })
                setSalesEntries({ ...validEntries })
            }
        } else {
            const productApproval = productsApprovals.find((prappr) => {
                return prappr.link === sale.createdAt
            })

            if (productApproval) {
                if (companyRecord?.permissions.includes('approveAddSalesProduct') || companyRecord?.status === 'admin') {
                    setIsProductApprover(true)
                }
                // setSalesEntries({...(productApproval.data)})
                sale.approval = productApproval
                setCurSale(sale)
            }
        }
    }

    useOpenApproval('sales', (approval) => {
        const section = String(approval.section).toLowerCase()
        const tab = section === 'postrentals' ? 'rentals' : section === 'postrecovery' ? 'recovery' : 'sales'
        if (salesOpts !== tab) {
            setSalesOpts(tab)
            setSalesOpts1(tab)
            return false
        }
        if (section !== 'addsalesproduct') return handleApprovalViewClick(approval)
        // Products added to a sale already posted: the request is shown on the sale.
        const sale = (sales || []).find((item) => item.createdAt === approval.link)
        if (!sale) return false
        handleViewClick(sale)
    })

    const handleRentalViewClick = (rent) => {
        console.log(rent)
        setCurRent(rent)
        setCurApproval(null)
        setSalesOpts('rentals')
        setIsView(true)
        setRentalFields({ ...rent })
        setIsView(true)
    }

    // confirmed: asked in a dialog. Without it, a second press within 12s confirms.
    const deleteSales = async (sale, confirmed = false, reason = '') => {
        // const today = new Date()
        // let postDate = new Date(sale.postingDate).toISOString().slice(0, 10)
        // if (postDate < new Date(today.setDate(today.getDate()-1)).toISOString().slice(0, 10) && (!companyRecord?.access === 'admin' || !companyRecord?.permissions.includes('edit_ended_sessions'))){
        //     setAlertState('error')
        //     setAlert('Cannot reverse sales after more than 1 day')
        //     setAlertTimeout(3000)
        //     return
        // }

        if (confirmed || deleteCount === sale.createdAt) {
            setAlertState('info')
            setAlert('Reversing the sales day...')
            setAlertTimeout(100000)
            // The day is kept and marked reversed; its entries are reversed
            // on the server. Nothing is deleted.
            const resps = await fetchServer("POST", {
                database: company,
                saleId: sale._id || sale.createdAt,
                reason,
            }, "sales/reverseSalesDay", server)
            if (resps.err) {
                console.log(resps.mess)
                setAlertState('info')
                setAlert(resps.mess)
                setAlertTimeout(5000)
            } else {
                setIsView(false)
                setCurSale(null)
                setKitchenRecords([])
                setCurApproval(null)
                setCurSaleDate(null)
                setFields([])
                setAddEmployeeId('')
                setAddKitchenEmployeeId('')
                setIsDebtSales(false)
                setRecoveryEmployeeId('')
                setAlertState('success')
                setAlert(`The sales day ${getDate(sale.postingDate)} is reversed and kept under Reversed sales days. It can be posted again.`)
                setDeleteCount(0)
                setAlertTimeout(5000)
                getSales(company)
            }
        } else {
            setDeleteCount(sale.createdAt)
            setTimeout(() => {
                setDeleteCount(0)
            }, 12000)
        }
    }

    const postRecovery = async () => {
        let result = false
        setRecoveryStatus('Posting Recovery ....')
        setAlertState('info')
        setAlert('Posting Recovery ....')
        setAlertTimeout(100000)

        // Shortage and debt parts post together in one request. The server
        // checks every receipt in the batch before posting any part, so one
        // bank transfer can cover a shortage and a debt, but a receipt used
        // for an earlier payment is refused and nothing is posted.
        const shortageOnly = recoveryFields.every((field) => field.isInventoryShortage)
        const resps = await postWithResumability({
            recoveryEmployeeId,
            recoveryFields,
            approvalCreatedAt: curApproval?.approved ? curApproval.createdAt : undefined,
        }, 'sales/postRecoveries', server)
        setSalesPostingOperationId(resps.operationId || null)
        if (resps.err || !resps.ok) {
            setAlertState('error')
            setAlert(resps.mess || 'The recoveries could not be posted.')
            setAlertTimeout(resps.code === 'RECEIPT_USED' ? 10000 : 5000)
            setRecoveryStatus('Post Recovery')
            return result
        }
        getEmployees(company)
        getSales(company)
        setRecoveryFields([])
        setAlertState('success')
        setAlert(shortageOnly ? 'Inventory Shortage Recovered Successfully!' : 'Debt Recovered Successfully!')
        setAlertTimeout(1000)
        setRecoveryEmployeeId('')
        result = true

        setRecoveryStatus('Post Recovery')
        return result
    }

    const recoveryEmployeeIdNow = recoveryEmployeeId
    const recoveryMonthNow = recoveryMonth
    const recoveryYearNow = recoveryYear
    const calculateReportSales = () => {
        var reportFromDate = saleFrom;
        if (companyRecord?.status !== 'admin' && !allowBacklogs) {
            const { dayStart } = getViewDays();
            if (new Date(saleFrom).getTime() < new Date(dayStart).getTime()) {
                reportFromDate = dayStart;
            }
        }
        var filteredReportSales = {
            totalCashSales: 0,
            totalBankSales: 0,
            totalDebt: 0,
            totalShortage: 0,
            totalDebtRecovered: 0,
            totalInventoryShortageDue: 0,
            postingDate: reportFromDate,
            createdAt: Date.now(),
            record: []
        }
        sales.filter((ftrsale) => {
            const slPostingDate = new Date(ftrsale.postingDate).getTime()
            let fromDate = new Date(saleFrom).getTime()
            let toDate = new Date(saleTo).getTime()
            if (companyRecord?.status !== 'admin' && !allowBacklogs) {
                const { dayStart, today } = getViewDays();
                const dayStartTime = new Date(dayStart).getTime();
                const todayTime = new Date(today).getTime();
                fromDate = Math.max(fromDate, dayStartTime);
                toDate = Math.min(toDate, todayTime);
            }
            if (slPostingDate >= fromDate && slPostingDate <= toDate
            ) {
                return ftrsale
            }
            return false
        }).forEach((sale) => {
            if (!saleEmployee) {
                filteredReportSales['totalCashSales'] += sale['totalCashSales'] ? sale['totalCashSales'] : 0
                filteredReportSales['totalBankSales'] += sale['totalBankSales'] ? sale['totalBankSales'] : 0
                filteredReportSales['totalDebt'] += sale['totalDebt'] ? sale['totalDebt'] : 0
                filteredReportSales['totalShortage'] += sale['totalShortage'] ? sale['totalShortage'] : 0
                filteredReportSales['totalDebtRecovered'] += sale['totalDebtRecovered'] ? sale['totalDebtRecovered'] : 0
                filteredReportSales['totalInventoryShortageDue'] += sale['totalInventoryShortageDue'] ? Number(sale['totalInventoryShortageDue']) : 0
                filteredReportSales['record'] = filteredReportSales['record'].concat(sale['record'])
            } else {
                var totalBankSales = 0
                var totalCashSales = 0
                var totalDebt = 0
                var totalShortage = 0
                var totalDebtRecovered = 0
                sale['record'].forEach((record) => {
                    if (record.employeeId === saleEmployee) {
                        record['postingDate'] = sale.postingDate
                        totalBankSales += Number(record.bankSales)
                        totalCashSales += Number(record.cashSales)
                        totalDebt += Number(record.debt)
                        totalShortage += Number(record.shortage)
                        totalDebtRecovered += record.debtRecovered ? Number(record.debtRecovered) : 0
                        filteredReportSales['record'] = filteredReportSales['record'].concat(record)
                    }
                })
                filteredReportSales['totalCashSales'] += totalCashSales
                filteredReportSales['totalBankSales'] += totalBankSales
                filteredReportSales['totalDebt'] += totalDebt
                filteredReportSales['totalShortage'] += totalShortage
                filteredReportSales['totalDebtRecovered'] += totalDebtRecovered

            }
        })
        setReportSales(filteredReportSales)
        setIsMultiple(true)
    }
    const calculateDebtReport = ({ employeeId: recoveryEmployeeId = recoveryEmployeeIdNow, month: recoveryMonth = recoveryMonthNow, year: recoveryYear = recoveryYearNow } = {}) => {
        var debtReportList = []
        
            employees.forEach((employee) => {
                if (!employee.dismissalDate) {
                    if (!recoveryEmployeeId) {
                        const debtDoc = {}
                        debtDoc.i_d = employee.i_d
                        var totalDebt = 0
                        var totalDebtRecovered = 0
                        
                            sales.forEach((sale) => {
                                if (
                                    months[new Date(sale.postingDate).getMonth()] === recoveryMonth &&
                                    String(new Date(sale.postingDate).getFullYear()) === String(recoveryYear)
                                ) {
                                    sale.record.forEach((record, index) => {
                                        if (record.employeeId === employee.i_d && (Number(record.debt) + Number(record.shortage)) > 0) {
                                            totalDebt += Number(record.debt)
                                            totalDebtRecovered += Number(record.debtRecovered || 0)
                                        }
                                    })
                                }
                            })
                        
                        employee.employeeDebtList?.forEach((empDebt, index) => {
                            if (
                                months[new Date(empDebt.postingDate).getMonth()] === recoveryMonth &&
                                String(new Date(empDebt.postingDate).getFullYear()) === String(recoveryYear)
                            ) {
                                totalDebt += Number(empDebt.debtAmount)
                                totalDebtRecovered += empDebt.debtRecovered ? Number(empDebt.debtRecovered) : 0
                            }
                        })
                        debtDoc.totalDebt = totalDebt
                        debtDoc.totalDebtRecovered = totalDebtRecovered
                        debtDoc.totalOutstanding = totalDebt - totalDebtRecovered
                        debtReportList = debtReportList.concat(debtDoc)
                    } else {
                        
                            sales.forEach((sale) => {
                                if (
                                    months[new Date(sale.postingDate).getMonth()] === recoveryMonth &&
                                    String(new Date(sale.postingDate).getFullYear()) === String(recoveryYear)
                                ) {
                                    sale.record.forEach((record, index) => {
                                        if (employee.i_d === record.employeeId && employee.i_d === recoveryEmployeeId && (Number(record.debt) + Number(record.shortage)) > 0) {
                                            const empDebtDoc = {}
                                            empDebtDoc.postingDate = sale.postingDate
                                            empDebtDoc.transferedFrom = 'Sales Debt'
                                            empDebtDoc.note = (record.shortNotes || []).map((entry) => entry.note).join('; ')
                                            empDebtDoc.debt = Number(record.debt)
                                            empDebtDoc.debtRecovered = record.debtRecovered ? Number(record.debtRecovered) : 0
                                            empDebtDoc.debtOutstanding = Number(record.debt) - (record.debtRecovered ? Number(record.debtRecovered) : 0)
                                            debtReportList = debtReportList.concat(empDebtDoc)
                                        }
                                    })
                                }
                            })
                        
                        if (employee.i_d === recoveryEmployeeId) {
                            employee.employeeDebtList?.sort((a, b) => { return b.postingDate - a.postingDate }).forEach((empDebt, index) => {
                                if (
                                    months[new Date(empDebt.postingDate).getMonth()] === recoveryMonth &&
                                    String(new Date(empDebt.postingDate).getFullYear()) === String(recoveryYear)
                                ) {
                                    const empDebtDoc = {}
                                    empDebtDoc.postingDate = empDebt.postingDate
                                    empDebtDoc.transferedFrom = empDebt.transferedFrom
                                    empDebtDoc.debt = Number(empDebt.debtAmount)
                                    empDebtDoc.debtRecovered = empDebt.debtRecovered ? Number(empDebt.debtRecovered) : 0
                                    empDebtDoc.debtOutstanding = Number(empDebt.debtAmount) - (empDebt.debtRecovered ? Number(empDebt.debtRecovered) : 0)
                                    debtReportList = debtReportList.concat(empDebtDoc)
                                }
                            })
                        }
                    }
                }
            })
        
        return debtReportList
    }
    const handleRentalFieldChange = (e) => {
        const name = e.target.getAttribute('name')
        const value = e.target.value

        if (name) {
            if (name === 'rentalAmount') {
                setRentalFields((rentalFields) => {
                    return { ...rentalFields, 'expectedPayment': Number(value) + Number(rentalFields.rentalDebt) }
                })
            }
            if (name === 'paymentAmount') {
                setRentalFields((rentalFields) => {
                    return { ...rentalFields, 'balanceRemaining': Number(rentalFields.expectedPayment) - Number(value) }
                })
            }
            setRentalFields((rentalFields) => {
                return { ...rentalFields, [name]: value }
            })

        }
    }

    const uploadRentalReceiptForRecord = async (fileBlob, rentalRecord) => {
        if (!fileBlob || !rentalRecord?.createdAt) return rentalRecord
        const res = await uploadFile(
            fileBlob,
            company + "/Rental Receipts",
            rentalRecord.createdAt,
            company,
            'Rentals',
            server
        )

        if (res?.mess || res?.err || !res?.downloadLink) {
            throw new Error(res?.mess || 'Rental receipt upload failed. Please try again.')
        }

        const updated = {
            imgId: res.imgId,
            viewLink: res.viewLink,
            downloadLink: res.downloadLink,
            receiptLastUploadedBy: companyRecord?.emailid,
        }

        const resp = await fetchServer('POST', {
            database: company,
            collection: 'Rentals',
            prop: [{ createdAt: rentalRecord.createdAt }, { ...updated }]
        }, 'updateOneDoc', server)

        if (!resp?.updated) {
            throw new Error('Rental receipt uploaded but failed to update Rentals record')
        }

        return { ...rentalRecord, ...updated }
    }

    const postRentals = async () => {
        setAlertState('info')
        setAlert('Posting to Rentals...')
        setRentalsStatus('Posting to Rentals...')
        const newRental = {
            ...rentalFields,
            approvedBy: curApproval?.approvedBy || companyRecord?.emailid,
        }

        // Booking + GL charge (Dr Receivable, Cr Revenue) + payment
        // settlement (if a payment amount was entered) now post together,
        // server-side, in one atomic request, previously a bare createDoc
        // insert with no documentNo/idempotency protection and no ledger
        // entry at all.
        const resps = await postWithResumability({
            rental: newRental,
        }, "rentals/postRental", server)
        setRentalPostingOperationId(resps.operationId || null)

        if (resps.err || !resps.ok) {
            console.log(resps.mess)
            setAlertState('info')
            setAlert(resps.mess)
            setAlertTimeout(5000)
            setRentalsStatus('Post Rentals')
        } else {
            const newRental = resps.record
            let savedRental = newRental
            if (rentalReceiptUpload) {
                try {
                    setAlert('Uploading Rental Receipt...')
                    savedRental = await uploadRentalReceiptForRecord(rentalReceiptUpload, newRental)
                } catch (error) {
                    setRentalsStatus('Post Rentals')
                    setAlertState('error')
                    setAlert(error.message || 'Rentals posted, but receipt upload failed.')
                    setAlertTimeout(5000)
                    savedRental = newRental
                }
            }
            setRentals([savedRental, ...rentals])
            setCurRent(savedRental)
            setIsView(true)
            setRentalFields({ ...savedRental })
            setRentalReceiptUpload(null)
            getRentals(company)
            getApprovals(company, companyRecord)
            if (savedRental?.imgId || !rentalReceiptUpload) {
                setAlertState('success')
                setAlert('Rentals Posted Successfully!')
                setAlertTimeout(1000)
            }
            setRentalsStatus('Post Rentals')
        }
    }
    // A posted rental payment is in the books, so it is reversed and kept,
    // never deleted. The server reverses its entries (records/reverse).
    const reverseRental = async (rent, reason) => {
        setAlertState('info')
        setAlert('Reversing the rental payment...')
        setAlertTimeout(100000)
        const resps = await fetchServer('POST', {
            database: company,
            collection: 'Rentals',
            id: rent._id,
            createdAt: rent.createdAt,
            reason,
        }, 'records/reverse', server)
        if (resps.err) {
            setAlertState('error')
            setAlert(resps.mess || 'The rental payment could not be reversed. Try again.')
            setAlertTimeout(8000)
            return
        }
        setIsView(false)
        setCurRent(null)
        setRentalFields({ ...defaultRentalFields })
        setAlertState('success')
        setAlert('Rental payment reversed. It stays in the list, marked Reversed.')
        setAlertTimeout(4000)
        getRentals(company)
    }

    const handleRentalReceiptSelect = async (e) => {
        const file = e.target.files && e.target.files[0]
        if (!file) return
        let blob = file
        if (file.type === "image/heic" || (file.name || "").toLowerCase().endsWith(".heic")) {
            try {
                const converted = await heic2any({
                    blob: file,
                    toType: "image/jpeg",
                    quality: 0.9,
                })
                blob = converted
            } catch (err) {
                setAlertState('error')
                setAlert(`Image conversion failed: ${err}`)
                setAlertTimeout(3000)
                return
            }
        }
        setRentalReceiptUpload(blob)
    }

    const handleRentalReceiptUpload = async (fileBlob) => {
        if (!fileBlob) {
            setAlertState('error')
            setAlert('Please select a rental receipt image first')
            setAlertTimeout(3000)
            return
        }
        if (!curRent?.createdAt) {
            setAlertState('info')
            setAlert('Receipt selected. It will upload automatically after this rental is posted.')
            setAlertTimeout(3000)
            return
        }

        setUploadingReceipt(true)
        setAlertState('info')
        setAlert('Uploading Rental Receipt...')
        setAlertTimeout(100000)

        try {
            const updatedRental = await uploadRentalReceiptForRecord(fileBlob, curRent)
            setCurRent(updatedRental)
            setRentalFields((f) => ({ ...f, ...updatedRental }))
            setRentalReceiptUpload(null)
            setUploadingReceipt(false)
            setAlertState('success')
            setAlert('Rental Receipt Uploaded Successfully!')
            setAlertTimeout(1000)
            getRentals(company)
        } catch (error) {
            setUploadingReceipt(false)
            setAlertState('error')
            setAlert(error.message || 'Rental receipt upload failed. Please try again.')
            setAlertTimeout(3000)
        }
    }

    const handleRentalReceiptDelete = async (imgId) => {
        if (!curRent?.createdAt) return
        setDeletingReceipt(true)
        setAlertState('info')
        setAlert('Deleting Rental Receipt...')
        setAlertTimeout(100000)

        const res = await deleteFile(imgId, server)
        if (res?.success) {
            const updated = {
                imgId: null,
                viewLink: null,
                downloadLink: null,
                receiptLastDeletedBy: companyRecord?.emailid,
            }
            const resp = await fetchServer('POST', {
                database: company,
                collection: 'Rentals',
                prop: [{ createdAt: curRent.createdAt }, { ...updated }]
            }, 'updateOneDoc', server)

            if (resp?.updated) {
                setCurRent((p) => ({ ...p, ...updated }))
                setRentalFields((f) => ({ ...f, ...updated }))
                setRentalReceiptUpload(null)
                setDeletingReceipt(false)
                setAlertState('success')
                setAlert('Rental Receipt Deleted Successfully!')
                setAlertTimeout(1000)
                getRentals(company)
            } else {
                setDeletingReceipt(false)
                setAlertState('error')
                setAlert('Rental receipt deleted but failed to update Rental record')
                setAlertTimeout(3000)
            }
        } else {
            setDeletingReceipt(false)
            setAlertState('error')
            setAlert('Error Deleting Rental Receipt. Check your network!')
            setAlertTimeout(3000)
        }
    }
    const handleImageSelect = async (e) => {
        const file = e.target.files[0]
        let blob = file;
        // ✅ Convert HEIC to JPEG if necessary
        if (file.type === "image/heic" || file.name.endsWith(".heic")) {
            try {
                const converted = await heic2any({
                    blob: file,
                    toType: "image/jpeg",
                    quality: 0.9,
                });
                blob = converted;
            } catch (err) {
                setAlertState('error')
                setAlert(`Image conversion failed: ${err}`)
                setAlertTimeout(3000)
                return
            }
        }

        setImageUpload(blob)
    }

    const handleImageUpload = async (imageUpload, index, e) => {
        if (!imageUpload) {
            setAlertState('error')
            setAlert("Please select a photo or file first")
            setAlertTimeout(3000);
            return
        }
        setUploadingReceipt(true)
        setAlertState('info')
        setAlert('Uploading Receipt...')
        setAlertTimeout(100000)
        const collection = curApproval ? 'Approvals' : ''
        const createdAt = curApproval?.createdAt
        const res = await uploadFile(
            imageUpload, company + "/Payment Receipts",
            createdAt, company, collection, server
        );
        if (res.mess) {
            setUploadingReceipt(false)
            setAlertState('error')
            setAlert(res.mess)
            setAlertTimeout(3000)
            return
        }
        if (res?.downloadLink) {
            const newData = curApproval ? {
                ...curApproval.data,
                recoveryFields: [
                    { ...curApproval.data.recoveryFields[0], ...res }
                ]
            } : null
            const resp = await fetchServer('POST', {
                database: company,
                collection: curApproval ? 'Approvals' : '',
                prop: [{ createdAt: curApproval?.createdAt }, { data: newData }]
            }, 'updateOneDoc', server)
            if (resp.updated) {
                setUploadingReceipt(false)
                handleRecoveryFieldChange({ index, e, res: res })
                getApprovals(company, companyRecord)
                setAlertState('success')
                setAlert('Receipt Uploaded Successfully!')
                setAlertTimeout(1000)
            }
            if (resp.err) {
                setUploadingReceipt(false)
            }
            setImageUpload(null)
        }
    }

    const handleImageDelete = async (imgId, index, e) => {
        setDeletingReceipt(true)
        setAlertState('info')
        setAlert('Deleting Receipt...')
        setAlertTimeout(100000)
        const res = await deleteFile(imgId, server)
        if (res.success) {
            const updatedApprovals = {
                imgId: null,
                viewLink: null,
                downloadLink: null,
                receiptLastDeletedBy: companyRecord?.emailid
            }
            // console.log(curApproval, curApproval ? 'yes' : 'no')
            const newData = curApproval ? {
                ...curApproval.data,
                recoveryFields: [
                    { ...curApproval.data.recoveryFields[0], ...updatedApprovals }
                ]
            } : null

            const resp = await fetchServer('POST', {
                database: company,
                collection: curApproval ? 'Approvals' : '',
                prop: [{ createdAt: curApproval?.createdAt }, { data: newData }]
            }, 'updateOneDoc', server)
            if (resp.updated) {
                handleRecoveryFieldChange({ index, e, res: updatedApprovals })
                getApprovals(company, companyRecord)
                setAlertState('success')
                setDeletingReceipt(false)
                setAlert('Receipt Deleted Successfully!')
                setAlertTimeout(1000)
            }
            if (resp.err) {
                setDeletingReceipt(false)
            }
        } else {
            setDeletingReceipt(false)
            setAlertState('error')
            setAlert('Error Deleting Receipt. Check your network!')
            setAlertTimeout(3000)
        }
    }
    // ---------- the page around the posting logic above ----------

    const admin = companyRecord?.status === 'admin'
    const perms = companyRecord?.permissions || []
    const mayReport = admin || perms.includes('export_sales_report')
    const mayReverse = (admin || perms.includes('edit_ended_sessions')) && !saleEmployee
    const mayRemoveRequest = admin && !saleEmployee
    // Quotes, orders and invoices are Customers and Vendors records. Their
    // routes check the business-partners permission on the server, so the
    // tab is offered only to the people those routes answer.
    const mayDocs = (enabledModules || []).includes('business-partners') && (admin || perms.includes('all') || perms.includes('business-partners'))
    const restricted = !admin && !allowBacklogs
    const viewDays = getViewDays()
    const who = (id) => personLabel(employees, id)
    const naira = (value) => money(value)
    // What is left of the debtor's staff credit (money they paid back on a
    // stay the guest also paid, kept for them; see staffDebt.js on the server).
    const creditLeft = round2((employees.find((person) => person.i_d === recoveryEmployeeId)?.staffCredits || [])
        .reduce((sum, credit) => sum + Number(credit.amount || 0) - Number(credit.used || 0), 0))

    // A tab outside the industry stays while it holds records, so nothing
    // posted before is out of reach.
    const fit = fitsIndustry(centralCompany, enabledModules)
    // Only a place that serves food has a kitchen to share the takings with.
    const hasKitchen = fit.part('sales:kitchen')
    // Days with a debt on them, in a workspace whose industry has no till.
    const recoveryKept = (sales || []).some((sale) => Number(sale.totalDebt || 0) + Number(sale.totalShortage || 0) > 0)
    const tabKeys = [...(mayDocs && !hasTill ? ['documents'] : []), 'sales', ...(fit.part('sales:rentals') || rentals?.length || salesOpts === 'rentals' ? ['rentals'] : []), ...(staffDebt.on && (staffDebt.shown || recoveryKept || salesOpts === 'recovery') ? ['recovery'] : []), ...(mayDocs && hasTill ? ['documents'] : []), 'reports']
    const changeView = (key) => {
        setView(key)
        if (['sales', 'rentals', 'recovery'].includes(key) && key !== salesOpts) {
            setPanel(null)
            setSalesOpts(key)
            setSalesOpts1(key)
        }
    }
    // An approval opened from a notification switches salesOpts; the tab follows.
    const viewFollows = useRef(false)
    useEffect(() => {
        if (!viewFollows.current) { viewFollows.current = true; return }
        setView(salesOpts)
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [salesOpts])
    // Coming back with Back restores the tab; the posting code keeps its own copy.
    useEffect(() => {
        if (['sales', 'rentals', 'recovery'].includes(view) && view !== salesOpts) {
            setSalesOpts(view)
            setSalesOpts1(view)
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [])
    useEffect(() => {
        if (!tabKeys.includes(view)) setView('sales')
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [mayDocs, view, staffDebt.on])

    // A record chosen anywhere (the list, a notification, a General Ledger
    // link) opens its panel. The printable reports stand over the page, so
    // the panel waits behind them.
    useEffect(() => {
        if (showReport) return
        if (curSale || curApproval || curRent) setPanel(salesOpts)
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [curSale, curApproval, curRent])

    const clearSalesDay = () => {
        setIsView(false)
        setFields([])
        setRecoveryFields([])
        setAddEmployeeId('')
        setAddKitchenEmployeeId('')
        setIsDebtSales(false)
        setKitchenRecords([])
        setCurSale(null)
        setCurApproval(null)
    }
    const clearRental = () => {
        setIsView(false)
        setRecoveryFields([])
        setRentalFields({ ...defaultRentalFields })
        setCurRent(null)
        setCurApproval(null)
    }
    const clearRecovery = () => {
        setIsView(false)
        setRecoveryFields([])
        setRecoveryEmployeeId('')
        setCurApproval(null)
    }
    // A draft being typed stays when the panel closes; a record looked at does not.
    const closePanel = () => {
        const looking = isView || curApproval || curSale || curRent
        setPanel(null)
        if (!looking) return
        if (panel === 'rentals') clearRental()
        else if (panel === 'recovery') clearRecovery()
        else clearSalesDay()
    }
    const startNew = (kind) => {
        if (kind === 'sales') {
            if (isView || curApproval || curSale) clearSalesDay()
            setIsApprover(false)
        } else if (kind === 'rentals') {
            if (isView || curApproval || curRent) clearRental()
        } else if (curApproval || isView) clearRecovery()
        setPanel(kind)
    }

    // ---------- the lists ----------

    const sectionOf = (name) => (approvals || []).filter((appr) => String(appr.section).toUpperCase() === name.toUpperCase())
    const clampFrom = restricted ? Math.max(new Date(saleFrom).getTime(), new Date(viewDays.dayStart).getTime()) : new Date(saleFrom).getTime()
    const clampTo = restricted ? Math.min(new Date(saleTo).getTime(), new Date(viewDays.today).getTime()) : new Date(saleTo).getTime()
    const inSaleDates = (date) => { const at = new Date(date).getTime(); return at >= clampFrom && at <= clampTo }

    // Each posted day carries its products request, and a day with nothing
    // owed to account for counts as having its products, as the cards did.
    const salesShown = reportSales ? [reportSales] : sales
    salesShown.forEach((sale) => {
        const productApproval = productsApprovals.find((prappr) => prappr.link === sale.createdAt)
        if (productApproval) sale.approval = productApproval
        if (productsRefOf(sale) === 'auto-generated') sale.productsRef = 'auto-generated'
    })
    const saleRows = [...(reportSales ? [] : sectionOf('postsales')), ...salesShown]
        .filter((sale) => inSaleDates(sale.postingDate))
        .map((sale) => saleRow(sale, { reconShortage: reconShortageByDate[sale.postingDate], employees }))
    const rentRows = [...sectionOf('postrentals'), ...rentals]
        .filter((rent) => inDates(rent.paymentDate || rent.postingDate, saleFrom, saleTo))
        .map((rent) => rentRow(rent, { employees }))
    const recoveryRows = sectionOf('postrecovery')
        .filter((request) => inDates(request.recoveryDate || request.postingDate, saleFrom, saleTo))
        .map((request) => recoveryRow(request, { employees, reasons: recoveryReasons }))
    const rowsOf = { sales: saleRows, rentals: rentRows, recovery: recoveryRows }
    const columnsOf = { sales: saleColumns(staffDebt.on, saleRows), rentals: RENT_COLUMNS, recovery: RECOVERY_COLUMNS }
    const listing = ['sales', 'rentals', 'recovery'].includes(view)
    const sort = sorts[view] || FIRST_SORT
    const setSort = (next) => setSorts((was) => ({ ...was, [view]: next }))
    const words = keyOf(query).split(/\s+/).filter(Boolean)
    const reversedShown = (reversedSales || []).filter((sale) => inDates(sale.postingDate, saleFrom, saleTo))
    const tabRows = rowsOf[view] || []
    const shownRows = listing ? inOrder(tabRows.filter((row) => matches(row, words) && (!stateFilter || row.state === stateFilter)), sort) : []
    const narrowed = !!query.trim() || !!stateFilter
    const currentKey = view === 'sales' ? (curApproval && salesOpts === 'sales' ? `request:${curApproval.createdAt}` : curSale ? `sale:${curSale.createdAt}` : '')
        : view === 'rentals' ? (curApproval && salesOpts === 'rentals' ? `request:${curApproval.createdAt}` : curRent ? `rent:${curRent.createdAt}` : '')
            : curApproval && salesOpts === 'recovery' ? `request:${curApproval.createdAt}` : ''

    const openRow = (row) => {
        if (row.request) handleApprovalViewClick(row.item)
        else if (view === 'rentals') handleRentalViewClick(row.item)
        else handleViewClick(row.item)
        setPanel(view)
    }

    const posted = saleRows.filter((row) => !row.request)
    const sum = (list, key) => list.reduce((total, row) => total + Number(row[key] || 0), 0)
    // Waiting counts show to admins and the approve permissions, as the old badges did.
    const waitingIn = {
        sales: admin || perms.includes('approveSales') ? salesApprovals.length : 0,
        rentals: admin || perms.includes('approveRentals') ? rentalsApprovals.length : 0,
        recovery: admin || perms.includes('approveRecovery') ? recoveryApprovals.length : 0,
    }
    const approvedIn = { sales: salesApproved.length, rentals: rentalsApproved.length, recovery: recoveryApproved.length }
    const tabLabel = { sales: 'Sales days', rentals: 'Rentals', recovery: 'Debt recovery', documents: 'Quotes, orders and invoices', reports: 'Reports' }
    const tabs = tabKeys.map((key) => ({ key, label: rowsOf[key] ? `${tabLabel[key]} (${rowsOf[key].length})` : tabLabel[key] }))

    const cell = (column, row) => {
        const value = row[column.key]
        if (column.key === 'stateLabel') {
            return (
                <span className='sx-flags'>
                    <Tag tone={row.tone}>{value}</Tag>
                    {row.verified ? <Tag tone='good'>{row.request ? 'Sales checked' : staffDebt.on ? 'Debt products checked' : 'Products checked'}</Tag> : null}
                    {view === 'recovery' && row.flagged && isApprover ? <Tag tone='bad'>Receipt used before</Tag> : null}
                </span>
            )
        }
        if (column.key === 'products') {
            if (row.request) return '-'
            return <Tag tone={value === 'Added' ? 'good' : value === 'Not added' ? '' : 'warn'}>{value}</Tag>
        }
        if (column.date) return value ? getDate(value) : '-'
        if (column.number) return column.key === 'entries' || column.key === 'lines' ? Number(value || 0).toLocaleString() : naira(value)
        return value || '-'
    }

    const exportChoices = [{
        key: view,
        sheet: tabLabel[view] || 'Sales',
        label: `The ${(tabLabel[view] || '').toLowerCase()} on screen`,
        note: `${countOf(shownRows.length, 'row', 'rows')}, as filtered on screen.`,
        make: () => ({
            columns: (columnsOf[view] || []).map((column) => ({ name: column.key, heading: column.label, type: column.number ? 'number' : column.date ? 'date' : 'text' })),
            rows: shownRows.map(({ item, flags, ...row }) => row),
        }),
    }]

    const employeeChoices = (kitchenOnly) => employees.filter((fltemp) => {
        var ct = 0
        fields.forEach((field) => {
            if (fltemp.i_d === field.employeeId) {
                ct++
                if (['vip', 'accomodation'].includes(field.salesPoint)) ct--
            }
        })
        if (ct) return false
        if (fltemp.dismissalDate) return new Date(fltemp.dismissalDate).getTime() >= new Date(saleFrom).getTime()
        return true
    }).filter((employee) => !kitchenOnly || /kitchen/i.test(employee.department || ''))
    const activePeople = employees.filter((employee) => !employee.dismissalDate)
    const personOption = (employee) => <option key={employee.i_d} value={employee.i_d}>{`${employee.firstName} ${employee.lastName} (${employee.i_d}) - ${employee.position}`}</option>

    const confirmRemoveRequest = async () => {
        const request = asking.item
        const section = asking.section
        setAsking(null)
        setAlertState('info')
        setAlert(section === 'postrecovery' ? 'Deleting Recovery Approval Data...' : 'Deleting Approval Data...')
        setAlertTimeout(100000)
        const resp = await removeApproval(company, 'sales', section, { createdAt: request.createdAt, postingDate: request.postingDate })
        if (resp.completed) {
            setAlertState('success')
            setAlert(section === 'postrecovery' ? 'Deleted Recovery Approval Data Successfully!' : 'Deleted Approval Data Successfully!')
            setAlertTimeout(1000)
            if (section === 'postsales') { setKitchenRecords([]); setCurSale(null) } else setCurRent(null)
            closePanel()
        }
    }

    // ---------- panels ----------

    const requestNote = curApproval ? (
        curApproval.message
            ? <Notice tone='warn' title='Sent back by an approver'>{curApproval.message}. Change what is asked and send it again.</Notice>
            : <p className='ux-note sx-note'>{`Asked for by ${who(curApproval.handlerId) || curApproval.handlerId}. `}{curApproval.approved ? 'Approved. Post it to finish.' : 'Waiting for approval.'}</p>
    ) : null

    const progressNote = (progress) => (progress && progress.status === 'in-progress'
        ? <p className='ux-note sx-progress' role='status'>{progress.kind === 'removeDoc_reversal' ? 'Reversing ledger entries...' : 'Posting ledger entries...'} ({progress.completed || 0}/{progress.total || 1})</p>
        : null)

    const postSalesDay = () => {
        if (!(fields.length || (accommodationRecords.length || sessionSalesRecords.length))) return
        if (sessionDayNotReady()) return
        var rt = 0
        var ct = 0
        var wt = 0
        let data = []
        if (debtCalculated) {
            data = fields
        } else {
            data = [...accommodationRecords, ...sessionSalesRecords, ...kitchenRecords, ...fields]
        }
        const validateSales = () => {
            if (!activeSessions.length) {
                if (companyRecord?.status !== 'admin') {
                    setAlertState('error')
                    setAlert('You are not allowed to post sales!')
                    setAlertTimeout(3000)
                    return
                }
                runApprovalWorkFlow(postingDate, curApproval, 'sales', 'postsales', data, addSales)
            } else {
                setAlertState('error')
                setAlert('You still have active POS/Delivery sessions for this posting date. Please end them before posting!')
                setAlertTimeout(5000)
            }
        }
        data.forEach((field) => {
            let enteredSales = Number(field.cashSales) + Number(field.bankSales) + Number(field.debt) + Number(field.shortage)
            if (field.isSession) {
                if (field.debtAccepted) {
                    if (field.unAccountedSales) enteredSales -= (Number(field.debt) - Number(field.unAccountedSales))
                } else if (curSale === null) {
                    enteredSales -= Number(field.debt)
                } else if (field.unAccountedSales) {
                    enteredSales -= (Number(field.debt) - Number(field.unAccountedSales))
                }
            }
            if (Math.round(enteredSales) === Math.round(Number(field.totalSales))) {
                rt++
                if (rt === data.length) validateSales()
            } else if (Math.round(enteredSales) < Math.round(Number(field.totalSales))) {
                ct++
            } else if (Math.round(enteredSales) > Math.round(Number(field.totalSales))) {
                wt++
            }
        })
        if (wt) {
            setActionMessage('')
            setAlertState('error')
            setAlert('Negative difference(s) detected in the employee sales you want to post. Please Make sure your entries match with the total sales before posting')
            setAlertTimeout(5000)
        } else if (ct) {
            setAlertState('info')
            setActionMessage('Accept')
            setAlert(staffDebt.on ? 'Positive Diffrence(s) Detected. Would you like to accept these diffrences as Debt?' : 'Some lines were not fully paid. Accept, and what is missing goes to the shortage account on each line, or stays on the booking for a stay.')
            setAlertTimeout(15000)
        }
    }

    const postRecoveries = async () => {
        if (!recoveryFields.length) return
        var ct = 0
        var ct1 = 0
        var ct2 = 0
        var ct3 = 0
        var ct4 = 0
        var ct6 = 0
        var foundDebtReasons = []
        var requiredNo = recoveryFields.length
        recoveryFields.forEach((recoveryField) => {
            const { recoveryReason, recoveryReceipt, recoveryAmount, recoveryDate, recoveryPoint, recoveryLocation } = recoveryField
            // Staff credit is not money taken now, so it has no receipt.
            if (recoveryReceipt || recoveryPoint === STAFF_CREDIT) ct++
            if (recoveryAmount) ct1++
            if (recoveryDate) ct2++
            if (recoveryPoint) ct3++
            if (recoveryReason) {
                ct4++
                if (Number(recoveryReason || 0) > 1) foundDebtReasons.push(recoveryReason)
            }
            if (recoveryLocation) ct6++
        })
        if (ct === requiredNo && ct1 === requiredNo && ct2 === requiredNo && ct3 === requiredNo && ct4 === requiredNo && ct6 === requiredNo) {
            const recoveryData = { recoveryFields, recoveryEmployeeId, recoveryMonth, recoveryYear }
            const voidReceipts = recoveryFields
                .map((field) => findUsedReceipt(paymentReceipts, field.recoveryReceipt, field.recoveryPoint))
                .filter(Boolean)
            if (voidReceipts.length) {
                recoveryData.voidReceipt = usedReceiptDetails(voidReceipts[0])
                if (companyRecord?.status === 'admin' || companyRecord?.permissions.includes('approveRecovery')) {
                    if (!(foundDebtReasons.length && foundDebtReasons.length === voidReceipts.length)) {
                        setAlertState('error')
                        setAlert(`Receipt Number Already Used For ${voidReceipts.map((used) => used.paymentPoint).join(', ')} Payment Point(s)`)
                        setAlertTimeout(5000)
                        return
                    }
                }
            }
            if (curApproval && curApproval?.approved) {
                if (companyRecord?.status !== 'admin' && !companyRecord?.permissions.includes('allow_recovery_posts') && !isOwnApproval(curApproval)) {
                    setAlertState('error')
                    setAlert('You are not allowed to post recovery!')
                    setAlertTimeout(3000)
                    return
                }
            }
            if (!postingRecovery) {
                setPostingRecovery(true)
                const result = await runApprovalWorkFlow(postingDate, curApproval, 'sales', 'postrecovery', recoveryData, postRecovery)
                if (result) setPostingRecovery(false)
            }
        } else {
            // Every gap is named at once, so one look fixes them all.
            const gaps = [
                ct < requiredNo && 'enter every receipt number',
                ct1 < requiredNo && 'give every recovery an amount above 0',
                ct3 < requiredNo && 'choose every recovery point',
                ct6 < requiredNo && 'choose every recovery location',
                ct4 < requiredNo && 'give every recovery a reason',
                ct2 < requiredNo && 'give every recovery a date',
            ].filter(Boolean)
            setAlertState('error')
            setAlert(`Before posting, ${gaps.join(', ')}.`)
            setAlertTimeout(5000)
        }
    }

    const postRental = () => {
        if (rentalFields.paymentAmount && rentalFields.expectedPayment) {
            if (curApproval && curApproval?.approved) {
                if (companyRecord?.status !== 'admin' && !companyRecord?.permissions.includes('allow_rental_posts') && !isOwnApproval(curApproval)) {
                    setAlertState('error')
                    setAlert('You are not allowed to post rentals!')
                    setAlertTimeout(3000)
                    return
                }
            }
            runApprovalWorkFlow(postingDate, curApproval, 'sales', 'postrentals', rentalFields, postRentals)
        } else {
            setAlertState('error')
            setAlert('Enter the payment amount and the shop rent before posting.')
            setAlertTimeout(3000)
        }
    }

    const receiptBlock = ({ title, src, viewLink, file, onPick, onUpload, uploadShown, removeShown, onRemove }) => (
        <div className='sx-receipt'>
            <h4 className='sx-subhead'>{title}</h4>
            {(src || file) ? <UploadPreview src={src} fallbackHref={viewLink} file={file} alt='receipt' /> : null}
            {!file && !src ? (
                <Field label='Photo or file of the receipt'>
                    <input name='imgId' type='file' accept={UPLOAD_ACCEPT} onChange={onPick} />
                </Field>
            ) : null}
            <div className='sx-buttons'>
                {uploadShown ? <Button small name='imgId' disabled={uploadingReceipt} onClick={onUpload}>{uploadingReceipt ? 'Uploading...' : 'Upload receipt'}</Button> : null}
                {removeShown ? <Button small variant='danger' name='imgId' disabled={deletingReceipt} onClick={onRemove}>{deletingReceipt ? 'Removing...' : 'Remove receipt'}</Button> : null}
            </div>
        </div>
    )

    // What the line was short by. With staff debt off nobody is charged for it:
    // it goes to an account, or stays with the guest for a stay.
    const owedFields = ({ field, index, typed, locked }) => {
        const short = Number(field.shortfall || 0)
        const guest = Number(field.guestOwes || 0) || (!staffDebt.on && field.isAccommodation ? Number(field.debt || 0) : 0)
        const setAccount = (lines) => setFields((all) => all.map((one) => (one === field ? { ...one, shortfallAccount: lines[0]?.accountCode || '' } : one)))
        return (
            <>
                {!staffDebt.on && typed && !isView ? (
                    <>
                        <Field label='Not paid' hint={!field.salesPoint ? 'Choose the sales point first.' : 'Sales on this line nobody paid for.'}>
                            <input name='debt' type='number' value={cents(field.debt)} disabled={locked || !field.salesPoint} onChange={(e) => handleFieldChange({ index, e })} />
                        </Field>
                        {Number(field.debt || 0) > 0 ? <ShortageAccounts total={Number(field.debt)} lines={[{ accountCode: field.shortfallAccount || shortageAccounts.defaultAccount || '', amount: Number(field.debt) }]} onChange={setAccount} accounts={shortageAccounts.accounts} single label='Put it to' /> : null}
                    </>
                ) : null}
                {short > 0 ? (
                    <Field label='Short, put to accounts' hint={field.shortfallLines?.length ? linesInWords(field.shortfallLines, shortageAccounts.accounts) : 'Goes to the account chosen when the session ended, or to the default account.'}>
                        <input type='number' value={cents(short)} disabled readOnly />
                    </Field>
                ) : null}
                {guest > 0 ? <Field label='Left unpaid by the guest' hint='Stays on the booking.'><input type='number' value={cents(guest)} disabled readOnly /></Field> : null}
            </>
        )
    }

    const recordCards = () => [...accommodationRecords, ...sessionSalesRecords, ...(isView ? [] : kitchenRecords), ...fields].map((field, index) => {
        let netTotal = Number(field.cashSales) + Number(field.bankSales) + Number(field.debt) + Number(field.shortage) + movedOf([field])
        if (field.isSession) {
            if (field.debtAccepted) netTotal -= (Number(field.debt) - Number(field.unAccountedSales || 0))
            else if (curSale === null) netTotal -= Number(field.debt)
            else netTotal -= (Number(field.debt) - Number(field.unAccountedSales || 0))
        }
        if (!isView && !field.isAccommodation && !field.isSession && !field.isKitchen && hasKitchen) {
            field.isSplit = true
        }
        const typed = !field.isAccommodation && !field.isSession && !field.isKitchen
        const locked = isView || !typed
        const pending = Number(field.totalSales) - netTotal
        return (
            <section key={index} className='sx-record'>
                <div className='sx-record-head'>
                    <div>
                        <strong>{who(field.employeeId) || 'Sales person not chosen'}</strong>
                        <span className='ux-note'>{field.isAccommodation ? 'Accommodation' : field.isSession ? 'From POS sessions' : field.isKitchen ? 'Kitchen' : field.isDebtSales ? 'For sales debt' : 'Entered by hand'}{field.postingDate ? `, ${getDate(field.postingDate)}` : ''}</span>
                    </div>
                    <div className='sx-record-side'>
                        <Tag tone={Math.round(pending) === 0 ? 'good' : 'warn'}>{`Still to account for ${naira(pending)} of ${naira(field.totalSales)}`}</Tag>
                        {!isView && typed ? <Button small variant='quiet' onClick={() => setFields((all) => all.filter((ftrfield) => ftrfield !== field))}>Remove</Button> : null}
                    </div>
                </div>
                <div className='sx-fields'>
                    <Field label='All sales'><input name='allSales' type='number' value={round2(Number(field.cashSales || 0) + Number(field.bankSales || 0))} disabled readOnly /></Field>
                    <Field label='Sales point'>
                        <select name='salesPoint' value={field.salesPoint} disabled={isView || !!field.salesPoint || !typed} onChange={(e) => handleFieldChange({ index, e })}>
                            <option value=''>Choose the sales point</option>
                            {Object.keys(salesUnits).filter((unit) => unit).map((saleUnit) => <option key={saleUnit} value={saleUnit}>{saleUnit.toUpperCase()}</option>)}
                        </select>
                    </Field>
                    {owedFields({ field, index, typed, locked })}
                    {staffDebt.on ? <Field label='Debt' hint={!field.salesPoint && typed && !isView ? 'Choose the sales point first.' : undefined}>
                        <input name='debt' type='number' value={cents(field.debt)} disabled={locked || !field.salesPoint} onChange={(e) => handleFieldChange({ index, e })} />
                    </Field> : null}
                    {staffDebt.on ? <Field label='Shortage'><input name='shortage' type='number' value={cents(field.shortage)} disabled={locked} onChange={(e) => handleFieldChange({ index, e })} /></Field> : null}
                    {![0, undefined, null].includes(field.unAccountedSales) ? (
                        <Field label='Not accounted for'><input name='unAccountedSales' type='number' value={cents(field.unAccountedSales)} disabled={locked} onChange={(e) => handleFieldChange({ index, e })} /></Field>
                    ) : null}
                    {staffDebt.on ? <Field label='Debt recovered'><input name='debtRecovered' type='number' value={cents(field.debtRecovered)} disabled readOnly /></Field> : null}
                </div>
                {(field.shortNotes || []).map((entry) => <p key={entry.start} className='ux-note'>{`Ended short${entry.by ? ` by ${who(entry.by)}` : ''}: ${entry.note}`}</p>)}
                {Array.isArray(field.adjustments) && field.adjustments.length ? (
                    <div className='sx-history'>
                        <p className='ux-note sx-note'>A session on this line was corrected after the day was posted. The figures above include these changes, and each one has its own ledger entry.</p>
                        <ul className='sx-history-list'>
                            {field.adjustments.map((adjustment) => (
                                <li key={adjustment.key}>
                                    <span>{adjustment.postingDate}</span>
                                    <strong>{adjustment.shortfallLines?.length ? `Short, by account: ${adjustment.shortfallLines.map((line) => `${nameOfAccount(shortageAccounts.accounts, line.accountCode)} ${Number(line.amount) >= 0 ? '+' : '-'}${naira(Math.abs(Number(line.amount)))}`).join(', ')}` : `Debt ${Number(adjustment.debt) >= 0 ? '+' : '-'}${naira(Math.abs(Number(adjustment.debt || 0)))}`}</strong>
                                    <span>{[
                                        Number(adjustment.unAccountedSales) ? `Not accounted for ${Number(adjustment.unAccountedSales) > 0 ? '+' : '-'}${naira(Math.abs(Number(adjustment.unAccountedSales)))}` : '',
                                        adjustment.by ? `by ${who(adjustment.by)}` : '',
                                        adjustment.onSalesDay === false ? 'dated on the first open day, as the sales day is in a closed period' : '',
                                        Number(adjustment.overRecovered) > 0 ? `${naira(adjustment.overRecovered)} paid back above the corrected debt` : '',
                                    ].filter(Boolean).join(', ')}</span>
                                </li>
                            ))}
                        </ul>
                    </div>
                ) : null}
                {staffDebt.on && field.recoverdList !== undefined ? (
                    <div className='sx-history'>
                        <Button small onClick={() => {
                            setFields((all) => all.map((one, ind) => {
                                if (ind === index) one.viewHistory = !one.viewHistory
                                return one
                            }))
                        }}>{field.viewHistory ? 'Hide recovery history' : 'Show recovery history'}</Button>
                        {field.viewHistory ? (
                            <ul className='sx-history-list'>
                                {field.recoverdList.map((reclist, hIndex) => {
                                    const { recoveryAmount, recoveryPoint, recoveryReceipt, recoveryTransferId, recoveryDate, settledByStaffCredit, settledByGuestPayment } = reclist
                                    return (
                                        <li key={hIndex}>
                                            <span>{recoveryDate}</span>
                                            <strong>{naira(recoveryAmount)}</strong>
                                            <span>{recoveryTransferId ? `Moved to ${who(recoveryTransferId)}` : settledByStaffCredit ? 'Paid from staff credit' : settledByGuestPayment ? 'Paid by the guest at Accommodation' : `Paid to ${String(recoveryPoint || '').toUpperCase()}${admin ? ` (${recoveryReceipt})` : ''}`}</span>
                                        </li>
                                    )
                                })}
                            </ul>
                        ) : null}
                    </div>
                ) : null}
                {!field.isDebtSales && Object.keys(salesUnits).map((salesUnit) => (salesUnit === field.salesPoint ? (
                    <SalesEntry
                        key={salesUnit}
                        handleFieldChange={handleFieldChange}
                        salesUnits={salesUnits}
                        payPointAccounts={payPointAccounts}
                        salesUnit={salesUnit}
                        field={field}
                        isView={isView}
                        index={index}
                    />
                ) : null))}
            </section>
        )
    })

    // What the day's sales come in from without being typed.
    const cameFrom = [fit.part('dash:pos') ? 'the POS sessions' : '', fit.part('sales:accommodations') ? 'accommodation' : ''].filter(Boolean).join(' and ')

    const salesPanel = () => {
        const readyToAdd = !!(addEmployeeId && addTotalSales && (addKitchenEmployeeId || !hasKitchen))
        const figures = curSale ? saleFigures(curSale, reconShortageByDate[curSale.postingDate]) : null
        const hasProducts = curSale && productsRefOf(curSale)
        const productRequest = curSale?.approval
        const canPost = fields.length || accommodationRecords.length || sessionSalesRecords.length
        const label = curApproval ? (curApproval.approved ? postStatus : (isApprover ? 'Approve request' : 'Request approval')) : (postsNow ? 'Approve request' : 'Request approval')
        const footer = (!isView || curApproval !== null) ? (
            <div className='sx-foot'>
                <Field label='Posting date'>
                    <input name='postingDate' type='date' value={postingDate} disabled={isView} max={today()} onChange={(e) => {
                        if (new Date(e.target.value) <= new Date()) setPostingDate(e.target.value)
                        else { setAlertState('error'); setAlert('You cannot set the posting date in the future!'); setAlertTimeout(5000) }
                    }} />
                </Field>
                <Button variant='primary' disabled={!canPost || !dayReady} title={!dayReady ? 'Loading the POS sessions for this day' : canPost ? undefined : 'Add a sales person first'} onClick={postSalesDay}>{label}</Button>
                {!dayReady && fullDay.state === 'failed'
                    ? <span className='ux-note'>The POS sessions for this day did not load. <Button small onClick={() => setFullDay((prev) => ({ ...prev, tries: prev.tries + 1 }))}>Try again</Button></span>
                    : !dayReady ? <span className='ux-note'>Loading the POS sessions for this day...</span> : null}
                {progressNote(salesPostingProgress)}
            </div>
        ) : progressNote(salesPostingProgress)
        return (
            <SlideOver
                wide
                className='salesx-panel'
                title={curSale ? (saleEmployee && !curSale._id ? `Sales by ${who(saleEmployee)}` : `Sales day ${getDate(curSale.postingDate)}`) : curApproval ? `Sales for ${getDate(curApproval.postingDate)}` : 'Post a sales day'}
                subtitle={curSale ? `${countOf(figures.entries, 'sale', 'sales')}${curSale.autoPosted ? ', posted automatically' : ''}` : curApproval ? 'A request to post sales' : `${cameFrom ? `Sales from ${cameFrom} for the day come in by themselves. Add anyone else who sold.` : 'Add each person who sold, with their total for the day.'}`}
                footer={footer}
                onClose={closePanel}
            >
                {requestNote}
                {figures ? (
                    <div className='ux-stats sx-stats'>
                        <Stat label='Total sales' value={naira(figures.total)} />
                        <Stat label='Bank and cash' value={naira(figures.bank + figures.cash)} note={`Bank ${naira(figures.bank)}, cash ${naira(figures.cash)}`} />
                        {staffDebt.on ? <Stat label='Debts' value={naira(figures.debts)} tone={figures.debts > 0 ? 'warn' : ''} note={`Recovered ${naira(figures.recovered)}`} /> : null}
                        {figures.short > 0 ? <Stat label='Short, put to accounts' value={naira(figures.short)} /> : null}
                        {figures.guestOwes > 0 ? <Stat label='Left unpaid by guests' value={naira(figures.guestOwes)} note='Stays on the booking' /> : null}
                        {staffDebt.on && figures.shortage > 0 ? <Stat label='Inventory shortage' value={naira(figures.shortage)} tone='warn' note='Recover it from Debt recovery' /> : null}
                    </div>
                ) : null}
                <div className='sx-buttons'>
                    {curSale && mayReport ? <Button onClick={() => { setReportSales(curSale); setIsMultiple(false); setShowReport(true) }}><IoDocumentTextOutline /> Print sales report</Button> : null}
                    {curSale ? (hasProducts
                        ? <Button onClick={() => { setIsProductView(true); setProductAdd(true) }}>See the products sold</Button>
                        : <Button variant={productRequest?.approved ? 'primary' : 'secondary'} onClick={() => { setProductAdd(true); setIsProductView(false) }}>{productRequest ? (productRequest.approved ? 'Post the approved products' : 'Open the products request') : 'Add the products sold'}</Button>) : null}
                    {curSale && curSale.autoPosted && productsRefOf(curSale) === 'auto-generated'
                        ? <Button variant={productRequest?.approved ? 'primary' : 'secondary'} onClick={() => { setProductAdd(true); setIsProductView(false) }}>{productRequest ? (productRequest.approved ? 'Post the approved products' : 'Open the products request') : 'Add the products sold'}</Button> : null}
                    {curSale && productRequest ? <Tag tone={STATES[requestState(productRequest)].tone}>{`Products: ${STATES[requestState(productRequest)].label.toLowerCase()}`}</Tag> : null}
                    {curSale && productRequest?.approvers?.length ? <Tag tone='good'>{staffDebt.on ? 'Debt products checked' : 'Products checked'}</Tag> : null}
                    {curApproval?.approvers?.length ? <Tag tone='good'>Sales checked</Tag> : null}
                    {curSale && curSale._id && mayReverse ? <Button variant='danger' onClick={() => setAsking({ kind: 'reverse', item: curSale })}>Reverse sales day</Button> : null}
                    {curApproval && mayRemoveRequest ? <Button variant='danger' onClick={() => setAsking({ kind: 'request', item: curApproval, section: 'postsales' })}>Delete request</Button> : null}
                    {!isView && !curApproval && fields.length ? <Button variant='quiet' onClick={clearSalesDay}>Clear and start again</Button> : null}
                </div>
                {!isView ? (
                    <Card title='Add someone who sold' description={hasKitchen ? 'Choose the kitchen person and the sales person, and their total sales without the kitchen.' : 'Choose the sales person and enter their total sales.'}>
                        <div className='sx-fields'>
                            {hasKitchen ? <Field label='Kitchen person'>
                                <select name='kitchenEmployeeId' value={addKitchenEmployeeId} onChange={(e) => setAddKitchenEmployeeId(e.target.value)}>
                                    <option value=''>Choose the kitchen person</option>
                                    {employeeChoices(true).map(personOption)}
                                </select>
                            </Field> : null}
                            <Field label='Sales person'>
                                <select name='employeeId' value={addEmployeeId} onChange={(e) => setAddEmployeeId(e.target.value)}>
                                    <option value=''>Choose the sales person</option>
                                    {employeeChoices(false).map(personOption)}
                                </select>
                            </Field>
                            <Field label={hasKitchen ? 'Total sales, kitchen left out' : 'Total sales'}>
                                <input name='totalSales' type='number' value={twoDp(addTotalSales)} onChange={(e) => setAddTotalSales(e.target.value)} />
                            </Field>
                            {staffDebt.on ? <div className='sx-inline'><Check label='For sales debt' name='isDebtSales' checked={isDebtSales} onChange={(e) => setIsDebtSales(e.target.checked)} /></div> : null}
                        </div>
                        <Button
                            disabled={!readyToAdd}
                            title={readyToAdd ? undefined : (hasKitchen ? 'Choose both people and enter the total first' : 'Choose the sales person and enter the total first')}
                            onClick={() => {
                                if (readyToAdd) {
                                    const newField = { ...defaultFields, employeeId: addEmployeeId, kitchenEmployeeId: addKitchenEmployeeId, totalSales: addTotalSales, isDebtSales }
                                    setFields((all) => [newField, ...all])
                                    setAddEmployeeId('')
                                    setAddKitchenEmployeeId('')
                                    setIsDebtSales(false)
                                    setAddTotalSales('')
                                }
                            }}
                        ><IoAdd /> Add employee sales</Button>
                    </Card>
                ) : null}
                {recordCards()}
                {!isView && !fields.length && !accommodationRecords.length && !sessionSalesRecords.length
                    ? <Empty title='Nothing to post for this date yet'>Choose the posting date below, or add someone who sold.</Empty> : null}
            </SlideOver>
        )
    }

    const recoveryPanel = () => {
        const canEditReceipt = !(isView && (companyRecord.status !== 'admin' && !companyRecord?.permissions.includes('allow_recovery_posts')))
        const flags = curApproval ? recoveryFlags(curApproval, recoveryReasons) : null
        const mayPost = admin || recoveryVal
        const label = curApproval ? (curApproval?.approved ? recoveryStatus : (isApprover ? 'Approve request' : 'Request approval')) : (postsNow ? 'Post recovery' : 'Request approval')
        return (
            <SlideOver
                wide
                className='salesx-panel'
                title={curApproval ? `Recovery for ${who(recoveryEmployeeId)}` : 'Recover a debt'}
                subtitle={curApproval ? `Asked for on ${getDate(curApproval.postingDate)}` : 'Money paid back by an employee for sales debts or an inventory shortage.'}
                footer={mayPost ? (
                    <div className='sx-foot'>
                        <Button variant='primary' disabled={!recoveryFields.length || postingRecovery} title={recoveryFields.length ? undefined : 'Add a recovery first'} onClick={postRecoveries}>{label}</Button>
                        {progressNote(salesPostingProgress)}
                    </div>
                ) : <p className='ux-note'>Posting recoveries needs the recovery permission. Ask a workspace admin.</p>}
                onClose={closePanel}
            >
                {requestNote}
                {flags && isApprover && (flags.reason || flags.voidReceipt) ? (
                    <Notice tone='warn' title='A receipt on this request was used before' action={<Button small onClick={() => setShowReceiptsModal(true)}>Open the receipts report</Button>}>
                        {flags.reason ? `Reason given: ${flags.reason}. ` : ''}
                        {flags.voidReceipt ? `Receipt "${flags.voidReceipt.voidReceipt}" was used on ${flags.voidReceipt.voidReceiptDate} in ${String(flags.voidReceipt.voidReceiptPoint || '').toUpperCase()}.` : ''}
                    </Notice>
                ) : null}
                <div className='sx-buttons'>
                    {mayReport ? <Button onClick={() => { setDebtAsk({ employeeId: recoveryEmployeeId, month: recoveryMonth, year: recoveryYear }); setShowDebtReport(true) }}><IoDocumentTextOutline /> Print debt report</Button> : null}
                    {curApproval && mayRemoveRequest ? <Button variant='danger' onClick={() => setAsking({ kind: 'request', item: curApproval, section: 'postrecovery' })}>Delete request</Button> : null}
                </div>
                <div className='sx-fields'>
                    <Field label='Employee'>
                        <select name='employeeId' value={recoveryEmployeeId} disabled={isView} onChange={(e) => { setRecoveryEmployeeId(e.target.value); setRecoveryFields([]) }}>
                            <option value=''>Choose the employee</option>
                            {activePeople.map(personOption)}
                        </select>
                    </Field>
                    <Field label='Debts of the month'>
                        <select name='recoveryMonth' value={recoveryMonth} disabled={isView || !recoveryYear} onChange={(e) => {
                            const month = e.target.value
                            const now = new Date()
                            if (months.indexOf(month) <= now.getMonth() || Number(recoveryYear) < now.getFullYear()) {
                                setRecoveryMonth(month)
                                if (months.indexOf(month) < now.getMonth()) { setAlertState('info'); setAlert('Are you sure? You have selected a previous month!'); setAlertTimeout(2000) }
                            } else { setAlertState('error'); setAlert('You cannot set the recovery month in the future!'); setAlertTimeout(5000) }
                        }}>
                            <option value=''>Choose the month</option>
                            {months.map((month) => <option key={month}>{month}</option>)}
                        </select>
                    </Field>
                    <Field label='Year'>
                        <select name='recoveryYear' value={recoveryYear} disabled={isView} onChange={(e) => {
                            const year = e.target.value
                            const now = new Date()
                            if (year <= now.getFullYear()) {
                                setRecoveryYear(year)
                                if (year < now.getFullYear()) { setAlertState('info'); setAlert('Are you sure? You have selected a previous year!'); setAlertTimeout(2000) }
                            } else { setAlertState('error'); setAlert('You cannot set the recovery year in the future!'); setAlertTimeout(5000) }
                        }}>
                            <option value=''>Choose the year</option>
                            {years.map((year) => <option key={year}>{year}</option>)}
                        </select>
                    </Field>
                </div>
                <div className='sx-buttons'>
                    <Button disabled={!recoveryEmployeeId} title={recoveryEmployeeId ? undefined : 'Choose the employee first'} onClick={() => { if (recoveryEmployeeId) setRecoveryFields((all) => [...all, { ...defaultRecoveryFields }]) }}><IoAdd /> Add a debt recovery</Button>
                    {outstandingInventoryShortage > 0 ? (
                        <Button disabled={!recoveryEmployeeId} onClick={() => {
                            // recoveryMaxAmount is the cap handleRecoveryFieldChange already enforces.
                            if (recoveryEmployeeId) setRecoveryFields((all) => [...all, { ...defaultShortageRecoveryFields, recoveryMaxAmount: outstandingInventoryShortage }])
                        }}><IoAdd /> {`Add an inventory shortage recovery (${naira(outstandingInventoryShortage)} owed)`}</Button>
                    ) : null}
                </div>
                {!recoveryFields.length ? <Empty title='No recoveries added'>{recoveryEmployeeId ? 'Press Add a debt recovery for each payment.' : 'Choose the employee, then add each payment they made.'}</Empty> : null}
                {recoveryFields.map((field, index) => {
                    const pointChoices = (
                        <>
                            <option value=''>Choose the recovery point</option>
                            {Object.keys(payPoints).map((paypoint) => <option key={paypoint} value={paypoint}>{`${payPointAccounts[paypoint]}`}</option>)}
                            <option key='em001' value='Employee'>EMPLOYEE</option>
                            {!field.isInventoryShortage && (creditLeft > 0 || field.recoveryPoint === STAFF_CREDIT) ? <option value={STAFF_CREDIT}>{`STAFF CREDIT (${naira(creditLeft)} left)`}</option> : null}
                        </>
                    )
                    const transferTo = field.recoveryPoint === 'Employee' ? (
                        <Field label='Move the debt to'>
                            <select name='recoveryTransferId' value={field.recoveryTransferId} disabled={isView} onChange={(e) => handleRecoveryFieldChange({ index, e })}>
                                <option value=''>Choose the employee</option>
                                {activePeople.map(personOption)}
                            </select>
                        </Field>
                    ) : null
                    const receipt = field.recoveryPoint && field.recoveryPoint !== STAFF_CREDIT ? receiptBlock({
                        title: field.isInventoryShortage ? 'Recovery receipt' : 'Payment receipt',
                        src: field?.imgId ? fileSrc(field.imgId) : '',
                        viewLink: field?.viewLink,
                        file: imageUpload,
                        onPick: (e) => handleImageSelect(e),
                        onUpload: (e) => handleImageUpload(imageUpload, index, e),
                        uploadShown: !field.imgId && !!imageUpload,
                        removeShown: ((companyRecord?.status === 'admin' || companyRecord?.permissions?.includes('edit_payment_receipts')) && !!field.imgId) || !!imageUpload,
                        onRemove: (e) => { setImageUpload(null); if (field.imgId) handleImageDelete(field.imgId, index, e) },
                    }) : null
                    const remove = !isView ? <Button small variant='quiet' onClick={() => setRecoveryFields((all) => all.filter((ftrfield) => ftrfield !== field))}>Remove</Button> : null
                    const receiptNo = (
                        <Field label='Receipt number' hint={field.recoveryPoint === 'Employee' ? 'A move to another employee has no receipt.' : field.recoveryPoint === STAFF_CREDIT ? 'Paid from staff credit, so there is no receipt.' : undefined}>
                            <input name='recoveryReceipt' type='text' value={field.recoveryReceipt} disabled={field.recoveryPoint === 'Employee' || field.recoveryPoint === STAFF_CREDIT || !canEditReceipt} onChange={(e) => handleRecoveryFieldChange({ index, e })} />
                        </Field>
                    )
                    if (field.isInventoryShortage) {
                        return (
                            <section className='sx-record' key={index}>
                                <div className='sx-record-head'>
                                    <div><strong>Inventory shortage recovery</strong><span className='ux-note'>{`${naira(field.recoveryMaxAmount)} owed`}</span></div>
                                    {remove}
                                </div>
                                <div className='sx-fields'>
                                    {receiptNo}
                                    <Field label='Amount'><input name='recoveryAmount' type='number' value={cents(field.recoveryAmount)} disabled={isView} onChange={(e) => handleRecoveryFieldChange({ index, e })} /></Field>
                                    <Field label='Recovery point'><select name='recoveryPoint' value={field.recoveryPoint} disabled={isView} onChange={(e) => handleRecoveryFieldChange({ index, e })}>{pointChoices}</select></Field>
                                    {transferTo}
                                </div>
                                {receipt}
                            </section>
                        )
                    }
                    return (
                        <section className='sx-record' key={index}>
                            <div className='sx-record-head'>
                                <div><strong>Debt recovery</strong><span className='ux-note'>{field.recoverySales ? 'Debt chosen' : 'Choose which debt it pays'}</span></div>
                                {remove}
                            </div>
                            <div className='sx-fields'>
                                <Field label='Debt it pays' wide>
                                    <select name='recoverySales' value={field.recoverySales} disabled={isView} onChange={(e) => handleRecoveryFieldChange({ index, e })}>
                                        <option value=''>Choose the debt</option>
                                        {sales.map((sale) => {
                                            if (months[new Date(sale.postingDate).getMonth()] === recoveryMonth && String(new Date(sale.postingDate).getFullYear()) === String(recoveryYear)) {
                                                return sale.record.map((record, rIndex) => {
                                                    if (record.employeeId === recoveryEmployeeId && (Number(record.debt) + Number(record.shortage) - Number(record.debtRecovered || 0)) > 0) {
                                                        return <option key={`${sale.createdAt}-${rIndex}`} value={sale.createdAt}>{`${sale.postingDate} - ${Number(record.debtRecovered || 0) > 0 ? 'Remaining Debt' : 'Debt'}: ${'₦' + (Number(record.debt) + Number(record.shortage) - Number(record.debtRecovered || 0)).toLocaleString()}`}</option>
                                                    }
                                                    return undefined
                                                })
                                            }
                                            return undefined
                                        })}
                                        {employees.map((employee) => {
                                            if (employee.i_d === recoveryEmployeeId) {
                                                return employee.employeeDebtList?.map((empDebt, dIndex) => {
                                                    if (months[new Date(empDebt.postingDate).getMonth()] === recoveryMonth && String(new Date(empDebt.postingDate).getFullYear()) === String(recoveryYear)) {
                                                        return <option key={`${recoveryEmployeeId}-${dIndex}`} value={`${recoveryEmployeeId}-${dIndex}`}>{`${empDebt.postingDate} - ${Number(empDebt.debtRecovered || 0) > 0 ? 'Remaining Debt' : 'Debt'}: ${'₦' + (Number(empDebt.debtAmount) - Number(empDebt.debtRecovered ? empDebt.debtRecovered : 0)).toLocaleString()}`}</option>
                                                    }
                                                    return undefined
                                                })
                                            }
                                            return undefined
                                        })}
                                    </select>
                                </Field>
                                {receiptNo}
                                <Field label='Amount' hint={!field.recoverySales ? 'Choose the debt first.' : undefined}>
                                    <input name='recoveryAmount' type='number' value={cents(field.recoveryAmount)} disabled={!field.recoverySales || isView} onChange={(e) => handleRecoveryFieldChange({ index, e })} />
                                </Field>
                                <Field label='Reason'>
                                    <select name='recoveryReason' value={field.recoveryReason} disabled={!field.recoverySales || !canEditReceipt} onChange={(e) => handleRecoveryFieldChange({ index, e })}>
                                        <option value=''>Choose the reason</option>
                                        {recoveryReasons.map((reason) => <option key={reason.i_d} value={reason.i_d}>{reason.value}</option>)}
                                    </select>
                                </Field>
                                <Field label='Recovery point'><select name='recoveryPoint' value={field.recoveryPoint} disabled={isView} onChange={(e) => handleRecoveryFieldChange({ index, e })}>{pointChoices}</select></Field>
                                <Field label='Recovery location'>
                                    <select name='recoveryLocation' value={field.recoveryLocation} disabled={isView} onChange={(e) => handleRecoveryFieldChange({ index, e })}>
                                        <option value=''>Choose the location</option>
                                        {Object.keys(salesUnits).filter((unit) => unit).map((saleUnit) => <option key={saleUnit} value={saleUnit}>{saleUnit.toUpperCase()}</option>)}
                                    </select>
                                </Field>
                                {transferTo}
                                <Field label='Recovery date'><input name='recoveryDate' type='date' value={field.recoveryDate} disabled={isView} onChange={(e) => handleRecoveryFieldChange({ index, e })} /></Field>
                            </div>
                            {receipt}
                        </section>
                    )
                })}
            </SlideOver>
        )
    }

    const rentalPanel = () => {
        const label = curApproval ? (curApproval.approved ? rentalsStatus : (isApprover ? 'Approve request' : 'Request approval')) : (postsNow ? 'Post rental' : 'Request approval')
        const ready = rentalFields.paymentAmount && rentalFields.expectedPayment
        const pointChoices = Object.keys(payPoints)
            // Only payment methods assigned to Rental Sales in Settings.
            .filter((payPoint) => { const m = paymentMethods.find((mm) => mm.name === payPoint); return !Array.isArray(m?.modules) || m.modules.includes('rentalSales') })
            .filter((payPoint) => isView || !['moniepoint1', 'moniepoint3'].includes(payPoint))
        return (
            <SlideOver
                wide
                className='salesx-panel'
                title={curRent ? `Rent for ${curRent.rentalSpace || 'a space'}, ${curRent.paymentMonth || ''}`.trim() : curApproval ? 'Rental payment request' : 'Record a rental payment'}
                subtitle={curRent ? `Paid ${getDate(curRent.paymentDate || curRent.postingDate)} by ${curRent.receivedFrom || 'the tenant'}` : 'Last month\'s balance for the space comes in as previous debt.'}
                footer={(!isView || curApproval !== null) ? (
                    <div className='sx-foot'>
                        <Button variant='primary' disabled={!ready} title={ready ? undefined : 'Enter the rent and the payment first'} onClick={postRental}>{label}</Button>
                        {progressNote(rentalPostingProgress)}
                    </div>
                ) : progressNote(rentalPostingProgress)}
                onClose={closePanel}
            >
                {requestNote}
                {curRent?.reversed ? (
                    <Notice title='Reversed'>{`Reversed ${new Date(curRent.reversed.at).toLocaleString()} by ${who(curRent.reversed.by) || curRent.reversed.by || 'an admin'}: ${curRent.reversed.reason || 'no reason given'}. It had ${naira(curRent.reversedRecord?.paymentAmount)} paid of ${naira(curRent.reversedRecord?.expectedPayment)}. Its entries were reversed, so it no longer counts anywhere.`}</Notice>
                ) : null}
                <div className='sx-buttons'>
                    {isView && curRent ? <Button onClick={() => setShowReceipt(true)}><IoReceiptOutline /> Print rental receipt</Button> : null}
                    {curRent && admin && !saleEmployee && !curRent.reversed ? <Button variant='danger' onClick={() => setAsking({ kind: 'rental', item: curRent })}>Reverse rental payment</Button> : null}
                    {curApproval && mayRemoveRequest ? <Button variant='danger' onClick={() => setAsking({ kind: 'request', item: curApproval, section: 'postrentals' })}>Delete request</Button> : null}
                </div>
                <div className='sx-fields'>
                    <Field label='Payment date'>
                        <input name='paymentDate' type='date' value={rentalFields.paymentDate} max={today()} disabled={isView} onChange={(e) => {
                            if (new Date(e.target.value) <= new Date()) handleRentalFieldChange(e)
                            else { setAlertState('error'); setAlert('You cannot set the payment date in the future!'); setAlertTimeout(5000) }
                        }} />
                    </Field>
                    <Field label='Rental space'>
                        <select name='rentalSpace' value={rentalFields.rentalSpace} disabled={isView} onChange={handleRentalFieldChange}>
                            <option value=''>Choose the space</option>
                            {rentalSpaces.map((space) => <option key={space}>{space}</option>)}
                        </select>
                    </Field>
                    <Field label='For the month of'>
                        <select name='paymentMonth' value={rentalFields.paymentMonth} disabled={isView} onChange={handleRentalFieldChange}>
                            <option value=''>Choose the month</option>
                            {months.map((month) => <option key={month} value={month}>{month}</option>)}
                        </select>
                    </Field>
                    <Field label='Shop rent'><input name='rentalAmount' type='number' value={twoDp(rentalFields.rentalAmount)} disabled={isView} onChange={handleRentalFieldChange} /></Field>
                    <Field label='Previous debt' hint={"Last month's balance for this space."}><input name='rentalDebt' type='number' value={twoDp(rentalFields.rentalDebt)} disabled readOnly /></Field>
                    <Field label='Expected payment'><input name='expectedPayment' type='number' value={twoDp(rentalFields.expectedPayment)} disabled readOnly /></Field>
                    <Field label='Payment amount'><input name='paymentAmount' type='number' value={twoDp(rentalFields.paymentAmount)} disabled={isView} onChange={handleRentalFieldChange} /></Field>
                    <Field label='Balance remaining'><input name='balanceRemaining' type='number' value={twoDp(rentalFields.balanceRemaining)} disabled readOnly /></Field>
                    <Field label='Payment point'>
                        <select name='payPoint' value={rentalFields.payPoint} disabled={isView} onChange={handleRentalFieldChange}>
                            <option value=''>Choose the payment point</option>
                            {pointChoices.map((payPoint) => <option key={payPoint} value={payPoint}>{payPointAccounts[payPoint]}</option>)}
                        </select>
                    </Field>
                    <Field label='Receipt number' hint={!rentalFields?.payPoint && !isView ? 'Choose the payment point first.' : undefined}>
                        <input name='rentalReceipt' type='text' value={rentalFields?.rentalReceipt || ''} disabled={isView || !rentalFields?.payPoint} onChange={handleRentalFieldChange} />
                    </Field>
                    <Field label='Received from' wide><input name='receivedFrom' type='text' value={rentalFields.receivedFrom} disabled={isView} onChange={handleRentalFieldChange} /></Field>
                </div>
                {receiptBlock({
                    title: 'Rental receipt',
                    src: rentalFields?.imgId ? fileSrc(rentalFields.imgId) : '',
                    viewLink: rentalFields?.viewLink,
                    file: rentalReceiptUpload,
                    onPick: (e) => handleRentalReceiptSelect(e),
                    onUpload: () => handleRentalReceiptUpload(rentalReceiptUpload),
                    uploadShown: !!rentalReceiptUpload,
                    removeShown: (admin && !!rentalFields?.imgId) || !!rentalReceiptUpload,
                    onRemove: () => { setRentalReceiptUpload(null); if (rentalFields?.imgId) handleRentalReceiptDelete(rentalFields?.imgId) },
                })}
            </SlideOver>
        )
    }

    const reportsTab = () => (
        <div className='sx-reports'>
            <Card title='Sales report' description={`Every sales day from ${getDate(restricted ? new Date(clampFrom).toISOString().slice(0, 10) : saleFrom)} to ${getDate(restricted ? new Date(clampTo).toISOString().slice(0, 10) : saleTo)}${saleEmployee ? `, for ${who(saleEmployee)}` : ''}, as the Sales days tab shows them.`}>
                <div className='sx-fields'>
                    {reportDateFields}
                </div>
                {mayReport
                    ? <Button variant='primary' disabled={!(saleFrom && saleTo) || applying} onClick={() => { calculateReportSales(); if (saleTo && saleFrom) setShowReport(true) }}><IoDocumentTextOutline /> Print sales report</Button>
                    : <p className='ux-note'>Printing sales reports needs the export sales report permission. Ask a workspace admin.</p>}
            </Card>
            {staffDebt.on && tabKeys.includes('recovery') ? <Card title='Debt report' description='What each employee owed and paid back in a month, or one employee in detail.'>
                <div className='sx-fields'>
                    <Field label='Employee'>
                        <select value={debtAsk.employeeId} onChange={(e) => setDebtAsk((was) => ({ ...was, employeeId: e.target.value }))}>
                            <option value=''>Every employee</option>
                            {activePeople.map(personOption)}
                        </select>
                    </Field>
                    <Field label='Month'>
                        <select value={debtAsk.month} onChange={(e) => setDebtAsk((was) => ({ ...was, month: e.target.value }))}>
                            {months.map((month) => <option key={month}>{month}</option>)}
                        </select>
                    </Field>
                    <Field label='Year'>
                        <select value={debtAsk.year} onChange={(e) => setDebtAsk((was) => ({ ...was, year: e.target.value }))}>
                            {years.map((year) => <option key={year}>{year}</option>)}
                        </select>
                    </Field>
                </div>
                {mayReport
                    ? <Button variant='primary' onClick={() => setShowDebtReport(true)}><IoDocumentTextOutline /> Print debt report</Button>
                    : <p className='ux-note'>Printing debt reports needs the export sales report permission. Ask a workspace admin.</p>}
            </Card> : null}
            {mayDocs ? <SalesPartnerReports onOpenRef={(number) => { setDocAsk(number); changeView('documents') }} /> : null}
        </div>
    )

    const keepInView = (val) => {
        if (!restricted) return val
        if (val < viewDays.dayStart) return viewDays.dayStart
        if (val > viewDays.today) return viewDays.today
        return val
    }
    const dateInputs = (from, to, onFrom, onTo) => (
        <>
            <Field label='From'>
                <input name='salesfrom' type='date' value={from} disabled={!allowBacklogs}
                    min={restricted ? viewDays.dayStart : undefined} max={restricted ? viewDays.today : undefined}
                    onChange={(e) => onFrom(keepInView(e.target.value))} />
            </Field>
            <Field label='To'>
                <input name='salesto' type='date' value={to} disabled={!allowBacklogs}
                    min={restricted ? viewDays.dayStart : undefined} max={restricted ? viewDays.today : undefined}
                    onChange={(e) => onTo(keepInView(e.target.value))} />
            </Field>
        </>
    )
    // The report card prints at once, so its dates apply as they change. The
    // page holds only recent sales, so an earlier date loads the older days
    // before Print is allowed.
    const [applying, runApplying] = useApplying()
    const reportDateFields = dateInputs(saleFrom, saleTo,
        (val) => { setSaleFrom(val); setSaleEmployee(''); runApplying(() => loadFrom('sales', val)) },
        (val) => { setSaleTo(val); setSaleEmployee('') })

    // The list's dates, sales person and status wait for Apply filters.
    const filterDraft = useDraft({ from: saleFrom, to: saleTo, employee: saleEmployee, state: stateFilter })
    const applyFilters = () => runApplying(async () => {
        const { from, to, employee, state } = filterDraft.draft
        if (from && to && from > to) {
            setAlertState('error'); setAlert('The From date is after the To date. Pick a From date on or before the To date.'); setAlertTimeout(5000)
            return
        }
        await loadFrom('sales', from)
        setSaleFrom(from)
        setSaleTo(to)
        setSaleEmployee(employee)
        setStateFilter(state)
    })
    const clearFilters = () => { setQuery(''); setStateFilter(''); setSaleEmployee('') }

    const stats = view === 'sales' ? (
        <div className='ux-stats'>
            <Stat label='Sales in these dates' value={naira(sum(posted, 'total'))} note={countOf(posted.length, 'sales day', 'sales days')} />
            <Stat label='Bank and cash' value={naira(sum(posted, 'bank') + sum(posted, 'cash'))} note={`Bank ${naira(sum(posted, 'bank'))}, cash ${naira(sum(posted, 'cash'))}`} />
            {staffDebt.on && (staffDebt.shown || sum(posted, 'debts') > 0) ? <Stat label='Debts still owed' value={naira(sum(posted, 'debts'))} tone={sum(posted, 'debts') > 0 ? 'warn' : ''} note={`Recovered ${naira(sum(posted, 'recovered'))}`} onOpen={recoveryVal || admin ? () => changeView('recovery') : undefined} openLabel='Go to debt recovery' /> : null}
            <Stat label='Requests' value={countOf(waitingIn.sales, 'waiting', 'waiting')} tone={waitingIn.sales ? 'warn' : ''} note={approvedIn.sales ? `${approvedIn.sales} approved, not yet posted` : 'Sales and products for approval'} onOpen={waitingIn.sales || approvedIn.sales ? () => { setStateFilter(waitingIn.sales ? 'waiting' : 'approved'); setFiltersOpen(true) } : undefined} openLabel='Show the requests' />
        </div>
    ) : view === 'rentals' ? (
        <div className='ux-stats'>
            <Stat label='Rent collected' value={naira(sum(rentRows.filter((row) => !row.request), 'paid'))} note={countOf(rentRows.filter((row) => !row.request).length, 'payment', 'payments')} />
            <Stat label='Rent expected' value={naira(sum(rentRows.filter((row) => !row.request), 'expected'))} />
            <Stat label='Balance owed' value={naira(sum(rentRows.filter((row) => !row.request), 'balance'))} tone={sum(rentRows.filter((row) => !row.request), 'balance') > 0 ? 'warn' : ''} />
            <Stat label='Requests' value={countOf(waitingIn.rentals, 'waiting', 'waiting')} tone={waitingIn.rentals ? 'warn' : ''} note={approvedIn.rentals ? `${approvedIn.rentals} approved, not yet posted` : 'Rentals for approval'} onOpen={waitingIn.rentals || approvedIn.rentals ? () => { setStateFilter(waitingIn.rentals ? 'waiting' : 'approved'); setFiltersOpen(true) } : undefined} openLabel='Show the requests' />
        </div>
    ) : view === 'recovery' ? (
        <div className='ux-stats'>
            <Stat label='Recovery requests' value={String(recoveryRows.length)} note='In these dates' />
            <Stat label='Waiting for approval' value={String(waitingIn.recovery)} tone={waitingIn.recovery ? 'warn' : ''} onOpen={waitingIn.recovery ? () => { setStateFilter('waiting'); setFiltersOpen(true) } : undefined} openLabel='Show the waiting requests' />
            <Stat label='Approved, not posted' value={String(approvedIn.recovery)} onOpen={approvedIn.recovery ? () => { setStateFilter('approved'); setFiltersOpen(true) } : undefined} openLabel='Show the approved requests' />
            <Stat label='Amount asked for' value={naira(sum(recoveryRows, 'amount'))} />
        </div>
    ) : null

    const newButton = {
        sales: <Button variant='primary' onClick={() => startNew('sales')}><IoAdd /> {!isView && !curApproval && fields.length ? 'Go back to the sales day' : 'Post a sales day'}</Button>,
        rentals: <Button variant='primary' onClick={() => startNew('rentals')}><IoAdd /> Record a rental payment</Button>,
        recovery: <Button variant='primary' onClick={() => startNew('recovery')}><IoAdd /> Recover a debt</Button>,
    }[view]

    return (
        <main className='ux salesx'>
            <SectionHead
                title='Sales'
                description={view === 'documents' ? 'Quotes, sales orders and invoices for customers, the same ones Customers and Vendors keeps.'
                    : `${countOf(posted.length, 'sales day', 'sales days')} from ${getDate(saleFrom)} to ${getDate(saleTo)}, ${naira(sum(posted, 'total'))} sold.`}
                actions={(
                    <>
                        {glLocation.state?.from && new URLSearchParams(glLocation.search).get('openGlSource') ? <Button onClick={() => window.history.back()}><IoArrowBack /> Back to {glLocation.state.from}</Button> : null}
                        {hasTill ? <Button onClick={handleSyncOfflineSales} disabled={isSyncing} title='Send sales saved on this device while it was offline'><IoCloudUploadOutline /> {isSyncing ? 'Sending...' : 'Send offline sales'}</Button> : null}
                        {listing && mayReport ? <Button disabled={!shownRows.length} onClick={() => setExporting(true)}><IoDownloadOutline /> Export</Button> : null}
                        {view === 'sales' && mayReport ? <Button onClick={() => { calculateReportSales(); if (saleTo && saleFrom) setShowReport(true) }}><IoDocumentTextOutline /> Print sales report</Button> : null}
                        {newButton || null}
                    </>
                )}
            />

            {(autoPostRunning || autoPostLog.length > 0) ? (
                <Card
                    className='sx-auto'
                    title={`Automatic sales posting: ${autoPostRunning ? 'running' : 'stopped'}`}
                    description='Posts each day the Session Manager has closed, one step at a time.'
                    actions={autoPostRunning ? <Button small onClick={() => {
                        window.localStorage.removeItem('auto-sales')
                        autoPostStopRef.current = true
                        setAutoPostSales(false)
                        appendAutoPostLog('Automatic sales posting stop requested. The current step will finish before stopping.', 'info')
                    }}>Stop after this step</Button> : null}
                >
                    <ol className='sx-auto-log'>
                        {autoPostLog.map((log) => (
                            <li key={log.createdAt} className={`is-${log.state || 'info'}`}>
                                <span>{new Date(log.createdAt).toLocaleTimeString()}</span>
                                <p>{log.message}</p>
                            </li>
                        ))}
                    </ol>
                </Card>
            ) : null}

            {stats}

            <WaitingApprovals
                inKit
                module='sales'
                moduleName='Sales'
                groups={[
                    { key: 'sales', sections: ['postsales'], one: 'sales day', many: 'sales days', open: 'Open the next sales day' },
                    { key: 'products', sections: ['addsalesproduct'], one: 'product added to a posted day', many: 'products added to posted days', open: 'Open the next added product' },
                    { key: 'rentals', sections: ['postrentals'], one: 'rental', many: 'rentals', open: 'Open the next rental' },
                    ...(staffDebt.on ? [{ key: 'recovery', sections: ['postrecovery'], one: 'debt recovery', many: 'debt recoveries', open: 'Open the next recovery' }] : []),
                ]}
            />
            <div className='sx-dates-panel'>
                <ApprovalDatesPanel sections={[
                    { label: 'Sales', pending: salesApprovals, approved: salesApproved },
                    { label: 'Rentals', pending: rentalsApprovals, approved: rentalsApproved },
                    ...(staffDebt.on ? [{ label: 'Debt Recovery', pending: recoveryApprovals, approved: recoveryApproved }] : []),
                ]} />
            </div>

            <Tabs label='Sales sections' items={tabs} value={view} onChange={changeView} />

            {listing ? (
                <>
                    <div className='ux-toolbar'>
                        <SearchBox label={view === 'rentals' ? 'Search by space, month or tenant' : view === 'recovery' ? 'Search by employee or month' : 'Search by date or record'} value={query} onChange={(event) => setQuery(event.target.value)} />
                        {dateInputs(filterDraft.draft.from, filterDraft.draft.to, (val) => filterDraft.set('from', val), (val) => filterDraft.set('to', val))}
                        {view === 'sales' && admin ? (
                            <Field label='Sales person'>
                                <select name='employeeId' value={filterDraft.draft.employee} onChange={(e) => filterDraft.set('employee', e.target.value)}>
                                    <option value=''>Everyone</option>
                                    {employees.filter((fltemp) => !fltemp.dismissalDate || new Date(fltemp.dismissalDate).getTime() >= new Date(filterDraft.draft.from).getTime()).map(personOption)}
                                </select>
                            </Field>
                        ) : null}
                        <Button aria-expanded={filtersOpen} onClick={() => setFiltersOpen(!filtersOpen)}><IoFunnelOutline /> Filters</Button>
                        <SortSelect label='Sort the list' columns={columnsOf[view]} sort={sort} onSort={setSort} />
                        <ApplyFilters changed={filterDraft.changed} busy={applying} onApply={applyFilters} clearable={narrowed || !!saleEmployee} onClear={clearFilters} />
                        <span className='ux-count' role='status'>{`${countOf(shownRows.length, 'row', 'rows')} of ${tabRows.length}`}</span>
                    </div>
                    {filtersOpen ? (
                        <div className='ux-filters'>
                            <Field label='Status'>
                                <select value={filterDraft.draft.state} onChange={(e) => filterDraft.set('state', e.target.value)}>
                                    <option value=''>Any</option>
                                    {Object.values(STATES).filter((state) => view !== 'recovery' || state.key !== 'posted').map((state) => <option key={state.key} value={state.key}>{state.label}</option>)}
                                </select>
                            </Field>
                        </div>
                    ) : null}
                    {saleEmployee && view === 'sales' ? <p className='ux-note sx-note'>{`Every sale by ${who(saleEmployee)} in these dates, put together as one record.`}</p> : null}
                    {view === 'recovery' ? <p className='ux-note sx-note'>Posted recoveries show on each sales day and in the debt report. Requests waiting or approved are listed here.</p> : null}
                    {view === 'sales' && reversedShown.length ? (
                        <details className='ux-card sx-reversed'>
                            <summary>{`Reversed sales days in these dates (${reversedShown.length})`}</summary>
                            <div className='ux-table-room'>
                                <table className='ux-table'>
                                    <thead><tr><th>Sales day</th><th>Document</th><th>Reversed</th><th>By</th><th>Why</th>{staffDebt.on ? <th className='is-number'>Debt it held</th> : null}</tr></thead>
                                    <tbody>{reversedShown.map((sale) => (
                                        <tr key={String(sale._id || sale.createdAt)}>
                                            <td data-label='Sales day'>{getDate(sale.postingDate)}</td>
                                            <td data-label='Document'>{sale.documentNo ? <button type='button' className='ux-row-button' onClick={() => handleViewClick(sale)}>{sale.documentNo}</button> : '-'}</td>
                                            <td data-label='Reversed'>{sale.reversed?.at ? new Date(sale.reversed.at).toLocaleString() : '-'}</td>
                                            <td data-label='By'>{sale.reversed?.by ? who(sale.reversed.by) : '-'}</td>
                                            <td data-label='Why'>{sale.reversed?.reason || '-'}</td>
                                            {staffDebt.on ? <td data-label='Debt it held' className='is-number'>{naira(sale.reversedTotals?.totalDebt || 0)}</td> : null}
                                        </tr>
                                    ))}</tbody>
                                </table>
                            </div>
                        </details>
                    ) : null}
                    <Card flush>
                        {shownRows.length ? (
                            <Paged rows={shownRows} label={view === 'sales' ? 'sales days' : view === 'rentals' ? 'rental payments' : 'requests'} keepAs={`sales-${view}`} resetKey={`${view}|${query}|${stateFilter}|${saleFrom}|${saleTo}|${saleEmployee}|${sort.key}${sort.down}`}>{(page) => (
                                <table className='ux-table'>
                                    <thead><tr>{columnsOf[view].map((column) => <SortHeading key={column.key} column={column} sort={sort} onSort={setSort} className={column.number ? 'is-number' : undefined} />)}</tr></thead>
                                    <tbody>
                                        {page.map((row) => (
                                            <tr key={row.key} className={`is-link${currentKey === row.key ? ' is-current' : ''}`} onClick={() => openRow(row)}>
                                                {columnsOf[view].map((column, cIndex) => (
                                                    <td key={column.key} data-label={column.label} className={column.number ? 'is-number' : column.date ? 'ux-date' : undefined}>
                                                        {cIndex === 0 ? <button type='button' className='ux-row-button'>{cell(column, row)}</button> : cell(column, row)}
                                                    </td>
                                                ))}
                                            </tr>
                                        ))}
                                    </tbody>
                                </table>
                            )}</Paged>
                        ) : (
                            <Empty title={tabRows.length ? 'Nothing matches' : view === 'sales' ? 'No sales days in these dates' : view === 'rentals' ? 'No rental payments in these dates' : 'No recovery requests in these dates'}>
                                {narrowed ? <Button small onClick={() => { setQuery(''); setStateFilter('') }}>Clear the search and filters</Button>
                                    : restricted ? 'You can see the current business day only.' : 'Set an earlier From date to see older ones.'}
                            </Empty>
                        )}
                    </Card>
                </>
            ) : null}
            {view === 'documents' && mayDocs ? <SalesDocuments askRef={docAsk} onAsked={() => setDocAsk('')} /> : null}
            {view === 'reports' ? reportsTab() : null}

            {panel === 'sales' && !showReport && !productAdd ? salesPanel() : null}
            {panel === 'rentals' && !showReceipt ? rentalPanel() : null}
            {panel === 'recovery' && !showDebtReport ? recoveryPanel() : null}

            {asking?.kind === 'reverse' ? (
                <Dialog title={`Reverse the sales day ${getDate(asking.item.postingDate)}?`} onClose={() => setAsking(null)} onSubmit={() => { const sale = asking.item; const why = asking.reason || ''; setAsking(null); deleteSales(sale, true, why) }} footer={<><Button onClick={() => setAsking(null)}>Keep it</Button><Button variant='danger' type='submit'>Reverse sales day</Button></>}>
                    <p>Reversing entries are posted for everything this day posted, and the day can be posted again. The record is kept, marked reversed, with what it held. A day with money already paid back against it cannot be reversed; correct the session instead.</p>
                    <Field label='Why it is reversed'>
                        <textarea className='ux-input' rows={3} maxLength={500} value={asking.reason || ''} onChange={(e) => setAsking({ ...asking, reason: e.target.value })} placeholder='For example: posted before the sessions were corrected' />
                    </Field>
                </Dialog>
            ) : null}
            {asking?.kind === 'rental' ? (
                <Dialog title='Reverse this rental payment?' onClose={() => setAsking(null)} onSubmit={() => { const rent = asking.item; const why = (asking.reason || '').trim(); if (why.length < 3) return; setAsking(null); reverseRental(rent, why) }} footer={<><Button onClick={() => setAsking(null)}>Keep it</Button><Button variant='danger' type='submit' disabled={(asking.reason || '').trim().length < 3}>Reverse rental payment</Button></>}>
                    <p>{`${asking.item.rentalSpace || 'The space'}, ${asking.item.paymentMonth || ''}, ${naira(asking.item.paymentAmount)}. Reversing entries are posted for everything it put in the books. The record stays, marked Reversed, with what it held. Record the payment again if it was entered wrongly.`}</p>
                    <Field label='Why it is reversed'>
                        <textarea className='ux-input' rows={3} maxLength={500} value={asking.reason || ''} onChange={(e) => setAsking({ ...asking, reason: e.target.value })} placeholder='For example: entered twice' />
                    </Field>
                </Dialog>
            ) : null}
            {asking?.kind === 'request' ? (
                <Dialog title='Delete this request?' onClose={() => setAsking(null)} onSubmit={confirmRemoveRequest} footer={<><Button onClick={() => setAsking(null)}>Keep it</Button><Button variant='danger' type='submit'>Delete request</Button></>}>
                    <p>{`The request for ${getDate(asking.item.postingDate)} goes, and nothing from it is posted. This cannot be undone.`}</p>
                </Dialog>
            ) : null}

            {exporting ? <SheetExport title={`Export ${(tabLabel[view] || '').toLowerCase()}`} file={today()} choices={exportChoices} onClose={() => setExporting(false)} /> : null}
            <PaymentReceiptsModal open={showReceiptsModal} onClose={() => setShowReceiptsModal(false)} paymentReceipts={paymentReceipts} />
            {showApprovalBox ? <ApprovalBox
                onClose={() => {
                    setShowApprovalBox(false)
                    setApprovalStatus(false)
                    setApprovalMessage('')
                    setAddingProducts(false)
                    setPostingRecovery(false)
                }}
                module={'sales'}
                section={productAdd ? 'addSalesProduct' : `post${salesOpts}`}
                postApprovalUpdate={() => {
                    if (productAdd) postApprovalUpdate(company, 'sales', 'addSalesProduct', curSale.approval)
                    else postApprovalUpdate(company, 'sales', `post${salesOpts}`, curApproval)
                }}
            /> : null}
            {showReport ? <SalesReport
                reportSales={reportSales}
                reportDebts={calculateDebtReport()}
                multiple={isMultiple}
                setShowReport={(value) => {
                    setShowReport(value)
                    if (!saleEmployee) {
                        setReportSales(null)
                        // The dates' report is shown as a made-up sales day; it is not a record to keep open.
                        if (curSale && !curSale._id) { clearSalesDay(); setPanel(null) }
                    }
                }}
                fromDate={restricted ? (new Date(saleFrom).getTime() < new Date(viewDays.dayStart).getTime() ? viewDays.dayStart : saleFrom) : saleFrom}
                toDate={restricted ? (new Date(saleTo).getTime() > new Date(viewDays.today).getTime() ? viewDays.today : saleTo) : saleTo}
            /> : null}
            {showDebtReport ? <DebtReport
                reportDebts={calculateDebtReport(debtAsk)}
                multiple={debtAsk.employeeId === ''}
                setShowDebtReport={(value) => setShowDebtReport(value)}
                recoveryEmployeeId={debtAsk.employeeId}
                recoveryMonth={debtAsk.month}
                recoveryYear={debtAsk.year}
            /> : null}
            {showReceipt ? <RentalReceipt
                rentalSale={curRent}
                month={months[new Date(Date.now()).getMonth()]}
                setShowReceipt={(value) => setShowReceipt(value)}
            /> : null}
            {actionMessage ? <Notify
                notifyMessage={alert}
                notifyState={alertState}
                timeout={alertTimeout}
                actionMessage={actionMessage}
                action={() => {
                    setActionMessage('Calculating...')
                    acceptSalesDebt()
                }}
            /> : null}
            {productAdd ? <AddProduct
                companyRecord={companyRecord}
                centralCompany={centralCompany}
                products={products}
                productAdd={productAdd}
                setProductAdd={setProductAdd}
                uoms={uoms}
                categories={categories}
                wrhs={wrhs}
                isProductView={isProductView}
                curSale={curSale}
                setIsProductView={setIsProductView}
                handleProductSales={handleProductSales}
                salesEntries={salesEntries}
                setSalesEntries={setSalesEntries}
                fields={fields}
                getDate={getDate}
                addingProducts={addingProducts}
                setAddingProducts={setAddingProducts}
                setPostedProducts={setPostedProducts}
                runApprovalWorkFlow={runApprovalWorkFlow}
                isProductApprover={isProductApprover}
            /> : null}
        </main>
    )
}

/** One sales point's takings by payment point; a typed row also splits off the kitchen's share. */
const SalesEntry = ({ salesUnits, salesUnit, payPointAccounts, field, index, handleFieldChange, isView }) => {
    const [open, setOpen] = useState(false)
    const [salesAmount, setSalesAmount] = useState(0)
    const [kitchenSalesAmount, setKitchenSalesAmount] = useState(0)
    useEffect(() => {
        var sum = 0
        // A unit added in Settings after this sale was entered is not on its lines.
        Object.keys(field?.[salesUnit] || {}).forEach((payPoint) => {
            sum += Number(field[salesUnit][payPoint])
        })
        setSalesAmount(sum)

        if (field.isSplit) {
            var kitchenSum = 0
            Object.keys((field?.[`Kitchen-${salesUnit}`] || [])).forEach((payPoint) => {
                kitchenSum += Number(field?.[`Kitchen-${salesUnit}`]?.[payPoint] || 0)
            })
            setKitchenSalesAmount(kitchenSum)
        }
    }, [field, salesUnit])
    const locked = isView || field.isAccommodation || field.isKitchen || field.isSession
    return (
        <div className='sx-unit'>
            <button type='button' className='sx-unit-head' aria-expanded={open} onClick={() => setOpen(!open)}>
                <strong>{salesUnit.toUpperCase()}</strong>
                <span>{`Sales here ${Number(salesAmount).toLocaleString()}`}</span>
                {kitchenSalesAmount > 0 ? <span>{`Kitchen ${Number(kitchenSalesAmount).toLocaleString()}`}</span> : null}
                <span className='sx-unit-toggle'>{open ? <IoChevronUp aria-hidden='true' /> : <IoChevronDown aria-hidden='true' />}{open ? 'Hide pay points' : 'Show pay points'}</span>
            </button>
            {open ? (
                <div className='sx-fields'>
                    {Object.keys(salesUnits[salesUnit]).map((payPoint) => (field?.isSplit ? (
                        <div className='sx-split' key={payPoint}>
                            <Field label={`(${salesUnit}) ${payPointAccounts[payPoint]}`}>
                                <input name={salesUnit} category={payPoint} type='number' value={cents(field[salesUnit]?.[payPoint]) ?? ''} disabled={locked} onChange={(e) => handleFieldChange({ index, e })} />
                            </Field>
                            <Field label={`(Kitchen) ${payPointAccounts[payPoint]}`}>
                                <input name={`Kitchen-${salesUnit}`} category={payPoint} type='number' value={cents(field[`Kitchen-${salesUnit}`]?.[payPoint]) || ''} disabled={locked} onChange={(e) => handleFieldChange({ index, e })} />
                            </Field>
                        </div>
                    ) : (
                        <Field key={payPoint} label={payPointAccounts[payPoint]}>
                            <input name={salesUnit} category={payPoint} type='number' value={cents(field[salesUnit]?.[payPoint]) ?? ''} disabled={locked} onChange={(e) => handleFieldChange({ index, e })} />
                        </Field>
                    )))}
                </div>
            ) : null}
        </div>
    )
}

export default withPlace(Sales)


/** The products sold on a posted sales day, added for approval or looked at once posted. */
const AddProduct = ({
    products, productAdd, setProductAdd, categories, uoms, wrhs, isProductView, curSale,
    setIsProductView, handleProductSales, salesEntries, setSalesEntries, fields,
    getDate, companyRecord, centralCompany, addingProducts, setAddingProducts, setPostedProducts,
    runApprovalWorkFlow, isProductApprover
}) => {
    const [category, setCategory] = useState('all')
    const [wrh, setWrh] = useState(isProductView ? Object.keys(salesEntries)[0] : (wrhs.find(sellsNow)?.name || 'default'))
    const [totalSalesAmount, setTotalSalesAmount] = useState(0)
    const [totalAmount, setTotalAmount] = useState(0)
    const targetRef = useRef(null)

    const printToPDF = () => {
        const element = targetRef.current;
        const options = {
            margin: 0.1,
            filename: `PRODUCT SALES DETAILS ${getDate(curSale.postingDate)}.pdf`,
            image: { type: 'jpeg', quality: 0.98 },
            html2canvas: { scale: 2, useCORS: true },
            jsPDF: { unit: 'in', format: 'A4', orientation: 'portrait' }
        };
        return withReportAddress(element, { location: wrh }, 'Product Sales Details', () => html2pdf().set(options).from(element).save());
    };

    const tillProducts = useTillProducts(products)
    const blankEntries = () => [...tillProducts].map((product, index) => {
        const uom1 = uoms.filter((uom) => uom.code === product.purchaseUom)
        return {
            productId: product.i_d,
            index: index,
            name: product.name,
            category: product.category,
            quantity: '',
            baseQuantity: 0,
            salesUom: product.salesUom,
            baseUom: uom1[0]?.base,
            costPrice: Number(product.costPrice),
            salesPrice: product.salesPrice,
            vipPrice: product.vipPrice,
            totalSales: '',
            entryType: 'Sales',
            documentType: 'Shipment'
        }
    })

    const resetSalesEntries = () => {
        const allEntries = {}
        const wrhEntries = blankEntries()
        wrhs.forEach((wh) => {
            if (sellsNow(wh)) allEntries[wh.name] = [...wrhEntries]
        })
        setSalesEntries(allEntries)
    }

    const setApprovalEntries = (approval) => {
        const allEntries = {}
        const wrhEntries = blankEntries()
        wrhs.forEach((wh) => {
            if (soldFrom(wh)) {
                if (approval.data[wh.name]) {
                    allEntries[wh.name] = approval.data[wh.name]
                } else if (approval.data[wh.name]?.length && approval.message) {
                    allEntries[wh.name] = approval.data[wh.name]
                } else {
                    allEntries[wh.name] = [...wrhEntries]
                }
            }
        })
        setSalesEntries(allEntries)
    }

    useEffect(() => {
        setAddingProducts(false)
        if (!isProductView) {
            if (curSale !== null && localStorage.getItem(`sales-${curSale?.createdAt}`)) {
                if (!curSale.approval) {
                    setSalesEntries(JSON.parse(localStorage.getItem(`sales-${curSale.createdAt}`)))
                } else {
                    setApprovalEntries(curSale.approval)
                }
            } else if (!localStorage.getItem(`sales-${curSale?.createdAt}`)) {
                if (!curSale.approval) {
                    resetSalesEntries()
                } else {
                    setApprovalEntries(curSale.approval)
                }
            }
        }
        // Runs once when the screen opens; the helpers it calls are remade on every
        // render.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [])

    useEffect(() => {
        var allAmount = 0
        Object.keys(salesEntries).forEach((wh) => {
            salesEntries[wh].forEach((entry) => {
                if (entry.totalSales) allAmount += Number(entry.totalSales)
            })
        })
        setTotalAmount(allAmount)
        if (curSale !== null) {
            const { totalCashSales, totalDebt, record, totalShortage, totalBankSales } = (curSale || {})
            var accommodationAmount = 0
            let sessionSalesAmount = 0
            record.forEach((saleRecord) => {
                if (saleRecord.salesPoint === 'accomodation') {
                    accommodationAmount += Number(saleRecord.totalSales)
                }
                if (saleRecord.isSession) {
                    sessionSalesAmount += Number(saleRecord.cashSales) + Number(saleRecord.bankSales) + Number(saleRecord.debt) + Number(saleRecord.shortage)
                    if (!isProductView) {
                        sessionSalesAmount -= (Number(saleRecord.unAccountedSales ? saleRecord.unAccountedSales : 0) + Number(saleRecord.shortage))
                    }
                }
            })
            let saleAmount = Number(totalCashSales) + Number(totalBankSales) + Number(totalDebt) + Number(totalShortage) + movedOf(record) - accommodationAmount - sessionSalesAmount
            if (curSale.salesSessions && isProductView) {
                saleAmount += Number(sessionSalesAmount)
            }
            setTotalSalesAmount(saleAmount)
        } else {
            var totalCashSales = 0
            var totalDebt = 0
            var totalShortage = 0
            var totalBankSales = 0
            fields.forEach((field) => {
                totalCashSales += Number(field.cashSales)
                totalDebt += Number(field.debt)
                totalShortage += Number(field.shortage)
                totalBankSales += Number(field.bankSales)
            })
            setTotalSalesAmount(totalCashSales + totalBankSales + totalDebt + totalShortage)
        }
        if (isProductView) {
            setWrh(Object.keys(salesEntries)[0])
        }
        // Recomputes the totals from the entries. It sets state that the other
        // values it reads come from, so listing them could loop.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [salesEntries])

    const handleSalesUdpate = (e, index) => {
        const name = e.target.getAttribute('name')
        const value = e.target.value
        if (name) {
            if (name === 'quantity') {
                const uom2 = uoms.filter((uom) => uom.code === salesEntries[wrh][index].salesUom)
                const originalEntries = structuredClone({ salesEntries })
                var updatedWrh = [...salesEntries[wrh]]
                updatedWrh[index][name] = Number(value)
                updatedWrh[index].baseQuantity = Number(value) * Number(uom2[0]?.multiple)
                if (wrh === 'vip') {
                    updatedWrh[index].totalSales = updatedWrh[index].baseQuantity * (Number(updatedWrh[index].vipPrice) || Number(updatedWrh[index].salesPrice))
                } else if (wrh === 'kitchen') {
                    updatedWrh[index].totalVipSales = updatedWrh[index].baseQuantity * (Number(updatedWrh[index].vipPrice) || Number(updatedWrh[index].salesPrice))
                    updatedWrh[index].totalSales = updatedWrh[index].baseQuantity * Number(updatedWrh[index].salesPrice)
                } else {
                    updatedWrh[index].totalSales = updatedWrh[index].baseQuantity * Number(updatedWrh[index].salesPrice)
                }
                setSalesEntries({ ...(originalEntries.salesEntries), [wrh]: updatedWrh })
            } else {
                const originalEntries = structuredClone({ salesEntries })
                updatedWrh = [...salesEntries[wrh]]
                updatedWrh[index][name] = Number(value)
                setSalesEntries({ ...(originalEntries.salesEntries), [wrh]: updatedWrh })
            }
        }
    }

    const close = () => {
        setPostedProducts([])
        setIsProductView(false)
        setProductAdd(false)
        if (!isProductView && curSale !== null && [undefined, null].includes(curSale.approval)) {
            // What was typed waits on this device until the day is opened again.
            localStorage.setItem(`sales-${curSale.createdAt}`, JSON.stringify(salesEntries))
        }
        setSalesEntries({})
    }
    // A request already sent cannot be changed here, only one sent back can.
    const lockedRequest = !curSale?.approval?.message && curSale?.approval !== undefined
    const remaining = Number(totalSalesAmount) - Math.abs(Number(totalAmount))
    const place = wrhs.find((wh) => wh.name === wrh)
    const shown = (salesEntries[wrh] || []).filter((flent) => {
        if (!(flent.salesPrice || flent.vipPrice)) return false
        if (category === 'all') return !!place?.productCategories?.includes(flent.category)
        return flent.category === category
    }).sort((a, b) => parseInt(String(a.productId).replace('PD', ''), 10) - parseInt(String(b.productId).replace('PD', ''), 10))
    const placeTotal = (salesEntries[wrh] || []).reduce((sum, entry) => sum + Math.abs(Number(entry.totalSales || 0)), 0)
    const saveLabel = curSale?.approval?.approved ? (curSale === null ? 'Add and post' : 'Save') : (isProductApprover ? 'Approve request' : 'Request approval')

    return (
        <SlideOver
            wide
            className='salesx-panel'
            title={`Products sold on ${getDate(curSale?.postingDate)}`}
            subtitle={isProductView ? 'As posted with the sales day.' : 'Enter what was sold from each place, so stock comes down to match the day\'s sales.'}
            footer={(
                <div className='sx-foot'>
                    {!isProductView ? <Button variant='primary' disabled={addingProducts} onClick={() => { if (!addingProducts) { setAddingProducts(true); handleProductSales() } }}>{addingProducts ? 'Working...' : saveLabel}</Button> : null}
                    <Button onClick={close}>{isProductView ? 'Close' : 'Close and keep what I typed'}</Button>
                </div>
            )}
            onClose={close}
        >
            <div className='sx-buttons'>
                {(!isProductView || (curSale.approval?.message && curSale.approval !== undefined)) ? <Button onClick={resetSalesEntries}>Clear every quantity</Button> : null}
                {(companyRecord?.status === 'admin' || companyRecord?.permissions.includes('export_sales_report')) && isProductView ? <Button onClick={printToPDF}><IoDocumentTextOutline /> Print products</Button> : null}
                <Tag tone={Math.round(remaining) === 0 ? 'good' : 'warn'}>{`Still to match ${remaining.toLocaleString()} of ${Number(totalSalesAmount).toLocaleString()}`}</Tag>
            </div>
            <div className='sx-places' role='group' aria-label='Where it was sold from'>
                {wrhs.map((wh) => {
                    if (!(wh?.productCategories?.length && (isProductView ? soldFrom(wh) : sellsNow(wh)))) return null
                    if (isProductView && !Object.keys(salesEntries).includes(wh.name)) return null
                    return <Button key={wh.name} small variant={wrh === wh.name ? 'primary' : 'secondary'} aria-pressed={wrh === wh.name} onClick={() => { setCategory('all'); setWrh(wh.name) }}>{wh.name}</Button>
                })}
                <Field label='Category'>
                    <select name='category' value={category} onChange={(e) => setCategory(e.target.value)}>
                        <option value='all'>Every category</option>
                        {categories.map((cat) => (place?.productCategories?.includes(cat.code) ? <option key={cat.code} value={cat.code}>{cat.name}</option> : null))}
                    </select>
                </Field>
            </div>
            <div ref={targetRef} className='sx-print'>
                <p data-report-address style={{ display: 'none', margin: '0 0 6px', fontSize: 12 }} />
                {centralCompany?.logoUrl ? <img src={centralCompany.logoUrl} alt='' style={{ maxWidth: 60, maxHeight: 60, objectFit: 'contain', display: 'block', marginBottom: 6 }} crossOrigin='anonymous' /> : null}
                <h4 className='sx-subhead'>{`Product sales details, ${wrh || ''}`}</h4>
                {Object.keys(salesEntries).length === 0 && isProductView ? <Loading label='Loading the products sold' rows={5} /> : (
                    <TableRoom>
                        <table className='ux-table'>
                            <thead>
                                <tr>
                                    <th>Product ID</th>
                                    <th>Product</th>
                                    <th className='is-number'>Quantity</th>
                                    <th>Unit</th>
                                    <th className='is-number'>{`Total sales (${placeTotal.toLocaleString()})`}</th>
                                </tr>
                            </thead>
                            <tbody>
                                {shown.length ? shown.map((entry) => (
                                    <tr key={`${entry.productId}-${entry.index}`}>
                                        <td data-label='Product ID'><span className='ux-id'>{entry.productId}</span></td>
                                        <td data-label='Product'>{entry.name}</td>
                                        <td data-label='Quantity' className='is-number'>
                                            <input className='ux-input sx-qty' type='number' name='quantity' aria-label={`Quantity of ${entry.name}`} value={isProductView ? Math.abs(Number(entry.quantity)) : entry.quantity} onChange={(e) => handleSalesUdpate(e, entry.index)} disabled={isProductView || lockedRequest} />
                                        </td>
                                        <td data-label='Unit'>{uoms.find((uom) => uom.code === entry.salesUom)?.name || entry.salesUom || '-'}</td>
                                        <td data-label='Total sales' className='is-number'>
                                            {/* The kitchen sells at the normal or the VIP price, so its total is picked. */}
                                            <select className='ux-input sx-qty' name='totalSales' aria-label={`Total for ${entry.name}`} value={isProductView ? Math.abs(Number(entry.totalSales)) : entry.totalSales} disabled={wrh !== 'kitchen' || !entry.quantity || isProductView || lockedRequest} onChange={(e) => handleSalesUdpate(e, entry.index)}>
                                                <option value={isProductView ? Math.abs(Number(entry.totalSales)) : entry.totalSales}>{isProductView ? Math.abs(Number(entry.totalSales)) : entry.totalSales}</option>
                                                <option value={isProductView ? Math.abs(Number(entry.totalVipSales)) : entry.totalVipSales}>{isProductView ? Math.abs(Number(entry.totalVipSales)) : entry.totalVipSales}</option>
                                            </select>
                                        </td>
                                    </tr>
                                )) : <tr><td colSpan={5}><Empty title='No products here'>Choose another place or category.</Empty></td></tr>}
                            </tbody>
                        </table>
                    </TableRoom>
                )}
            </div>
        </SlideOver>
    )
}
