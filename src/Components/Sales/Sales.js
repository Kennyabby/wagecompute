import './Sales.css'
import PaymentReceiptsModal from '../DashView/PaymentReceiptsModal';
import { currentDayWindow } from '../../Resources/viewWindow';
import heic2any from "heic2any";
import { useState, useEffect, useContext, useRef } from 'react'
import { useNavigate, useLocation } from 'react-router-dom';
import ContextProvider from '../../Resources/ContextProvider'
import ApprovalBox from '../../Resources/ApprovalBox/ApprovalBox';
import { FaChevronDown, FaChevronUp, FaReceipt } from "react-icons/fa";
import { FaTableCells } from "react-icons/fa6";
import html2pdf from 'html2pdf.js';
import { withReportAddress } from '../../utils/exportAddress';
import SalesReport from './SalesReport/SalesReport';
import RentalReceipt from './RentalReceipt/RentalReceipt';
import { uploadFile, deleteFile } from '../../Resources/ClientServerAPIConn/API/fileCrudApi';
import DebtReport from './DebtReport/DebtReport';
import Notify from '../../Resources/Notify/Notify';
import { MdAdd, MdArrowBack } from "react-icons/md";
import { RxReset } from "react-icons/rx";
import { MdDelete } from "react-icons/md";
import { postWithResumability, usePostingOperationProgress } from '../../Resources/postingOperations';
import ApprovalDatesPanel from '../../Resources/ApprovalDatesPanel/ApprovalDatesPanel';

const Sales = () => {
    const { storePath,
        fetchServer, paymentMethods,
        server, intervalPeriod,
        companyRecord, centralCompany, posSettings,
        company, recoveryVal, allowBacklogs, getSessionStart,
        employees, getEmployees, getPendingSalesDates,
        sales, setSales, getSales, months, years, initialYear,
        allSessions, getSessionEnd, fetchAllSessions,
        sessionManagers, sessionManagerRequired,
        accommodations, getAccommodations,
        rentals, setRentals, getRentals,
        products, getProductsWithStock,
        getDate, removeComma, settings, formatDateToDefault,
        saleFrom, saleTo,
        setSaleFrom, setSaleTo,
        nextSales, alert, alertState, alertTimeout, actionMessage,
        setAlert, setAlertState, setAlertTimeout, setActionMessage,
        curApproval, setCurApproval, showApprovalBox, setShowApprovalBox,
        approvals, getApprovals, postApprovalUpdate, runApprovalWorkFlow, removeApproval, canApproveSection, isOwnApproval,
        setApprovalStatus, setApprovalMessage,
        paymentReceipts, fileSrc,
    } = useContext(ContextProvider)

    // The dates a user without backlog access sees (Resources/viewWindow.js):
    // the current business day and today, nothing earlier.
    // Kitchen sales delivered by someone other than the order's cashier are
    // credited to whoever delivered them (the kitchen). The cashier is
    // credited only with kitchen items they delivered themselves. The kitchen
    // share of a mixed order used to go to both, which overstated the day's
    // sales by that share (2026-10-25 at one workspace: 55,400).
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
    const [salesOpts1, setSalesOpts1] = useState('sales')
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
    const [glDeepLinkTargetKey, setGlDeepLinkTargetKey] = useState(null)
    const saleCardRefs = useRef({})
    const rentCardRefs = useRef({})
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
    useEffect(() => {
        if (glDeepLinkAppliedRef.current) return;
        const params = new URLSearchParams(glLocation.search)
        const openGlSource = params.get('openGlSource') || ''
        if (openGlSource.startsWith('Rentals:')) {
            const targetId = openGlSource.split(':')[1]
            const match = (rentals || []).find((r) => String(r._id) === String(targetId))
            if (match) {
                glDeepLinkAppliedRef.current = true
                handleRentalViewClick(match)
                setGlDeepLinkTargetKey(`rent:${match.createdAt}`)
            }
        } else if (openGlSource.startsWith('Sales:')) {
            const targetId = openGlSource.split(':')[1].split('-debt-')[0].split('-recovery-')[0]
            const match = (sales || []).find((s) => String(s._id) === String(targetId))
            if (match) {
                glDeepLinkAppliedRef.current = true
                handleViewClick(match)
                setGlDeepLinkTargetKey(`sale:${match.createdAt}`)
            }
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [rentals, sales])

    // Runs after every render (no dep array) until the target card's ref
    // shows up, since these lists only render once rentals/sales are loaded.
    // No dependency list on purpose: it runs after each render until the target
    // row has been drawn (it may load later than the jump), then clears the
    // target, which stops it. With a list, a late row would never scroll.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    useEffect(() => {
        if (!glDeepLinkTargetKey) return;
        const [kind, createdAt] = glDeepLinkTargetKey.split(':')
        const el = kind === 'rent' ? rentCardRefs.current[createdAt] : saleCardRefs.current[createdAt]
        if (!el) return;
        el.scrollIntoView({ behavior: 'smooth', block: 'center' })
        el.classList.add('gl-deep-link-highlight')
        setTimeout(() => el.classList.remove('gl-deep-link-highlight'), 2500)
        setGlDeepLinkTargetKey(null)
    })

    const [isApproverByRole, setIsApprover] = useState(false)
    const [isProductApproverByRole, setIsProductApprover] = useState(false)
    // The same rule the posting itself follows (see getApprovalConfig in
    // App.js), so the button never says one thing and does another. Each tab
    // of this screen posts under its own section.
    const approvalSection = salesOpts === 'rentals' ? 'postrentals' : (salesOpts === 'recovery' ? 'postrecovery' : 'postsales')
    const isApprover = isApproverByRole || canApproveSection('sales', approvalSection)
    const isProductApprover = isProductApproverByRole || canApproveSection('sales', 'addSalesProduct')
    const [ftrApprovals, setFtrApprovals] = useState([])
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
    const scrollRef = useRef(null)
    const loadRef = useRef(null)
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
    const [mobileDetailOpen, setMobileDetailOpen] = useState(false)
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

        const sunits = wrhs.filter((wh)=>!wh.purchase).reduce((sunit, wrh) => {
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
                    if (!wrh.purchase) {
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
                            totalAccommodationAmount += Number(accommodationAmount)
                            totalPaymentAmount += Number(paymentAmount)
                            if (payPoint) {
                                allPayPoints[payPoint] = Number(allPayPoints[payPoint]) + Number(paymentAmount)
                            }
                            totalCashSales += payPoint === 'cash' ? Number(paymentAmount) : 0
                            totalBankSales += payPoint !== 'cash' ? Number(paymentAmount) : 0
                        }
                    }
                })
                if (postingDates.length) {
                    const salesUnits1 = { ...salesUnits }
                    salesUnits1['accomodation'] = { ...allPayPoints }
                    saleRecord.employeeId = employeeId
                    saleRecord.totalSales = totalAccommodationAmount
                    saleRecord.cashSales = totalCashSales
                    saleRecord.bankSales = totalBankSales
                    saleRecord.debt = Number(totalAccommodationAmount) - Number(totalPaymentAmount)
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
                            totalAccommodationAmount += Number(accommodationAmount)
                            totalPaymentAmount += Number(paymentAmount)
                            if (payPoint) {
                                allPayPoints[payPoint] = Number(allPayPoints[payPoint]) + Number(paymentAmount)
                            }
                            totalCashSales += payPoint === 'cash' ? Number(paymentAmount) : 0
                            totalBankSales += payPoint !== 'cash' ? Number(paymentAmount) : 0
                        }
                    }
                })
                if (postingDates.length) {
                    const salesUnits1 = { ...salesUnits }
                    salesUnits1['accomodation'] = { ...allPayPoints }
                    saleRecord.employeeId = employeeId
                    saleRecord.totalSales = totalAccommodationAmount
                    saleRecord.cashSales = totalCashSales
                    saleRecord.bankSales = totalBankSales
                    saleRecord.debt = Number(totalAccommodationAmount) - Number(totalPaymentAmount)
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
            if (!wh.purchase) {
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
            // A session's inventory shortage is its own, once, however many
            // rows (employees and sales points) its orders are spread over.
            const shortageCounted = new Set()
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
                                        session.totalSalesAmount || session.debtDue ||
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
                                        totalWrhTransactions[wh].debt += Number(debtDue)
                                        totalWrhTransactions[wh].unAccountedSales += Number(unAccountedSales)
                                        if (!shortageCounted.has(session.start)) {
                                            shortageCounted.add(session.start)
                                            totalWrhTransactions[wh].inventoryShortageDue += Number(inventoryShortageDue || 0)
                                        }

                                        totalWrhTransactions[wh].totalSales += Number(unAccountedSales || 0)
                                    }
                                }

                            }

                        })
                        // console.log(wrhSessionOrders.length, wh, totalWrhTransactions[wh].totalSales)
                        const sessionDebtAmount = Number(totalWrhTransactions[wh].debt || 0)
                        const sessionUnaccountedAmount = Number(totalWrhTransactions[wh].unAccountedSales || 0)
                        if (wrhSessionOrders.length && (totalWrhTransactions[wh].totalSales || sessionDebtAmount || sessionUnaccountedAmount)) {
                            const salesUnits1 = { ...salesUnits }
                            salesUnits1[wh] = { ...(totalWrhTransactions[wh].allPayPoints) }
                            saleRecord.employeeId = employeeId
                            saleRecord.totalSales = totalWrhTransactions[wh].totalSales
                            saleRecord.cashSales = totalWrhTransactions[wh].cashSales
                            saleRecord.bankSales = totalWrhTransactions[wh].bankSales
                            saleRecord.debt = totalWrhTransactions[wh].debt
                            saleRecord.unAccountedSales = totalWrhTransactions[wh].unAccountedSales
                            saleRecord.inventoryShortageDue = totalWrhTransactions[wh].inventoryShortageDue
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
            if (!wh.purchase) {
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
            
            // A session's inventory shortage is its own, once, however many
            // rows (employees and sales points) its orders are spread over.
            const shortageCounted = new Set()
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
                                        session.totalSalesAmount || session.debtDue ||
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
                                        totalWrhTransactions[wh].debt += Number(debtDue)
                                        totalWrhTransactions[wh].unAccountedSales += Number(unAccountedSales)
                                        if (!shortageCounted.has(session.start)) {
                                            shortageCounted.add(session.start)
                                            totalWrhTransactions[wh].inventoryShortageDue += Number(inventoryShortageDue || 0)
                                        }

                                        totalWrhTransactions[wh].totalSales += Number(unAccountedSales || 0)
                                    }
                                }

                            }

                        })
                        // console.log('converging info:', wrhSessionOrders.length, wh, totalWrhTransactions[wh].totalSales)
                        const sessionDebtAmount = Number(totalWrhTransactions[wh].debt || 0)
                        const sessionUnaccountedAmount = Number(totalWrhTransactions[wh].unAccountedSales || 0)
                        if (wrhSessionOrders.length && (totalWrhTransactions[wh].totalSales || sessionDebtAmount || sessionUnaccountedAmount)) {
                            const salesUnits1 = { ...salesUnits }
                            salesUnits1[wh] = { ...(totalWrhTransactions[wh].allPayPoints) }
                            saleRecord.employeeId = employeeId
                            saleRecord.totalSales = totalWrhTransactions[wh].totalSales
                            saleRecord.cashSales = totalWrhTransactions[wh].cashSales
                            saleRecord.bankSales = totalWrhTransactions[wh].bankSales
                            saleRecord.debt = totalWrhTransactions[wh].debt
                            saleRecord.unAccountedSales = totalWrhTransactions[wh].unAccountedSales
                            saleRecord.inventoryShortageDue = totalWrhTransactions[wh].inventoryShortageDue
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
        let productRequiredCount = 0

        records.forEach((field) => {
            totalCashSales += Number(field.cashSales)
            totalDebt += Number(field.debt)
            totalSalesDebt += Number(field.debt) - Number(field.unAccountedSales || 0)
            totalShortage += Number(field.shortage)
            totalBankSales += Number(field.bankSales)
            totalInventoryShortageDue += Number(field.inventoryShortageDue || 0)
            if ((field.debt || field.shortage) && !field.unAccountedSales) {
                productRequiredCount += 1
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

        return {
            postingDate: targetDate,
            createdAt: new Date().getTime(),
            totalCashSales,
            totalBankSales,
            totalDebt,
            totalSalesDebt,
            totalShortage,
            totalInventoryShortageDue,
            deliverySessions,
            salesSessions,
            approvedBy: companyRecord?.emailid,
            productsRef: productRequiredCount === 0 ? 'auto-generated' : undefined,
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
                setMobileDetailOpen(true)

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
        if (isView || curApproval || curSale || curRent) {
            setMobileDetailOpen(true)
        }
    }, [isView, curApproval, curSale, curRent])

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
                    Object.keys(fields[index][salesUnit]).forEach((payPoint) => {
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
                    Object.keys(fields[index][salesUnit]).forEach((payPoint) => {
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
            const totalSalesAmount = Number(totalCashSales) + Number(totalBankSales) + Number(totalDebt) + Number(totalShortage) - accommodationAmount - sessionSalesAmount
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
                totalSalesDebt += Number(field.debt) - Number(field.unAccountedSales || 0)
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
                totalCashSales,
                totalBankSales,
                totalDebt,
                totalSalesDebt,
                totalShortage,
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

    const handleRentalViewClick = (rent) => {
        console.log(rent)
        setCurRent(rent)
        setCurApproval(null)
        setSalesOpts('rentals')
        setIsView(true)
        setRentalFields({ ...rent })
        setIsView(true)
    }

    const deleteSales = async (sale) => {
        // const today = new Date()
        // let postDate = new Date(sale.postingDate).toISOString().slice(0, 10)
        // if (postDate < new Date(today.setDate(today.getDate()-1)).toISOString().slice(0, 10) && (!companyRecord?.access === 'admin' || !companyRecord?.permissions.includes('edit_ended_sessions'))){
        //     setAlertState('error')
        //     setAlert('Cannot reverse sales after more than 1 day')
        //     setAlertTimeout(3000)
        //     return
        // }

        if (deleteCount === sale.createdAt) {
            setAlertState('info')
            setAlert('Reversing Sales...')
            const resps = await postWithResumability({
                database: company,
                collection: "Sales",
                update: { createdAt: sale.createdAt }
            }, "removeDoc", server)
            setSalesPostingOperationId(resps.operationId || null)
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
                setAlert('Sales Deleted Successfully!')
                setDeleteCount(0)
                setAlertTimeout(1000)
                getSales(company)
            }
        } else {
            setDeleteCount(sale.createdAt)
            setTimeout(() => {
                setDeleteCount(0)
            }, 12000)
        }
    }

    const handleSalesOpts = (e) => {
        const name = e.target.getAttribute('name')
        if (name) {
            setSalesOpts(name)
            setSalesOpts1(name)
            // if (name==='recovery'){
            //     setSalesOpts1('sales')
            // }else{
            // }
        }
    }
    const handleSalesOpts1 = (e) => {
        const name = e.target.getAttribute('name')
        if (name) {
            setSalesOpts1(name)
            setSalesOpts(name)
        }
    }

    const postRecovery = async () => {
        let result = false
        setRecoveryStatus('Posting Recovery ....')
        setAlertState('info')
        setAlert('Posting Recovery ....')
        setAlertTimeout(100000)

        const inventoryShortageFields = recoveryFields.filter((field) => field.isInventoryShortage)
        const debtFields = recoveryFields.filter((field) => !field.isInventoryShortage)

        // Inventory shortage recoveries already go through a dedicated,
        // atomic, GL-posting route from Phase 1, sequential here (not the
        // previous forEach(async...), which never awaited its callback and
        // let every field in the batch race with no ordering).
        for (const field of inventoryShortageFields) {
            const resp = await fetchServer('POST', {
                employee_id: recoveryEmployeeId,
                amountRecovered: field.recoveryAmount,
                recoveryPoint: field.recoveryPoint,
                recoveryReceipt: field.recoveryReceipt,
                recoveryTransferId: field.recoveryTransferId,
                imgId: field.imgId,
                viewLink: field.viewLink,
                downloadLink: field.downloadLink,
                approvalCreatedAt: curApproval?.approved ? curApproval.createdAt : undefined,
            }, 'inventoryReconciliation/postShortageRecovery', server)
            if (resp?.err || !resp?.ok) {
                setAlertState('error')
                setAlert(resp?.mess || 'Failed to post inventory shortage recovery.')
                setAlertTimeout(5000)
                setRecoveryStatus('Post Recovery')
                return result
            }
            setRecoveryFields((fields) => fields.filter((ftrfield) => ftrfield !== field))
        }
        if (inventoryShortageFields.length) {
            setAlertState('success')
            setAlert('Inventory Shortage Recovered Successfully!')
            setAlertTimeout(2000)
            result = true
        }

        // Sales-debt and employee-debt-list recoveries (plus any
        // employee-to-employee transfers they trigger) now post together,
        // server-side, in one atomic request, matching the correct
        // Sales-row-vs-Employees-list target and posting the real GL
        // settlement (Dr Cash/Bank/Salary Payable/Employee Receivable, Cr
        // Employee Receivable) for each, instead of up to three separate,
        // unsequenced, non-atomic updateOneDoc calls with no ledger entry.
        if (debtFields.length) {
            const resps = await postWithResumability({
                recoveryEmployeeId,
                recoveryFields: debtFields,
            }, "sales/postDebtRecovery", server)
            setSalesPostingOperationId(resps.operationId || null)

            if (resps.err || !resps.ok) {
                console.log(resps.mess)
                setAlertState('error')
                setAlert(resps.mess || 'Some debt recoveries failed to post.')
                setAlertTimeout(5000)
                setRecoveryStatus('Post Recovery')
                return result
            }
            getEmployees(company)
            getSales(company)
            setRecoveryFields([])
            setAlertState('success')
            setAlert('Debt Recovered Successfully!')
            setAlertTimeout(1000)
            setRecoveryEmployeeId('')
            result = true
        }

        setRecoveryStatus('Post Recovery')
        return result
    }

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
    const calculateDebtReport = () => {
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
    const deleteRental = async (rent) => {
        if (deleteCount === rent.createdAt) {
            setAlertState('info')
            setAlert('Deleting...')
            const resps = await postWithResumability({
                database: company,
                collection: "Rentals",
                update: { createdAt: rent.createdAt }
            }, "removeDoc", server)
            setRentalPostingOperationId(resps.operationId || null)
            if (resps.err) {
                console.log(resps.mess)
                setAlertState('info')
                setAlert(resps.mess)
                setAlertTimeout(5000)
            } else {
                setIsView(false)
                setCurRent(null)
                setRentalFields({ ...defaultRentalFields })
                setAlertState('success')
                setAlert('Rental Sales Deleted Successfully!')
                setDeleteCount(0)
                setAlertTimeout(1000)
                getRentals(company)
            }
        } else {
            setDeleteCount(rent.createdAt)
            setTimeout(() => {
                setDeleteCount(0)
            }, 12000)
        }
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
            setAlert("Please select an image first")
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
    return (
        <>
            <div className={`sales sales-page${mobileDetailOpen ? ' mobile-detail-open' : ''}`}>
                {/* Receipts Modal Trigger State  */}
                <PaymentReceiptsModal open={showReceiptsModal} onClose={() => setShowReceiptsModal(false)} paymentReceipts={paymentReceipts} />
                {showApprovalBox && <ApprovalBox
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
                        if (productAdd) {
                            postApprovalUpdate(company, 'sales', `addSalesProduct`, curSale.approval)
                        } else {
                            postApprovalUpdate(company, 'sales', `post${salesOpts}`, curApproval)
                        }
                    }}
                />}
                {showReport && <SalesReport
                    reportSales={reportSales}
                    reportDebts={calculateDebtReport()}
                    multiple={isMultiple}
                    setShowReport={(value) => {
                        setShowReport(value)
                        if (!saleEmployee) {
                            setReportSales(null)
                        }
                    }}
                    fromDate={(companyRecord?.status !== 'admin' && !allowBacklogs) ? (new Date(saleFrom).getTime() < new Date(getViewDays().dayStart).getTime() ? getViewDays().dayStart : saleFrom) : saleFrom}
                    toDate={(companyRecord?.status !== 'admin' && !allowBacklogs) ? (new Date(saleTo).getTime() > new Date(getViewDays().today).getTime() ? getViewDays().today : saleTo) : saleTo}
                />}

                {showDebtReport && <DebtReport
                    reportDebts={calculateDebtReport()}
                    multiple={recoveryEmployeeId === ''}
                    setShowDebtReport={(value) => {
                        setShowDebtReport(value)
                    }}
                    recoveryEmployeeId={recoveryEmployeeId}
                    recoveryMonth={recoveryMonth}
                    recoveryYear={recoveryYear}
                />}
                {showReceipt && <RentalReceipt
                    rentalSale={curRent}
                    month={months[new Date(Date.now()).getMonth()]}
                    setShowReceipt={(value) => {
                        setShowReceipt(value)
                    }}
                />}
                {actionMessage && <Notify
                    notifyMessage={alert}
                    notifyState={alertState}
                    timeout={alertTimeout}
                    actionMessage={actionMessage}
                    action={() => {
                        setActionMessage('Calculating...')
                        acceptSalesDebt()
                    }}
                />}
                {(autoPostRunning || autoPostLog.length > 0) && <div className='sales-auto-post-panel'>
                    <div className='sales-auto-post-head'>
                        <div>
                            <span>Auto Posting Assistant</span>
                            <strong>{autoPostRunning ? 'Running' : 'Stopped'}</strong>
                        </div>
                        {autoPostRunning && <button type='button' onClick={() => {
                            window.localStorage.removeItem('auto-sales')
                            autoPostStopRef.current = true
                            setAutoPostSales(false)
                            appendAutoPostLog('Automatic sales posting stop requested. The current step will finish before stopping.', 'info')
                        }}>
                            Stop after current step
                        </button>}
                    </div>
                    <div className='sales-auto-post-log'>
                        {autoPostLog.map((log) => (
                            <div key={log.createdAt} className={`sales-auto-post-row ${log.state || 'info'}`}>
                                <span>{new Date(log.createdAt).toLocaleTimeString()}</span>
                                <p>{log.message}</p>
                            </div>
                        ))}
                    </div>
                </div>}
                {productAdd && <AddProduct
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
                />}
                <div className='emplist saleslist' ref={scrollRef}>
                    <div className='sales-sidebar-intro'>
                        <button
                            type='button'
                            className='mobile-detail-trigger'
                            onClick={() => {
                                setMobileDetailOpen(true)
                            }}
                        >
                            Open Workspace
                        </button>
                        <div className='sales-kicker'>Revenue Operations</div>
                        <h2 className='sales-title'>Sales</h2>
                        <p className='sales-copy'>
                            Navigate sales, rentals, recoveries, approvals, and product detail posting from a tidier revenue workspace.
                        </p>
                        <div className='sales-stat-row'>
                            <div className='sales-stat-card'>
                                <span>Sales Records</span>
                                <strong>{sales.length}</strong>
                            </div>
                            {/* <div className='sales-stat-card'>
                                <span>Rental Records (last 30 days)</span>
                                <strong>{rentals.length}</strong>
                            </div> */}
                        </div>
                    </div>
                    {(companyRecord.status === 'admin' || companyRecord?.permissions.includes('export_sales_report')) && <FaTableCells
                        className='allslrepicon'
                        onClick={() => {
                            calculateReportSales()
                            if (saleTo && saleFrom) {
                                setShowReport(true)
                            }
                        }}
                    />}
                    <div className='sales-left-filter-bar'>
                        <div className='sales-left-filter-card'>
                            <div className='sales-left-filter-label'>Date From</div>
                            <input
                                className='sales-left-date-input'
                                name='salesfrom'
                                type='date'
                                placeholder='From'
                                value={saleFrom}
                                disabled={!allowBacklogs}
                                min={(companyRecord?.status !== 'admin' && !allowBacklogs) ? getViewDays().dayStart : undefined}
                                max={(companyRecord?.status !== 'admin' && !allowBacklogs) ? getViewDays().today : undefined}
                                onChange={(e) => {
                                    let val = e.target.value;
                                    if (companyRecord?.status !== 'admin' && !allowBacklogs) {
                                        const { dayStart, today } = getViewDays();
                                        if (val < dayStart) val = dayStart;
                                        if (val > today) val = today;
                                    }
                                    setSaleFrom(val)
                                    setSaleEmployee('')
                                }}
                            />
                        </div>
                        <div className='sales-left-filter-card'>
                            <div className='sales-left-filter-label'>Date To</div>
                            <input
                                className='sales-left-date-input'
                                name='salesto'
                                type='date'
                                placeholder='To'
                                value={saleTo}
                                disabled={!allowBacklogs}
                                min={(companyRecord?.status !== 'admin' && !allowBacklogs) ? getViewDays().dayStart : undefined}
                                max={(companyRecord?.status !== 'admin' && !allowBacklogs) ? getViewDays().today : undefined}
                                onChange={(e) => {
                                    let val = e.target.value;
                                    if (companyRecord?.status !== 'admin' && !allowBacklogs) {
                                        const { dayStart, today } = getViewDays();
                                        if (val < dayStart) val = dayStart;
                                        if (val > today) val = today;
                                    }
                                    setSaleTo(val)
                                    setSaleEmployee('')
                                }}
                            />
                        </div>
                    </div>
                    <div className='sales-left-action-row'>
                        <button className="sales-left-sync-btn" onClick={handleSyncOfflineSales} disabled={isSyncing}>{isSyncing ? 'Syncing...' : 'Sync()'}</button>
                    </div>
                    <div className='sales-left-toggle-bar'
                        onClick={handleSalesOpts1}
                    >
                        <div name='sales' className={salesOpts1 === 'sales' ? 'sales-left-toggle-chip active' : 'sales-left-toggle-chip'}>Sales</div>
                        <div name='rentals' className={salesOpts1 === 'rentals' ? 'sales-left-toggle-chip active' : 'sales-left-toggle-chip'}>Rentals</div>
                        <div name='recovery' className={salesOpts1 === 'recovery' ? 'sales-left-toggle-chip active' : 'sales-left-toggle-chip'}>Recovery</div>
                    </div>
                    {salesOpts1 === 'sales' && companyRecord.status === 'admin' && <div className='sales-left-select-wrap'>
                        <select
                            className='sales-left-select'
                            name='employeeId'
                            type='text'
                            value={saleEmployee}
                            onChange={(e) => {
                                setSaleEmployee(e.target.value)
                            }}
                        >
                            <option value=''>All Sales Persons</option>
                            {employees.filter((fltemp) => {
                                if (fltemp.dismissalDate) {
                                    if (new Date(fltemp.dismissalDate).getTime() >= new Date(saleFrom).getTime()) {
                                        return fltemp
                                    }
                                } else {
                                    return fltemp
                                }
                                return false
                            }).map((employee) => {
                                return (
                                    <option
                                        key={employee.i_d}
                                        value={employee.i_d}
                                    >
                                        {`(${employee.i_d}) ${employee.firstName.toUpperCase()} ${employee.lastName.toUpperCase()} - ${employee.position}`}
                                    </option>
                                )
                            })}
                        </select>
                    </div>}
                    {salesOpts1 === 'sales' && (reportSales ? [reportSales] : [...ftrApprovals, ...sales]).filter((ftrsale) => {
                        const slCreatedAt = new Date(ftrsale.postingDate).getTime()
                        let fromDate = new Date(saleFrom).getTime()
                        let toDate = new Date(saleTo).getTime()
                        if (companyRecord?.status !== 'admin' && !allowBacklogs) {
                            const { dayStart, today } = getViewDays();
                            const dayStartTime = new Date(dayStart).getTime();
                            const todayTime = new Date(today).getTime();
                            fromDate = Math.max(fromDate, dayStartTime);
                            toDate = Math.min(toDate, todayTime);
                        }

                        if (slCreatedAt >= fromDate && slCreatedAt <= toDate
                        ) {
                            return ftrsale
                        }
                        return false
                    }).sort((a, b) => (new Date(b.postingDate).getTime()) - (new Date(a.postingDate)).getTime()).map((sale, index) => {
                        if (sale.isApproval) {
                            const { createdAt, postingDate, message, handlerId, approved, approvers } = sale
                            var textColor = 'red'
                            if (approved) {
                                textColor = 'green'
                            }
                            return (
                                <div className={'dept sldept' + (curApproval?.createdAt === createdAt ? ' curview' : '')} key={index}
                                    onClick={(e) => {
                                        handleApprovalViewClick(sale)
                                    }}
                                >
                                    <div className='dets sldets'>
                                        <div>Approval Type: <b>{'SALES'}</b></div>
                                        <div>Posting Date: <b>{getDate(postingDate)}</b></div>
                                        <div>Approval Status: <b style={{ color: textColor }}>{message ? 'REJECTED' : (approved ? 'APPROVED' : 'AWAITING APPROVAL')}</b></div>
                                        {message && <div>Message: <b>{message}</b></div>}
                                        <div className='deptdesc'>{`Requested By ID:`} <b>{`${handlerId}`}</b></div>
                                        {approvers?.length &&
                                            <div
                                                className='deptdesc'
                                                style={{
                                                    fontWeight: 'bold',
                                                    fontSize: '13px',
                                                    color: 'greenyellow',
                                                    background: 'rgba(0,0,0,0.7)',
                                                    width: 'fit-content',
                                                    padding: '5px',
                                                    borderRadius: '8px',
                                                    border: 'solid greenyellow 3px',
                                                }}
                                            >
                                                ## SALES VERIFIED ##
                                            </div>
                                        }
                                    </div>
                                    {(companyRecord.status === 'admin' && !saleEmployee) && <div
                                        className='edit'
                                        name='delete'
                                        style={{ color: 'red', background: 'white', borderRadius: '8px', padding: '5px 10px', border: 'solid red 1.3px' }}
                                        onClick={async () => {
                                            setAlertState('info')
                                            setAlert('Deleting Approval Data...')
                                            setAlertTimeout(100000)

                                            const resp = await removeApproval(company, 'sales', 'postsales', {
                                                createdAt: createdAt,
                                                postingDate: postingDate
                                            })

                                            if (resp.completed) {
                                                setAlertState('success')
                                                setAlert('Deleted Approval Data Successfully!')
                                                setAlertTimeout(1000)
                                                setKitchenRecords([])
                                                setCurSale(null)
                                            }

                                        }}
                                    >
                                        Delete
                                    </div>}
                                </div>
                            )
                        } else {
                            const productApproval = productsApprovals.find((prappr) => {
                                return prappr.link === sale.createdAt
                            })

                            if (productApproval) {
                                sale.approval = productApproval
                            }
                            const { createdAt, postingDate, totalCashSales, totalDebt, totalSalesDebt, record,
                                totalShortage, totalDebtRecovered, totalBankSales, productsRef,
                                totalInventoryShortageDue, approval
                            } = sale

                            let unAccountedSalesDebt = 0
                            let countedSalesDebt = 0
                            record.forEach((rec) => {
                                unAccountedSalesDebt += Number(rec.unAccountedSales || 0)
                                if (rec.isDebtSales) {
                                    countedSalesDebt += 1
                                }
                                //    if (Number(rec.debt || 0) === Number(rec.unAccountedSales || 0)){
                                //     }
                            })
                            let adjProductsRef = productsRef ? productsRef : null

                            if (Math.round(unAccountedSalesDebt) < 200 && countedSalesDebt === 0) {
                                adjProductsRef = 'auto-generated'
                                sale.productsRef = 'auto-generated'
                            }

                            textColor = 'red'
                            if (approval?.approved) {
                                textColor = 'green'
                            }
                            return (
                                <div className={'dept sldept' + (curSale?.createdAt === createdAt ? ' curview' : '')} key={index}
                                    ref={(el) => { if (el && createdAt) saleCardRefs.current[createdAt] = el; }}
                                    onClick={(e) => {
                                        handleViewClick(sale)
                                    }}
                                >
                                    {adjProductsRef ?
                                        <div
                                            className='slprd'
                                            onClick={() => {
                                                setIsProductView(true)
                                                setProductAdd(true)
                                            }}
                                        >
                                            View Products
                                        </div>
                                        : <span
                                            className='slprd'
                                            style={{
                                                border: approval ? `solid ${textColor} 3px` : 'solid black 0px'
                                            }}
                                            onClick={() => {
                                                setProductAdd(true)
                                                setIsProductView(false)
                                            }}
                                        >
                                            Add Products
                                        </span>
                                    }
                                    {sale?.autoPosted && <span className='auto-slprd'>auto posted</span>}
                                    <div className='dets sldets'>
                                        <div>Posting Date: <b>{getDate(postingDate)}</b></div>
                                        <div>Total Sales: <b>{'₦' + (Number(totalCashSales) + Number(totalBankSales) + Number(totalDebt) - Number(totalSalesDebt || 0) + Number(totalShortage)).toLocaleString()}</b></div>
                                        <div>Bank: <b>{'₦' + totalBankSales?.toLocaleString()}</b></div>
                                        <div>Cash: <b>{'₦' + totalCashSales.toLocaleString()}</b></div>
                                        <div>Debts: <b>{'₦' + (Number(totalDebt) + Number(totalShortage) - Number(totalDebtRecovered ? totalDebtRecovered : 0)).toLocaleString()}</b></div>
                                        <div>Recovered: <b>{'₦' + (Number(totalDebtRecovered ? totalDebtRecovered : 0)).toLocaleString()}</b></div>
                                        {/* Distinct from "Debts" (till/cash shortage) above, this is the
                                        physical-inventory-reconciliation shortage charged to staff for this
                                        day, recoverable from the Recovery section below or the Reconcile
                                        Inventory modal. */}
                                        {(() => {
                                            const shortage = reconShortageByDate[postingDate] ?? Number(totalInventoryShortageDue || 0)
                                            return shortage > 0 ? <div>Inventory Shortage: <b>{'₦' + Number(shortage).toLocaleString()}</b></div> : null
                                        })()}
                                        <div className='deptdesc'>{`Number of Sales Made:`} <b>{`${record.length}`}</b></div>
                                        {approval && approval?.approvers?.length &&
                                            <div
                                                className='deptdesc'
                                                style={{
                                                    fontWeight: 'bold',
                                                    fontSize: '13px',
                                                    color: 'greenyellow',
                                                    background: 'rgba(0,0,0,0.7)',
                                                    width: 'fit-content',
                                                    padding: '5px',
                                                    borderRadius: '8px',
                                                    border: 'solid greenyellow 3px',
                                                }}
                                            >
                                                ## SALES DEBT PRODUCTS VERIFIED ##
                                            </div>
                                        }
                                    </div>
                                    {((companyRecord?.status === 'admin' || companyRecord?.permissions.includes('edit_ended_sessions')) && !saleEmployee) && <div
                                        className='edit'
                                        name='delete'
                                        style={{ color: 'red', background: 'white', borderRadius: '8px', padding: '5px 10px', border: 'solid red 1.3px' }}
                                        onClick={() => {
                                            setAlertState('info')
                                            setAlert('You are about to Reverse the selected Sales Record. Please click again if you are sure!')
                                            setAlertTimeout(5000)
                                            deleteSales(sale)
                                        }}
                                    >
                                        Reverse
                                    </div>}
                                </div>
                            )
                        }
                    })}
                    {salesOpts1 === 'rentals' && [...ftrApprovals, ...rentals].filter((ftrrent) => {
                        const slCreatedAt = new Date(ftrrent.paymentDate || ftrrent.postingDate).getTime()
                        const fromDate = new Date(saleFrom).getTime()
                        const toDate = new Date(saleTo).getTime()
                        if (slCreatedAt >= fromDate && slCreatedAt <= toDate
                        ) {
                            return ftrrent
                        }
                        return false
                    }).map((rent, index) => {
                        if (rent.isApproval) {
                            const { createdAt, postingDate, message, handlerId, approved } = rent
                            var textColor = 'red'
                            if (approved) {
                                textColor = 'green'
                            }
                            return (
                                <div className={'dept sldept' + (curApproval?.createdAt === createdAt ? ' curview' : '')} key={index}
                                    onClick={(e) => {
                                        handleApprovalViewClick(rent)
                                    }}
                                >
                                    <div className='dets sldets'>
                                        <div>Approval Type: <b>{'RENTALS'}</b></div>
                                        <div>Posting Date: <b>{getDate(postingDate)}</b></div>
                                        <div>Approval Status: <b style={{ color: textColor }}>{message ? 'REJECTED' : (approved ? 'APPROVED' : 'AWAITING APPROVAL')}</b></div>
                                        {message && <div>Message: <b>{message}</b></div>}
                                        <div className='deptdesc'>{`Requested By ID:`} <b>{`${handlerId}`}</b></div>
                                    </div>
                                    {(companyRecord.status === 'admin' && !saleEmployee) && <div
                                        className='edit'
                                        name='delete'
                                        style={{ color: 'red', background: 'white', borderRadius: '8px', padding: '5px 10px', border: 'solid red 1.3px' }}
                                        onClick={async () => {
                                            setAlertState('info')
                                            setAlert('Deleting Approval Data...')
                                            setAlertTimeout(100000)

                                            const resp = await removeApproval(company, 'sales', 'postrentals', {
                                                createdAt: createdAt,
                                                postingDate: postingDate
                                            })

                                            if (resp.completed) {
                                                setAlertState('success')
                                                setAlert('Deleted Approval Data Successfully!')
                                                setAlertTimeout(1000)
                                                setCurRent(null)
                                            }

                                        }}
                                    >
                                        Delete
                                    </div>}
                                </div>
                            )

                        } else {
                            const { createdAt, paymentDate, paymentMonth, paymentAmount, balanceRemaining, expectedPayment,
                                rentalSpace, receivedFrom
                            } = rent
                            return (
                                <div className={'dept' + (curRent?.createdAt === createdAt ? ' curview' : '')} key={index}
                                    ref={(el) => { if (el && createdAt) rentCardRefs.current[createdAt] = el; }}
                                    onClick={(e) => {
                                        handleRentalViewClick(rent)
                                    }}
                                >
                                    <div className='dets sldets'>
                                        <div>Payment Date: <b>{getDate(paymentDate)}</b></div>
                                        <div>Rental Space: <b>{rentalSpace.toUpperCase()}</b></div>
                                        <div>For The Month: <b>{paymentMonth}</b></div>
                                        <div>Expected Payment: <b>{'₦' + (Number(expectedPayment)).toLocaleString()}</b></div>
                                        <div>Payment Amount: <b>{'₦' + (Number(paymentAmount)).toLocaleString()}</b></div>
                                        <div>Balance Remaining: <b>{'₦' + (Number(balanceRemaining)).toLocaleString()}</b></div>
                                        <div className='deptdesc'>{`Payment Received From:`} <b>{`${receivedFrom}`}</b></div>
                                    </div>
                                    {(companyRecord.status === 'admin' && !saleEmployee) && <div
                                        className='edit'
                                        name='delete'
                                        style={{ color: 'red', background: 'white', borderRadius: '8px', padding: '5px 10px', border: 'solid red 1.3px' }}
                                        onClick={() => {
                                            setAlertState('info')
                                            setAlert('You are about to delete the selected Rental Record. Please Delete again if you are sure!')
                                            setAlertTimeout(5000)
                                            deleteRental(rent)
                                        }}
                                    >
                                        Delete
                                    </div>}
                                </div>
                            )
                        }
                    })}
                    {salesOpts1 === 'recovery' && [...ftrApprovals].filter((ftrrent) => {
                        const slCreatedAt = new Date(ftrrent.recoveryDate || ftrrent.postingDate).getTime()
                        const fromDate = new Date(saleFrom).getTime()
                        const toDate = new Date(saleTo).getTime()
                        if (slCreatedAt >= fromDate && slCreatedAt <= toDate
                        ) {
                            return ftrrent
                        }
                        return false
                    }).map((recovery, index) => {
                        if (recovery.isApproval) {
                            const { createdAt, postingDate, message, handlerId, approved, data } = recovery
                            var textColor = 'red'
                            if (approved) {
                                textColor = 'green'
                            }
                            const foundDebtReasons = []
                            data?.recoveryFields?.forEach((recoveryField) => {
                                if (Number(recoveryField.recoveryReason || 0) > 1) {
                                    foundDebtReasons.push(recoveryField.recoveryReason)
                                }
                            })
                            return (
                                <div className={'dept sldept' + (curApproval?.createdAt === createdAt ? ' curview' : '')} key={index}
                                    onClick={(e) => {
                                        handleApprovalViewClick(recovery)
                                    }}
                                >
                                    <div className='dets sldets'>
                                        <div>Approval Type: <b>{'RECOVERY'}</b></div>
                                        <div>Posting Date: <b>{getDate(postingDate)}</b></div>
                                        <div>Approval Status: <b style={{ color: textColor }}>{message ? 'REJECTED' : (approved ? 'APPROVED' : 'AWAITING APPROVAL')}</b></div>
                                        {message && <div>Message: <b>{message}</b></div>}
                                        <div className='deptdesc'>{`Requested By ID:`} <b>{`${handlerId}`}</b></div>
                                        {isApprover && <div className='deptdesc' style={{ fontSize: '13px', color: 'red' }}>
                                            {foundDebtReasons.length > 0 && <div onClick={() => { setShowReceiptsModal(true) }}><span style={{ fontWeight: 'bold' }}>Void Receipt Reason:</span> {recoveryReasons[Number(foundDebtReasons[0]) - 1].value}</div>}
                                            {data?.voidReceipt &&
                                                <div onClick={() => { setShowReceiptsModal(true) }}><span style={{ fontWeight: 'bold' }}>Void Receipt Reason:</span> Receipt "{data?.voidReceipt.voidReceipt}" already used on {data?.voidReceipt.voidReceiptDate} in {data?.voidReceipt.voidReceiptPoint.toUpperCase()}. <span>Click to Find Receipt Report</span></div>}
                                        </div>}
                                    </div>
                                    {(companyRecord.status === 'admin' && !saleEmployee) && <div
                                        className='edit'
                                        name='delete'
                                        style={{ color: 'red', background: 'white', borderRadius: '8px', padding: '5px 10px', border: 'solid red 1.3px' }}
                                        onClick={async () => {
                                            setAlertState('info')
                                            setAlert('Deleting Recovery Approval Data...')
                                            setAlertTimeout(100000)

                                            const resp = await removeApproval(company, 'sales', 'postrecovery', {
                                                createdAt: createdAt,
                                                postingDate: postingDate
                                            })

                                            if (resp.completed) {
                                                setAlertState('success')
                                                setAlert('Deleted Recovery Approval Data Successfully!')
                                                setAlertTimeout(1000)
                                                setCurRent(null)
                                            }

                                        }}
                                    >
                                        Delete
                                    </div>}
                                </div>
                            )

                        }
                        return undefined
                    })}
                    {/* {(nextSales === null || salesLoadCount) ? <div ref={loadRef} className='scrollLoad'>
                    Loading...
                  </div> :
                  <div ref={loadRef} className='scrollLoad'>...</div>
                  } */}
                    {nextSales?.length === 0 && <div ref={loadRef} className='scrollLoad'>
                        No More Sales To Load!
                    </div>}
                </div>
                <div className='empview salesview'>
                    <div className='sales-detail-intro'>
                        <button
                            type='button'
                            className='detail-mobile-back'
                            onClick={() => {
                                setMobileDetailOpen(false)
                            }}
                        >
                            <MdArrowBack />
                            Back to list
                        </button>
                        <div className='sales-kicker'>Revenue Workspace</div>
                        <h2 className='sales-detail-title'>
                            {salesOpts === 'sales' ? 'Post Daily Sales' : (salesOpts === 'rentals' ? 'Manage Rentals' : 'Recover Debts')}
                        </h2>
                        <p className='sales-copy'>
                            {salesOpts === 'sales'
                                ? 'Review the selected sales day, add product detail, and preserve the current approval and posting rules.'
                                : (salesOpts === 'rentals'
                                    ? 'Inspect and post rental receipts in the refreshed split layout.'
                                    : 'Handle recovery entries and follow-up collections without changing the logic.')}
                        </p>
                        {salesOpts === 'sales' && curSale && <div className='sales-active-meta'>
                            <span>{getDate(curSale.postingDate)}</span>
                            <span>{'N' + Number((curSale.totalCashSales || 0) + (curSale.totalBankSales || 0)).toLocaleString()}</span>
                            <span>{(curSale.record || []).length + ' entries'}</span>
                        </div>}
                        {salesOpts === 'rentals' && curRent && <div className='sales-active-meta'>
                            <span>{getDate(curRent.paymentDate || curRent.postingDate)}</span>
                            <span>{curRent.rentalSpace || 'Rental'}</span>
                            <span>{'N' + Number(curRent.paymentAmount || 0).toLocaleString()}</span>
                        </div>}
                        {salesOpts === 'recovery' && curApproval?.data && <div className='sales-active-meta'>
                            <span>{getDate(curApproval.postingDate)}</span>
                            <span>{(curApproval.data.recoveryFields || []).length + ' recoveries'}</span>
                            <span>{curApproval.approved ? 'Approved' : 'Pending approval'}</span>
                        </div>}
                        {isView && salesOpts === 'sales' &&
                            (companyRecord.status === 'admin' || companyRecord?.permissions.includes('export_sales_report')) &&
                            <FaTableCells
                                className='slrepicon'
                                title="Sales Report"
                                onClick={() => {
                                    setReportSales(curSale)
                                    setIsMultiple(false)
                                    setShowReport(true)
                                }}
                            />
                        }
                        {salesOpts === 'recovery' &&
                            (companyRecord.status === 'admin' || companyRecord?.permissions.includes('export_sales_report')) &&
                            <FaTableCells
                                className='slrepicon'
                                title="Debt Report"
                                onClick={() => {
                                    setShowDebtReport(true)
                                }}
                            />
                        }
                        {isView && salesOpts === 'rentals' &&
                            <FaReceipt
                                className='slrepicon'
                                title="Rental Receipt"
                                onClick={() => {
                                    setShowReceipt(true)
                                }}
                            />
                        }
                    </div>
                    {['sales', 'rentals'].includes(salesOpts) && ((fields.length && !isView) ?
                        <RxReset
                            className='slsadd'
                            onClick={() => {
                                setIsView(false)
                                setFields([])
                                setRecoveryFields([])
                                setAddEmployeeId('')
                                setAddKitchenEmployeeId('')
                                setIsDebtSales(false)
                                setKitchenRecords([])
                                setCurSale(null)
                                setCurApproval(null)
                            }}
                        /> :
                        <MdAdd
                            className='add slsadd'
                            onClick={() => {
                                setCurApproval(null)
                                if (salesOpts === 'sales') {
                                    setIsView(false)
                                    setFields([])
                                    setAddEmployeeId('')
                                    setAddKitchenEmployeeId('')
                                    setIsDebtSales(false)
                                    setKitchenRecords([])
                                    setCurSale(null)
                                    setIsApprover(false)
                                } else if (salesOpts === 'rentals') {
                                    setIsView(false)
                                    setRecoveryFields([])
                                    setRentalFields({ ...defaultRentalFields })
                                    setCurRent(null)
                                }
                            }}
                        />)
                    }

                    <div className='salesfm'>
                        <div className='formtitle padtitle'>
                            <div className={'frmttle'}>
                                {`DAILY SALES`}
                            </div>
                        </div>
                        {<div className='salesopts' onClick={handleSalesOpts}>
                            <div name='sales' className={salesOpts === 'sales' ? 'slopts' : ''}>
                                <div name='sales'>Sales</div>
                                {(companyRecord?.status === 'admin' || companyRecord?.permissions.includes('approveSales')) && salesApprovals.length > 0 && <div className='navdivicon1' name="sales">{salesApprovals.length}</div>}
                                {salesApproved.length > 0 && <div className='navdivicon1 navdivicon1-approved' name="sales">{salesApproved.length}</div>}
                            </div>
                            <div name='rentals' className={salesOpts === 'rentals' ? 'slopts' : ''}>
                                <div name='rentals'>Rentals</div>
                                {(companyRecord?.status === 'admin' || companyRecord?.permissions.includes('approveRentals')) && rentalsApprovals.length > 0 && <div className='navdivicon1' name="rentals">{rentalsApprovals.length}</div>}
                                {rentalsApproved.length > 0 && <div className='navdivicon1 navdivicon1-approved' name="rentals">{rentalsApproved.length}</div>}
                            </div>
                            {<div name='recovery' className={salesOpts === 'recovery' ? 'slopts' : ''}>
                                <div name='recovery'>Debt Recovery</div>
                                {(companyRecord?.status === 'admin' || companyRecord?.permissions.includes('approveRecovery')) && recoveryApprovals.length > 0 && <div className='navdivicon1' name="recovery">{recoveryApprovals.length}</div>}
                                {recoveryApproved.length > 0 && <div className='navdivicon1 navdivicon1-approved' name="recovery">{recoveryApproved.length}</div>}
                            </div>}
                        </div>}
                        <ApprovalDatesPanel sections={[
                            { label: 'Sales', pending: salesApprovals, approved: salesApproved },
                            { label: 'Rentals', pending: rentalsApprovals, approved: rentalsApproved },
                            { label: 'Debt Recovery', pending: recoveryApprovals, approved: recoveryApproved },
                        ]} />
                        {salesOpts === 'sales' && (!isView && <div className='addnewsales'>
                            <div className='inpcov'>
                                <div>Kitchen Person ID</div>
                                <select
                                    className='forminp'
                                    name='kitchenEmployeeId'
                                    type='text'
                                    value={addKitchenEmployeeId}
                                    onChange={(e) => {
                                        setAddKitchenEmployeeId(e.target.value)
                                    }}
                                >
                                    <option value=''>Select Kitchen Person</option>
                                    {employees.filter((fltemp) => {
                                        var ct = 0
                                        fields.forEach((field) => {
                                            if (fltemp.i_d === field.employeeId) {
                                                ct++
                                                if (['vip', 'accomodation'].includes(field.salesPoint)) {
                                                    ct--
                                                }
                                            }
                                        })
                                        if (!ct) {
                                            if (fltemp.dismissalDate) {
                                                if (new Date(fltemp.dismissalDate).getTime() >= new Date(saleFrom).getTime()) {
                                                    return fltemp
                                                }
                                            } else {
                                                return fltemp
                                            }
                                        }
                                        return false
                                    }).map((employee) => {
                                        return (employee.department === 'KITCHEN' &&
                                            <option
                                                key={employee.i_d}
                                                value={employee.i_d}
                                            >
                                                {`(${employee.i_d}) ${employee.firstName.toUpperCase()} ${employee.lastName.toUpperCase()} - ${employee.position}`}
                                            </option>
                                        )
                                    })}
                                </select>
                            </div>
                            <div className='inpcov'>
                                <div>Employee ID</div>
                                <select
                                    className='forminp'
                                    name='employeeId'
                                    type='text'
                                    value={addEmployeeId}
                                    onChange={(e) => {
                                        setAddEmployeeId(e.target.value)
                                    }}
                                >
                                    <option value=''>Select Sales Person</option>
                                    {employees.filter((fltemp) => {
                                        var ct = 0
                                        fields.forEach((field) => {
                                            if (fltemp.i_d === field.employeeId) {
                                                ct++
                                                if (['vip', 'accomodation'].includes(field.salesPoint)) {
                                                    ct--
                                                }
                                            }
                                        })
                                        if (!ct) {
                                            if (fltemp.dismissalDate) {
                                                if (new Date(fltemp.dismissalDate).getTime() >= new Date(saleFrom).getTime()) {
                                                    return fltemp
                                                }
                                            } else {
                                                return fltemp
                                            }
                                        }
                                        return false
                                    }).map((employee) => {
                                        return (
                                            <option
                                                key={employee.i_d}
                                                value={employee.i_d}
                                            >
                                                {`(${employee.i_d}) ${employee.firstName.toUpperCase()} ${employee.lastName.toUpperCase()} - ${employee.position}`}
                                            </option>
                                        )
                                    })}
                                </select>
                            </div>
                            <div className='inpcov'>
                                <input
                                    className='forminp'
                                    style={{ fontSize: '10px', cursor: 'pointer', margin: 'auto' }}
                                    name='isDebtSales'
                                    type='checkbox'
                                    placeholder='For Sales Debt'
                                    value={isDebtSales}
                                    onChange={(e) => {
                                        setIsDebtSales(e.target.checked)
                                    }}
                                />
                                <div>For Sales Debt</div>
                            </div>
                            <div className='inpcov'>
                                <div>Total Sales (Excluding Kitchen Sales)</div>
                                <input
                                    className='forminp'
                                    name='totalSales'
                                    type='number'
                                    placeholder='Total Sales'
                                    value={addTotalSales}
                                    onChange={(e) => {
                                        setAddTotalSales(e.target.value)
                                    }}
                                />
                            </div>
                            <div className='addempsales'
                                style={{
                                    cursor: (addEmployeeId && addTotalSales && addKitchenEmployeeId) ? 'pointer' : 'not-allowed'
                                }}
                                onClick={() => {
                                    if (addEmployeeId && addKitchenEmployeeId && addTotalSales) {
                                        const newField = {
                                            ...defaultFields,
                                            employeeId: addEmployeeId,
                                            kitchenEmployeeId: addKitchenEmployeeId,
                                            totalSales: addTotalSales,
                                            isDebtSales: isDebtSales
                                        }
                                        setFields((fields) => {
                                            return [
                                                newField,
                                                ...fields
                                            ]
                                        })
                                        setAddEmployeeId('')
                                        setAddKitchenEmployeeId('')
                                        setIsDebtSales(false)
                                        setAddTotalSales('')
                                    }
                                }}
                            >
                                Add Employee Sales
                            </div>
                        </div>)}
                        {salesOpts === 'recovery' && <div className='addnewrecovery'>
                            <div className='inpcov'>
                                <div>Employee ID</div>
                                <select
                                    className='forminp'
                                    name='employeeId'
                                    type='text'
                                    value={recoveryEmployeeId}
                                    disabled={isView}
                                    onChange={(e) => {
                                        setRecoveryEmployeeId(e.target.value)
                                        setRecoveryFields([])
                                    }}
                                >
                                    <option value=''>Select Employee ID</option>
                                    {employees.map((employee) => {
                                        if (!employee.dismissalDate) {
                                            return (
                                                <option
                                                    key={employee.i_d}
                                                    value={employee.i_d}
                                                >
                                                    {`(${employee.i_d}) ${employee.firstName.toUpperCase()} ${employee.lastName.toUpperCase()} - ${employee.position}`}
                                                </option>
                                            )
                                        }
                                        return undefined
                                    })}
                                </select>
                            </div>

                            <div className='addempsales'
                                style={{
                                    cursor: recoveryEmployeeId ? 'pointer' : 'not-allowed'
                                }}
                                onClick={() => {
                                    if (recoveryEmployeeId) {
                                        setRecoveryFields((fields) => {
                                            return [...fields, { ...defaultRecoveryFields }]
                                        })
                                    }
                                }}
                            >
                                Add Recovery Amount
                            </div>
                            {outstandingInventoryShortage > 0 && <div className='addempsales'
                                style={{ cursor: recoveryEmployeeId ? 'pointer' : 'not-allowed' }}
                                onClick={() => {
                                    if (recoveryEmployeeId) {
                                        setRecoveryFields((fields) => {
                                            // recoveryMaxAmount reuses the same cap the existing
                                            // recoveryAmount onChange handler already enforces
                                            // (handleRecoveryFieldChange), no new validation path needed.
                                            return [...fields, { ...defaultShortageRecoveryFields, recoveryMaxAmount: outstandingInventoryShortage }]
                                        })
                                    }
                                }}
                            >
                                Add Inventory Shortage Recovery (₦{outstandingInventoryShortage.toLocaleString()} outstanding)
                            </div>}
                        </div>}
                        {
                            salesOpts === 'recovery' && recoveryFields.map((field, index) => {
                                if (field.isInventoryShortage) {
                                    // Compact card for the physical-inventory-reconciliation
                                    // shortage recovery type, same delete/upload helpers as
                                    // the sales-debt card below, no recoverySales/recoveryReason
                                    // selectors since neither concept applies here.
                                    return (
                                        <div className='recoveryblk' key={index}>
                                            <MdDelete
                                                className='recoverydelete'
                                                onClick={() => {
                                                    setRecoveryFields((fields) => fields.filter((ftrfield) => ftrfield !== field))
                                                }}
                                            />
                                            <div className='inpcov'>
                                                <div>Inventory Shortage Recovery, outstanding: ₦{Number(field.recoveryMaxAmount || 0).toLocaleString()}</div>
                                            </div>
                                            <input
                                                className='forminp recoveryReceipt'
                                                style={{ cursor: field.recoveryPoint === 'Employee' ? 'not-allowed' : 'auto' }}
                                                name='recoveryReceipt'
                                                type='text'
                                                placeholder='Enter Receipt Number'
                                                disabled={field.recoveryPoint === 'Employee' || (isView && (companyRecord.status !== 'admin' && !companyRecord?.permissions.includes('allow_recovery_posts')))}
                                                value={field.recoveryReceipt}
                                                onChange={(e) => handleRecoveryFieldChange({ index, e })}
                                            />
                                            <div className='inpcov'>
                                                <div>Recovery Amount</div>
                                                <input
                                                    className='forminp'
                                                    name='recoveryAmount'
                                                    type='number'
                                                    placeholder='Recovery Amount'
                                                    value={field.recoveryAmount}
                                                    disabled={isView}
                                                    onChange={(e) => handleRecoveryFieldChange({ index, e })}
                                                />
                                            </div>
                                            <div className='inpcov'>
                                                <div>Recovery Point</div>
                                                <select
                                                    className='forminp'
                                                    name='recoveryPoint'
                                                    disabled={isView}
                                                    value={field.recoveryPoint}
                                                    onChange={(e) => handleRecoveryFieldChange({ index, e })}
                                                >
                                                    <option value=''>Select Recovery Point</option>
                                                    {Object.keys(payPoints).map((paypoint, pIndex) => (
                                                        <option key={pIndex} value={paypoint}>{`${payPointAccounts[paypoint]}`}</option>
                                                    ))}
                                                    <option key={'em001'} value='Employee'>EMPLOYEE</option>
                                                </select>
                                            </div>
                                            {field.recoveryPoint === 'Employee' &&
                                                <div className='inpcov'>
                                                    <div>Transfer To ID</div>
                                                    <select
                                                        className='forminp'
                                                        name='recoveryTransferId'
                                                        value={field.recoveryTransferId}
                                                        disabled={isView}
                                                        onChange={(e) => handleRecoveryFieldChange({ index, e })}
                                                    >
                                                        <option value=''>Select Transfer ID</option>
                                                        {employees.map((employee) => (
                                                            !employee.dismissalDate && (
                                                                <option key={employee.i_d} value={employee.i_d}>
                                                                    {`(${employee.i_d}) ${employee.firstName.toUpperCase()} ${employee.lastName.toUpperCase()} - ${employee.position}`}
                                                                </option>
                                                            )
                                                        ))}
                                                    </select>
                                                </div>
                                            }
                                            {field.recoveryPoint && <section className='imgview'>
                                                <div className='acpymdt'>Upload Recovery Receipt</div>
                                                {(field.imgId || imageUpload) &&
                                                    <a href={(field?.imgId && fileSrc(field.imgId)) || field?.viewLink || ''} target="_blank" rel="noopener noreferrer">
                                                        <img className='imgtag' src={(field?.imgId ? fileSrc(field.imgId) : '') || (imageUpload ? (URL.createObjectURL(imageUpload)) : '')}
                                                            alt='receipt'
                                                        />
                                                    </a>
                                                }
                                                {!imageUpload && !field.imgId && <div className='inpcov'>
                                                    <div>Upload Image</div>
                                                    <input
                                                        className='forminp'
                                                        name='imgId'
                                                        type='file'
                                                        accept='image/*'
                                                        capture="environment"
                                                        onChange={(e) => handleImageSelect(e)}
                                                    />
                                                </div>}
                                                {(!field.imgId) && <button
                                                    className='imgupld'
                                                    name='imgId'
                                                    style={{ cursor: uploadingReceipt ? 'not-allowed' : 'pointer' }}
                                                    disabled={uploadingReceipt}
                                                    onClick={(e) => handleImageUpload(imageUpload, index, e)}
                                                > Upload</button>}
                                                {(((companyRecord?.status === 'admin' || companyRecord?.permissions?.includes('edit_payment_receipts')) && field.imgId) || imageUpload) && <button
                                                    className='imgupld'
                                                    name='imgId'
                                                    color='red'
                                                    style={{ cursor: deletingReceipt ? 'not-allowed' : 'pointer' }}
                                                    disabled={deletingReceipt}
                                                    onClick={(e) => {
                                                        setImageUpload(null)
                                                        if (field.imgId) handleImageDelete(field.imgId, index, e)
                                                    }}
                                                >Delete</button>}
                                            </section>}
                                        </div>
                                    )
                                }
                                return (
                                    <div className='recoveryblk' key={index}>
                                        <MdDelete
                                            className='recoverydelete'
                                            onClick={() => {
                                                setRecoveryFields((fields) => {
                                                    const updfields = fields.filter((ftrfield) => {
                                                        return ftrfield !== field
                                                    })
                                                    return [...updfields]
                                                })
                                            }}
                                        />
                                        <input
                                            className='forminp recoveryReceipt'
                                            style={{ cursor: field.recoveryPoint === 'Employee' ? 'not-allowed' : 'auto' }}
                                            name='recoveryReceipt'
                                            type='text'
                                            placeholder='Enter Receipt Number'
                                            disabled={field.recoveryPoint === 'Employee' || (isView && (companyRecord.status !== 'admin' && !companyRecord?.permissions.includes('allow_recovery_posts')))}
                                            value={field.recoveryReceipt}
                                            onChange={(e) => {
                                                handleRecoveryFieldChange({ index, e })
                                            }}
                                        />
                                        <div className='inpcov'>
                                            <div>Select Recovery Debts</div>
                                            <select
                                                className='forminp'
                                                name='recoverySales'
                                                type='text'
                                                value={field.recoverySales}
                                                disabled={isView}
                                                onChange={(e) => {
                                                    handleRecoveryFieldChange({ index, e })
                                                }}
                                            >
                                                <option value=''>Select Recovery Debts</option>
                                                {sales.map((sale) => {
                                                    if (
                                                        months[new Date(sale.postingDate).getMonth()] === recoveryMonth &&
                                                        String(new Date(sale.postingDate).getFullYear()) === String(recoveryYear)
                                                    ) {
                                                        return (
                                                            sale.record.map((record, index) => {
                                                                if (record.employeeId === recoveryEmployeeId && (Number(record.debt) + Number(record.shortage) - Number(record.debtRecovered || 0)) > 0) {
                                                                    return (
                                                                        <option key={index} value={sale.createdAt}>{`${sale.postingDate} - ${Number(record.debtRecovered || 0) > 0 ? 'Remaining Debt' : 'Debt'}: ${'₦' + (Number(record.debt) + Number(record.shortage) - Number(record.debtRecovered || 0)).toLocaleString()}`}</option>
                                                                    )

                                                                }
                                                                return undefined
                                                            })
                                                        )
                                                    }
                                                    return undefined
                                                })}
                                                {employees.map((employee) => {
                                                    if (employee.i_d === recoveryEmployeeId) {
                                                        return (
                                                            employee.employeeDebtList?.map((empDebt, index) => {
                                                                if (
                                                                    months[new Date(empDebt.postingDate).getMonth()] === recoveryMonth &&
                                                                    String(new Date(empDebt.postingDate).getFullYear()) === String(recoveryYear)
                                                                ) {
                                                                    return (
                                                                        <option key={index} value={`${recoveryEmployeeId}-${index}`}>{`${empDebt.postingDate} - ${Number(empDebt.debtRecovered || 0) > 0 ? 'Remaining Debt' : 'Debt'}: ${'₦' + (Number(empDebt.debtAmount) - Number(empDebt.debtRecovered ? empDebt.debtRecovered : 0)).toLocaleString()}`}</option>
                                                                    )
                                                                }
                                                                return undefined
                                                            })
                                                        )
                                                    }
                                                    return undefined
                                                })}
                                            </select>
                                        </div>
                                        <div className='inpcov'>
                                            <div>Recovery Amount</div>
                                            <input
                                                className='forminp'
                                                style={{ cursor: field.recoverySales ? 'auto' : 'not-allowed' }}
                                                name='recoveryAmount'
                                                type='number'
                                                placeholder='Recovery Amount'
                                                value={field.recoveryAmount}
                                                disabled={!field.recoverySales || isView}
                                                onChange={(e) => {
                                                    handleRecoveryFieldChange({ index, e })
                                                }}
                                            />
                                        </div>
                                        <div className='inpcov'>
                                            <div>Recovery Reason</div>
                                            <select
                                                className='forminp'
                                                style={{ cursor: field.recoverySales ? 'auto' : 'not-allowed' }}
                                                name='recoveryReason'
                                                type='text'
                                                placeholder='Recovery Reason'
                                                value={field.recoveryReason}
                                                disabled={!field.recoverySales || (isView && (companyRecord.status !== 'admin' && !companyRecord?.permissions.includes('allow_recovery_posts')))}
                                                onChange={(e) => {
                                                    handleRecoveryFieldChange({ index, e })
                                                }}
                                            >
                                                <option value={''}>Recovery Reason</option>
                                                {recoveryReasons.map((reason, index) => {
                                                    return (
                                                        <option key={index} value={reason.i_d}>{`${reason.value}`}</option>
                                                    )
                                                })}
                                            </select>
                                        </div>
                                        <div className='inpcov'>
                                            <div>Recovery Point</div>
                                            <select
                                                className='forminp'
                                                name='recoveryPoint'
                                                type='text'
                                                disabled={isView}
                                                value={field.recoveryPoint}
                                                onChange={(e) => {
                                                    handleRecoveryFieldChange({ index, e })
                                                }}
                                            >
                                                <option value=''>Select Recovery Point</option>
                                                {Object.keys(payPoints).map((paypoint, index) => {
                                                    return <option key={index} value={paypoint}>{`${payPointAccounts[paypoint]}`}</option>
                                                })}
                                                <option key={'em001'} value='Employee'>EMPLOYEE</option>
                                            </select>
                                        </div>
                                        <div className='inpcov'>
                                            <div>Recovery Location</div>
                                            <select
                                                className='forminp'
                                                name='recoveryLocation'
                                                type='text'
                                                disabled={isView}
                                                value={field.recoveryLocation}
                                                onChange={(e) => {
                                                    handleRecoveryFieldChange({ index, e })
                                                }}
                                            >
                                                <option value=''>Select Recovery Location</option>
                                                {Object.keys(salesUnits).filter((fltslunit) => {

                                                    return fltslunit
                                                }).map((saleUnit, index1) => {

                                                    return (
                                                        <option key={index1} value={saleUnit}>{saleUnit.toUpperCase()}</option>
                                                    )
                                                })}
                                            </select>
                                        </div>
                                        {field.recoveryPoint === 'Employee' &&
                                            <div className='inpcov'>
                                                <div>Transfer To ID</div>
                                                <select
                                                    className='forminp'
                                                    name='recoveryTransferId'
                                                    type='text'
                                                    value={field.recoveryTransferId}
                                                    disabled={isView}
                                                    onChange={(e) => {
                                                        handleRecoveryFieldChange({ index, e })
                                                    }}
                                                >
                                                    <option value=''>Select Transfer ID</option>
                                                    {employees.map((employee) => {
                                                        if (!employee.dismissalDate) {
                                                            return (
                                                                <option
                                                                    key={employee.i_d}
                                                                    value={employee.i_d}
                                                                >
                                                                    {`(${employee.i_d}) ${employee.firstName.toUpperCase()} ${employee.lastName.toUpperCase()} - ${employee.position}`}
                                                                </option>
                                                            )
                                                        }
                                                        return undefined
                                                    })}
                                                </select>
                                            </div>
                                        }
                                        <div className='inpcov'>
                                            <div>Recovery Date</div>
                                            <input
                                                className='forminp'
                                                name='recoveryDate'
                                                type='date'
                                                placeholder='Recovery Date'
                                                disabled={isView}
                                                value={field.recoveryDate}
                                                onChange={(e) => {
                                                    handleRecoveryFieldChange({ index, e })
                                                }}
                                            />
                                        </div>
                                        {field.recoveryPoint && <section className='imgview'>

                                            <div className='acpymdt'>Upload Payment Receipt</div>

                                            {(field.imgId || imageUpload) &&
                                                <a href={(field?.imgId && fileSrc(field.imgId)) || field?.viewLink || ''} target="_blank" rel="noopener noreferrer">
                                                    <img className='imgtag' src={(field?.imgId ? fileSrc(field.imgId) : '') || (imageUpload ? (URL.createObjectURL(imageUpload)) : '')}
                                                        alt='receipt'
                                                    />
                                                </a>
                                            }
                                            {!imageUpload && !field.imgId && <div className='inpcov'>
                                                <div>Upload Image</div>
                                                <input
                                                    className='forminp'
                                                    name='imgId'
                                                    type='file'
                                                    accept='image/*'
                                                    capture="environment"
                                                    onChange={(e) => {
                                                        handleImageSelect(e)
                                                    }}
                                                />
                                            </div>}
                                            {(!field.imgId) && <button
                                                className='imgupld'
                                                name='imgId'
                                                style={{ cursor: uploadingReceipt ? 'not-allowed' : 'pointer' }}
                                                disabled={uploadingReceipt}
                                                onClick={(e) => {
                                                    handleImageUpload(imageUpload, index, e)
                                                }}
                                            > Upload</button>}
                                            {((((companyRecord?.status === 'admin' || companyRecord?.permissions?.includes('edit_payment_receipts')) && field.imgId) || imageUpload) && <button
                                                className='imgupld'
                                                name='imgId'
                                                color='red'
                                                style={{ cursor: deletingReceipt ? 'not-allowed' : 'pointer' }}
                                                disabled={deletingReceipt}
                                                onClick={(e) => {
                                                    setImageUpload(null)
                                                    if (field.imgId) {
                                                        handleImageDelete(field.imgId, index, e)
                                                    }
                                                }}
                                            > Delete</button>)
                                            }
                                        </section>}
                                    </div>
                                )
                            })
                        }
                        {salesOpts === 'rentals' && <div className='basic'>
                            <div className='inpcov'>
                                <div>Payment Date</div>
                                <input
                                    className='forminp'
                                    name='paymentDate'
                                    type='date'
                                    placeholder='Rental Date'
                                    value={rentalFields.paymentDate}
                                    disabled={isView}
                                    onChange={(e) => {
                                        const date = new Date(e.target.value)
                                        const today = new Date()
                                        if (date <= today) {
                                            handleRentalFieldChange(e)
                                        } else {
                                            setAlertState('error')
                                            setAlert('You cannot set the payment date in the future!')
                                            setAlertTimeout(5000)
                                        }
                                    }}
                                />
                            </div>
                            <div className='inpcov'>
                                <div>Rental Space</div>
                                <select
                                    className='forminp'
                                    name='rentalSpace'
                                    type='text'
                                    placeholder='Rental Space'
                                    value={rentalFields.rentalSpace}
                                    disabled={isView}
                                    onChange={(e) => {
                                        handleRentalFieldChange(e)
                                    }}
                                >
                                    <option value=''>Select Rental Space</option>
                                    {rentalSpaces.map((space, index) => {
                                        return <option key={index}>{space}</option>
                                    })}
                                </select>
                            </div>
                            <div className='inpcov'>
                                <div>Shop Rent Amount</div>
                                <input
                                    className='forminp'
                                    name='rentalAmount'
                                    type='number'
                                    placeholder='Rental Amount'
                                    value={rentalFields.rentalAmount}
                                    disabled={isView}
                                    onChange={(e) => {
                                        handleRentalFieldChange(e)
                                    }}
                                />
                            </div>
                            <div className='inpcov'>
                                <div>Previous Debt</div>
                                <input
                                    className='forminp'
                                    name='rentalDebt'
                                    type='number'
                                    placeholder='Previous Debt'
                                    value={rentalFields.rentalDebt}
                                    disabled={true}
                                    onChange={(e) => {
                                        handleRentalFieldChange(e)
                                    }}
                                />
                            </div>
                            <div className='inpcov'>
                                <div>Expected Payment</div>
                                <input
                                    className='forminp'
                                    name='expectedPayment'
                                    type='number'
                                    placeholder='Expected Payment'
                                    value={rentalFields.expectedPayment}
                                    disabled={true}
                                    onChange={(e) => {
                                        handleRentalFieldChange(e)
                                    }}
                                />
                            </div>
                            <div className='inpcov'>
                                <div>Payment Amount</div>
                                <input
                                    className='forminp'
                                    name='paymentAmount'
                                    type='number'
                                    placeholder='Payment Amount'
                                    value={rentalFields.paymentAmount}
                                    disabled={isView}
                                    onChange={(e) => {
                                        handleRentalFieldChange(e)
                                    }}
                                />
                            </div>
                            <div className='inpcov'>
                                <div>Select Payment Point</div>
                                <select
                                    className='forminp'
                                    name='payPoint'
                                    type='text'
                                    placeholder='Payment Point'
                                    value={rentalFields.payPoint}
                                    disabled={isView}
                                    onChange={(e) => {
                                        handleRentalFieldChange(e)
                                    }}
                                >
                                    <option value=''>Select Payment Point</option>
                                    {Object.keys(payPoints)
                                        // Only payment methods assigned to Rental Sales in Settings.
                                        .filter((payPoint) => { const m = paymentMethods.find((mm) => mm.name === payPoint); return !Array.isArray(m?.modules) || m.modules.includes('rentalSales'); })
                                        .map((payPoint, index) => {
                                        if (isView) {
                                            return <option key={index} value={payPoint}>{payPointAccounts[payPoint]}</option>
                                        }
                                        else if (!['moniepoint1', 'moniepoint3'].includes(payPoint)) {
                                            return <option key={index} value={payPoint}>{payPointAccounts[payPoint]}</option>
                                        }
                                        return undefined
                                    })}
                                </select>
                            </div>
                            <div className='inpcov'>
                                <div>Rental Receipt</div>
                                <input
                                    className='forminp'
                                    name='rentalReceipt'
                                    type='text'
                                    placeholder='Enter Receipt Number'
                                    title = {rentalFields?.payPoint ? 'Enter Receipt Number' : 'Please Select PayPoint'}
                                    disabled={isView || !rentalFields?.payPoint}
                                    value={rentalFields?.rentalReceipt || ''}
                                    onChange={(e) => {
                                        handleRentalFieldChange(e)
                                    }}
                                />
                            </div>
                            <div className='inpcov'>
                                <div>For The Month of</div>
                                <select
                                    className='forminp'
                                    name='paymentMonth'
                                    type='text'
                                    placeholder='Payment Month'
                                    value={rentalFields.paymentMonth}
                                    disabled={isView}
                                    onChange={(e) => {
                                        handleRentalFieldChange(e)
                                    }}
                                >
                                    <option value=''>Select Payment Month</option>
                                    {months.map((month, index) => {
                                        return <option key={index} value={month}>{month}</option>
                                    })}
                                </select>
                            </div>
                            <div className='inpcov'>
                                <div>Received From</div>
                                <input
                                    className='forminp'
                                    name='receivedFrom'
                                    type='text'
                                    placeholder='Received From'
                                    value={rentalFields.receivedFrom}
                                    disabled={isView}
                                    onChange={(e) => {
                                        handleRentalFieldChange(e)
                                    }}
                                />
                            </div>
                            <div className='inpcov'>
                                <div>Balance Remaining</div>
                                <input
                                    className='forminp'
                                    name='balanceRemaining'
                                    type='number'
                                    placeholder='Balance Remaining'
                                    value={rentalFields.balanceRemaining}
                                    disabled={true}
                                    onChange={(e) => {
                                        handleRentalFieldChange(e)
                                    }}
                                />
                            </div>
                            {<section className='imgview'>

                                <div className='acpymdt'>Upload Rental Receipt</div>

                                {(rentalFields.imgId || rentalReceiptUpload) &&
                                    <a href={(rentalFields?.imgId && fileSrc(rentalFields.imgId)) || rentalFields?.viewLink || ''} target="_blank" rel="noopener noreferrer">
                                        <img
                                            className='imgtag'
                                            src={(rentalFields?.imgId ? fileSrc(rentalFields?.imgId) : '') || (rentalReceiptUpload ? (URL.createObjectURL(rentalReceiptUpload)) : '')}
                                            alt='Rental receipt'
                                        />
                                    </a>
                                }

                                {!rentalReceiptUpload && !rentalFields?.imgId && <div className='inpcov'>
                                    <div>Upload Image</div>
                                    <input
                                        className='forminp'
                                        name='imgId'
                                        type='file'
                                        accept='image/*'
                                        capture="environment"
                                        onChange={(e) => {
                                            handleRentalReceiptSelect(e)
                                        }}
                                    />
                                </div>}

                                {(rentalReceiptUpload) && <button
                                    className='imgupld'
                                    style={{ cursor: uploadingReceipt ? 'not-allowed' : 'pointer' }}
                                    disabled={uploadingReceipt}
                                    onClick={() => {
                                        handleRentalReceiptUpload(rentalReceiptUpload)
                                    }}
                                > Upload</button>}

                                {(((companyRecord?.status === 'admin') && rentalFields?.imgId) || rentalReceiptUpload) && <button
                                    className='imgupld'
                                    color='red'
                                    style={{ cursor: deletingReceipt ? 'not-allowed' : 'pointer' }}
                                    disabled={deletingReceipt}
                                    onClick={() => {
                                        setRentalReceiptUpload(null)
                                        if (rentalFields?.imgId) {
                                            handleRentalReceiptDelete(rentalFields?.imgId)
                                        }
                                    }}
                                > Delete</button>}
                            </section>}
                        </div>}
                        {salesOpts === 'sales' && [...accommodationRecords, ...sessionSalesRecords, ...(isView ? [] : kitchenRecords), ...fields].map((field, index) => {
                            let netTotal = Number(field.cashSales) + Number(field.bankSales) + Number(field.debt) + Number(field.shortage)

                            if (field.isSession) {
                                if (field.debtAccepted) {
                                    netTotal -= (Number(field.debt) - Number(field.unAccountedSales || 0))
                                } else {
                                    if (curSale === null) {
                                        netTotal -= Number(field.debt)
                                    } else {
                                        netTotal -= (Number(field.debt) - Number(field.unAccountedSales || 0))
                                    }
                                }
                            }
                            // console.log('employeeId:', field.employeeId, 'sales:', field.totalSales, 'cash:', field.cashSales, 'bank:',field.bankSales,'debt:', field.debt, 'shortage:', field.shortage, 'net:', netTotal, 'difference:', field.totalSales-netTotal) 
                            if (!isView && !field.isAccommodation && !field.isSession && !field.isKitchen) {
                                field.isSplit = true
                            }
                            return (
                                <div key={index} className='empsalesblk'>
                                    <div className='pdsalesview'>
                                        {`Pending Sales out of ₦${Number(field.totalSales).toLocaleString()}:`} <b> {'₦' + (Number(field.totalSales) - netTotal).toLocaleString()}</b> <b>{` ${field.postingDate ? '(' + getDate(field.postingDate) + ')' : ''}`}</b>
                                    </div>
                                    {!isView && !field.isAccommodation && !field.isSession && !field.isKitchen && <MdDelete
                                        className='salesdelete'
                                        onClick={() => {
                                            setFields((fields) => {
                                                const updfields = fields.filter((ftrfield) => {
                                                    return ftrfield !== field
                                                })
                                                return [...updfields]
                                            })
                                        }}
                                    />}
                                    <div className='empsalesttl'>
                                        {employees.filter((employee) => {
                                            if (employee.i_d === field.employeeId) {
                                                return employee
                                            }
                                            return false
                                        }).map((emp, idt) => {
                                            return (
                                                <div key={idt}>
                                                    {`(${emp.i_d}) ${emp.firstName.toUpperCase()} ${emp.lastName.toUpperCase()} - ${emp.position}`}
                                                </div>
                                            )
                                        })}
                                    </div>
                                    {<div className='basic'>
                                        <div className='inpcov'>
                                            <div>All Sales</div>
                                            <input
                                                className='forminp'
                                                style={{ cursor: 'not-allowed' }}
                                                name='allSales'
                                                type='number'
                                                placeholder='All Sales'
                                                value={field.cashSales + field.bankSales}
                                                disabled={true}
                                                onChange={(e) => {
                                                    handleFieldChange({ index, e })
                                                }}
                                            />
                                        </div>
                                        <div
                                            title={!field.salesPoint ? 'Please Select Sales Point Before Entering Debt' : ''}
                                            className='inpcov'
                                        >
                                            <div
                                                title={!field.salesPoint ? 'Please Select Sales Point Before Entering Debt' : ''}
                                            >
                                                Debt
                                            </div>
                                            <input
                                                className='forminp'
                                                name='debt'
                                                type='number'
                                                placeholder='Debt'
                                                value={field.debt}
                                                style={{ cursor: !field.salesPoint ? 'not-allowed' : 'auto' }}
                                                title={!field.salesPoint ? 'Please Select Sales Point Before Entering Debt' : ''}
                                                disabled={isView || (field.isAccommodation) || (field.isKitchen) || (field.isSession) || !field.salesPoint}
                                                onChange={(e) => {
                                                    handleFieldChange({ index, e })
                                                }}
                                            />
                                        </div>
                                        <div className='inpcov'>
                                            <div>Sales Point</div>
                                            <select
                                                className='forminp'
                                                name='salesPoint'
                                                type='text'
                                                placeholder='Sales Point'
                                                value={field.salesPoint}
                                                disabled={isView || field.salesPoint || (field.isAccommodation) || (field.isKitchen) || (field.isSession)}
                                                onChange={(e) => {
                                                    handleFieldChange({ index, e })
                                                }}
                                            >
                                                <option value=''>Select Sales Point</option>
                                                {Object.keys(salesUnits).filter((fltslunit) => {

                                                    return fltslunit
                                                }).map((saleUnit, index) => {

                                                    return (
                                                        <option key={index} value={saleUnit}>{saleUnit.toUpperCase()}</option>
                                                    )
                                                })}
                                            </select>
                                        </div>
                                        <div className='inpcov'>
                                            <div>Shortage</div>
                                            <input
                                                className='forminp'
                                                name='shortage'
                                                type='number'
                                                placeholder='Shortage'
                                                value={field.shortage}
                                                disabled={isView || (field.isAccommodation) || (field.isKitchen) || (field.isSession)}
                                                onChange={(e) => {
                                                    handleFieldChange({ index, e })
                                                }}
                                            />
                                        </div>
                                        {![0, undefined, null].includes(field.unAccountedSales) && <div className='inpcov'>
                                            <div>Un-Accounted</div>
                                            <input
                                                className='forminp'
                                                name='unAccountedSales'
                                                type='number'
                                                placeholder='Un-Accounted'
                                                value={field.unAccountedSales}
                                                disabled={isView || (field.isAccommodation) || (field.isKitchen) || (field.isSession)}
                                                onChange={(e) => {
                                                    handleFieldChange({ index, e })
                                                }}
                                            />
                                        </div>}
                                        <div className='inpcov'>
                                            <div>Debt Recovered</div>
                                            <input
                                                className='forminp'
                                                style={{ cursor: 'not-allowed' }}
                                                name='debtRecovered'
                                                type='number'
                                                placeholder='Debt Recovered'
                                                value={field.debtRecovered}
                                                disabled={true}
                                                onChange={(e) => {
                                                    handleFieldChange({ index, e })
                                                }}
                                            />
                                        </div>
                                        {field.recoverdList !== undefined && <div
                                            onClick={() => {
                                                // console.log('clicked')
                                                setFields((fields) => {
                                                    const updatedFields = fields.map((field, ind) => {
                                                        if (ind === index) {
                                                            if (!field.viewHistory) {
                                                                field.viewHistory = true
                                                            } else {
                                                                field.viewHistory = false
                                                            }
                                                        }
                                                        return field
                                                    })
                                                    return updatedFields
                                                })
                                            }}
                                            className='addempsales'
                                        >{field.viewHistory ? `Hide Recovery History` : 'View Recovery History'}</div>}
                                        {field.viewHistory && <div>
                                            {field.recoverdList.map((reclist, index) => {
                                                const { recoveryAmount, recoveryPoint, recoveryReceipt, recoveryTransferId, recoveryDate } = reclist
                                                return <div key={index} className='slvwrecovery'>
                                                    <div>Date: <b>{` ${recoveryDate}\t`}</b></div>
                                                    <div>Amount: <b>{` ${'₦' + Number(recoveryAmount).toLocaleString()}`}</b></div>
                                                    <div>{!recoveryTransferId ? 'Paid to: ' : 'Moved to'}<b>{` ${!recoveryTransferId ? `${recoveryPoint.toUpperCase()} ${companyRecord?.status === 'admin' ? `(${recoveryReceipt})` : ''}` : ''}`}</b>
                                                        <b>{recoveryTransferId && employees.filter((employee) => {
                                                            return employee.i_d === recoveryTransferId
                                                        }).map((emp, idt) => {
                                                            return (
                                                                <span key={idt}>
                                                                    {`${emp.firstName.toUpperCase()} (${emp.i_d})`}
                                                                </span>
                                                            )
                                                        })}
                                                        </b></div>
                                                </div>
                                            })}
                                        </div>}
                                        {!field.isDebtSales && Object.keys(salesUnits).map((salesUnit, id) => {
                                            if (salesUnit === field.salesPoint) {
                                                return (
                                                    <SalesEntry
                                                        key={id}
                                                        handleFieldChange={handleFieldChange}
                                                        salesUnits={salesUnits}
                                                        payPointAccounts={payPointAccounts}
                                                        salesUnit={salesUnit}
                                                        field={field}
                                                        isView={isView}
                                                        index={index}
                                                    />
                                                )
                                            }
                                            return undefined
                                        })}

                                    </div>}
                                </div>
                            )
                        })}

                    </div>
                    {(!isView || salesOpts === 'recovery' || curApproval !== null) && <div className='confirm'>
                        {salesOpts === 'sales' && <div className='inpcov salesinpcov'>
                            <input
                                className='forminp'
                                name='postingDate'
                                type='date'
                                placeholder='Posting Date'
                                value={postingDate}
                                disabled={isView}
                                onChange={(e) => {
                                    const date = new Date(e.target.value)
                                    const today = new Date()
                                    if (date <= today) {
                                        setPostingDate(e.target.value)
                                    } else {
                                        setAlertState('error')
                                        setAlert('You cannot set the posting date in the future!')
                                        setAlertTimeout(5000)
                                    }
                                }}
                            />
                        </div>}
                        {salesOpts === 'recovery' && <div className='inpcov salesinpcov' style={{ display: 'flex' }}>
                            <select
                                className='forminp'
                                name='recoveryMonth'
                                type='text'
                                value={recoveryMonth}
                                disabled={isView || !recoveryYear}
                                onChange={(e) => {
                                    const month = e.target.value
                                    const today = new Date()
                                    if (months.indexOf(month) <= today.getMonth() || Number(recoveryYear) < (today.getFullYear())) {
                                        setRecoveryMonth(month)
                                        if (months.indexOf(month) < today.getMonth()) {
                                            setAlertState('info')
                                            setAlert('Are you sure? You have selected a previous month!')
                                            setAlertTimeout(2000)
                                        }
                                    } else {
                                        setAlertState('error')
                                        setAlert('You cannot set the recovery month in the future!')
                                        setAlertTimeout(5000)
                                    }
                                }}
                            >
                                <option value=''>Select Recovery Month</option>
                                {months.map((month, index) => {
                                    return (
                                        <option key={index}>{month}</option>
                                    )
                                })}
                            </select>
                            <select
                                className='forminp'
                                name='recoveryYear'
                                type='text'
                                value={recoveryYear}
                                disabled={isView}
                                onChange={(e) => {
                                    const year = e.target.value
                                    const today = new Date()
                                    if (year <= today.getFullYear()) {
                                        setRecoveryYear(year)
                                        if (year < today.getFullYear()) {
                                            setAlertState('info')
                                            setAlert('Are you sure? You have selected a previous year!')
                                            setAlertTimeout(2000)
                                        }
                                    } else {
                                        setAlertState('error')
                                        setAlert('You cannot set the recovery year in the future!')
                                        setAlertTimeout(5000)
                                    }
                                }}
                            >
                                <option value=''>Select Recovery Year</option>
                                {years.map((year, index) => {
                                    return (
                                        <option key={index}>{year}</option>
                                    )
                                })}
                            </select>
                        </div>}
                        {salesOpts === 'sales' && <div className='yesbtn salesyesbtn'
                            style={{
                                cursor: (fields.length || (accommodationRecords.length || sessionSalesRecords.length)) ? 'pointer' : 'not-allowed'
                            }}
                            onClick={() => {
                                if (fields.length || (accommodationRecords.length || sessionSalesRecords.length)) {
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
                                            // setIsProductView(false)
                                            // setProductAdd(true)      
                                            if (companyRecord?.status !== 'admin') {
                                                setAlertState('error')
                                                setAlert('You are not allowed to post sales!')
                                                setAlertTimeout(3000)
                                                return
                                            }
                                            if (curApproval && curApproval?.approved) {
                                            }
                                            runApprovalWorkFlow(postingDate, curApproval, 'sales', 'postsales', data, addSales)
                                        } else {
                                            setAlertState('error')
                                            setAlert('You still have active POS/Delivery sessions for this posting date. Please end them before posting!')
                                            setAlertTimeout(5000)
                                        }
                                    }
                                    data.forEach((field) => {
                                        let enteredSales = Number(field.cashSales) + Number(field.bankSales) +
                                            Number(field.debt) + Number(field.shortage)
                                        if (field.isSession) {
                                            if (field.debtAccepted) {
                                                if (field.unAccountedSales) {
                                                    enteredSales -= (Number(field.debt) - Number(field.unAccountedSales))
                                                }
                                            } else {
                                                if (curSale === null) {
                                                    enteredSales -= Number(field.debt)
                                                } else {
                                                    if (field.unAccountedSales) {
                                                        enteredSales -= (Number(field.debt) - Number(field.unAccountedSales))
                                                    }
                                                }
                                            }
                                        }

                                        if (Math.round(enteredSales) === Math.round(Number(field.totalSales))) {
                                            rt++
                                            if (rt === data.length) {
                                                validateSales()
                                            }
                                        } else {
                                            if (Math.round(enteredSales) < Math.round(Number(field.totalSales))) {
                                                ct++
                                            } else if (Math.round(enteredSales) > Math.round(Number(field.totalSales))) {
                                                wt++
                                            }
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
                                        setAlert('Positive Diffrence(s) Detected. Would you like to accept these diffrences as Debt?')
                                        setAlertTimeout(15000)
                                    }
                                }
                            }}
                        >{curApproval ? (curApproval.approved ? postStatus : (isApprover ? 'Approve Request' : 'Request Approval')) : (isApprover ? 'Approve Request' : 'Request Approval')}</div>}
                        {salesPostingProgress && salesPostingProgress.status === 'in-progress' && (
                            <div className='posting-progress-note' style={{ fontSize: '0.85em', color: '#666', marginTop: 4 }}>
                                {salesPostingProgress.kind === 'removeDoc_reversal' ? 'Reversing ledger entries...' : 'Posting ledger entries...'} ({salesPostingProgress.completed || 0}/{salesPostingProgress.total || 1})
                            </div>
                        )}
                        {salesOpts === 'recovery' && ((companyRecord?.status === 'admin') || recoveryVal) && <div className='yesbtn salesyesbtn'
                            style={{
                                cursor: (recoveryFields.length && !postingRecovery) ? 'pointer' : 'not-allowed'
                            }}
                            onClick={async () => {
                                if (recoveryFields.length) {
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
                                        if (recoveryReceipt) {
                                            ct++
                                        }
                                        if (recoveryAmount) {
                                            ct1++
                                        }
                                        if (recoveryDate) {
                                            ct2++
                                        }
                                        if (recoveryPoint) {
                                            ct3++
                                        }
                                        if (recoveryReason) {
                                            ct4++
                                            if (Number(recoveryReason || 0) > 1) {
                                                foundDebtReasons.push(recoveryReason)
                                            }
                                        }
                                        if (recoveryLocation) {
                                            ct6++
                                        }
                                    })
                                    if (ct === requiredNo && ct1 === requiredNo && ct2 === requiredNo && ct3 === requiredNo && ct4 === requiredNo && ct6 === requiredNo) {
                                        const recoveryData = {
                                            recoveryFields,
                                            recoveryEmployeeId,
                                            recoveryMonth,
                                            recoveryYear
                                        }

                                        let voidReceiptDetails = {}
                                        let voidReceipts = []
                                        const recoveryPoints = []
                                        recoveryFields.forEach((field) => {
                                            let usedReceipt = paymentReceipts.find((payrec) => {
                                                const payRecs = String(payrec?.paymentReceipt).split(',').map((rec) => {
                                                    if (rec.trim('').toLowerCase() === 'cash') {
                                                        return rec.trim('')
                                                    } else {
                                                        return Number(rec.trim(''))
                                                    }
                                                }).filter((fltRec) => {
                                                    return fltRec !== 'cash'
                                                })
                                                let accRecs = String(field.recoveryReceipt).split(',').filter((rec) => {
                                                    return rec.trim('').toLowerCase() !== 'cash'
                                                })
                                                let accRecFiltered = accRecs.filter((fltRec) => {
                                                    return (
                                                        (payrec.paymentReceipt === Number(fltRec)
                                                            || payRecs.includes(Number(fltRec)))
                                                        && payrec.paymentPoint === field.recoveryPoint
                                                    )
                                                })
                                                return accRecFiltered.length > 0
                                            })
                                            if (usedReceipt) {
                                                voidReceipts.push(usedReceipt)
                                                recoveryPoints.push(usedReceipt.paymentPoint)
                                            }
                                        })

                                        if (voidReceipts.length) {
                                            voidReceiptDetails = {
                                                voidReceipt: voidReceipts[0]?.paymentReceipt,
                                                voidReceiptDate: voidReceipts[0]?.paymentDate,
                                                voidReceiptPoint: voidReceipts[0]?.paymentPoint,
                                                voidReceiptAmount: voidReceipts[0]?.paymentAmount,
                                                voidReceiptModule: voidReceipts[0]?.paymentModule,
                                                voidReceiptHandler: voidReceipts[0]?.paymentHandler
                                            }
                                            recoveryData.voidReceipt = voidReceiptDetails
                                            if (companyRecord?.status === 'admin' || companyRecord?.permissions.includes('approveRecovery')) {
                                                if (foundDebtReasons.length && foundDebtReasons.length === voidReceipts.length) {
                                                } else {
                                                    setAlertState('error')
                                                    setAlert(`Receipt Number Already Used For ${recoveryPoints.join(', ')} Payment Point(s)`);
                                                    setAlertTimeout(5000)
                                                    return
                                                }
                                            }
                                        } else {
                                            let voidReceipts1 = []
                                            recoveryFields.forEach((field) => {
                                                let voidReceipts2 = paymentReceipts.filter((payrec) => {
                                                    const payRecs = String(payrec?.paymentReceipt).split(',').map((rec) => {
                                                        if (rec.trim('').toLowerCase() === 'cash') {
                                                            return rec.trim('')
                                                        } else {
                                                            return Number(rec.trim(''))
                                                        }
                                                    }).filter((fltRec) => {
                                                        return fltRec !== 'cash'
                                                    })
                                                    let accRecs = String(field.recoveryReceipt).split(',').filter((rec) => {
                                                        return rec.trim('').toLowerCase() !== 'cash'
                                                    })
                                                    let accRecFiltered = accRecs.filter((fltRec) => {
                                                        // An earlier payment at this point already used a higher receipt
                                                        // number, so this one is out of sequence. The approver sees it as a
                                                        // void receipt. This used forEach, whose return is thrown away, so
                                                        // the check never found anything.
                                                        return payRecs.some((prtRec) => {
                                                            return (
                                                                String(fltRec).toLowerCase() !== 'cash' && Number(prtRec) > Number(fltRec)
                                                                && payrec.paymentPoint === field.recoveryPoint && payrec.paymentDate < field.recoveryDate
                                                            )
                                                        })
                                                    })
                                                    return accRecFiltered.length > 0
                                                })
                                                if (voidReceipts2.length) {
                                                    voidReceipts1 = voidReceipts1.concat(voidReceipts2)
                                                }
                                            })
                                            if (voidReceipts1.length) {
                                                voidReceiptDetails = {
                                                    voidReceipt: voidReceipts1[0]?.paymentReceipt,
                                                    voidReceiptDate: voidReceipts1[0]?.paymentDate,
                                                    voidReceiptPoint: voidReceipts1[0]?.paymentPoint,
                                                    voidReceiptAmount: voidReceipts1[0]?.paymentAmount,
                                                    voidReceiptModule: voidReceipts1[0]?.paymentModule,
                                                    voidReceiptHandler: voidReceipts1[0]?.paymentHandler
                                                }
                                                recoveryData.voidReceipt = voidReceiptDetails
                                                // setAlertState('error')
                                                // setAlert('Payment Receipt Number Already Used for an Earlier Date for the Selected Payment Point!')
                                                // setAlertTimeout(5000)
                                                // return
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
                                            if (result) {
                                                setPostingRecovery(false)
                                            }
                                        }
                                    } else {
                                        setAlertState('error')
                                        setAlert(
                                            `${ct < requiredNo ? ' "All Receipt Numbers Must Be Entered", ' : ''}\
                                            ${ct1 < requiredNo ? ' "All Recovery Amounts Must Be Greater Than 0", ' : ''}\
                                            ${ct3 < requiredNo ? ' "All Recovery Points Must Be Selected", ' : ''}\
                                            ${ct6 < requiredNo ? ' "All Recovery Locations Must Be Selected", ' : ''}\
                                            ${ct4 < requiredNo ? ' "All Recovery Reasons Must Be Specified", ' : ''}\
                                            ${ct2 < requiredNo ? ' "All Recovery Dates Must Be Specified", ' : ''}`
                                        )
                                        setAlertTimeout(3000)
                                        // ${ct5<requiredNo?' "All Recovery Images Must Be Uploaded", ':''}\
                                    }
                                }
                            }}
                        >{curApproval ? (curApproval?.approved ? recoveryStatus : (isApprover ? 'Approve Request' : 'Request Approval')) : (isApprover ? 'Post Recovery' : 'Request Approval')}</div>}

                        {salesOpts === 'rentals' && <div className='yesbtn salesyesbtn'
                            style={{
                                cursor: (rentalFields.paymentAmount && rentalFields.expectedPayment) ? 'pointer' : 'not-allowed'
                            }}
                            onClick={() => {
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
                                }else{
                                    setAlertState('error')
                                    setAlert('Please fill in all fields!')
                                    setAlertTimeout(3000)
                                }
                            }}
                        >{curApproval ? (curApproval.approved ? rentalsStatus : (isApprover ? 'Approve Request' : 'Request Approval')) : (isApprover ? 'Post Rental' : 'Request Approval')}</div>}
                        {rentalPostingProgress && rentalPostingProgress.status === 'in-progress' && (
                            <div className='posting-progress-note' style={{ fontSize: '0.85em', color: '#666', marginTop: 4 }}>
                                {rentalPostingProgress.kind === 'removeDoc_reversal' ? 'Reversing ledger entries...' : 'Posting ledger entries...'} ({rentalPostingProgress.completed || 0}/{rentalPostingProgress.total || 1})
                            </div>
                        )}
                    </div>}
                </div>
            </div>
        </>
    )
}

const SalesEntry = ({ salesUnits, salesUnit, payPointAccounts, field, index, handleFieldChange, isView }) => {
    const [open, setOpen] = useState(false)
    const [salesAmount, setSalesAmount] = useState(0)
    const [kitchenSalesAmount, setKitchenSalesAmount] = useState(0)
    useEffect(() => {
        var sum = 0
        Object.keys(field[salesUnit]).forEach((payPoint) => {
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
    return (
        <div className='salesunit'>
            <div className='salesunittag'>
                <div>
                    {salesUnit.toUpperCase()}
                </div>
                <div><b>Sales ({salesUnit}): </b>{`${Number(salesAmount).toLocaleString()}`}</div>
                {kitchenSalesAmount > 0 && <div><b>Sales ({`Kitchen`}): </b>{`${Number(kitchenSalesAmount).toLocaleString()}`}</div>}
                {open ?
                    <FaChevronUp
                        className='viewsales'
                        onClick={() => {
                            setOpen(!open)
                        }}
                    />
                    : <FaChevronDown
                        className='viewsales'
                        onClick={() => {
                            setOpen(!open)
                        }}
                    />}
            </div>
            {open && Object.keys(salesUnits[salesUnit]).map((payPoint, id) => {
                return (
                    field?.isSplit ?
                        <div style={{ display: 'block', padding: '0px 5px', margin: '5px', border: 'solid black 0.8px', borderRadius: '5px' }}>
                            <div className='inpcov' key={id}>
                                <div>{`(${salesUnit}) ${payPointAccounts[payPoint]}`}</div>
                                <input
                                    className='forminp'
                                    name={salesUnit}
                                    category={payPoint}
                                    type='number'
                                    placeholder={payPoint}
                                    value={field[salesUnit][payPoint]}
                                    disabled={isView || (field.isAccommodation) || (field.isKitchen) || (field.isSession)}
                                    onChange={(e) => {
                                        handleFieldChange({ index, e })
                                    }}
                                />
                            </div>
                            <div className='inpcov' key={id + 'a'}>
                                <div>{`(${'Kitchen'}) ${payPointAccounts[payPoint]}`}</div>
                                <input
                                    className='forminp'
                                    name={`Kitchen-${salesUnit}`}
                                    category={payPoint}
                                    type='number'
                                    placeholder={payPoint}
                                    value={field[`Kitchen-${salesUnit}`]?.[payPoint] || ''}
                                    disabled={isView || (field.isAccommodation) || (field.isKitchen) || (field.isSession)}
                                    onChange={(e) => {
                                        handleFieldChange({ index, e })
                                    }}
                                />
                            </div>
                        </div>
                        : <div className='inpcov' key={id}>
                            <div>{payPointAccounts[payPoint]}</div>
                            <input
                                className='forminp'
                                name={salesUnit}
                                category={payPoint}
                                type='number'
                                placeholder={payPoint}
                                value={field[salesUnit][payPoint]}
                                disabled={isView || (field.isAccommodation) || (field.isKitchen) || (field.isSession)}
                                onChange={(e) => {
                                    handleFieldChange({ index, e })
                                }}
                            />
                        </div>
                )
            })}
        </div>
    )
}

export default Sales


const AddProduct = ({
    products, productAdd, setProductAdd, categories, uoms, wrhs, isProductView, curSale,
    setIsProductView, handleProductSales, salesEntries, setSalesEntries, fields,
    getDate, companyRecord, centralCompany, addingProducts, setAddingProducts, setPostedProducts,
    runApprovalWorkFlow, isProductApprover
}) => {
    const [category, setCategory] = useState('all')
    const [wrh, setWrh] = useState(isProductView ? Object.keys(salesEntries)[0] : (wrhs.find((wr) => { return !wr.purchase })?.name || 'default'))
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

    const resetSalesEntries = () => {
        const allEntries = {}
        const wrhEntries = [...products].map((product, index) => {
            const uom1 = uoms.filter((uom) => {
                return uom.code === product.purchaseUom
            })


            return {
                productId: product.i_d,
                index: index,
                name: product.name,
                category: product.category,
                quantity: '',
                baseQuantity: 0,
                salesUom: product.salesUom,
                baseUom: uom1[0]?.base,
                // costPrice: cummulativeUnitCostPrice,
                costPrice: Number(product.costPrice),
                salesPrice: product.salesPrice,
                vipPrice: product.vipPrice,
                totalSales: '',
                entryType: 'Sales',
                documentType: 'Shipment'
            }
        })


        wrhs.forEach((wrh) => {
            if (!wrh.purchase) {
                allEntries[wrh.name] = [...wrhEntries]
            }
        })
        setSalesEntries(allEntries)
    }

    const setApprovalEntries = (approval) => {
        const allEntries = {}
        const wrhEntries = [...products].map((product, index) => {
            const uom1 = uoms.filter((uom) => {
                return uom.code === product.purchaseUom
            })


            return {
                productId: product.i_d,
                index: index,
                name: product.name,
                category: product.category,
                quantity: '',
                baseQuantity: 0,
                salesUom: product.salesUom,
                baseUom: uom1[0]?.base,
                // costPrice: cummulativeUnitCostPrice,
                costPrice: Number(product.costPrice),
                salesPrice: product.salesPrice,
                vipPrice: product.vipPrice,
                totalSales: '',
                entryType: 'Sales',
                documentType: 'Shipment'
            }
        })

        wrhs.forEach((wrh) => {
            if (!wrh.purchase) {
                if (approval.data[wrh.name]) {
                    allEntries[wrh.name] = approval.data[wrh.name]
                } else {
                    if (approval.data[wrh.name]?.length && approval.message) {
                        allEntries[wrh.name] = approval.data[wrh.name]
                    } else {
                        allEntries[wrh.name] = [...wrhEntries]
                    }
                }
            }
        })

        setSalesEntries(allEntries)
    }

    useEffect(() => {
        setAddingProducts(false)
        if (!isProductView) {
            // console.log('not product View')
            if (curSale !== null && localStorage.getItem(`sales-${curSale?.createdAt}`)) {
                // console.log('found local storage')
                if (!curSale.approval) {
                    setSalesEntries(JSON.parse(localStorage.getItem(`sales-${curSale.createdAt}`)))
                } else {
                    setApprovalEntries(curSale.approval)
                }

            } else if (!localStorage.getItem(`sales-${curSale?.createdAt}`)) {
                // console.log('no local storage found!')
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
        var totalAmount = 0
        Object.keys(salesEntries).forEach((wh) => {
            salesEntries[wh].forEach((entry) => {
                if (entry.totalSales) {
                    totalAmount += Number(entry.totalSales)
                }
            })
        })
        setTotalAmount(totalAmount)
        if (curSale !== null) {
            const { totalCashSales, totalDebt, record,
                totalShortage, totalBankSales
            } = (curSale || {})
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
            let totalSalesAmount = Number(totalCashSales) + Number(totalBankSales) + Number(totalDebt) + Number(totalShortage) - accommodationAmount - sessionSalesAmount
            if (curSale.salesSessions && isProductView) {
                totalSalesAmount += Number(sessionSalesAmount)
            }
            setTotalSalesAmount(totalSalesAmount)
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
            const totalSalesAmount = totalCashSales + totalBankSales + totalDebt + totalShortage
            setTotalSalesAmount(totalSalesAmount)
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
                const uom2 = uoms.filter((uom) => {
                    return uom.code === salesEntries[wrh][index].salesUom
                })
                const originalEntries = structuredClone({ salesEntries })
                var updatedWrh = [...salesEntries[wrh]]
                updatedWrh[index][name] = Number(value)
                updatedWrh[index].baseQuantity = Number(value) * Number(uom2[0]?.multiple)
                if (wrh === 'vip') {
                    updatedWrh[index].totalSales = updatedWrh[index].baseQuantity * (Number(updatedWrh[index].vipPrice) || Number(updatedWrh[index].salesPrice))
                } else if (wrh === 'kitchen') {
                    updatedWrh[index].totalVipSales = updatedWrh[index].baseQuantity * (Number(updatedWrh[index].vipPrice) || Number(updatedWrh[index].salesPrice))
                    updatedWrh[index].totalSales = updatedWrh[index].baseQuantity * Number(updatedWrh[index].salesPrice)
                }
                else {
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

    return (
        <>
            <div className='addproduct'>
                <div className='add-products' ref={targetRef}>
                    <p data-report-address style={{ display: 'none', margin: '0 0 6px', fontSize: 12 }} />
                    {centralCompany?.logoUrl && <img src={centralCompany.logoUrl} alt="" style={{ maxWidth: 60, maxHeight: 60, objectFit: 'contain', display: 'block', marginBottom: 6 }} crossOrigin="anonymous" />}
                    <div className='slprwh-cover' onClick={(e) => {
                        const name = e.target.getAttribute('name')
                        if (name) {
                            setCategory('all')
                            setWrh(name)
                        }
                    }}>
                        {
                            wrhs.map((wh, id) => {
                                if (!wh.purchase && wh?.productCategories?.length) {
                                    if (isProductView) {
                                        return Object.keys(salesEntries).includes(wh.name) && <div key={id} className={'slprwh ' + (wrh === wh.name ? 'slprwh-clicked' : '')} name={wh.name}>{wh.name}</div>
                                    } else {
                                        return <div key={id} className={'slprwh ' + (wrh === wh.name ? 'slprwh-clicked' : '')} name={wh.name}>{wh.name}</div>
                                    }
                                }
                                return undefined
                            })
                        }
                        <div className='slprwh-cover-txt'>{`Remaining (${(Number(totalSalesAmount) - Math.abs(Number(totalAmount))).toLocaleString()}) Out Of ${(Number(totalSalesAmount)).toLocaleString()}`}</div>
                        {(!isProductView || (curSale.approval?.message && curSale.approval !== undefined)) && <div
                            className='slprwh-print'
                            onClick={() => {
                                resetSalesEntries()
                            }}
                        >Reset</div>}
                        {(companyRecord?.status === 'admin' || companyRecord?.permissions.includes('export_sales_report')) && isProductView && <div
                            className='slprwh-print'
                            onClick={() => {
                                printToPDF()
                            }}
                        >Print Product</div>}
                    </div>
                    <div className='add-products-button'>
                        {!isProductView && <div
                            className='add-products-button-add'
                            style={{ cursor: addingProducts ? 'not-allowed' : 'pointer' }}
                            onClick={() => {
                                if (!addingProducts) {
                                    setAddingProducts(true)
                                    handleProductSales()
                                }
                            }}
                        >{curSale === null ?
                            (curSale.approval?.approved ? 'Add and Post' : (isProductApprover ? 'Approve Request' : 'Request Approval'))
                            : (curSale.approval?.approved ? 'Save' : (isProductApprover ? 'Approve Request' : 'Request Approval'))
                            }</div>}
                        <div
                            className='add-products-button-cancel'
                            onClick={() => {
                                setPostedProducts([])
                                setIsProductView(false)
                                setProductAdd(false)
                                if (!isProductView) {
                                    if (curSale !== null && [undefined, null].includes(curSale.approval)) {
                                        localStorage.setItem(`sales-${curSale.createdAt}`, JSON.stringify(salesEntries));
                                    }
                                }
                                setSalesEntries({})
                            }}
                        >{isProductView ? 'Close' : 'Cancel'}</div>
                    </div>
                    <div>
                        <select
                            className='add-products-category-select'
                            type='text'
                            name='category'
                            value={category}
                            onChange={(e) => { setCategory(e.target.value) }}
                        >
                            <option value={'all'}>Filter Products</option>
                            {categories.map((cat, id) => {
                                return (wrhs.find((wh) => { return wh.name === wrh })?.productCategories?.includes(cat.code) && <option key={id} value={cat.code}>{cat.name}</option>)
                            })}
                        </select>
                    </div>
                    <div className='add-products-title slprwh-add'>Product Sales Details</div>
                    <div className='add-products-content-wrapper'>
                        <div className='add-products-content-header'>
                            <div>Product Name</div>
                            <div>Product ID</div>
                            <div>Sales Quantity</div>
                            <div>Sales UOM</div>
                            <div>{
                                `
                                    Total Sales Amount
                                    ${(companyRecord.status === 'admin' || true) ?
                                    (`(${salesEntries[wrh]?.reduce((sum, entry) => sum + Math.abs(Number(entry.totalSales)), 0).toLocaleString()})`)
                                    : ''
                                }
                                `
                            }</div>
                        </div>
                        {Object.keys(salesEntries).length === 0 && isProductView && <div className='load-products'><span>Loading Sales Products...</span></div>}
                        {salesEntries[wrh]?.filter((flent) => {
                            if (flent.salesPrice || flent.vipPrice) {
                                if (category === 'all') {
                                    if (wrhs.find((wh) => { return wh.name === wrh })?.productCategories?.includes(flent.category)) {
                                        return flent
                                    }
                                } else {
                                    return flent.category === category
                                }
                            }
                            return false
                        }).sort((a, b) => {
                            const numA = parseInt(a.productId.replace("PD", ""), 10);
                            const numB = parseInt(b.productId.replace("PD", ""), 10);
                            return numA - numB;
                        }).map((entry, index) => {
                            return (
                                <div key={index} className='add-products-content-entry'>
                                    <div>{entry.name}</div>
                                    <div>{entry.productId}</div>
                                    <div>
                                        <input
                                            type='number'
                                            name='quantity'
                                            value={isProductView ? Math.abs(Number(entry.quantity)) : entry.quantity}
                                            onChange={(e) => { handleSalesUdpate(e, entry.index) }}
                                            disabled={isProductView || (!curSale.approval?.message && curSale.approval !== undefined)}
                                        />
                                    </div>
                                    <div>
                                        <select
                                            name='salesUom'
                                            value={entry.salesUom}
                                            onChange={(e) => { handleSalesUdpate(e, entry.index) }}
                                            disabled={isProductView || (!curSale.approval?.message && curSale.approval !== undefined) || true}
                                        >
                                            {uoms.map((uom, idx) => {
                                                return (
                                                    <option key={idx} value={uom.code}>{uom.name}</option>
                                                )
                                            })}
                                        </select>
                                    </div>
                                    <div>
                                        <select
                                            name='totalSales'
                                            type='number'
                                            value={isProductView ? Math.abs(Number(entry.totalSales)) : entry.totalSales}
                                            disabled={wrh !== 'kitchen' || !entry.quantity || isProductView || (!curSale.approval?.message && curSale.approval !== undefined)}
                                            onChange={(e) => { handleSalesUdpate(e, entry.index) }}
                                        >
                                            <option value={isProductView ? Math.abs(Number(entry.totalSales)) : entry.totalSales}>{isProductView ? Math.abs(Number(entry.totalSales)) : entry.totalSales}</option>
                                            <option value={isProductView ? Math.abs(Number(entry.totalVipSales)) : entry.totalVipSales}>{isProductView ? Math.abs(Number(entry.totalVipSales)) : entry.totalVipSales}</option>
                                        </select>
                                    </div>
                                </div>
                            )
                        })}
                    </div>                    
                </div>
            </div>
        </>
    )
}
