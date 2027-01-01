import { designFor, keepReceiptLogos, printReceipt as printReceiptPage, receiptHtml } from '../../Resources/receiptPrint'
import { findUsedReceipt } from '../../Resources/receiptMatch';
import React, { useState, useEffect, useContext, useRef, useMemo } from 'react';
import { useNavigate, useLocation } from 'react-router-dom';
import ContextProvider from '../../Resources/ContextProvider';
import './PointOfSales.css';
import TransactionReports from '../Shared/TransactionReports/TransactionReports';
import {
    loadPendingChanges,
    putOrder,
    putTable,
    putSession,
    putSessionManager,
    putInventoryTransactions,
    markPendingChangeSynced,
} from '../../Resources/offlineDb';
// queuePendingChange here is submitChange: written to this device's queue,
// then sent at once; { immediate: true } waits for the server's answer (see
// offlineSync.js). Order changes carry an action and the till's full copy of
// the order (snapshot), so the server can apply a payment, cancellation or
// delivery by its own rules and rebuild an order that never reached it.
import { syncPendingChanges, submitChange as queuePendingChange, checkReadyToClose, describeNotReady, describeQuiet, getChangeResult, getQueueSummary, processChange } from '../../Resources/offlineSync';
import { orderBusinessFields, deliveryBusinessFields, businessDayOf } from '../../Resources/businessDay';
import { getTerminalId, generateClientTxnId } from '../../Resources/clientTxnId';
import SessionManagerReconcile from './SessionManagerReconcile';
import SessionManagerRepair from './SessionManagerRepair';
import UnsyncedDevices from './UnsyncedDevices';
import SessionNotice from '../Shared/SessionNotice/SessionNotice';
import { namesFrom, notSyncedNotice, orderLines, sessionLines, unfinishedOrdersNotice, humanise, whenText } from '../../Resources/sessionNotices';
import { isUnfinishedOrder } from '../../Resources/openSessionSales';
import { BlindCountFields, BlindReview, CountHistory, countsLocked, lastCounts, takeCount, withLatestCount } from './SessionCount';
import { countedPlaces, sellsNow, soldFrom } from '../../Resources/locations'
import { confirmAction } from '../../Resources/confirmAction'
import { twoDp } from '../../Resources/twoDp';
import TableBoard from './parts/TableBoard';
import ProductPicker from './parts/ProductPicker';
import Ticket from './parts/Ticket';
import OrderFacts, { SyncBadge } from './parts/OrderFacts';
import usePendingSync from './parts/usePendingSync';
import QtyPad from './parts/QtyPad';
import useRecipeDishes from '../Shared/useRecipeDishes';
import { receiptVat, useTillProducts, useVat } from '../Shared/vat';
import useControlledProducts from '../Shared/useControlledProducts';
import { ShortageAccounts, ShortageGoesTo, ShortageNote, noteGiven, settledLines, useShortageAccounts, useStaffDebt } from '../Shared/staffDebt';
import ControlledPrompt from './parts/ControlledPrompt';
import FolioTender from './parts/FolioTender';
import VoucherTender from './parts/VoucherTender';
import { useModuleLink } from '../Shared/ui/place';
import { VoucherForm } from '../Returns/Returns';
import LoyaltyTender from './parts/LoyaltyTender';
import engine from '../../Resources/pricingEngine';
import SessionBanner, { dayClockText, runningFor } from './parts/SessionBanner';
import { Button, Card, Dialog, Empty, Field, Loading, Notice, Paged, SearchBox, SectionHead, SlideOver, Stat, Tabs, Tag } from '../Shared/ui/kit';
import { IoAdd, IoArrowBack, IoCardOutline, IoCashOutline, IoCheckmarkCircle, IoChevronBack, IoChevronForward, IoDocumentTextOutline, IoGiftOutline, IoListOutline, IoStarOutline, IoPlayCircleOutline, IoPrintOutline, IoReceiptOutline, IoSearch, IoStopCircleOutline, IoSyncOutline } from 'react-icons/io5';

// The Most sold chip shares the category filter, under a code no real category can have.
const MOST_SOLD = '__most_sold__';

// Which locations set in Settings, POS Reconciliation, still have no closing
// stock saved for a session's business day. Asked of the server when the
// session is about to end, so a count saved on another device is seen.
// `unchecked` carries the reason when the server could not be asked.
const reconciliationGap = async ({ settings, fetchServer, server, formatDateToDefault, session }) => {
    const setting = (settings || []).find((entry) => entry.name === 'posReconciliation')
    const places = (settings || []).find((entry) => entry.name === 'warehouses')?.warehouses
    const required = setting?.enabled ? countedPlaces(setting.locations, places) : []
    if (!required.length || !session?.start) return { missing: [], postingDate: '' }
    const postingDate = formatDateToDefault(session.start)
    let resp = await fetchServer("POST", { postingDate }, "inventoryReconciliation/getForDate", server)
    if (resp?.err) {
        await new Promise((resolve) => setTimeout(resolve, 1200))
        resp = await fetchServer("POST", { postingDate }, "inventoryReconciliation/getForDate", server)
    }
    if (resp?.err) return { missing: [], postingDate, unchecked: resp?.mess || 'The server could not be reached.' }
    const saved = new Set((resp?.record?.locations || []).map((loc) => loc.location))
    return { missing: required.filter((name) => !saved.has(name)), postingDate, nothingSaved: !resp?.exists }
}

// Says no, or yes, to ending a session as far as closing stock goes. The
// session cannot end while a required location is missing. When the server
// cannot be asked, an admin may go ahead after being told; anyone else waits,
// because letting it through is how sessions came to end with nothing counted.
const reconciliationAllowsEnd = async (args, { isAdmin, say }) => {
    const gap = await reconciliationGap(args)
    if (gap.unchecked) {
        if (isAdmin && await confirmAction(`Could not check the inventory reconciliation for ${gap.postingDate}: ${gap.unchecked}\n\nEnd the session anyway?`)) return true
        say({
            title: 'The session was not ended',
            message: `Could not check the inventory reconciliation for ${gap.postingDate}, so the session was not ended. ${gap.unchecked}`,
            next: 'Check the internet connection and try again in a moment. An admin can go ahead without the check.',
        })
        return false
    }
    if (gap.missing.length) {
        say({
            title: 'Closing stock has to be saved first',
            message: `${gap.nothingSaved ? 'No closing stock has been saved yet' : 'Closing stock is not complete'} for ${gap.postingDate}, so this session cannot be ended.`,
            lists: [{
                title: `Still missing for ${gap.postingDate}`,
                lines: gap.missing.map((name) => ({ key: name, main: name, need: 'Closing stock not saved' })),
            }],
            next: 'Open Delivery, All Sessions, Reconcile Inventory. Enter and save the count for each location above, then press End Session again.',
        })
        return false
    }
    return true
}

const naira = (value) => `₦${Number(value || 0).toLocaleString(undefined, { maximumFractionDigits: 2 })}`

const PointOfSales = () => {
    // =========================================
    // 1. Context and State Management
    // =========================================
    const {
        storePath, intervalPeriod, posSettings, paymentMethods,
        fetchServer, server, company, companyRecord, sales, getPendingSalesDates,
        setAlert, setAlertState, setAlertTimeout,
        settings, posWrhAccess, employees,
        profiles, fetchProfiles, getSessionEnd, getSessionStart, formatDateToDefault,
        products: ownProducts, getProducts, getEmployeeName, fileSrc,
        fetchAllSessions, sessions, setSessions, posOrders,
        fetchSessionManagers, sessionManagers, setSessionManagers, sessionManagerRequired,
        getLastActiveSessions, lastActiveSessions, 
        fetchSessionsByRange, fetchOrdersByRange,
        isLive, setIsLive, liveErrorMessages, setLiveErrorMessages,
        allSessions, setAllSessions, tables, setTables, fetchTables, tablesRead,
        salesSessions, allSalesSessions, setAllSalesSessions,
        paymentReceipts, getPosOrders, mergeAndPersistOrders, mergeAndPersistSessions,
        centralCompany, enabledModules
    } = useContext(ContextProvider);

    // Core States
    const [loading, setLoading] = useState(false);
    const [isSyncing, setIsSyncing] = useState(false);

    const refreshPOSData = async () => {
        const cmp_val = window.localStorage.getItem('sessn-cmp')
        if (!cmp_val) return;
        try {            
            if (curSession) {
                const dateRange = {
                    start: getSessionStart(curSession?.start),
                    end: getSessionEnd(curSession?.start)
                }
                fetchOrdersByRange(company, companyRecord, dateRange)
                if (companyRecord?.status === 'admin' || companyRecord?.permissions.includes('access_pos_sessions')){                    
                    fetchSessionsByRange(company, companyRecord, dateRange)
                }
            }
            await Promise.all([
                fetchTables(cmp_val),                                
            ]);
        } catch (e) { }
    }

    const refreshPOSData2 = async () => {
        const cmp_val = window.localStorage.getItem('sessn-cmp')
        if (!cmp_val) return;
        try {
            await Promise.all([
                getPosOrders({ company, companyRecord }),
            ]);
        } catch (e) { }
    }
    const [curPosSettings, setCurPosSettings] = useState({});
    const [activeScreen, setActiveScreen] = useState('home');
    const [orderTables, setOrderTables] = useState([]);
    const [currentTable, setCurrentTable] = useState(null)
    const [deliverySessions, setDeliverySessions] = useState([])
    const [categories, setCategories] = useState([]);
    const [openingCash, setOpeningCash] = useState(0);
    const [countedSales, setCountedSales] = useState({})
    const [posSalesDifference, setPosSalesDifference] = useState({})
    const [startSession, setStartSession] = useState(false);
    const [endSession, setEndSession] = useState(false);
    // The settlement shown for agreement before a session is ended, or null.
    const [endReview, setEndReview] = useState(null);
    // The accounts a short session is put to when staff are not charged.
    // null until someone picks, so the review can offer a starting choice.
    const [shortfallPick, setShortfallPick] = useState(null);
    // Why the session is ended short. null until typed, so a correction can
    // start from the note it already has.
    const [shortfallNote, setShortfallNote] = useState(null);
    const staffDebt = useStaffDebt()
    const shortageAccounts = useShortageAccounts(!staffDebt.on)
    // A session keeps the rule it was closed under, except that nothing new
    // is charged to staff once staff debt is off (wageserver StaffDebt).
    const toAccounts = (session) => (session?.end && session.shortageTo === 'accounts') || !staffDebt.on
    const owedOn = (session) => Number(session?.debtDue || 0) + Number(session?.shortfall || 0)
    // End session runs in three steps: check, count, then review the debt.
    const [endStep, setEndStep] = useState('check');
    // What is stopping a session from opening or closing (SessionNotice).
    const [notice, setNotice] = useState(null);
    const say = (next) => {
        // Clears "Checking..." and the like, which this answers.
        setAlert('')
        setAlertState(null)
        setNotice({ ...next, at: Date.now() })
    }
    const nameOf = namesFrom(employees)
    // Reminders the page raises by itself, which stay gone once closed.
    const reminded = useRef(new Set())
    const remindOnce = (key, next) => {
        if (reminded.current.has(key)) return
        reminded.current.add(key)
        say(next)
    }
    const [sessionEnded, setSessionEnded] = useState(false);
    const [curSession, setCurrSession] = useState(null);
    const [currSessionManager, setCurrSessionManager] = useState(null)
    const [canUpdateSession, setCanUpdateSession] = useState(false)
    const [sessionUser, setSessionUser] = useState(null);
    const [viewSesions, setViewSessions] = useState(false);
    const [loadSession, setLoadSession] = useState(true);

    // Deep-link from the General Ledger table (Journals module):
    // ?openGlSource=Orders:<orderId or number>&openGlDate=<postingDate>, or
    // POSSessions:<session id>, as linked from Payment receipts. This outer
    // component is what's actually mounted the instant /pos loads
    // (POSDashboard/"All Sessions" only mounts once viewSesions flips true),
    // so detection has to live here, it flips viewSesions itself, then
    // hands the parsed target down as a prop for POSDashboard/
    // TransactionReports to open View Reports and auto-expand the matching
    // order card once loaded.
    const location = useLocation()
    const [glDeepLink, setGlDeepLink] = useState(null)

    // Receipt logos are fetched when the till opens and again when the designs
    // or the company logo change, so the first slip prints with its logo.
    const receiptLogoKey = [centralCompany?.logoUrl, companyRecord?.logoUrl, JSON.stringify((settings || []).find((entry) => entry?.name === 'receiptDesigns')?.designs || {})].join('|')
    useEffect(() => {
        const source = centralCompany || {}
        keepReceiptLogos(settings, { logoUrl: source.logoUrl || companyRecord?.logoUrl || '', fileBase: server })
    }, [receiptLogoKey, server]) // eslint-disable-line react-hooks/exhaustive-deps
    useEffect(() => {
        const params = new URLSearchParams(location.search)
        const openGlSource = params.get('openGlSource')
        // Back to an entry without a link shows View Reports as it was before
        // the link was followed, not the record the link opened.
        if (!openGlSource) { setGlDeepLink((held) => (held ? null : held)); return; }
        const [sourceType, sourceId] = openGlSource.split(':')
        if (!['Orders', 'POSSessions'].includes(sourceType)) return;
        setGlDeepLink({ sourceType, sourceId, postingDate: params.get('openGlDate') || '', asked: location.key, from: location.state?.from || '' })
        setViewSessions(true)
        // location.key, so a second link opened from this page is followed too.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [location.key])
    const posContainerRef = useRef(null)
    const orderControllerRef = useRef(null)
    const [hasPosAgentPermissions, setHasPosAgentPermissions] = useState(false)
    const [curPosHandler, setCurPosHandler] = useState('')
    // The people this agent may sell for, from the server (wageserver
    // POS/posAccess.js): only those whose session is open on the same day,
    // whose login is on, who are not dismissed and who may sell here.
    const [handlerChoices, setHandlerChoices] = useState({ list: [], reason: '', loaded: false })
    // A change the server would not apply as sent (a second payment on a
    // paid order, a payment on a cancelled one) is kept there for review.
    // The cashier is told, since the till already printed its receipt.
    useEffect(() => {
        const onConflict = (event) => {
            setAlertState('error')
            setAlert(event.detail?.message || 'A change from this till was kept on the server for review.')
            setAlertTimeout(10000)
        }
        window.addEventListener('wc:pos-sync-conflict', onConflict)
        return () => window.removeEventListener('wc:pos-sync-conflict', onConflict)
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [])

    useEffect(() => {
        storePath('pos')
        document.title = 'Point of Sales | Enterprise Compute Central'
    }, [storePath])

    // =========================================
    // 1a. Offline snapshot hydration (read from local, then server refresh)
    // =========================================    

    // Order States
    const [currentOrder, setCurrentOrder] = useState(null);
    const [, setPosCurrentOrder] = useState(null);
    const [allSessionOrders, setAllSessionOrders] = useState([])
    const [allOrders, setAllOrders] = useState([]);
    const [tableOrders, setTableOrders] = useState([]);
    const [, setPostCount] = useState(0);
    const [, setCancelling] = useState(false);
    const [, setDeliveryCompleted] = useState(false);

    // Product States
    const [selectedProduct, setSelectedProduct] = useState(null);
    const [activeCategory, setActiveCategory] = useState(null);
    const [activeChar, setActiveChar] = useState(null);
    const [filteredProducts, setFilteredProducts] = useState([]);
    const [quantity, setQuantity] = useState('');
    const [productSearch, setProductSearch] = useState('')

    // Modal States
    const [showNewTableModal, setShowNewTableModal] = useState(false);
    const [showOrdersModal, setShowOrdersModal] = useState(false);
    const [showPaymentModal, setShowPaymentModal] = useState(false);

    // Form States
    const [newTableData, setNewTableData] = useState({
        name: '',
        capacity: '',
        status: 'available'
    });
    const [placingOrder, setPlacingOrder] = useState(false)
    const [makingPayment, setMakingPayment] = useState(false)
    const [amount, setAmount] = useState('');
    const [method, setMethod] = useState('cash');
    const paymentDetail = {
        amount: '',
        change: '',
        receipt: '',
    }
    const paymentDetailClone = structuredClone({ paymentDetail })
    // Only payment methods assigned to Product Sales in Settings are offered
    // here as checkout payment points.
    const [payPoints] = useState(paymentMethods.filter((method) => !Array.isArray(method.modules) || method.modules.includes('productSales')).reduce((acc, method) => {
        acc[method.name] = { ...paymentDetailClone.paymentDetail };
        return acc;
    }, {}));
    const defaultPaymentDetails = { ...structuredClone({ payPoints }).payPoints }
    const [paymentDetails, setPaymentDetails] = useState(defaultPaymentDetails);
    // Part of the payment put on a folio (parts/FolioTender.js), or null.
    const [folioTender, setFolioTender] = useState(null);
    // Parts paid with a voucher or loyalty points (parts/VoucherTender.js,
    // parts/LoyaltyTender.js), or null. The loyalty one also names the
    // customer who earns points on the sale.
    const [voucherTender, setVoucherTender] = useState(null);
    const [loyaltyTender, setLoyaltyTender] = useState(null);
    // A gift voucher sold at this till (Returns/Returns.js VoucherForm). The
    // money goes into the seller's own open session, so the server adds it
    // to what that session is expected to hold.
    const [sellingVoucher, setSellingVoucher] = useState(false);
    const [soldVoucher, setSoldVoucher] = useState(null);
    const [voucherProblem, setVoucherProblem] = useState('');
    const [voucherBusy, setVoucherBusy] = useState(false);
    const maySellVoucher = (enabledModules || []).includes('returns')
        && (companyRecord?.status === 'admin' || (companyRecord?.permissions || []).some((p) => p === 'all' || p === 'issue_voucher'));
    const sellVoucher = async (body) => {
        if (!curSession || curSession.end) { setVoucherProblem('Start your till session first. The money goes into it.'); return }
        setVoucherBusy(true)
        setVoucherProblem('')
        const resp = await fetchServer('POST', { ...body, till: { employeeId: curSession.employee_id, start: curSession.start } }, 'returns/voucher/issue', server)
        setVoucherBusy(false)
        if (resp?.err || !resp?.ok) { setVoucherProblem(resp?.mess || 'The voucher was not sold. Check the connection and try again.'); return }
        setSellingVoucher(false)
        setSoldVoucher({ voucherNo: resp.voucherNo, code: resp.code, amount: body.amount })
    }


    // Settings States
    const [uoms, setUoms] = useState([]);
    const [wrhs, setWrhs] = useState([]);
    const [wrh, setWrh] = useState('');
    // The price lists and promotions for this sales point, from price-lists/book.
    // { active: false } means the workspace does not have Price lists, and then
    // nothing on the order is repriced, the same as before the module existed.
    const [priceBook, setPriceBook] = useState({ active: false })
    const [priceEdit, setPriceEdit] = useState(null)
    const [wrhCategories, setWrhCategories] = useState({})
    const products = useTillProducts(ownProducts)
    const { settings: vatSettings } = useVat()
    const recipeDishes = useRecipeDishes()
    const controlled = useControlledProducts()
    // A controlled product waiting for its prescription before it is added.
    const [askingRx, setAskingRx] = useState(null)
    // =========================================
    // 2. Effects and Data Loading
    // =========================================
    useEffect(() => {
        handleSettingsUpdate();
        // handleSettingsUpdate is remade on every render, so listing it would rerun
        // this each render. The listed values are the real triggers.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [settings]);



    // useEffect(() => {
    //     if (!company || !companyRecord?.emailid) return;

    //     let cancelled = false;
    //     (async () => {
    //         const snap = await loadPosSnapshot(company, companyRecord.emailid);
    //         if (!snap || cancelled) return;

    //         try {
    //             const {
    //                 salesSessions: snapSessions,
    //                 allSessions: snapAllSessions,
    //                 tables: snapTables,
    //                 allSessionOrders: snapAllSessionOrders,
    //                 allOrders: snapAllOrders,
    //                 products: snapProducts,
    //                 curSession: snapCurSession,
    //                 orderTables: snapOrderTables,                    
    //             } = snap;

    //             // if (Array.isArray(snapSessions)) {
    //             //     setSalesSessions(snapSessions);
    //             // }

    //             // if (Array.isArray(snapAllSessions)) {
    //             //     setAllSalesSessions(snapAllSessions);
    //             // }
    //             // if (Array.isArray(snapTables)) {
    //             //     setTables(snapTables);
    //             // }
    //             // if (Array.isArray(snapAllSessionOrders)) {
    //             //     setAllSessionOrders(snapAllSessionOrders);
    //             // }
    //             // if (Array.isArray(snapAllOrders)) {
    //             //     setAllOrders(snapAllOrders);
    //             // }
    //             // if (Array.isArray(snapProducts) && !products.length) {
    //             //     setProducts(snapProducts);
    //             // }
    //             // if (snapCurSession) {
    //             //     setCurrSession(snapCurSession);
    //             // }
    //             // if (Array.isArray(snapOrderTables) && !orderTables.length) {
    //             //     setOrderTables(snapOrderTables);
    //             // }

    //             // Also mirror snapshot into entity stores so Offline Debug panel sees data immediately
    //             // Only write records that have the proper keyPath to avoid IndexedDB DataError
    //             // if (company && companyRecord?.emailid) {
    //             //     if (Array.isArray(snapAllSessions)) {
    //             //         for (const s of snapAllSessions) {
    //             //             if (s && s.start != null) {
    //             //                 await putSession(company, companyRecord.emailid, s);
    //             //             }
    //             //         }
    //             //     }
    //             //     if (Array.isArray(snapTables)) {
    //             //         for (const t of snapTables) {
    //             //             if (t && t.i_d != null) {
    //             //                 await putTable(company, companyRecord.emailid, t);
    //             //             }
    //             //         }
    //             //     }
    //             //     if (Array.isArray(snapAllOrders)) {
    //             //         for (const o of snapAllOrders) {
    //             //             if (o && o.orderNumber != null) {
    //             //                 await putOrder(company, companyRecord.emailid, o);
    //             //             }
    //             //         }
    //             //     }
    //             // }
    //         // } catch (e) {
    //         //     // Fail silently; server fetch will still run.
    //         //     console.warn('POS snapshot hydrate failed', e);
    //         // }
    //     })();

    //     return () => {
    //         cancelled = true;
    //     };
    // }, [company, companyRecord?.emailid]);

    // Hydrate orders, sessions, and tables from IndexedDB on mount
    // useEffect(() => {
    //     if (!company || !companyRecord?.emailid) return;

    //     (async () => {
    //         try {
    // const isPosAgent = companyRecord?.status === 'admin' || companyRecord?.permissions.includes('make_pos_agent') || false
    // setHasPosAgentPermissions(isPosAgent)
    //             const [orders, sessionsLocal, tablesLocal] = await Promise.all([
    //                 loadAllOrders(company, companyRecord.emailid),
    //                 loadAllSessionsLocal(company, companyRecord.emailid),
    //                 loadAllTables(company, companyRecord.emailid),
    //             ]);

    //             if (Array.isArray(orders) && orders?.length) {
    //                 setAllSessionOrders(orders);
    //             }

    //             if (Array.isArray(sessionsLocal) && sessionsLocal.length) {
    //                 const localSalesSessions = sessionsLocal.filter(s => s.type === 'sales');
    //                 // setAllSalesSessions(localSalesSessions);
    //                 setAllSessions(localSalesSessions);

    //                 const localCurSalesSessions = localSalesSessions.filter(s => s.employee_id === companyRecord?.emailid)
    //                 setSalesSessions(localCurSalesSessions);                    

    //                 // Immediately derive curSession from locally cached sales sessions
    //                 // UpdateSessionState(localSalesSessions, false);
    //             }

    //             if (Array.isArray(tablesLocal) && tablesLocal.length) {
    //                 setTables(tablesLocal);
    //             }
    //         } catch (e) {
    //             console.warn('POS hydrateFromIndexedDb failed', e);
    //         }
    //     })();
    // }, [company, companyRecord?.emailid]);

    const storedBackToPos = window.localStorage.getItem('back-to-pos')
    useEffect(()=>{
        if (window.localStorage.getItem('back-to-pos')){
            setWrh(curSession?.wrh || Object.keys(posWrhAccess)[0])                
            setTimeout(()=>{
                setViewSessions(true)
            },1000)            
            window.localStorage.removeItem('auto-sales')
            setTimeout(()=>{
                // Only where the Session Manager is in use.
                if (sessionManagerRequired) requestSessionManagerStart()
            },1500)
        }
        // Reacts to a one-off flag in local storage; the values it reads are only
        // needed at that moment.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    },[storedBackToPos, sessionManagerRequired])

    useEffect(() => {
        if (company && companyRecord) {
            const isPosAgent = companyRecord?.status === 'admin' || companyRecord?.permissions.includes('make_pos_agent') || false
            setHasPosAgentPermissions(isPosAgent)
            if (companyRecord?.status === 'admin' || companyRecord?.permissions?.includes('access_pos_sessions') || companyRecord?.permissions?.includes('manage_session_manager')){                    
                fetchSessionManagers(company, companyRecord)
                getLastActiveSessions(company, companyRecord)
            } else if (sessionManagerRequired) {
                // Everyone is told when starting is on hold after a declined
                // reconciliation, so every POS user reads the Session Managers.
                fetchSessionManagers(company, companyRecord)
            }
        }
        // fetchSessionManagers, getLastActiveSessions are remade on every render, so
        // listing them would rerun this each render. The listed values are the real
        // triggers.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [company, companyRecord, sessionManagerRequired])

    useEffect(()=>{
        if (sales.length){
            const pendingSalesDates = getPendingSalesDates(sales) 
            let canUpdateSession = pendingSalesDates?.length === 0
            if (canUpdateSession){
                setCanUpdateSession(true)
            }else{
                setCanUpdateSession(false)
            }
        }
        // getPendingSalesDates is remade on every render, so listing it would rerun
        // this each render. The listed values are the real triggers.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    },[sales])

    useEffect(() => {
        loadTableData()
        if (window.localStorage.getItem('pos-wrh')) {
            setWrh(window.localStorage.getItem('pos-wrh'))
        } else {
            if (curSession) {
                setWrh(curSession.wrh || Object.keys(posWrhAccess)[0])
                const dateRange = {
                    start: getSessionStart(curSession?.start),
                    end: getSessionEnd(curSession?.start)
                }
                fetchOrdersByRange(company, companyRecord, dateRange)
                fetchSessionsByRange(company, companyRecord, dateRange)                
            }
        }
        // Loads when the values listed change. The helpers and records it passes
        // along are remade or refreshed often; listing them would repeat the load
        // each time.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [curSession, curPosSettings])

    useEffect(() => {
        handleCategoryFilter();
        // handleCategoryFilter is remade on every render, so listing it would rerun
        // this each render. The listed values are the real triggers.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [activeCategory, activeChar, productSearch, products]);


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
        // console.log(salesSessions)
        if (Array.isArray(salesSessions)) {
            setSessions(salesSessions)
            const syncToIndexDB = async () => {
                try {
                    const pending = await loadPendingChanges(company, companyRecord.emailid);
                    const pendingSessionIds = new Set(pending.filter(c => c.entityType === 'session').map(c => (c.clientId || c.payload?.start)).filter(Boolean));
                    for (const s of salesSessions) {
                        if (s && s.start != null && !pendingSessionIds.has(s.start)) {
                            await putSession(company, companyRecord.emailid, s);
                        }
                    }
                } catch (e) {
                    console.warn('POS: sync sessions to IndexedDB failed', e);
                }
            }
            syncToIndexDB()
        }
    }, [salesSessions, setSessions, company, companyRecord?.emailid])

    // useEffect(()=>{
    //     console.log('all sales sessions',allSalesSessions)
    //     if (Array.isArray(allSalesSessions)){            
    //         const syncToIndexDB = async ()=>{
    //             try {
    //                 const pending = await loadPendingChanges(company, companyRecord.emailid);
    //                 const pendingSessionIds = new Set(pending.filter(c=>c.entityType==='session').map(c=>(c.clientId || c.payload?.start)).filter(Boolean));
    //                 for (const s of allSalesSessions) {
    //                     if (s && s.start != null && !pendingSessionIds.has(s.start)) {
    //                         await putSession(company, companyRecord.emailid, s);
    //                     }
    //                 }
    //             } catch (e) {
    //                 console.warn('POS: sync sessions to IndexedDB failed', e);
    //             }
    //         }
    //         syncToIndexDB()
    //     }
    // },[allSalesSessions])

    useEffect(() => {
        if ((tables?.length || tablesRead) && sessions !== null && companyRecord?.emailid) {
            if (sessions?.length) {
                UpdateSessionState(sessions, false)
                setIsLive(true)
                setLoadSession(false)
            } else {
                setIsLive(true)
                setLoadSession(false)
                setStartSession(true)
            }
        }
        // UpdateSessionState is remade on every render, so listing it would rerun
        // this each render. The listed values are the real triggers.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [tables, tablesRead, sessions, companyRecord, setIsLive])

    const storedCompany = window.localStorage.getItem('sessn-cmp')
    useEffect(() => {
        var cmp_val = window.localStorage.getItem('sessn-cmp')
        fetchTables(cmp_val)
        // const intervalIds = setInterval(() => { fetchTables(cmp_val) }, 60000)
        const intervalId = setInterval(() => { refreshPOSData(); }, 300000)
        // run once
        // refreshPOSData();
        return () => clearInterval(intervalId);
        // fetchTables, refreshPOSData are remade on every render, so listing them
        // would rerun this each render. The listed values are the real triggers.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [storedCompany])

    useEffect(() => {
        // loadInitialData()
        // getPosOrders({company, companyRecord})
        const intervalId = setInterval(() => { refreshPOSData2(); }, intervalPeriod)
        // run once
        // refreshPOSData2();
        return () => clearInterval(intervalId);
        // refreshPOSData2 is remade on every render, so listing it would rerun this
        // each render. The listed values are the real triggers.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [storedCompany, intervalPeriod])

    useEffect(() => {
        if (Array.isArray(posOrders) && companyRecord?.emailid) {
            // console.log(posOrders)
            // console.log(companyRecord.emailid)
            setAllSessionOrders(posOrders);
            // const mergeAndPersist = async () => {
            //     try {
            //         const pending = await loadPendingChanges(company, companyRecord.emailid);
            //         const pendingOrders = pending.filter(c=>c.entityType==='order').map(c=>c.payload).filter(Boolean);
            //         const pendingOrderNums = new Set(pendingOrders.map(o=>o.orderNumber));

            //         const localOrders = await loadAllOrders(company, companyRecord.emailid).catch(()=>[]);
            //         const localMap = {};
            //         for (const l of localOrders) if (l && l.orderNumber) localMap[l.orderNumber] = l;

            //         const serverOrders = posOrders || [];
            //         const map = {};
            //         // start with server
            //         for (const s of serverOrders) if (s && s.orderNumber) map[s.orderNumber] = s;
            //         // override with local stored orders (but not pending creates which are authoritative)
            //         for (const [k,v] of Object.entries(localMap)) {
            //             if (!pendingOrderNums.has(k)) map[k] = map[k] || v;
            //         }
            //         // finally apply pending orders (create/update) to override server
            //         for (const p of pendingOrders) if (p && p.orderNumber) map[p.orderNumber] = p;

            //         const merged = Object.values(map);

            //         // persist server orders to IndexedDB except those that are pending locally
            //         for (const o of serverOrders) {
            //             if (o && o.orderNumber != null && !pendingOrderNums.has(o.orderNumber)) {
            //                 await putOrder(company, companyRecord.emailid, o);
            //             }
            //         }
            //     } catch (e) {
            //         console.warn('POS: mergeAndPersist failed', e);
            //         setAllSessionOrders(posOrders);
            //     }
            // };
            // mergeAndPersist();
        }
    }, [posOrders, companyRecord?.emailid])

    useEffect(() => {
        const curPosSettings = posSettings?.posSettings?.find((setting) => setting.active)
        setCurPosSettings(curPosSettings || {})
        // Fetch products
        getProducts(company)

        loadInitialData()

        // Fetch prpfiles
        fetchProfiles(company)

        fetchAllSessions({ company, companyRecord })

        getPosOrders({ company, companyRecord })
        // Loads when the values listed change. The helpers and records it passes
        // along are remade or refreshed often; listing them would repeat the load
        // each time.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [settings])

    useEffect(() => {
        if (posContainerRef.current) {
            if (loadSession || startSession || endSession) {
                posContainerRef.current.style.overflow = 'hidden'
            } else {
                posContainerRef.current.style.overflow = 'auto'
            }
        }
    }, [posContainerRef, loadSession, startSession, endSession])

    useEffect(() => {
        if (curSession !== null) {            
            const fltOrders = allSessionOrders?.filter((order) => {
                // console.log(order, getSessionEnd(curSession.start))
                if (getSessionEnd(new Date(order.createdAt).getTime()) === getSessionEnd(curSession.start)) {
                    return order
                }
                return false
            }) 
            // console.log(allSessionOrders, fltOrders, curSession.start)
            setAllOrders(fltOrders)
        }
        // getSessionEnd is remade on every render, so listing it would rerun this
        // each render. The listed values are the real triggers.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [allSessionOrders, curSession])

    useEffect(() => {
        if (tables.length && wrh && curSession && employees.length) {
            const syncToIndexDB = async () => {
                try {
                    const pending = await loadPendingChanges(company, companyRecord.emailid);
                    const pendingTableIds = new Set(pending.filter(c => c.entityType === 'table').map(c => (c.clientId || c.payload?.i_d)).filter(Boolean));
                    for (const t of tables) {
                        if (t && t.i_d != null && !pendingTableIds.has(t.i_d)) {
                            await putTable(company, companyRecord.emailid, t);
                        }
                    }
                } catch (e) {
                    console.warn('POS: sync tables to IndexedDB failed', e);
                }
            }
            syncToIndexDB()
            setOrderTables((orderTables) => {
                const activeOrders = []
                wrhs.forEach((warehouse) => {
                    const prevTable = tables.find((table) => { return table['wrh'] === warehouse.name })
                    prevTable?.activeTables?.forEach((activeOrder) => {
                        if (activeOrder.status === 'pending') {
                            activeOrders.push(activeOrder)
                        }
                    })
                })
                // The copies kept on the table go stale (paid orders still listed,
                // unpaid ones missing, no createdAt on some), which showed busy
                // tables as free. The orders themselves decide; a copy is only
                // used for an order this device has not loaded yet.
                const known = new Map((allOrders || []).filter((order) => order?.orderNumber).map((order) => [order.orderNumber, order]))
                const unpaid = new Map()
                activeOrders.forEach((copy) => {
                    const real = known.get(copy.orderNumber)
                    if (!real) unpaid.set(copy.orderNumber, copy)
                })
                known.forEach((order) => {
                    if (order.status === 'pending' && order.tableId !== undefined) unpaid.set(order.orderNumber, order)
                })
                activeOrders.length = 0
                unpaid.forEach((order) => activeOrders.push(order))
                orderTables.forEach((orderTable) => {
                    const myTableOrders = []
                    const otherTableOrders = []
                    var tableUser = null
                    activeOrders.forEach((activeOrder) => {
                        var orderDate = '01/01/1970'
                        if (activeOrder.createdAt) {
                            orderDate = activeOrder.createdAt
                        }
                        if (
                            activeOrder.tableId === orderTable.i_d &&
                            activeOrder.wrh === wrh &&
                            getSessionEnd(new Date(orderDate).getTime()) === getSessionEnd(curSession.start)
                        ) {
                            if (
                                activeOrder.handlerId === (curPosHandler || companyRecord.emailid)
                            ) {
                                tableUser = employees.find(employee => employee.i_d === activeOrder.handlerId)
                                myTableOrders.push(activeOrder)
                            } else {
                                tableUser = employees.find(employee => employee.i_d === activeOrder.handlerId)
                                otherTableOrders.push(activeOrder)
                            }
                        }
                    })
                    if (myTableOrders.length) {
                        orderTable.status = 'available'
                        orderTable.activeOrders = myTableOrders.length
                    } else {
                        if (otherTableOrders.length) {
                            orderTable.status = 'unavailable'
                            orderTable.activeOrders = otherTableOrders.length
                        } else {
                            orderTable.status = 'available'
                            orderTable.activeOrders = 0
                        }
                    }
                    if ([null, undefined].includes(tableUser) && orderTable.activeOrders) {
                        orderTable.tableUser = {
                            firstName: 'Admin',
                            lastName: ''
                        }
                    } else {
                        orderTable.tableUser = tableUser
                    }
                })
                return [...orderTables]
            })
        }
        // getSessionEnd, wrhs are remade on every render, so listing them would
        // rerun this each render. The listed values are the real triggers.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [tables, curSession, wrh, employees, curPosHandler, company, companyRecord?.emailid, allOrders])

    // useEffect(() => {
    //     if (!company || !companyRecord?.emailid) return;

    //     const snapshot = {
    //         salesSessions,
    //         allSessions,
    //         tables,
    //         allSessionOrders,
    //         allOrders,
    //         products,
    //         curSession,
    //         orderTables,
    //         activeScreen,
    //         currentOrder,
    //     };

    //     savePosSnapshot(company, companyRecord.emailid, snapshot);
    // }, [
    //     company,
    //     companyRecord?.emailid,
    //     salesSessions,
    //     allSessions,
    //     allSalesSessions,
    //     tables,
    //     allSessionOrders,
    //     allOrders,
    //     products,
    //     curSession,
    //     orderTables,
    //     activeScreen,
    //     currentOrder,
    // ]);

    useEffect(()=>{
        // Nothing to remind anyone of when the workspace does not use the Session Manager.
        if (sessionManagerRequired && (companyRecord?.permissions?.includes('access_pos_sessions') || companyRecord?.permissions?.includes('manage_session_manager') || companyRecord?.access === 'admin')){
            let activeSessions = lastActiveSessions.filter(s => s.active)
            if (currSessionManager && currSessionManager?.end && activeSessions.length){
                remindOnce(`stopped-${currSessionManager.start}`, {
                    tone: 'info',
                    title: 'The Session Manager has been stopped',
                    message: `${currSessionManager.endedBy ? nameOf(currSessionManager.endedBy) : 'Someone'} stopped it ${whenText(currSessionManager.end)}. These sessions are still open.`,
                    lists: [{ title: `${activeSessions.length} open session${activeSessions.length === 1 ? '' : 's'}`, lines: sessionLines(activeSessions, nameOf, allSessionOrders || []) }],
                    next: 'End each session on the All Sessions page.',
                })
            }
    
            if (currSessionManager && currSessionManager?.active && !currSessionManager.end && fromEarlierDay(currSessionManager)){
                remindOnce(`earlier-${currSessionManager.start}`, {
                    title: 'An earlier Session Manager is still running',
                    message: earlierDayMessage(currSessionManager),
                    lists: activeSessions.length ? [{ title: `${activeSessions.length} open session${activeSessions.length === 1 ? '' : 's'}`, lines: sessionLines(activeSessions, nameOf, allSessionOrders || []) }] : [],
                    next: 'Use "Session Manager needs putting right" on the All Sessions page to stop it.',
                })
            } else if (currSessionManager && currSessionManager?.active && !activeSessions.length){
                setAlertState('info')
                // Says who started it and when: on a device that did not,
                // this is how its user learns it is already running.
                setAlert(`Session Manager running, started ${whenText(currSessionManager.start)} by ${currSessionManager.startedBy ? nameOf(currSessionManager.startedBy) : 'another device'}. Start all sessions.`)
                setAlertTimeout(6000)
            }
        }
        // Shows its alerts when the session manager state changes. Listing the
        // profile fields would repeat the alerts on every profile refresh.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    },[currSessionManager, lastActiveSessions, sessionManagerRequired, setAlert, setAlertState, setAlertTimeout])

    const getSessionSales = (orders) => {
        const payPointList = Object.keys(payPoints)
        // An order paid under a payment method's prior name (before it was
        // renamed in Settings) still has its amount stored on that old field
        //, summing only `order[payPoint]` under the CURRENT name would
        // silently drop that order's amount out of the session total the
        // moment the method is renamed, even though the payment itself never
        // changed.
        const paymentKeysByPoint = {}
        payPointList.forEach((payPoint) => {
            const method = (paymentMethods || []).find((m) => m.name === payPoint)
            const aliases = Array.isArray(method?.aliases) ? method.aliases : []
            // Deduped, if aliases ever contains the method's own current
            // name (or the same alias twice), summing order[key] per key
            // below would count that same order field more than once,
            // doubling the session total for that payment method.
            paymentKeysByPoint[payPoint] = [...new Set([payPoint, ...aliases])]
        })
        const allSales = {}
        var totalCashChange = 0
        var totalPendingSales = 0
        var totalCancelledSales = 0
        var totalUnattendedSales = 0
        var totalPendngDeliveries = 0
        payPointList.forEach((payPoint) => {
            allSales[payPoint] = 0
        })
        orders.forEach((order) => {
            if (order.status !== 'cancelled') {
                if (order.status === 'pending') {
                    if (order.delivery === 'completed') {
                        totalPendingSales += Number(order.totalSales || 0)
                    } else {
                        // const deliverySessionsList = order.deliverySessions
                        // if (deliverySessionsList?.length){
                        //     deliverySessionsList.forEach((session)=>{
                        //         var deliverySession = deliverySessions.find((deliverySession)=>{return deliverySession.i_d === session})

                        //     })
                        // }
                        totalUnattendedSales += Number(order.totalSales || 0)
                    }
                } else {
                    if (order.delivery === 'pending') {
                        totalPendngDeliveries += Number(order.totalSales || 0)
                    }
                    payPointList.forEach((payPoint) => {
                        paymentKeysByPoint[payPoint].forEach((key) => {
                            allSales[payPoint] += Number(order[key] || 0)
                        })
                    })
                }
                totalCashChange += Number(order.cashChange || 0)
            } else {
                totalCancelledSales += Number(order.totalSales || 0)
            }
        })
        return { allSales, totalPendingSales, totalUnattendedSales, totalPendngDeliveries, totalCancelledSales, totalCashChange }
    }

    // The Session Manager's start and stop are the one thing every device
    // goes by, so they count only once the server has them. They used to be
    // queued like a sale and taken as done at once (restaurant tills did not
    // even wait for the send). A start or stop the server never got, or
    // refused, left this till believing one thing and every other till the
    // other, and a refused one did not hold back what was queued after it.
    // So whatever this device still holds is sent first, in order, then the
    // change itself, and the caller goes on only if the server applied it.
    const sendManagerChange = async (change, what) => {
        try {
            await syncPendingChanges(company, companyRecord.emailid, fetchServer, server)
            const held = (await getQueueSummary(company, companyRecord.emailid)).changes.filter((c) => c.entityType === 'sessionManagers')
            // One the server refused will never apply, and what the server
            // holds is what every device goes by, so it is dropped rather
            // than left to block every start and stop after it.
            // So is a stop the server is holding for a start it refused (left
            // by tills from before this change): with no start of its own
            // still queued here, it can never apply.
            const startQueued = new Set(held.filter((c) => c.op === 'create' && c.lastStatus !== 'rejected').map((c) => String(c.clientId)))
            const dead = (c) => c.lastStatus === 'rejected' || (c.lastStatus === 'waiting' && c.op !== 'create' && !startQueued.has(String(c.clientId)))
            for (const refused of held.filter(dead)) {
                // eslint-disable-next-line no-await-in-loop
                await markPendingChangeSynced(company, companyRecord.emailid, refused.id)
            }
            const waiting = held.filter((c) => !dead(c))
            if (waiting.length) {
                say({
                    title: `The Session Manager was not ${what === 'start' ? 'started' : 'stopped'}`,
                    message: 'An earlier Session Manager change on this device has not reached the server.',
                    lists: [{ title: 'Waiting to be sent', lines: waiting.map((c) => ({ key: c.id, main: `${c.op === 'create' ? 'Start' : 'Stop'} of the Session Manager from ${whenText(c.clientId)}`, need: 'Not sent yet', detail: c.lastError ? humanise(c.lastError, nameOf) : '' })) }],
                    next: 'Check the internet connection on this device and try again.',
                })
                return false
            }
            await processChange({ ...change, id: generateClientTxnId(), createdAt: Date.now() }, company, fetchServer, server)
            return true
        } catch (e) {
            say({
                title: `The Session Manager was not ${what === 'start' ? 'started' : 'stopped'}`,
                message: humanise(e?.message || 'The server could not be reached.', nameOf),
                next: 'If it names something to finish, do that first. Otherwise check the internet connection and try again.',
            })
            return false
        }
    }

    const createSessionManager = async () => {

        setAlertState('info');
        setAlert('Creating Session Manager...');
        setAlertTimeout(100000);        

        const newDate = new Date().getTime();
        const newSessionManager = {
            i_d: newDate,
            start: newDate,
            startedBy: companyRecord.emailid,
            end: null,
            active: true,            
        };

        try {
            if (company && companyRecord?.emailid) {
                const change = {
                    entityType: 'sessionManagers',
                    op: 'create',
                    clientId: newSessionManager.start,
                    payload: newSessionManager,
                }
                // Started only once the server has it, see sendManagerChange.
                const sent = await sendManagerChange(change, 'start')
                if (!sent) return
                try{
                    await putSessionManager(company, companyRecord.emailid, newSessionManager);
                }catch{

                }

                try {
                    setAlertState('success');
                    setAlert('Session Manager Started Successfully!');
                    setAlertTimeout(500);
                    setCurrSessionManager(newSessionManager);
                    setSessions([...(sessions || []), newSessionManager]);
                    // The admin's own session starts with the cash left from
                    // the last one. When there is any, the start box opens so
                    // it can be kept or cleared first, on the sales post the
                    // session would have used anyway.
                    if (Number(openingCash || 0) !== 0) {
                        setWrh(wrh || curSession?.wrh || Object.keys(posWrhAccess)[0])
                        setSessionUser(null)
                        setStartSession(true)
                        say({ tone: 'info', title: 'Session Manager started', message: `${naira(openingCash)} opening cash was carried over from your last session.`, next: 'Keep it or clear it, then start your session.' })
                    } else {
                        createSession(undefined, newSessionManager)
                    }
                    // Start Session for last active users.
                    await syncPendingChanges(company, companyRecord.emailid, fetchServer, server);
                    fetchSessionManagers(company, companyRecord)
                } catch (e) {
                    // The manager is on the server; a failure here is in the
                    // admin's own session start, which says so itself.
                }
            }
            return;
        } catch (e) {
            console.log(e)
            say({ title: 'The Session Manager was not started', message: 'Something went wrong on this device before it could be saved.', next: 'Reload the page and try again.' })
            return;
        }
    };

    // Every start goes through the reconciliation of the Session Manager
    // before it (SessionManagerReconcile.js); it starts only when approved.
    // The very first one, with nothing before it, starts straight away.
    const [reconcileManager, setReconcileManager] = useState(null)
    // What the server holds now, not this device's list, which can be a step
    // behind: another device may have started the Session Manager already.
    // Kept to sixty days so a business closed for a while still finds its
    // last one. null when the server cannot be reached.
    const readServerSessionManagers = async () => {
        if (!company) return null
        const resp = await fetchServer("POST", { database: company, collection: "SessionManagers", prop: { start: { $gte: Date.now() - 60 * 24 * 60 * 60 * 1000 } } }, "getDocsDetails", server).catch(() => null)
        if (!resp || resp.err || !Array.isArray(resp.record)) return null
        setSessionManagers((prev) => {
            const byStart = new Map((prev || []).map((m) => [m.start, m]))
            resp.record.forEach((m) => byStart.set(m.start, { ...(byStart.get(m.start) || {}), ...m }))
            return [...byStart.values()]
        })
        return resp.record
    }
    const runningIn = (list) => [...(list || [])].filter((m) => !m?.end && m?.active !== false).sort((a, b) => b.start - a.start)[0] || null
    // A manager is for the business day it was started in. One still running
    // from an earlier day was never stopped, and only stopping it lets the
    // next one start.
    const fromEarlierDay = (manager) => !!manager && getSessionStart(manager.start) !== getSessionStart(Date.now())
    const earlierDayMessage = (manager) => `The Session Manager started ${whenText(manager.start)} by ${nameOf(manager.startedBy)} belongs to an earlier business day and was never stopped. Stop it, then start today's Session Manager before starting sessions.`
    const sayAlreadyRunning = (running) => {
        if (fromEarlierDay(running)) say({ title: 'An earlier Session Manager is still running', message: earlierDayMessage(running), next: 'Use "Session Manager needs putting right" on the All Sessions page to stop it.' })
        else say({ tone: 'info', title: 'The Session Manager is already running', message: `Started ${whenText(running.start)} by ${running.startedBy ? nameOf(running.startedBy) : 'another device'}. Nothing more was started.`, next: 'Sessions can be started now.' })
    }

    // Why a session cannot start under this manager, or '' when it can.
    // Any running manager used to be enough, so one nobody stopped let
    // sessions start on the days after it with no manager of their own.
    const managerStartMessage = (manager) => {
        if (!sessionManagerRequired) return ''
        if (!manager || manager.end || manager.active === false) return startOnHoldMessage || `The Session Manager is not running${manager?.end ? `. The last one was stopped ${whenText(manager.end)} by ${nameOf(manager.endedby)}` : ''}. An admin, or someone who runs the Session Manager, has to start it on the All Sessions page before sessions can start.`
        if (fromEarlierDay(manager)) return earlierDayMessage(manager)
        return ''
    }
    // The same question asked of the server, which every device writes to,
    // and whose answer stands: a start or stop counts only once the server
    // has it (sendManagerChange). Only running managers and today's are
    // read, a handful of rows, since this runs on every session start.
    // Offline, this device's own list answers. `justStarted` is a manager the
    // caller started a moment ago, before state has caught up.
    const sessionManagerBlocksStart = async (justStarted) => {
        if (!sessionManagerRequired) return ''
        const resp = company
            ? await fetchServer("POST", { database: company, collection: "SessionManagers", prop: { $or: [{ end: { $in: [null, ''] }, active: { $ne: false } }, { start: { $gte: getSessionStart(Date.now()) } }] } }, "getDocsDetails", server).catch(() => null)
            : null
        const fromServer = resp && !resp.err && Array.isArray(resp.record) ? resp.record : null
        const known = fromServer
            ? [...fromServer, ...(justStarted && !fromServer.some((m) => m.start === justStarted.start) ? [justStarted] : [])]
            : [...(sessionManagers || []), currSessionManager, justStarted].filter(Boolean)
        return managerStartMessage(runningIn(known))
    }

    const requestSessionManagerStart = async () => {
        // The automatic start after posting pending sales is asked for once.
        window.localStorage.removeItem('back-to-pos')
        const fromServer = await readServerSessionManagers()
        const list = fromServer || sessionManagers
        const running = runningIn(list)
        if (running) {
            sayAlreadyRunning(running)
            return
        }
        const last = [...(list || [])].filter((m) => m?.end).sort((a, b) => b.start - a.start)[0] || null
        if (!last) {
            createSessionManager()
            return
        }
        setReconcileManager(last)
    }

    // Repairs (SessionManagerRepair.js) are saved on the server straight
    // away, never queued: each is checked there against the records of the
    // day, which a device offline cannot do.
    const runManagerRepair = async (body) => {
        const resp = await fetchServer("POST", body, "pos/sessionManager/repair", server).catch(() => null)
        if (resp?.ok) {
            const record = resp.record
            if (record) setSessionManagers((prev) => {
                const rest = (prev || []).filter((m) => m.start !== record.start)
                return [...rest, record]
            })
            setAlertState('success')
            setAlert(body.action === 'close' ? 'Session Manager stopped and recorded as a repair.'
                : body.action === 'record' ? `Session Manager recorded for ${formatDateToDefault(body.dayStart)}.`
                : "Today's Session Manager started from the first open session.")
            setAlertTimeout(5000)
            fetchSessionManagers(company, companyRecord)
        } else {
            say({ title: 'The Session Manager repair was not saved', message: humanise(resp?.mess || 'The server could not be reached.', nameOf), next: 'Do what it asks, or check the internet connection, and try again.' })
        }
        return resp
    }
    // Starting today's manager over open sessions still asks for the
    // reconciliation of the one before it, as every start does.
    const [repairStartAfterReconcile, setRepairStartAfterReconcile] = useState(null)
    const startTodayRepair = async (day) => {
        const fromServer = await readServerSessionManagers()
        if (!fromServer) {
            say({ title: 'The repair was not made', message: 'The server cannot be reached, and repairs need a connection.', next: 'Check the internet connection and try again.' })
            return null
        }
        const last = [...fromServer].filter((m) => m?.end && m.start < day.dayStart).sort((a, b) => b.start - a.start)[0] || null
        if (!last || last.reconciliation?.status === 'approved') return runManagerRepair({ action: 'start', ...day })
        setRepairStartAfterReconcile(day)
        setReconcileManager(last)
        return null
    }

    // Approved here: started only if no other device started one meanwhile.
    const startAfterApproval = async (resp) => {
        if (resp?.alreadyStarted) {
            sayAlreadyRunning(resp.alreadyStarted)
            return
        }
        const fromServer = await readServerSessionManagers()
        const running = runningIn(fromServer || [])
        if (running) {
            sayAlreadyRunning(running)
            return
        }
        createSessionManager()
    }
    const latestSessionManager = [...(sessionManagers || [])].sort((a, b) => b.start - a.start)[0] || null
    const startOnHold = sessionManagerRequired && !!latestSessionManager?.end && latestSessionManager?.reconciliation?.status === 'declined'
        ? latestSessionManager.reconciliation
        : null
    const startOnHoldMessage = startOnHold
        ? `Starting sessions is on hold. ${nameOf(startOnHold.by)} declined the reconciliation of ${formatDateToDefault(latestSessionManager.start)}${startOnHold.note ? `: ${startOnHold.note}` : '.'} Sessions start again once it is resolved and the Session Manager is started.`
        : ''

    const stopSessionManager = async (activeSessions)=>{
        const dayStart = getSessionStart(currSessionManager?.start || Date.now())
        if (!(await confirmEverythingSynced({ from: dayStart, to: getSessionEnd(dayStart) }, 'business day'))) return

        setAlertState('info');
        setAlert('Stopping Session Manager...');
        setAlertTimeout(100000);

        // Everything recorded on the manager is from its own business day.
        // It used to be taken from whichever sessions were open, which for a
        // manager stopped a day or more late are the sessions of a later day,
        // and with none open there was nothing to take it from.
        const managerDayEnd = getSessionEnd(dayStart)
        const ofManagerDay = (timestamp) => getSessionEnd(timestamp) === managerDayEnd
        const daySessions = new Map();
        [...(lastActiveSessions || []), ...(activeSessions || [])].forEach((session) => {
            if (session?.start && (session.type || 'sales') === 'sales' && ofManagerDay(session.start)) daySessions.set(session.start, session)
        })
        const sessionIds = [...daySessions.keys()]
        const orderNumbers = [];
        (allSessionOrders || [])?.forEach((order) => {
            if (ofManagerDay(order.sessionId)){
                orderNumbers.push(order.orderNumber)
            }
        })

        const handlers = [];
        (allSessionOrders || [])?.forEach((order) => {
            if (ofManagerDay(order.sessionId)){
                const handlerId = order.handlerId
                if (!handlers.includes(handlerId)){
                    handlers.push(handlerId)
                }
            }
        })

        const agents = [];
        (allSessionOrders || [])?.forEach((order) => {
            if (ofManagerDay(order.sessionId)){
                const agent = order.agent
                if (!agents.includes(agent)){
                    agents.push(agent)
                }
            }
        })

        const sessionManagerUpdate = {
            end: new Date().getTime(),
            endedby: companyRecord.emailid,
            active: false,
            sessionIds,
            orderNumbers,
            handlers,
            agents
        }

        const closedSessionManager = {
            ...currSessionManager,
            ...sessionManagerUpdate
        }

        try{
            if (company && companyRecord?.emailid){
                const change = {
                    entityType: 'sessionManagers',
                    op: 'update',
                    clientId: currSessionManager.start,
                    payload: closedSessionManager,
                }
                // Stopped only once the server has it, see sendManagerChange.
                const sent = await sendManagerChange(change, 'stop')
                if (!sent) return
                try{
                    await putSessionManager(company, companyRecord.emailid, closedSessionManager)
                }catch{

                }

                try{
                    setAlertState('success');
                    setAlert('Session Manager Stopped!');
                    setAlertTimeout(1000);
                    setCurrSessionManager(closedSessionManager)
                    setCountedSales({});
                    const allUserOrders = allSessionOrders.filter((order) => {
                        // With no session of the admin's own on this device
                        // this threw, and the rest of the stop (sending it
                        // now, the account clearing) was skipped.
                        return (!!curSession && (getSessionEnd(order.sessionId) === getSessionEnd(curSession.start)) && (order.handlerId === curSession?.startedBy))
                    })
                    if (allUserOrders.length === 0 && curSession && !curSession.end && ofManagerDay(curSession.start)){
                        stopSession(curSession, allUserOrders, 'Closed with the Session Manager. Nothing was sold in it.')
                    }else{
                        if (!curSession || !ofManagerDay(curSession.start)){
                            // Nothing of the admin's own to stop on that day.
                        }else if (curSession?.end){
                            setAlertState('info')
                            setAlert('You have no active POS Session. POS Session already stopped!')
                            setAlertTimeout(3000)
                        }else{
                            say({
                                tone: 'info',
                                title: 'Your own session is still open',
                                message: `The Session Manager is stopped, but your session has ${allUserOrders.length} order${allUserOrders.length === 1 ? '' : 's'}, so you have to count it and end it yourself.`,
                                lists: [{ title: 'Your session', lines: sessionLines([curSession], nameOf, allUserOrders) }],
                                next: 'Press End Session on your card on the All Sessions page.',
                            })
                        }
                    }
                    await syncPendingChanges(company, companyRecord.emailid, fetchServer, server);
                    fetchSessionManagers(company, companyRecord)
                    // Settings > Payment Methods > "Automatic Account Clearing".
                    // Sweeps any auto-clear-enabled method's balance to its
                    // receiving account for the day that just closed.
                    // Fire-and-forget, deliberately NOT awaited, this is a
                    // best-effort side effect (a failure here shouldn't undo the
                    // Session Manager stop that already succeeded above, and
                    // it's safe to also fire from Sales.js's automatic sales
                    // posting, idempotent per day/method), so it must never add
                    // its own network round trip to the critical path of
                    // stopping the Session Manager.
                    fetchServer("POST", { postingDate: formatDateToDefault(closedSessionManager?.start) }, "accounting/runPaymentMethodClearing", server).catch(() => {})
                } catch (e) {

                }
            }

            return;

        }catch(e){
            console.log('Stop Session Manager Error: ', e)
            say({ title: 'The Session Manager was not stopped', message: 'Something went wrong on this device before it could be saved.', next: 'Reload the page and try again.' })
            return;
        }
    };

    const createSession = async (sessionUser, justStartedManager) => {
        if (!wrh && !window.localStorage.getItem('back-to-pos')) {
            say({ title: 'Choose a sales post', message: 'A session is for one sales post, and none is chosen.', next: 'Pick one under Sales Post, then press Start Session.' })
            return;
        }

        // One open sales session per person: the one already open is ended
        // before another is started. Asked of the server, which every device
        // writes to, falling back to this device's list when offline. The
        // server refuses a second one too (wageserver posOps.js).
        const forUser = ![null, undefined].includes(sessionUser) ? sessionUser.profile.emailid : companyRecord.emailid
        const openHere = [...(allSessions || []), ...(sessions || []), ...(lastActiveSessions || [])]
            .find((s) => s?.employee_id === forUser && (s?.type || 'sales') === 'sales' && !s?.end)
        let openSession = openHere || null
        // Both questions go to the server together, so the start waits for
        // one round trip as it did before the Session Manager check.
        const [managerBlock, openResp] = await Promise.all([
            // Every way of starting a session passes through here, so this
            // is where the Session Manager of the day is required.
            sessionManagerBlocksStart(justStartedManager),
            company
                ? fetchServer("POST", { database: company, collection: "POSSessions", prop: { employee_id: forUser, type: 'sales', end: { $in: [null, ''] } }, project: { orders: 0 } }, "getDocsDetails", server).catch(() => null)
                : null,
        ])
        if (managerBlock) {
            say({ title: 'The session was not started', message: managerBlock })
            return
        }
        if (openResp && !openResp.err && Array.isArray(openResp.record)) openSession = openResp.record[0] || null
        if (openSession) {
            say({
                title: `${nameOf(forUser)} already has a session open`,
                message: 'One person can have one sales session at a time.',
                lists: [
                    { title: 'The open session', lines: sessionLines([openSession], nameOf) },
                    ...unfinishedIn([openSession]),
                ],
                next: 'End that session on the All Sessions page, then start the new one.',
            })
            setLoading(false)
            return
        }

        const newDate = new Date().getTime();
        const newSession = {
            employee_id: ![null, undefined].includes(sessionUser)
                ? sessionUser.profile.emailid
                : companyRecord.emailid,
            i_d: newDate,
            type: 'sales',
            wrh: wrh || curSession?.wrh || Object.keys(posWrhAccess)[0],
            start: newDate,
            startedBy: companyRecord.emailid,
            end: null,
            active: true,
            openingCash: openingCash,
            debtDue: 0,
        };

        try {
            // 1) Save session locally
            if (company && companyRecord?.emailid) {
                await putSession(company, companyRecord.emailid, newSession);
            }

            // 3) Queue session create for sync
            if (company && companyRecord?.emailid) {
                const change = {
                    entityType: 'session',
                    op: 'create',
                    clientId: newSession.start,
                    payload: newSession,
                }
                setNotice(null)
                const changeId = curPosSettings?.type === 'restaurant'
                    ? await queuePendingChange(company, companyRecord.emailid, change)
                    : await queuePendingChange(company, companyRecord.emailid, change, { immediate: true });
                
                // Immediate sync attempt, failures are fine, queue remains
                try {
                    // 2) Update React state
                    setAlertState('success');
                    if (![null, undefined].includes(sessionUser)) {
                        setAlert('User Session Started Successfully!');
                    } else {
                        setAlert('Welcome Back!');
                    }
                    setAlertTimeout(1000);
                    setCurrSession(newSession);
                    setOpeningCash(0);
                    mergeAndPersistSessions([newSession])
                    if (![null, undefined].includes(sessionUser)) {
                        if (sessionUser.profile.emailid === companyRecord.emailid) {
                            setSessions([...(sessions || []), newSession]);
                        }
                    } else {
                        setSessions([...(sessions || []), newSession]);                        
                    }
                    setSessionUser(null);
                    setStartSession(false);
                    setLoading(false)
                    window.localStorage.removeItem('back-to-pos')
                    await syncPendingChanges(company, companyRecord.emailid, fetchServer, server);
                    sayIfRefused(changeId, 'started')
                    fetchAllSessions({ company, companyRecord })
                } catch (e) {
                    // Still queued; the background sync retries it every 30 seconds
                }
            }
            return;
        } catch (e) {
            say({ title: 'The session was not started', message: 'It could not be saved on this device.', next: 'Check the internet connection, reload the page and try again.' })
            return;
        }
    };

    // Sends what this device holds, then asks the server whether any device
    // still holds changes for this session (or day), or whether any it sent
    // were refused. Closing before then left those sales out of the
    // session's totals and out of every report run elsewhere. An admin may
    // go ahead after seeing the list, for a device that is gone for good.
    const confirmEverythingSynced = async (scope, what) => {
        if (!company || !companyRecord?.emailid) return true
        setAlertState('info')
        setAlert(`Checking that every sale for this ${what} has reached the server...`)
        setAlertTimeout(60000)
        const check = await checkReadyToClose(company, companyRecord.emailid, scope)
        if (check.ready) {
            // Nothing known to be missing, but the cashier's till stopped
            // checking in without signing out, so it may hold sales it could
            // not send. Whoever is ending the session decides.
            const quiet = describeQuiet(check)
            if (quiet && !await confirmAction(`${quiet}\n\nEnd the ${what} anyway?`)) {
                say({
                    tone: 'info',
                    title: `The ${what} was not ended`,
                    message: 'No sales are known to be missing, but a device stopped checking in and may hold some.',
                    lists: [{ title: 'Devices to check', lines: (check.quiet || []).map((till) => ({ key: till.terminalId, main: `Device ${till.terminalId}`, need: 'Not heard from lately', fields: [{ label: 'Staff name', value: nameOf.person(till.user).name || 'Not in the employee list' }, { label: 'Staff ID', value: nameOf.person(till.user).id }, { label: 'Last online', value: whenText(till.lastSeenAt) }] })) }],
                    next: `Open the POS on that device while it is online, let it sync, then end the ${what}.`,
                })
                return false
            }
            return true
        }
        const message = describeNotReady(check)
        if (companyRecord?.status === 'admin' && await confirmAction(`${message}\n\nEnd the ${what} anyway? Anything still on those devices will not be in its totals.`)) {
            return true
        }
        say(notSyncedNotice(check, what, nameOf))
        return false
    }

    // What a session comes to once its counts are in. The review shown before
    // ending and the end itself both use this, so the debt the user agrees to
    // is the debt that is saved.
    // tillMoney: cash refunds paid out of this session and vouchers sold
    // into it (wageserver Returns/returns.js tillMoneyOf), as the server
    // counts them, so an admin's review matches what the close saves.
    const tillMoneyRef = useRef({ cashRefunds: 0, voucherSales: {} })
    const sessionSettlement = (session, sessionOrders, counted, tillMoney = tillMoneyRef.current) => {
        const { allSales, totalPendingSales, totalCancelledSales, totalCashChange } = getSessionSales(sessionOrders)
        const cashRefunds = Number(tillMoney?.cashRefunds || 0)
        const voucherSales = tillMoney?.voucherSales || {}
        const openingCash = session?.openingCash
        let netBalance = 0
        let unAccounted = 0
        let allSalesAmount = 0
        const salesDifference = {}
        const allCountedSales = {}
        const lines = []
        Object.keys(payPoints).forEach((payPoint) => {
            let expected
            if (payPoint === 'cash') {
                expected = Number(openingCash) + Number(allSales[payPoint] || 0) - Number(totalCashChange) + Number(voucherSales[payPoint] || 0) - cashRefunds
                allSalesAmount += Number(allSales[payPoint] || 0) - Number(totalCashChange)
            } else {
                expected = Number(allSales[payPoint] || 0) + Number(voucherSales[payPoint] || 0)
                allSalesAmount += Number(allSales[payPoint] || 0)
            }
            salesDifference[payPoint] = Number(counted[payPoint] || 0) - expected
            allCountedSales[payPoint] = Number(counted[payPoint])
            if (salesDifference[payPoint] < 0) {
                netBalance += Number(salesDifference[payPoint])
            } else {
                unAccounted += Number(salesDifference[payPoint])
            }
            lines.push({ payPoint, expected, counted: Number(counted[payPoint] || 0), difference: salesDifference[payPoint], debt: salesDifference[payPoint] < 0 ? -salesDifference[payPoint] : 0 })
        })
        netBalance += -1 * Number(totalPendingSales || 0)
        return {
            allSales, totalPendingSales, totalCancelledSales, totalCashChange,
            salesDifference, allCountedSales, lines, netBalance, unAccounted, allSalesAmount,
            debtDue: netBalance < 0 ? Math.abs(netBalance) : 0,
        }
    }

    // Who decides where a shortage goes, and what is offered to them first:
    // what the session already has, then the default account.
    const picksShortfall = (session) => (session?.end ? staffDebt.mayChoose : staffDebt.mayChoose || staffDebt.chosenBy === 'ending')
    const linesPicked = (session, total) => {
        if (!picksShortfall(session)) return []
        if (shortfallPick) return shortfallPick
        if (session?.shortfallLines?.length) return session.shortfallLines
        return shortageAccounts.defaultAccount && !session?.end && staffDebt.chosenBy === 'ending' ? [{ accountCode: shortageAccounts.defaultAccount, amount: total }] : []
    }
    const shortfallChoice = (session, total) => {
        if (!(total > 0)) return null
        return (
            <>
                {!toAccounts(session) ? null : picksShortfall(session) ? <ShortageAccounts total={total} lines={linesPicked(session, total)} onChange={setShortfallPick} accounts={shortageAccounts.accounts} disabled={loading} leave='Leave it for the Session Manager' />
                    : <ShortageGoesTo lines={session?.shortfallLines} accounts={shortageAccounts.accounts} defaultAccount={shortageAccounts.defaultAccount} />}
                <ShortageNote toAccounts={toAccounts(session)} value={noteOf(session)} onChange={setShortfallNote} disabled={loading} />
            </>
        )
    }
    const noteOf = (session) => shortfallNote ?? session?.shortfallNote ?? ''
    const needsNote = (session, total) => total > 0 && !noteGiven(noteOf(session))

    // The unfinished orders of some sessions, as a list for a message.
    const unfinishedIn = (list) => {
        const left = (allSessionOrders || []).filter((order) => isUnfinishedOrder(order) && list.some((session) => (
            order.handlerId === session.employee_id && getSessionEnd(order.sessionId) === getSessionEnd(session.start))))
        return left.length ? [{ title: 'Orders still to be finished', next: `Delivered orders that are not paid do not stop a session from ending, but they ${toAccounts() ? 'count as a shortage' : 'become debt'}.`, lines: orderLines(left, nameOf) }] : []
    }
    // The server has the last word, and can refuse a start or an end this
    // device has already shown as done.
    const sayIfRefused = (changeId, what) => {
        const answer = getChangeResult(changeId)
        if (answer?.status !== 'rejected') return
        say({
            title: `The server refused this: the session was not ${what}`,
            message: humanise(answer.message, nameOf),
            next: 'Do what it asks, then try again. If the session still looks wrong here, reload the page.',
        })
    }
    const seesExpectedSales = companyRecord?.status === 'admin'

    // Counts already entered for this session come back when its box is
    // opened again, for the person who entered them and for an admin putting
    // one right.
    useEffect(() => {
        const session = sessionUser?.curSession
        if (!endSession || !session) return
        const latest = withLatestCount(session, (allSalesSessions || []).find((entry) => entry.start === session.start))
        const counts = lastCounts(latest)
        if (!Object.keys(counts).length) return
        const { allSales } = getSessionSales((allSessionOrders || []).filter((order) => (
            getSessionEnd(order.sessionId) === getSessionEnd(session.i_d) && order.handlerId === sessionUser.profile.emailid
        )))
        setCountedSales(counts)
        setPosSalesDifference(Object.fromEntries(Object.keys(counts).map((payPoint) => [payPoint, counts[payPoint] - Number(allSales[payPoint] || 0)])))
        if (latest !== session) setSessionUser((user) => (user ? { ...user, curSession: latest } : user))
        // Only on opening: run again on later changes it would undo typing.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [endSession, sessionUser?.curSession?.start])

    const reviewSession = async (sessionOrders) => {
        if (!sessionUser?.curSession) return
        if (seesExpectedSales) {
            // Only workspaces with Returns can have refunds or voucher sales
            // through a till; the others are worked out here as before.
            if ((enabledModules || []).includes('returns')) {
                const resp = await fetchServer('POST', { start: sessionUser.curSession.start, counts: countedSales, tzOffset: new Date().getTimezoneOffset() }, 'pos/sessions/countReview', server).catch(() => null)
                tillMoneyRef.current = resp?.ok && resp.tillMoney ? resp.tillMoney : { cashRefunds: 0, voucherSales: {} }
            }
            setEndReview(sessionSettlement(sessionUser.curSession, sessionOrders, countedSales))
            return
        }
        // The server works the debt out and keeps the try. This device is
        // not sent what the system expects, so it could not work it out
        // anyway (wageserver POS/openSessionSales.js).
        const session = withLatestCount(sessionUser.curSession, (allSalesSessions || []).find((entry) => entry.start === sessionUser.curSession.start))
        setLoading(true)
        try {
            // The session has to be on the server before it can be counted there.
            await syncPendingChanges(company, companyRecord.emailid, fetchServer, server).catch(() => null)
            const resp = await fetchServer('POST', { start: session.start, counts: countedSales, tzOffset: new Date().getTimezoneOffset() }, 'pos/sessions/countReview', server)
            if (!resp?.ok) {
                say({ title: 'Your counts were not checked', message: resp?.mess || 'The server could not be reached.', next: 'What you typed is still in the boxes. Check the internet connection and press the button again.' })
                return
            }
            // The same try the server kept, so this device shows the lock too.
            const { closingCount } = takeCount(session, resp.counts, Object.keys(payPoints), { by: companyRecord?.emailid, at: Date.now() })
            const counted = closingCount ? { ...session, closingCount } : session
            if (closingCount) await mergeAndPersistSessions([counted])
            setSessionUser((user) => (user ? { ...user, curSession: counted } : user))
            setCountedSales(resp.counts)
            setEndReview({ debtDue: Number(resp.debt || 0) })
        } catch (e) {
            say({ title: 'Your counts were not checked', message: 'The connection dropped.', next: 'What you typed is still in the boxes. Press the button again.' })
        } finally {
            setLoading(false)
        }
    }

    const stopSession = async (session, sessionOrders, autoNote = '') => {
        if (!(await confirmEverythingSynced({ sessionId: session.i_d ?? session.start, handlerId: session.employee_id }, 'session'))) {
            setLoading(false)
            return
        }
        const {
            totalPendingSales,
            totalCancelledSales,
            totalCashChange,
            allCountedSales,
            netBalance,
            unAccounted,
            allSalesAmount,
        } = sessionSettlement(session, sessionOrders, countedSales);

        // Someone who may not see open session sales has no payments on this
        // device, so netBalance comes to nothing for them. What the server
        // answered in the review is the real figure.
        const shortBy = Math.max(0, endReview ? Number(endReview.debtDue || 0) : -netBalance)
        const sessionUpdate = {
            end: new Date().getTime(),
            endedby: companyRecord.emailid,
            active: false,
            orders: sessionOrders,
            ...allCountedSales,
            totalCashChange,
            totalSalesAmount: allSalesAmount,
            totalPendingSales,
            totalCancelledSales,
            ...(toAccounts(session) ? {
                debtDue: 0,
                shortfall: Math.max(0, -netBalance),
                shortfallLines: settledLines(linesPicked(session, shortBy), shortBy),
                ...(session.end && shortfallPick ? { changeShortfallAccounts: true } : {}),
            } : { debtDue: Math.max(0, -netBalance), shortfall: 0 }),
            unAccountedSales: unAccounted,
            ...(shortBy > 0 ? { shortfallNote: autoNote || noteOf(session) } : {}),
            ...(session.end && shortfallNote !== null ? { changeShortfallNote: true } : {}),
        };

        const closedSession = {
            ...session,
            ...sessionUpdate,
        };

        try {
            // 1) Local update
            if (company && companyRecord?.emailid) {
                await putSession(company, companyRecord.emailid, closedSession);
            }

            // 3) Queue session update
            if (company && companyRecord?.emailid) {
                const change = {
                    entityType: 'session',
                    op: 'update',
                    clientId: session.start,
                    payload: closedSession,
                }
                setNotice(null)
                const changeId = curPosSettings?.type === 'restaurant'
                    ? await queuePendingChange(company, companyRecord.emailid, change)
                    : await queuePendingChange(company, companyRecord.emailid, change, { immediate: true });
                // Immediate sync attempt, failures are fine, queue remains
                try {
                    // 2) State updates
                    setAlertState('success');
                    if (![null, undefined].includes(sessionUser)) {
                        setAlert('User Session Ended Successfully!');
                    } else {
                        setAlert('Session Ended!');
                    }
                    setAlertTimeout(1000);
                    mergeAndPersistSessions([closedSession])
                    setCountedSales({});
                    setShortfallPick(null);
                    setShortfallNote(null);
                    setEndSession(false);
                    setSessionUser(null);
                    setLoading(false)
                    await syncPendingChanges(company, companyRecord.emailid, fetchServer, server);
                    sayIfRefused(changeId, 'ended')
                } catch (e) {
                    // Still queued; the background sync retries it every 30 seconds
                }
            }

            return;
        } catch (e) {
            say({ title: 'The session was not ended', message: 'It could not be saved on this device. Your counts are kept.', next: 'Check the internet connection, reload the page and try again.' })
            return;
        }
    };

    const UpdateSessionState = (sessions, loadSession, sId) => {
        if (!loadSession && sessions?.length) {
            const previousSession = sessions.filter((session) => session.active)
            let lastSessionIndex = 0
            if (previousSession.length) {
                lastSessionIndex = previousSession.length - 1
                setCurrSession(previousSession[lastSessionIndex])
                if (new Date().getTime() >= getSessionEnd(previousSession[lastSessionIndex].start)) {
                    // setStartSession(false)
                    setSessionEnded(true)
                } else {
                    if (sessionUser === null) {
                        setStartSession(false)
                        setSessionEnded(false)
                    }
                    // setEndSession(false)
                }
            } else {
                let oldSession = null
                if (sessions.length) {
                    let oldSessions = sessions.sort((a, b) => a.start - b.start)
                    oldSession = oldSessions[sessions.length - 1]
                    setCurrSession(oldSession)
                    setSessionEnded(true)
                    setOpeningCash((Number(oldSession.openingCash || 0) + Number(oldSession.cash || 0) - Number(oldSession.totalCashChange || 0)))
                }
                if (companyRecord.status !== 'admin' && !companyRecord.permissions.includes('access_pos_sessions')) {
                    // console.log('starting session')
                    setStartSession(true)
                }
                // setEndSession(false)
            }
        }
    }
    
    const UpdateSessionManagerState = (sessionManagers) => {
        if (sessionManagers?.length) {
            const previousSession = sessionManagers.filter((session) => session.active)
            if (previousSession.length) {
                // Must pick the most recent ACTIVE session manager by date, not
                // whatever position it happens to occupy in the array, if more
                // than one was ever left un-stopped (e.g. an admin missed a day),
                // array order isn't guaranteed to be chronological, and picking
                // the wrong (older) one here meant the reconciliation check below
                // queried an older date than "yesterday", reporting it as
                // pending even after the actually-relevant date was saved.
                const mostRecentActive = [...previousSession].sort((a, b) => b.start - a.start)[0]
                setCurrSessionManager(mostRecentActive)
            } else {
                let oldSession = null
                if (sessionManagers.length) {
                    let oldSessions = [...sessionManagers].sort((a, b) => b.start - a.start)
                    oldSession = oldSessions[0]
                    setCurrSessionManager(oldSession)
                }
                if (companyRecord.status !== 'admin' && !companyRecord.permissions.includes('access_pos_sessions')) {
                    // console.log('starting session')
                    // setStartSession(true)
                }
                // setEndSession(false)
            }
        }
    }

    useEffect(() => {
        UpdateSessionState(sessions, loadSession)
        // UpdateSessionState is remade on every render, so listing it would rerun
        // this each render. The listed values are the real triggers.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [loadSession, sessions, companyRecord])
    useEffect(() =>{
        if (companyRecord?.status === 'admin' || companyRecord?.permissions?.includes('access_pos_sessions') || companyRecord?.permissions?.includes('manage_session_manager')){
            UpdateSessionManagerState(sessionManagers)
        }
        // Recomputes the session manager state when the managers change; listing the
        // profile fields would rerun it on every profile refresh.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [sessionManagers])

    // Helper to derive a product image URL (same pattern as Products/Accommodation)
    const getProductImageUrl = (product) => {
        if (!product) return null;
        if (product.imgId) {
            return `https://drive.google.com/thumbnail?id=${product.imgId}&sz=w600`;
        }
        if (product.downloadLink || product.viewLink) {
            return product.downloadLink || product.viewLink;
        }
        return null;
    };

    // =========================================
    // 3. Data Loading Functions
    // =========================================
    const loadTableData = () => {
        if (curPosSettings?.type === 'restaurant') {
            let orderTables = []
            for (let i = 0; i < (Number(curPosSettings.size || 30)); i++) {
                const orderTable = {}
                orderTable.i_d = i + 1
                orderTable.name = `Table ${i + 1}`
                orderTable.capacity = Number(curPosSettings?.capacity || 10)
                orderTable.status = 'available'
                orderTable.activeOrders = 0
                orderTable.createdAt = Date.now()
                orderTables.push(orderTable)
            }
            setOrderTables(orderTables)
        } else if (curPosSettings?.type === 'shop') {
            let orderTables = []
            for (let i = 0; i < (Number(curPosSettings?.size || 1)); i++) {
                const orderTable = {}
                orderTable.i_d = i + 1
                orderTable.name = `Shop ${i + 1}`
                orderTable.capacity = curPosSettings?.capacity || 1000
                orderTable.status = 'available'
                orderTable.activeOrders = 0
                orderTable.createdAt = Date.now()
                orderTables.push(orderTable)
            }
            setOrderTables(orderTables)
        }
    }

    const loadInitialData = async () => {
        if (!company || !companyRecord?.emailid) return;

        //abort previous request if it exists
        if (orderControllerRef.current) {
            // orderControllerRef.current.abort();            
        }
        // if (productControllerRef.current) {
        //     productControllerRef.current.abort();
        // }
        // if (tableControllerRef.current) {
        //     if (tableFetchCount>2){
        //         tableControllerRef.current.abort();
        //     }
        // }

        // if (sessionControllerRef.current) {
        //     sessionControllerRef.current.abort();
        // }
        // Create new AbortControllers
        const orderController = new AbortController();
        // const productController = new AbortController();
        // const tableController = new AbortController();
        // const sessionController = new AbortController();

        // Store the controllers in refs
        orderControllerRef.current = orderController;
        // productControllerRef.current = productController;
        // tableControllerRef.current = tableController;
        // sessionControllerRef.current = sessionController;

        const orderDays = 50 * 24 * 60 * 60 * 1000
        const allowedFromDays = Date.now() - orderDays
        const ordersResponse = await fetchServer("POST", {
            database: company,
            collection: "Orders",
            prop: {
                createdAt: { $gte: allowedFromDays }
            }
        }, "getDocsDetails", server, orderController.signal);
        if (ordersResponse.record && Array.isArray(ordersResponse.record)) {
            // console.log('For loadInitialData: Printing Orders createdAt...', ordersResponse.record)
            // ordersResponse.record?.forEach((ord)=>{
            //     console.log(ord?.createdAt)
            // })
            // mergeAndPersistOrders(ordersResponse.record)
            // Merge server results with local pending changes: prefer local pending
            // try {
            //     const pending = await loadPendingChanges(company, companyRecord.emailid);
            //     const pendingOrderNums = new Set(pending.filter(c=>c.entityType==='order').map(c=>(c.clientId || c.payload?.orderNumber)).filter(Boolean));
            //     const serverOrders = ordersResponse.record || [];
            //     const map = {};
            //     // add server orders first
            //     for (const s of serverOrders) {
            //         if (s && s.orderNumber) map[s.orderNumber] = s;
            //     }
            //     // merge local orders (prefer local when pending)
            //     for (const l of localOrders) {
            //         if (l && l.orderNumber) {
            //             if (pendingOrderNums.has(l.orderNumber)) {
            //                 map[l.orderNumber] = l;
            //             } else {
            //                 map[l.orderNumber] = map[l.orderNumber] || l;
            //             }
            //         }
            //     }
            //     const merged = Object.values(map);
            //     setAllSessionOrders(merged);
            // } catch (e) {
            //     // fallback to server data
            //     setAllSessionOrders(ordersResponse.record);
            // }
        }
        if (!ordersResponse.err) {
        }

        if (curSession) {
            if (!ordersResponse.err && !ordersResponse.mess) {
                setIsLive(true)
                if (![null, undefined].includes(ordersResponse.record)) {
                    if (ordersResponse.record?.length && Array.isArray(ordersResponse.record)) {
                        // setAllSessionOrders(ordersResponse.record)                        
                        // write-through to IndexedDB orders store (guard keyPath)
                        // try {
                        //     const pending = await loadPendingChanges(company, companyRecord.emailid);
                        //     const pendingOrderNums = new Set(pending.filter(c=>c.entityType==='order').map(c=>(c.clientId || c.payload?.orderNumber)).filter(Boolean));
                        //     for (const o of ordersResponse.record) {
                        //         if (o && o.orderNumber != null && !pendingOrderNums.has(o.orderNumber)) {
                        //             await putOrder(company, companyRecord.emailid, o);
                        //         }
                        //     }
                        // } catch (e) {
                        //     console.warn('POS: putOrder merge failed', e);
                        // }
                        var ordersUpdate = ordersResponse.record
                        if (currentOrder !== null) {
                            if (companyRecord?.status === 'admin' || companyRecord?.permissions.includes('access_pos_sessions')) {
                                setTableOrders(ordersUpdate.filter((order) => {
                                    var orderDate = '01/01/1970'
                                    if (order.createdAt) {
                                        orderDate = order.createdAt
                                    }
                                    if (
                                        order.tableId === currentOrder.tableId
                                        && order.wrh === wrh
                                    ) {
                                        // Check if the order is from the current session
                                        return getSessionEnd(new Date(orderDate).getTime()) === getSessionEnd(curSession.start)
                                    }
                                    return false
                                }))
                            } else {
                                const myTableOrders = ordersUpdate.filter(order =>
                                    order.tableId === currentTable.i_d
                                    && order.wrh === wrh &&
                                    getSessionEnd(new Date(order.createdAt).getTime()) === getSessionEnd(curSession.i_d) &&
                                    order.handlerId === (curPosHandler || companyRecord.emailid)
                                )
                                setTableOrders(myTableOrders)
                            }
                        }
                    }
                }
            } else {
                if (ordersResponse.mess !== 'Request aborted') {
                    setIsLive(false)
                    setLiveErrorMessages('Slow Network. Check Connection')
                }
            }
        }

    };

    const handleSettingsUpdate = () => {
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
    };

    // =========================================
    // 4. Table Management
    // =========================================
    const createNewOrder = (table) => {
        const newOrder = {
            orderNumber: generateOrderNumber(),
            tableId: table.i_d,
            handlerId: curPosHandler || companyRecord.emailid,
            agent: companyRecord.emailid,
            wrh: wrh,
            sessionId: curSession.i_d,
            tableName: table.name,
            items: [],
            ...payPoints,
            status: 'new',
            createdAt: new Date().getTime()
        };
        setCurrentOrder(newOrder);
    };

    const switchOrder = (e) => {
        let nextIndex
        const { name } = e.target
        
        if (!placingOrder && !makingPayment && name){
            let currentOrderIndex = 0
            const sortedOrders = tableOrders.sort((a, b) => {
                const numA = a.createdAt;
                const numB = b.createdAt;
                return numA - numB;
            })
            sortedOrders.forEach((order, i) => {
                if (order.orderNumber === currentOrder.orderNumber) {
                    currentOrderIndex = i
                }
            })

            nextIndex = currentOrderIndex
            if (name === 'prevTable' && currentOrderIndex > 0){
                nextIndex = currentOrderIndex - 1
            } else if (name === 'nextTable' && currentOrderIndex < sortedOrders.length - 1){
                nextIndex = currentOrderIndex + 1
            }
            setCurrentOrder(sortedOrders[nextIndex])
        }
    }

    const switchTable = (e) => {
        let nextIndex
        const { name } = e.target

        if (!placingOrder && !makingPayment && name) {
            let currentTableIndex = 0
            const sortedOrderTables = orderTables.sort((a, b) => {
                const numA = parseInt(a.name.replace(/[^0-9]/g, ''));
                const numB = parseInt(b.name.replace(/[^0-9]/g, ''));
                return numA - numB;
            })

            sortedOrderTables.forEach((orderTable, i) => {
                if (orderTable.i_d === currentTable.i_d) {
                    currentTableIndex = i
                }
            })

            nextIndex = currentTableIndex
            if (name === 'prevTable' && currentTableIndex > 0) {
                nextIndex = currentTableIndex - 1
            } else if (name === 'nextTable' && currentTableIndex < sortedOrderTables.length - 1) {
                nextIndex = currentTableIndex + 1
            }
            setTableOrders([])
            setCurrentOrder(null)
            setPlacingOrder(false)
            setMakingPayment(false)
            handleTableSelect(sortedOrderTables[nextIndex])
        }
    }

    const handleTableSelect = async (table, status) => {
        if (!loadSession && !startSession && !endSession && table) {
            if (needsSession()) return
            if (
                table?.status !== 'available' &&
                (companyRecord?.status !== 'admin' &&
                    !companyRecord?.permissions.includes('access_pos_sessions'))
            ) {
                setAlertState('error');
                setAlert(`${table.name} is not available. Still in use by ${table.tableUser.firstName} ${table.tableUser.lastName}!`);
                setAlertTimeout(2000);
                return;
            }

            if (status !== 'auto'){
                setSelectedProduct(null);
                setAlertState('info');
                setAlert(`Loading ${table.name} Orders...`);
                setAlertTimeout(100000)
            }

            // 1) Use locally available orders (mirrored from IndexedDB) as primary           
            const baseOrders =
                Array.isArray(allOrders) && allOrders.length
                    ? allOrders
                    : [];

            let localOrders = [];
            if (Array.isArray(baseOrders)) {
                localOrders = baseOrders.filter((order) => {
                    if (!order) return false;
                    if (order.tableId !== table.i_d) return false;
                    if (order.wrh !== wrh) return false;

                    // Non-admin users: enforce handler + session
                    if (
                        !(
                            companyRecord?.status === 'admin' ||
                            companyRecord?.permissions.includes('access_pos_sessions')
                        )
                    ) {
                        if (order.handlerId !== (curPosHandler || companyRecord.emailid)) return false;
                        if (order.sessionId !== curSession.i_d) return false;

                        return true;
                    }

                    const orderDate = order.createdAt || '01/01/1970';
                    return (
                        getSessionEnd(new Date(orderDate).getTime()) ===
                        getSessionEnd(curSession.start)
                    );
                });
            }

            if (localOrders.length) {
                setCurrentTable(table);
                setTableOrders(localOrders);
                const pendingLocal = localOrders.filter(
                    (order) => order.status === 'pending'
                );
                if (status!== 'auto'){                    
                    if (pendingLocal.length) {
                        setCurrentOrder(pendingLocal[0]);
                        setPosCurrentOrder(pendingLocal[0]);
    
                    } else {
                        createNewOrder(table);
                    }
                }
                if (status !== 'auto'){
                    setActiveScreen('order');
                    setAlertState('info');
                    setAlert('Loaded orders from local cache...');
                    setAlertTimeout(500);
                }
            } else {
                // No local orders; optimistic new order
                // setAlertState('info');
                // setAlert('Loaded orders (no local orders found)...');
                setCurrentTable(table)
                if (status !== 'auto'){
                    createNewOrder(table);
                    setActiveScreen('order');
                    setAlertTimeout(500);
                }
            }

            // 2) Background refresh from server and mirror into IndexedDB
            // setAlertState('info');
            // setAlert(`Refreshing Table ${table.i_d} orders from server...`);
            // setAlertTimeout(100);
            fetchTables(company)
            const orderFilter = {
                tableId: table.i_d,
                sessionId: curSession.i_d,
                start: curSession.start,
                wrh: wrh,
                handlerId: (curPosHandler || companyRecord.emailid),
                type: 'sales'
            };

            const response = await getPosOrders({ company, option: 'tableOrders', filter: orderFilter, companyRecord })
            const filteredOrders = response?.record ?? []
            if (!response.err && Array.isArray(filteredOrders)) {
                setIsLive(true)
                // console.log("received allOrders list:", filteredOrders)                
                if (!localOrders.length) {
                    if (filteredOrders.length) {
                        if (table?.i_d === filteredOrders[0]?.tableId) {
                            // setCurrentTable(table);
                            if(curPosSettings?.type === 'shop'){
                                setTableOrders(filteredOrders);
                                const pendingRemote = filteredOrders.filter(
                                    (order) => order.status === 'pending'
                                );
                                if (status !== 'auto'){
                                    if (pendingRemote.length) {
                                        setCurrentOrder(pendingRemote[0]);
                                    } else {
                                        createNewOrder(table);
                                    }
                                    setActiveScreen('order');
                                }
                            }
                            // if (company && companyRecord?.emailid) {
                            //     for (const o of filteredOrders) {
                            //         if (o && o.orderNumber !== null) {
                            //             await putOrder(company, companyRecord.emailid, o);
                            //         }
                            //     }
                            // }
                            // setAlertState('info');
                            // setAlert('Loaded table orders from server...');
                            // setAlertTimeout(500);
                        }
                    } else {
                        // createNewOrder(table);
                        // setActiveScreen('order');
                        // setAlertState('info');
                        // setAlert('No server orders; using new order...');
                        // setAlertTimeout(500);
                    }
                }

            } else {
                setAlertState('info');
                setAlert('Slow Network. Could Not Refresh Orders!');
                setAlertTimeout(3000);
            }

            // 3) Optional background refresh of other entities (non-blocking for UI)
            // fetchTables(company);
            // getProducts(company);
            // loadInitialData();
        }
    };

    const handleCreateTable = () => {
        setOrderTables((orderTables) => {
            return [...orderTables, newTableData]
        })
        setShowNewTableModal(false)
    };



    const getNextTableNumber = () => {
        const tableNumbers = orderTables
            .map(table => parseInt(table.name.replace(/[^0-9]/g, '')))
            .filter(num => !isNaN(num));
        const maxNumber = Math.max(0, ...tableNumbers);
        return `Table ${maxNumber + 1}`;
    };

    const handleAddTableClick = () => {
        setNewTableData({
            name: getNextTableNumber(),
            capacity: 5,
            status: 'available'
        });
        setShowNewTableModal(true);
    };

    // =========================================
    // 5. Order Delivery Management
    // =========================================

    const updateInventory = async (action, items, deliveryDataUpdate, currentOrder, count, status) => {
        if (!count) {
            setAlertState('info');
            setAlert('Updating Inventory...');
            setAlertTimeout(5000);
            setPostCount(0);
        }

        const isDeplete = action === 'deplete';
        const createdAt = new Date().getTime();
        // Settings > POS Settings > "Use Order Date for Inventory Posting".
        // Defaults on. When off, admins have explicitly chosen to post
        // Shipment/Return transactions on whatever date they're processed.
        const useOrderDateForPosting = curPosSettings?.useOrderDateForPosting !== false;
        const processedDay = businessDayOf(createdAt, getSessionStart);
        const orderDay = currentOrder.businessDate
            ? { businessDate: currentOrder.businessDate, effectiveAt: Number(currentOrder.postingStamp) || businessDayOf(currentOrder.createdAt || createdAt, getSessionStart).effectiveAt }
            : businessDayOf(currentOrder.createdAt || createdAt, getSessionStart);
        const transactions = [];

        if (!items.length){
            setAlertState('error')
            setAlert('No Items to Deplete Specified! Please Make Sure All Items Belong to a Catgory, then Place Delivery Again.')
            setAlertTimeout(3000)
            return
        }
        for (const item of items) {
            const quantityUpdate = isDeplete
                ? -1 * Math.abs(Number(item.depletedQuantity))
                : Math.abs(Number(item.deliveredQuantity));

            const uom1 = uoms.filter((uom) => {
                return uom.code === item.purchaseUom;
            });

            if (!products.length) {
                setAlertState('info');
                setAlert('Wait for Products to load, or refresh and try again!');
                setAlertTimeout(3000);
                return;
            }

            
            let itemWrh = wrh;
            const isKitchenitem = wrhCategories['kitchen']?.includes(item.category)
            if (isKitchenitem){
                itemWrh = 'kitchen'
            }




            const depletedItem = {
                productId: item.i_d,
                location: itemWrh,
                name: item.name,
                category: item.category,
                quantity: quantityUpdate,
                baseQuantity: quantityUpdate,
                salesUom: item.salesUom,
                baseUom: uom1[0]?.base,
                costPrice: Number(item.costPrice),
                salesPrice: item.salesPrice,
                vipPrice: item.vipPrice,
                // A promotion's discount is shared over the line's units.
                totalSales:
                    (currentOrder.wrh === 'vip'
                        ? quantityUpdate * Number(item.vipPrice || item.salesPrice)
                        : quantityUpdate * Number(item.salesPrice))
                    - (Number(item.promoDiscount || 0) && Number(item.quantity) ? Number(item.promoDiscount) * quantityUpdate / Number(item.quantity) : 0),
                totalCost: quantityUpdate * Number(item.costPrice || 0),
                entryType: 'Sales',
                documentType: isDeplete ? 'Shipment' : 'Return',
                orderNumber: currentOrder.orderNumber,
                sessionId: currentOrder.sessionId,
                tableId: currentOrder.tableId,
                handlerId: currentOrder.handlerId,
                deliveredBy: companyRecord.emailid,
                // Orders never carry their own postingDate/postingStamp field
                //, the order's `createdAt` (stamped once, when it was placed)
                // is the actual date/time this sale happened. Falling back to
                // "now" here means an order that sat pending and only got
                // depleted/returned later (backlog, next-day cleanup, etc.)
                // posted its Shipment/Return to the day it was PROCESSED
                // instead of the day it was SOLD, gated by the POS Settings
                // toggle so an admin can opt back into the old behavior.
                // Both dates are business days (Resources/businessDay.js): on
                // an 8am-to-8am session, stock that moves at 01:30 belongs to
                // the day before and is stamped 23:59:59 of it.
                postingDate: useOrderDateForPosting ? orderDay.businessDate : processedDay.businessDate,
                postingStamp: new Date(useOrderDateForPosting ? orderDay.effectiveAt : processedDay.effectiveAt),
                createdAt: createdAt,
            };

            transactions.push(depletedItem);
        }

        try {
            if (transactions.length && company && companyRecord?.emailid) {
                // 1) Save inventory transactions locally
                await putInventoryTransactions(company, companyRecord.emailid, transactions);

                // 2) Queue inventory changes for sync
                setAlertTimeout(20);
                const change = {
                    entityType: 'inventory',
                    op: 'create',
                    payload: { transactions },
                }
                if (curPosSettings?.type === 'restaurant'){
                    await queuePendingChange(company, companyRecord.emailid, change);
                }else{
                    await queuePendingChange(company, companyRecord.emailid, change, { immediate: true });
                }
                setAlertState('success');
                setAlert((count || 0) + 1, 'Order(s) Inventory updated successfully');
                setAlertTimeout(1000);
                // Immediate sync attempt, failures are fine, queue remains
                try {
                    // 3) Update local order state with deliveryDataUpdate
                    if (action === 'deplete') {
                        setCurrentOrder((currentOrder) => {
                            return { ...currentOrder, ...deliveryDataUpdate};
                        });
                        // setTableOrders((tableOrders) => {
                        //     const updated = tableOrders.map((tableOrder) =>
                        //         tableOrder.orderNumber === currentOrder.orderNumber
                        //             ? { ...tableOrder, ...deliveryDataUpdate }
                        //             : tableOrder
                        //     );
                        //     return updated;
                        // });
                    } else {
                        setCurrentOrder((currentOrder) => {
                            return { ...currentOrder, ...deliveryDataUpdate, ...(status && {status}) };
                        });
                        // setTableOrders((tableOrders) => {
                        //     const updated = tableOrders.map((tableOrder) =>
                        //         tableOrder.orderNumber === currentOrder.orderNumber
                        //             ? { ...tableOrder, ...deliveryDataUpdate }
                        //             : tableOrder
                        //     );
                        //     return updated;
                        // });
                    }
                    setPlacingOrder(false)
                    // 4) Local success alerts (no dependence on server)
                    if (action === 'deplete') {
                        if (!count) {
                            setAlertState('success');
                            setAlert('Delivery processed successfully');
                            setAlertTimeout(1000);
                        } else if (count === tableOrders.length - 1) {
                            setAlertState('success');
                            setAlert('All Deliveries processed successfully');
                            setAlertTimeout(1000);
                        }
                    } else {
                        setCancelling(false);
                        setAlertState('success');
                        setAlert('Delivery cancelled successfully');
                        setAlertTimeout(1000);
                    }
                    await syncPendingChanges(company, companyRecord.emailid, fetchServer, server);
                    getProducts(company)
                    refreshPOSData()
                    refreshPOSData2()
                    await loadInitialData();
                    // fetchSessions(company, "delivery", companyRecord)
                    // fetchAllSessions({company})
                    // fetchTables(company)
                    // loadInitialData()
                } catch (e) {
                    // Still queued; the background sync retries it every 30 seconds
                }
            }

        } catch (e) {
            setAlertState('error');
            setAlert('Error updating inventory locally');
            setAlertTimeout(5000);
            setPlacingOrder(false)
            getProducts(company)
            refreshPOSData()
            refreshPOSData2()
        }
    };

    const handleOrderDelivery = async (currentOrder, posCurrentOrder, count) => {
        // fetchSessions(company, "delivery", companyRecord);
        // fetchAllSessions({company})
        // fetchTables(company);
        // if (products.length) {
        //     getProductsWithStock(company, products);
        // }
        if (!count) {
            setAlertState('info');
            setAlert('Processing Delivery...');
            setAlertTimeout(10000);
        }
        setPlacingOrder(true);

        const paymentData = {};
        Object.keys(paymentDetails).forEach((payPoint) => {
            paymentData[payPoint] = Number(paymentDetails[payPoint].amount || 0);
        });

        const deliveredAt = new Date().getTime();
        const deliveryDataUpdate = {
            lastDeliveredAt: deliveredAt,
            lastDeliveredBy: companyRecord.emailid,
            ...deliveryBusinessFields(deliveredAt, getSessionStart),
        };

        // Track Delivery Sessions
        if (currentOrder.deliverySessions?.length) {
            if (!currentOrder.deliverySessions.includes(curSession.i_d)) {
                deliveryDataUpdate.deliverySessions = [
                    ...currentOrder.deliverySessions,
                    curSession.i_d,
                ];
            }
        } else {
            deliveryDataUpdate.deliverySessions = [curSession.i_d];
        }

        // Tag delivered Items
        let pendingOrderItems = posCurrentOrder.items;
        let edittedOrderItems = currentOrder?.items;
        let deliveredOrderItems = [];
        let itemsToDeplete = [];
        let kitchenItemsToDeplete = []

        edittedOrderItems.forEach((item) => {

            if (wrhCategories[wrh]?.includes(item.category) && wrh !== 'kitchen') {
                if (item.delivery !== 'completed') {
                    const depletedQuantity = Number(
                        item.orderQuantity ||
                        item.remainingQuantity ||
                        item.quantity
                    );
                    item.depletedQuantity = depletedQuantity;
                    itemsToDeplete.push(item);
                }
            }
            
            if (wrhCategories['kitchen']?.includes(item.category) && curPosSettings?.automateKitchenDelivery) {
                if (item.delivery !== 'completed') {
                    const depletedQuantity = Number(
                        item.orderQuantity ||
                        item.remainingQuantity ||
                        item.quantity
                    );
                    item.depletedQuantity = depletedQuantity;
                    kitchenItemsToDeplete.push(item);
                }
            }
            
        });

        const insufficientProducts = [];
        for (const entry of itemsToDeplete) {
            const product = recipeDishes.has(entry.i_d) ? null : products.find((p) => p.i_d === entry.i_d);
            if (product) {
                // console.log(product, product.locationStock)
                let countBaseQuantity = 0;
                const { quantity } =
                    product.locationStock?.[wrh] || { cost: 0, quantity: 0 };
                countBaseQuantity = Number(quantity || 0);
                // console.log(countBaseQuantity, Number(entry.depletedQuantity))
                if (countBaseQuantity < Number(entry.depletedQuantity)) {
                    insufficientProducts.push(
                        `[${entry.i_d}] ${entry.name} (${countBaseQuantity.toLocaleString()})`
                    );
                }
            }
        }
        
        const kitchenInsufficientProducts = [];
        if (curPosSettings?.automateKitchenDelivery){
            for (const entry of kitchenItemsToDeplete) {
                const product = recipeDishes.has(entry.i_d) ? null : products.find((p) => p.i_d === entry.i_d);
                if (product) {
                    // console.log(product, product.locationStock)
                    let countBaseQuantity = 0;
                    const { quantity } =
                        product.locationStock?.['kitchen'] || { cost: 0, quantity: 0 };
                    countBaseQuantity = Number(quantity || 0);
                    // console.log(countBaseQuantity, Number(entry.depletedQuantity))
                    if (countBaseQuantity < Number(entry.depletedQuantity)) {
                        kitchenInsufficientProducts.push(
                            `[${entry.i_d}] ${entry.name} (${countBaseQuantity.toLocaleString()})`
                        );
                    }
                }
            }
        }

        if (insufficientProducts.length > 0) {
            setAlertState('error');
            setAlert(
                `Insufficient quantity in "${wrh}" store, for the following product(s): ${insufficientProducts.join(
                    ', '
                )}`
            );
            setAlertTimeout(3000);
            setPlacingOrder(false);
            setCurrentOrder(posCurrentOrder);
            getProducts(company)
            refreshPOSData()
            refreshPOSData2()
            handleTableSelect(currentTable, 'auto')
            await loadInitialData();
            return;
        }else if (kitchenInsufficientProducts.length > 0) {
            setAlertState('error');
            setAlert(
                `Insufficient quantity in "kitchen" store, for the following product(s): ${kitchenInsufficientProducts.join(
                    ', '
                )}`
            );
            setAlertTimeout(3000);
            setPlacingOrder(false);
            setCurrentOrder(posCurrentOrder);
            getProducts(company)
            refreshPOSData()
            refreshPOSData2()
            handleTableSelect(currentTable, 'auto')
            await loadInitialData();
            return;
        } else {
            kitchenItemsToDeplete.forEach((item)=>{
                itemsToDeplete.push(item)
            })
            edittedOrderItems.forEach((item) => {
                const previousItemState = pendingOrderItems.find((itm) => {
                    return itm.i_d === item.i_d;
                });

                if (wrhCategories[wrh]?.includes(item.category) && wrh !== 'kitchen') {
                    if (item.delivery !== 'completed') {
                        const depletedQuantity = Number(
                            item.orderQuantity ||
                            item.remainingQuantity ||
                            item.quantity
                        );
                        // item.depletedQuantity = depletedQuantity;
                        // itemsToDeplete.push(item);
                        previousItemState.deliveredQuantity =
                            Number(previousItemState.deliveredQuantity || 0) +
                            depletedQuantity;
                        previousItemState.remainingQuantity =
                            Number(previousItemState.quantity) -
                            Number(previousItemState.deliveredQuantity);
                        previousItemState.lastDeliveredBy = companyRecord.emailid;
                        previousItemState.lastDeliveredAt =
                            deliveryDataUpdate.lastDeliveredAt;
                        previousItemState.lastDeliverySession = curSession.i_d;
                        previousItemState.lastDelvieredQuantity = depletedQuantity;

                        if (Number(previousItemState.remainingQuantity) === 0) {
                            previousItemState.delivery = 'completed';
                        }
                    }
                    deliveredOrderItems.push(previousItemState);
                }
                
                if (wrhCategories['kitchen']?.includes(item.category) && curPosSettings?.automateKitchenDelivery) {
                    if (item.delivery !== 'completed') {
                        const depletedQuantity = Number(
                            item.orderQuantity ||
                            item.remainingQuantity ||
                            item.quantity
                        );
                        // item.depletedQuantity = depletedQuantity;
                        // itemsToDeplete.push(item);
                        previousItemState.deliveredQuantity =
                            Number(previousItemState.deliveredQuantity || 0) +
                            depletedQuantity;
                        previousItemState.remainingQuantity =
                            Number(previousItemState.quantity) -
                            Number(previousItemState.deliveredQuantity);
                        previousItemState.lastDeliveredBy = companyRecord.emailid;
                        previousItemState.lastDeliveredAt =
                            deliveryDataUpdate.lastDeliveredAt;
                        previousItemState.lastDeliverySession = curSession.i_d;
                        previousItemState.lastDelvieredQuantity = depletedQuantity;

                        if (Number(previousItemState.remainingQuantity) === 0) {
                            previousItemState.delivery = 'completed';
                        }
                    }
                    deliveredOrderItems.push(previousItemState);
                }

            });

            const updatedOrderItems = [];
            let totalDelivered = 0;

            pendingOrderItems.forEach((item) => {
                const deliveredItem = deliveredOrderItems.find(
                    (itm) => itm.i_d === item.i_d
                );

                if (![null, undefined].includes(deliveredItem)) {
                    if (deliveredItem.delivery === 'completed') {
                        totalDelivered += 1;
                    }
                    updatedOrderItems.push(deliveredItem);
                } else {
                    if (item.delivery === 'completed') {
                        totalDelivered += 1;
                    }
                    updatedOrderItems.push(item);
                }
            });

            deliveryDataUpdate.delivery =
                totalDelivered === updatedOrderItems.length ? 'completed' : 'pending';
            deliveryDataUpdate.items = updatedOrderItems;

            try {
                // 1) Update Tables locally (no direct server writes)
                const prevTable = tables.find(
                    (table) => table['wrh'] === currentOrder.wrh
                );
                if (prevTable) {
                    let newActiveTables = [...(prevTable.activeTables || [])];

                    // Remove or update the matching activeTable record
                    if (
                        currentOrder.status === 'completed' &&
                        deliveryDataUpdate.delivery === 'completed'
                    ) {
                        newActiveTables = newActiveTables.filter(
                            (table) =>
                                !(
                                    table.tableId === currentOrder.tableId &&
                                    table.sessionId === currentOrder.sessionId &&
                                    table.orderNumber === currentOrder.orderNumber
                                )
                        );
                    } else if (deliveryDataUpdate.delivery === 'completed') {
                        setDeliveryCompleted(true);
                        newActiveTables = [
                            ...(newActiveTables.filter(
                                (table) =>
                                    !(
                                        table.tableId === currentOrder.tableId &&
                                        table.sessionId === currentOrder.sessionId &&
                                        table.orderNumber === currentOrder.orderNumber
                                    )
                            )),
                            {
                                ...(newActiveTables.find(
                                    (table) =>
                                        table.tableId === currentOrder.tableId &&
                                         table.sessionId === currentOrder.sessionId &&
                                        table.orderNumber === currentOrder.orderNumber
                                ) || {}),
                                delivery: 'completed',
                            },
                        ];
                    }

                    const updatedTable = {
                        ...prevTable,
                        activeTables: newActiveTables,
                    };

                    if (company && companyRecord?.emailid) {
                        await putTable(company, companyRecord.emailid, updatedTable);
                    }

                    setTables((prev) =>
                        prev.map((t) =>
                            t.wrh === currentOrder.wrh ? updatedTable : t
                        )
                    );

                    // Queue table update
                    if (company && companyRecord?.emailid) {
                        const change = {
                            entityType: 'table',
                            op: 'update',
                            clientId: updatedTable.i_d,
                            payload: updatedTable,
                        }
                        if (curPosSettings?.type === 'restaurant'){
                            await queuePendingChange(company, companyRecord.emailid, change);
                        }else{
                            try{
                                await queuePendingChange(company, companyRecord.emailid, change, { immediate: true });
                            }catch (e) {
                                console.log(e)
                            }
                        }
                    }
                }

                // 2) Update Order locally (no direct Orders.updateOneDoc now)
                if (itemsToDeplete.length) {
                    const updatedOrder = {
                        ...currentOrder,
                        ...deliveryDataUpdate,
                    };

                    if (company && companyRecord?.emailid) {
                        await putOrder(company, companyRecord.emailid, updatedOrder);
                    }


                    setCurrentOrder(updatedOrder);
                    setPosCurrentOrder(updatedOrder);
                    // setTableOrders((tableOrders) =>
                    //     tableOrders.map((o) =>
                    //         o.orderNumber === updatedOrder.orderNumber
                    //             ? updatedOrder
                    //             : o
                    //     )
                    // );
                    mergeAndPersistOrders([updatedOrder])
                    // setAllSessionOrders((allSessionOrders) =>
                    //     allSessionOrders.map((o) =>
                    //         o.orderNumber === updatedOrder.orderNumber
                    //             ? updatedOrder
                    //             : o
                    //     )
                    // );
                    // setAllOrders((allOrders) =>
                    //     allOrders.map((o) =>
                    //         o.orderNumber === updatedOrder.orderNumber
                    //             ? updatedOrder
                    //             : o
                    //     )
                    // );

                    // Queue order update
                    if (company && companyRecord?.emailid) {
                        const change = {
                            entityType: 'order',
                            op: 'update',
                            action: 'deliver',
                            clientId: currentOrder.orderNumber,
                            payload: {
                                orderNumber: currentOrder.orderNumber,
                                ...deliveryDataUpdate,
                            },
                            snapshot: updatedOrder,
                        }
                        if (curPosSettings?.type === 'restaurant'){
                            await queuePendingChange(company, companyRecord.emailid, change);
                        }else{
                            await queuePendingChange(company, companyRecord.emailid, change, { immediate: true });
                        }
                        // Immediate sync attempt, failures are fine, queue remains
                        try {
                            // 3) Kick off local inventory update + queue
                            setTimeout(() => {
                                updateInventory('deplete', itemsToDeplete, deliveryDataUpdate, currentOrder, 0);
                            }, 500);
                            handleTableSelect(currentTable, 'auto')
                            await syncPendingChanges(company, companyRecord.emailid, fetchServer, server);
                        } catch (e) {
                            // Still queued; the background sync retries it every 30 seconds
                        }
                    }
                    fetchTables(company)
                } else {
                    setAlertState('error');
                    setAlert('Nothing to Post Here!');
                    setAlertTimeout(2000);
                    setPlacingOrder(false)
                    handleTableSelect(currentTable, 'auto')
                }
            } catch (e) {
                setAlertState('error');
                setAlert('Error processing delivery locally');
                setAlertTimeout(2000);
                setPlacingOrder(false)
                handleTableSelect(currentTable, 'auto')
            }
        }
    };

    const handleCancelDelivery = async (order, status) => {
        // const cancelOrder = window.confirm(
        //     `Are you sure you want to Cancel Order Delivery #${order.orderNumber}?`
        // );
        // if (!cancelOrder) return;

        if (status !== 'edit'){
            setCancelling(true);
            setAlertState('info');
            setAlert('Cancelling Delivery...');
            setAlertTimeout(5000);
        }

        let orderItemsQuantity = 0;
        let deliveredItemsQuantity = 0;

        const deliveredItems = order.items.filter((item) => {
            orderItemsQuantity += Number(item.quantity);
            if (wrhCategories[wrh]?.includes(item.category) && wrh !== 'kitchen') {
                deliveredItemsQuantity += Number(item.deliveredQuantity || 0);
                return Number(item.deliveredQuantity || 0) > 0;
            }
            if (wrhCategories['kitchen']?.includes(item.category)){
                deliveredItemsQuantity += Number(item.deliveredQuantity || 0);
                return Number(item.deliveredQuantity || 0) > 0;
            }
            return false;
        });

        const itemsToCancel = structuredClone({ deliveredItems });

        try {
            // 1) If everything was delivered, reset table delivery status locally
            if (orderItemsQuantity === deliveredItemsQuantity) {
                const prevTable = tables.find(
                    (table) => table['wrh'] === order.wrh
                );
                if (prevTable) {
                    const activeTablesUpdate = [
                        ...(prevTable.activeTables || []).filter((table) => {
                            return !(
                                table.tableId === order.tableId &&
                                table.sessionId === order.sessionId &&
                                table.orderNumber === order.orderNumber
                            );
                        }),
                        {
                            ...(prevTable.activeTables || []).find((table) => {
                                return (
                                    table.tableId === order.tableId &&
                                    table.sessionId === order.sessionId &&
                                    table.orderNumber === order.orderNumber
                                );
                            }),
                            delivery: 'pending',
                        },
                    ];

                    const updatedTable = {
                        ...prevTable,
                        activeTables: activeTablesUpdate,
                    };

                    if (company && companyRecord?.emailid) {
                        await putTable(
                            company,
                            companyRecord.emailid,
                            updatedTable
                        );
                    }

                    if (company && companyRecord?.emailid) {
                        const change = {
                            entityType: 'table',
                            op: 'update',
                            clientId: updatedTable.i_d,
                            payload: updatedTable,
                        }
                        if (curPosSettings?.type === 'restaurant'){
                            // Part of a cancellation: posted at once in every mode, and waited for.
                            await queuePendingChange(company, companyRecord.emailid, change, { immediate: true });
                        }else{
                            try{                                
                                await queuePendingChange(company, companyRecord.emailid, change, { immediate: true });
                            }catch (e) {
                                console.log(e)
                            }
                        }
                    }
                }
            }

            // 2) Build order deliveryUpdate locally
            const deliveryUpdate = {
                delivery: 'pending',
                cancelDetails: [
                    ...(order?.cancelDetails || []),
                    {
                        items: itemsToCancel.deliveredItems,
                        deliveryCancelledBy: companyRecord.emailid,
                        deliveryCancelledAt: new Date().getTime(),
                        cancellingSession: curSession.i_d,
                    },
                ],
                lastCancelledAt: new Date().getTime(),
            };

            const itemUpdate = order.items.map((item) => {
                const deliveredItem = [...deliveredItems].find(
                    (itm) => itm.i_d === item.i_d
                );
                if (deliveredItem) {
                    deliveredItem.delivery = null;
                    deliveredItem.deliveredQuantity = null;
                    deliveredItem.remainingQuantity = null;
                    return deliveredItem;
                }
                return item;
            });

            deliveryUpdate.items = itemUpdate;

            const updatedOrder = {
                ...order,
                ...deliveryUpdate,
            };

            // 3) Update Orders locally (IndexedDB + React state)
            if (company && companyRecord?.emailid) {
                await putOrder(company, companyRecord.emailid, updatedOrder);
            }

            setCurrentOrder(updatedOrder);

            // 4) Queue order update for sync
            if (company && companyRecord?.emailid) {
                setAlertTimeout(20);
                const change = {
                    entityType: 'order',
                    op: 'update',
                    action: 'reverseDelivery',
                    clientId: order.orderNumber,
                    payload: {
                        orderNumber: order.orderNumber,
                        ...deliveryUpdate,
                    },
                    snapshot: updatedOrder,
                }
                if (curPosSettings?.type === 'restaurant'){
                    // Part of a cancellation: posted at once in every mode, and waited for.
                            await queuePendingChange(company, companyRecord.emailid, change, { immediate: true });
                }else{
                    await queuePendingChange(company, companyRecord.emailid, change, { immediate: true });
                }
                // Immediate sync attempt, failures are fine, queue remains
                try {
                    await syncPendingChanges(company, companyRecord.emailid, fetchServer, server);
                    setAlert('Delivery Reversed Successfully');
                    setAlertState('success');
                    setAlertTimeout(1000);
                } catch (e) {
                    // Still queued; the background sync retries it every 30 seconds
                }
            }

            // 5) Local success + inventory rollback (already offline-first)
            setAlertState('info');
            setAlert('Delivery Reversed!');
            setTimeout(() => {
                updateInventory(
                    'cancel',
                    itemsToCancel.deliveredItems,
                    deliveryUpdate,
                    order,
                    0,
                    'edit'
                );
            }, 1000);
            fetchTables(company)
            setCancelling(false);
        } catch (e) {
            setAlertState('error');
            setAlert('Error cancelling delivery locally');
            setAlertTimeout(3000);
            setCancelling(false);
            return;
        }
    };

    // =========================================
    // 5. Order Management
    // =========================================

    const handlePlaceOrder = async () => {
        // fetchSessions(company, "sales", companyRecord)
        // fetchTables(company)
        // getProducts(company)
        loadInitialData();
        setAlertState('info');
        setAlert('Placing Order...');
        setAlertTimeout(5000);
        setPlacingOrder(true);

        // Save the current order to database (locally, offline-first)
        const placedOrder = {
            ...currentOrder,
            ...orderBusinessFields(currentOrder.createdAt, getSessionStart),
            status: 'pending',
            placedAt: new Date().getTime(),
            delivery: 'pending',
        };

        try {
            // 1) Write order to local IndexedDB cache
            if (company && companyRecord?.emailid) {
                await putOrder(company, companyRecord.emailid, placedOrder);
            }

            // 2) Update React state for orders
            setCurrentOrder(placedOrder);
            setTableOrders((prev) => [...prev, placedOrder]);
            mergeAndPersistOrders([placedOrder])

            // 3) Update table's activeTables locally (no direct server write)
            const activeOrder = {
                tableId: currentOrder.tableId,
                sessionId: currentOrder.sessionId,
                handlerId: (curPosHandler || companyRecord.emailid),
                agent: companyRecord.emailid,
                status: 'pending',
                delivery: 'pending',
                wrh: wrh,
                orderNumber: currentOrder.orderNumber,
                createdAt: new Date().getTime(),
            };

            const prevTable = tables.find((table) => table['wrh'] === wrh);
            if (prevTable) {
                const updatedTable = {
                    ...prevTable,
                    activeTables: [
                        ...(prevTable?.activeTables || []).filter((t) => {
                            return !(
                                t.tableId === activeOrder.tableId &&
                                t.sessionId === activeOrder.sessionId &&
                                t.handlerId === activeOrder.handlerId &&
                                t.orderNumber === activeOrder.orderNumber
                            );
                        }),
                        { ...activeOrder },
                    ],
                };

                if (company && companyRecord?.emailid) {
                    await putTable(company, companyRecord.emailid, updatedTable);
                }

                setTables((prev) =>
                    prev.map((t) => (t.wrh === wrh ? updatedTable : t))
                );

                // Queue table update for later sync
                if (company && companyRecord?.emailid) {
                    const change = {
                        entityType: 'table',
                        op: 'update',
                        clientId: updatedTable.i_d,
                        payload: updatedTable,
                    }
                    if (curPosSettings?.type === 'restaurant'){
                        await queuePendingChange(company, companyRecord.emailid, change);
                    }else{
                        try {
                            await queuePendingChange(company, companyRecord.emailid, change, { immediate: true });
                        }catch (e) {
                            console.log(e)
                        }
                    }
                }
            }

            // 4) Enqueue offline change so this order can be synced later
            if (company && companyRecord?.emailid) {
                const change = {
                    entityType: 'order',
                    op: 'create',
                    clientId: placedOrder.orderNumber,
                    payload: placedOrder,
                }
                if (curPosSettings?.type === 'restaurant'){
                    await queuePendingChange(company, companyRecord.emailid, change);
                }else{
                    await queuePendingChange(company, companyRecord.emailid, change, { immediate: true });
                }
                // Immediate sync attempt, failures are fine, queue remains
                setAlertTimeout(20);
                try {
                    setPlacingOrder(false);
                    setAlert('Order placed successfully');
                    setAlertState('success');
                    setAlertTimeout(1000);
                    // Keep your existing reads (they only fetch, no writes)
                    if (curPosSettings?.type === 'restaurant') {
                        if (curPosSettings?.printKitchenReceipt) {
                            printKitchenOrder(placedOrder);
                        } if (curPosSettings?.printBarReceipt) {
                            printBarOrder(placedOrder)                            
                        } if (curPosSettings?.printCustomerOrder){
                            printCustomerOrder(placedOrder)
                        }
                    }
                    await syncPendingChanges(company, companyRecord.emailid, fetchServer, server);
                    fetchTables(company)
                    if (curPosSettings?.type === 'shop') {
                        var totalItems = 0
                        var deliveredQuantity = 0
                        placedOrder.items.forEach((item) => {
                            if (wrhCategories[wrh]?.includes(item.category)) {
                                totalItems += Number(item.quantity)
                                deliveredQuantity += Number(item?.deliveredQuantity || 0)
                                return Number(item?.deliveredQuantity || 0) > 0
                            }
                        })
                        if (deliveredQuantity < totalItems) {
                            const orderClone = structuredClone({ placedOrder }).placedOrder
                            handleOrderDelivery(placedOrder, orderClone);
                        }
                    }
                    // loadInitialData();                    
                    // fetchSessions(company, 'sales', companyRecord);
                    // fetchAllSessions({company})
                    // fetchTables(company);
                    // getProducts(company);
                } catch (e) {
                    // Still queued; the background sync retries it every 30 seconds
                }
            }

            // 5) Local success feedback


            // View Payment Modal?
            // setShowPaymentModal(true);
        } catch (e) {
            setAlertState('error');
            setAlert('Error editting order locally');
            setAlertTimeout(3000);
            setPlacingOrder(false);
        }
    };

    const handleEditOrder = async () => {
        // fetchSessions(company, "sales", companyRecord)
        // fetchTables(company)
        // getProducts(company)
        loadInitialData();
        setAlertState('info');
        setAlert('Editting Order...');
        setAlertTimeout(5000);
        setPlacingOrder(true);

        // Save the current order to database (locally, offline-first)
        const placedOrder = {
            ...currentOrder,
            status: 'pending',
            editedAt: new Date().getTime(),
            edited: true,
            delivery: 'pending',
        };

        try {
            // 1) Write order to local IndexedDB cache
            if (company && companyRecord?.emailid) {
                await putOrder(company, companyRecord.emailid, placedOrder);
            }

            // 2) Update React state for orders
            setCurrentOrder(placedOrder);
            // setTableOrders((prev) => [...prev, placedOrder]);
            mergeAndPersistOrders([placedOrder])

            // 3) Update table's activeTables locally (no direct server write)
            const activeOrder = {
                tableId: currentOrder.tableId,
                sessionId: currentOrder.sessionId,
                handlerId: (curPosHandler || companyRecord.emailid),
                agent: companyRecord.emailid,
                status: 'pending',
                delivery: 'pending',
                wrh: wrh,
                orderNumber: currentOrder.orderNumber,
                editedAt: new Date().getTime(),
            };

            const prevTable = tables.find((table) => table['wrh'] === wrh);
            if (prevTable) {
                const updatedTable = {
                    ...prevTable,
                    activeTables: [
                        ...(prevTable.activeTables || []).filter((t) => {
                            return !(
                                t.tableId === activeOrder.tableId &&
                                t.sessionId === activeOrder.sessionId &&
                                t.handlerId === activeOrder.handlerId &&
                                t.orderNumber === activeOrder.orderNumber
                            );
                        }),
                        { ...activeOrder },
                    ],
                };

                if (company && companyRecord?.emailid) {
                    await putTable(company, companyRecord.emailid, updatedTable);
                }

                setTables((prev) =>
                    prev.map((t) => (t.wrh === wrh ? updatedTable : t))
                );

                // Queue table update for later sync
                if (company && companyRecord?.emailid) {
                    const change = {
                        entityType: 'table',
                        op: 'update',
                        clientId: updatedTable.i_d,
                        payload: updatedTable,
                    }
                    if (curPosSettings?.type === 'restaurant'){
                        await queuePendingChange(company, companyRecord.emailid, change);
                    }else{
                        try {
                            await queuePendingChange(company, companyRecord.emailid, change, { immediate: true });
                        }catch (e){
                            console.log(e)
                        }
                    }
                }
            }

            // 4) Enqueue offline change so this order can be synced later
            if (company && companyRecord?.emailid) {
                const change = {
                    entityType: 'order',
                    op: 'update',
                    action: 'edit',
                    clientId: placedOrder.orderNumber,
                    payload: placedOrder,
                    snapshot: placedOrder,
                }
                if (curPosSettings?.type === 'restaurant'){
                    await queuePendingChange(company, companyRecord.emailid, change);
                }else{
                    await queuePendingChange(company, companyRecord.emailid, change, { immediate: true });
                }
                // Immediate sync attempt, failures are fine, queue remains
                setAlertTimeout(20);
                try {
                    setPlacingOrder(false);
                    setAlert('Order editted successfully');
                    setAlertState('success');
                    setAlertTimeout(1000);
                    // Keep your existing reads (they only fetch, no writes)
                    if (curPosSettings?.type === 'restaurant') {
                        if (curPosSettings?.printKitchenReceipt) {
                            printKitchenOrder(placedOrder);
                        } 
                        if (curPosSettings?.printBarReceipt) {
                            printBarOrder(placedOrder)                            
                        } 
                        if (curPosSettings?.printCustomerOrder){
                            printCustomerOrder(placedOrder)
                        }
                    }
                    await syncPendingChanges(company, companyRecord.emailid, fetchServer, server);
                    fetchTables(company)
                    if (curPosSettings?.type === 'shop') {
                        var totalItems = 0
                        var deliveredQuantity = 0
                        placedOrder.items.forEach((item) => {
                            if (wrhCategories[wrh]?.includes(item.category)) {
                                totalItems += Number(item.quantity)
                                deliveredQuantity += Number(item?.deliveredQuantity || 0)
                                return Number(item?.deliveredQuantity || 0) > 0
                            }
                        })
                        if (deliveredQuantity < totalItems) {
                            const orderClone = structuredClone({ placedOrder }).placedOrder
                            handleOrderDelivery(placedOrder, orderClone);
                        }
                    }
                    // loadInitialData();                    
                    // fetchSessions(company, 'sales', companyRecord);
                    // fetchAllSessions({company})
                    // fetchTables(company);
                    // getProducts(company);
                } catch (e) {
                    // Still queued; the background sync retries it every 30 seconds
                }
            }

            // 5) Local success feedback


            // View Payment Modal?
            // setShowPaymentModal(true);
        } catch (e) {
            setAlertState('error');
            setAlert('Error editting order locally');
            setAlertTimeout(3000);
            setPlacingOrder(false);
        }
    };


    // Prices each line from the till's price book: the list price for this
    // sales point and quantity, then the best promotion. salesPrice and
    // vipPrice carry the price charged, since the receipts, stock entries and
    // the server all read them; the product's own price is kept on the line
    // so a quantity break can be undone. A line changed by hand keeps its
    // price and gets no promotion. The server works the same figures out
    // again when the payment is saved and refuses an order that comes to less.
    const repriced = (items) => {
        const book = priceBook
        if (!book?.active || (!(book.lists || []).length && !(book.promotions || []).length)) return items
        const now = engine.localMoment(new Date())
        const rows = items.map((item) => {
            const known = products.find((p) => p.i_d === item.i_d)
            const product = known
                ? { i_d: known.i_d, salesPrice: known.salesPrice, vipPrice: known.vipPrice, category: known.category, vatFactor: known.vatFactor }
                : { i_d: item.i_d, salesPrice: item.productSalesPrice ?? item.salesPrice, vipPrice: item.productVipPrice ?? item.vipPrice, category: item.category, vatFactor: item.vatFactor }
            const listed = engine.listPriceFor({ product, quantity: Number(item.quantity) || 0, salesPoint: wrh, channel: 'pos', lists: book.lists || [], day: now.day })
            return { item, product, listed }
        })
        const promoted = engine.promotionsFor(rows.map(({ item, product, listed }) => ({
            productId: product.i_d, category: product.category, quantity: Number(item.quantity) || 0, unitPrice: listed.price, overridden: !!item.priceOverride, vatFactor: product.vatFactor,
        })), book.promotions || [], { salesPoint: wrh, moments: [now] })
        return rows.map(({ item, product, listed }, index) => {
            const { listNo, promoDiscount, promoNo, ...rest } = item
            const next = { ...rest, productSalesPrice: product.salesPrice, productVipPrice: product.vipPrice, listPrice: listed.price }
            if (item.priceOverride) return next
            const deal = promoted[index]
            return {
                ...next,
                salesPrice: listed.price,
                vipPrice: listed.price,
                ...(listed.listNo ? { listNo: listed.listNo } : {}),
                ...(deal.discount > 0 ? { promoDiscount: deal.discount, promoNo: deal.promoNo } : {}),
            }
        })
    }

    // Update the handleAddItem function to separate selection from adding
    const handleAddItem = (product, quantity = 1, controlledRef = null) => {
        if (!product) return;
        const productClone = structuredClone({ product });
        const productCopy = productClone.product
        wrhs.forEach((warehouse) => {
            var wrh = warehouse.name
            delete productCopy[wrh]
        })
        const existingItem = currentOrder.items.find(item => item.i_d === product.i_d);
        let updatedItems;

        if (existingItem) {
            updatedItems = currentOrder.items.map((item) => {
                const itemClone = structuredClone({ item })
                const itemCopy = itemClone.item
                wrhs.forEach((warehouse) => {
                    var wrh = warehouse.name
                    delete itemCopy[wrh]
                })
                return (
                    itemCopy.i_d === product.i_d
                        ? { ...itemCopy, quantity: quantity ? itemCopy.quantity + quantity : itemCopy.quantity + 1 }
                        : itemCopy
                )
            });
        } else {
            updatedItems = [...currentOrder.items, {
                ...productCopy,
                i_d: product.i_d,
                quantity: quantity || 1,
                orderNumber: currentOrder.orderNumber,
                tableId: currentOrder.tableId,
                ...(controlledRef ? { controlledRef } : {}),
            }];
        }

        updatedItems = repriced(updatedItems)
        const updatedOrder = {
            ...currentOrder,
            items: updatedItems,
            totalSales: calculateTotal(updatedItems)
        }
        setCurrentOrder(updatedOrder);
    };

    const handleRemoveItem = (itemId) => {
        // A promotion such as buy two get one depends on the other lines too.
        const updatedItems = repriced(currentOrder.items.filter(item => item.i_d !== itemId));
        setCurrentOrder({
            ...currentOrder,
            items: updatedItems,
            totalSales: calculateTotal(updatedItems)
        });
    };


    // A promotion's discount sits on its line as promoDiscount, so it comes
    // off here and nowhere else needs to know which promotion it was.
    const calculateTotal = (items) => {
        if (wrh === 'vip') {
            return items.reduce((sum, item) => sum + ((item.vipPrice || item.salesPrice) * item.quantity) - Number(item.promoDiscount || 0), 0);
        }
        return items.reduce((sum, item) => sum + (item.salesPrice * item.quantity) - Number(item.promoDiscount || 0), 0);
    };

    const handleOrderSelect = (order, status) => {
        const orderClone = structuredClone({ order });
        const posOrderClone = structuredClone({ order })
        setSelectedProduct(null);
        // Opened for changes, the order takes today's list prices and
        // promotions, so an order placed before a price changed can still be
        // paid. Opened just to look at or pay, it keeps what it was placed at.
        if (status === 'edit' && Array.isArray(orderClone.order.items)) {
            orderClone.order.items = repriced(orderClone.order.items)
            orderClone.order.totalSales = calculateTotal(orderClone.order.items)
        }
        setCurrentOrder({...orderClone.order, ...(status && {status})});
        setPosCurrentOrder({...posOrderClone.order, ...(status && {status})});
        setActiveScreen('order');
        setShowOrdersModal(false);
    };

    const handleSyncOfflinePOS = async () => {
        if (!company || !companyRecord?.emailid) return;

        setIsSyncing(true);
        setAlertState('info');
        setAlert('Syncing offline POS changes...');
        setAlertTimeout(10000);

        try {

            const results = await syncPendingChanges(company, companyRecord.emailid, fetchServer, server);

            // Refresh related data by reusing periodic refresh functions
            await Promise.all([
                // reuse POS table refresh
                (async () => { await refreshPOSData(); })(),
                (async () => { await refreshPOSData2(); })(),
                getProducts(company),
                fetchProfiles(company),
                fetchAllSessions({ company, companyRecord }),
            ]).catch(() => { });

            await loadInitialData();

            if (Array.isArray(results)) {
                const failed = results.filter(r => r.status === 'error');
                if (failed.length) {
                    setAlertState('error');
                    setAlert(`${failed.length} change(s) failed to sync; retry later.`);
                    setAlertTimeout(1000);
                } else {
                    setAlertState('success');
                    setAlert('Offline POS Sync complete');
                    setAlertTimeout(1000);
                }
            } else {
                setAlertState('success');
                setAlert('Offline POS Sync complete');
                setAlertTimeout(1000);
            }
        } catch (e) {
            setAlertState('error');
            setAlert('Offline POS Sync failed. Please try again.');
            setAlertTimeout(3000);
        } finally {
            setIsSyncing(false);
        }
    }

    // =========================================
    // 6. Payment Processing
    // =========================================
    const handlePayment = async () => {
        // These reads are fine (no direct writes to Mongo)
        // fetchSessions(company, "sales", companyRecord);
        // fetchAllSessions({company})
        // fetchTables(company);
        // getProducts(company);
        // loadInitialData();

        setAlertState('info');
        setAlert('Processing Payment...');
        setAlertTimeout(5000);
        setMakingPayment(true);

        let totalPayment = 0;
        const receipts = {};
        const salesPosts = {};

        Object.keys(paymentDetails).forEach((payPoint) => {
            totalPayment += Number(paymentDetails[payPoint].amount || 0);
            receipts[payPoint] = paymentDetails[payPoint].receipt;
            salesPosts[payPoint] = paymentDetails[payPoint].salesPost;
        });
        // The folio part is asked for here and saved by the server only once
        // the folio has taken it (wageserver POS/posOps.js).
        const folioAmount = folioTender ? Math.round(Number(folioTender.amount || 0) * 100) / 100 : 0;
        totalPayment += folioAmount;
        // Voucher and points parts work the same way: only the ask travels,
        // and the server takes them off the voucher or account itself.
        const voucherAmount = voucherTender ? Math.round(Number(voucherTender.amount || 0) * 100) / 100 : 0;
        const pointsUsed = loyaltyTender ? Math.floor(Number(loyaltyTender.use || 0)) : 0;
        totalPayment += voucherAmount + (loyaltyTender ? Math.round(pointsUsed * loyaltyTender.pointValue * 100) / 100 : 0);

        if (totalPayment < currentOrder.totalSales) {
            setAlertState('error');
            setAlert('Insufficient payment amount');
            setAlertTimeout(3000);
            setMakingPayment(false);
            return;
        }

        const paymentData = {};
        Object.keys(paymentDetails).forEach((payPoint) => {
            paymentData[payPoint] = Number(paymentDetails[payPoint].amount || 0);
        });

        const paymentDataUpdate = {
            ...paymentData,
            payedAt: new Date().getTime(),
            totalPayment: totalPayment,
            cashChange: Number(paymentDetails['cash'].change),
            receipts,
            salesPosts,
            status: 'completed',
            ...(folioAmount > 0 ? { folioAsk: { folioNo: folioTender.folioNo, amount: folioAmount, ...(folioTender.vehicleId ? { vehicleId: folioTender.vehicleId, driver: folioTender.driver || '' } : {}) } } : {}),
            ...(voucherAmount > 0 ? { voucherAsk: { code: voucherTender.code, amount: voucherAmount } } : {}),
            ...(loyaltyTender ? { loyaltyAsk: { accountNo: loyaltyTender.accountNo, points: pointsUsed } } : {}),
        };

        const newOrder = {
            ...currentOrder,
            ...paymentDataUpdate,
        };

        try {
            // 1) Update order in local IndexedDB and React state
            if (company && companyRecord?.emailid) {
                mergeAndPersistOrders([newOrder]);
            }

            setCurrentOrder(newOrder);

            setTableOrders((prev) =>
                prev.map((o) =>
                    o.orderNumber === newOrder.orderNumber ? newOrder : o
                )
            );

            // 2) Update table activeTables locally (no direct server write)
            const prevTable = tables.find((table) => table['wrh'] === wrh);
            if (prevTable) {
                let updatedActiveTables = (prevTable.activeTables || []).filter(
                    (t) =>
                        !(
                            t.tableId === currentOrder.tableId &&
                            t.sessionId === currentOrder.sessionId &&
                            t.handlerId === currentOrder.handlerId &&
                            t.orderNumber === currentOrder.orderNumber
                        )
                );

                if (currentOrder.delivery !== 'completed') {
                    // Keep an active record but mark as completed
                    const existing = (prevTable.activeTables || []).find(
                        (t) =>
                            t.tableId === currentOrder.tableId &&
                            t.sessionId === currentOrder.sessionId &&
                            t.handlerId === currentOrder.handlerId &&
                            t.orderNumber === currentOrder.orderNumber
                    );
                    if (existing) {
                        updatedActiveTables.push({
                            ...existing,
                            status: 'completed',
                        });
                    }
                }
                // else if delivery === 'completed', remove completely

                const updatedTable = {
                    ...prevTable,
                    activeTables: updatedActiveTables,
                };
                
                if (company && companyRecord?.emailid) {
                    await putTable(company, companyRecord.emailid, updatedTable);
                }
                
                setTables((prev) =>
                    prev.map((t) => (t.wrh === wrh ? updatedTable : t))
            );
            
            // Queue table update for sync
                if (company && companyRecord?.emailid) {
                    const change = {
                        entityType: 'table',
                        op: 'update',
                        clientId: updatedTable.i_d,
                        payload: updatedTable,
                    }
                    if (curPosSettings?.type === 'restaurant'){
                        await queuePendingChange(company, companyRecord.emailid, change);
                    }else{
                        try{
                            await queuePendingChange(company, companyRecord.emailid, change, { immediate: true });
                        }catch(e){
                            console.log(e)
                        }
                    }
                }
            }
            // 3) Queue order update for sync (you already had this pattern)
            if (company && companyRecord?.emailid) {
                const change = {
                    entityType: 'order',
                    op: 'update',
                    action: 'pay',
                    clientId: currentOrder.orderNumber,
                    payload: {
                        orderNumber: currentOrder.orderNumber,
                        ...paymentDataUpdate,
                    },
                    snapshot: newOrder,
                }
                if (curPosSettings?.type === 'restaurant'){
                    await queuePendingChange(company, companyRecord.emailid, change);
                }else{
                    await queuePendingChange(company, companyRecord.emailid, change, { immediate: true });
                }

                // Immediate sync attempt, failures are fine, queue remains
                try {
                    setMakingPayment(false);
                    setShowPaymentModal(false);
                    setAlertState('success');
                    setAlert('Payment processed successfully');
                    setAlertTimeout(1000);
                    if (curPosSettings?.printPaymentReceipt) {
                        printReceipt(newOrder);
                    }
                    setCurrentOrder(newOrder)
                    // createNewOrder(currentTable);
                    setPaymentDetails({ ...payPoints });
                    getPosOrders({ company, companyRecord }); // read-only
                    fetchTables(company)
                    if (curPosSettings?.type === 'restaurant' && curPosSettings?.automateOrderDelivery) {
                        var totalItems = 0
                        var kitchenItems = 0
                        var deliveredQuantity = 0
                        newOrder.items.forEach((item) => {
                            if (wrhCategories[wrh]?.includes(item.category) && wrh !== 'kitchen') {
                                totalItems += Number(item.quantity)
                                deliveredQuantity += Number(item?.deliveredQuantity || 0)
                                return Number(item?.deliveredQuantity || 0) > 0
                            }
                            if (wrhCategories["kitchen"]?.includes(item.category) && curPosSettings?.automateKitchenDelivery) {
                                kitchenItems += Number(item.quantity)
                                deliveredQuantity += Number(item?.deliveredQuantity || 0)
                                return Number(item?.deliveredQuantity || 0) > 0
                            }
                        })
                        if (deliveredQuantity < (totalItems + kitchenItems)) {
                            const orderClone = structuredClone({ newOrder }).newOrder
                            handleOrderDelivery(newOrder, orderClone);
                        }
                    }
                    await syncPendingChanges(company, companyRecord.emailid, fetchServer, server);
                } catch (e) {
                    // Still queued; the background sync retries it every 30 seconds
                }
            }
            // 4) Local success feedback            
        } catch (e) {
            setAlertState('error');
            setAlert('Error processing payment locally');
            setAlertTimeout(3000);
            console.log(e)
            setMakingPayment(false);
            return;
        }
    };

    // Every slip is laid out by Resources/receiptPrint.js from its design in
    // Settings, Receipts. Only what goes on it is gathered here.
    const slipCompany = () => {
        const source = centralCompany || {}
        return {
            name: source.name || companyRecord?.name || '',
            address: [source.address, source.city, source.state].filter(Boolean).join(', '),
            phone: source.phone || source.mobile || '',
            email: source.email || '',
            logoUrl: source.logoUrl || companyRecord?.logoUrl || '',
            fileBase: server,
        }
    }
    const slipItem = (item) => ({
        name: item.name,
        quantity: item.quantity,
        total: Number(item.quantity || 0) * Number(wrh === 'vip' ? (item.vipPrice || item.salesPrice) : item.salesPrice || 0) - Number(item.promoDiscount || 0),
    })
    const slipHandler = (orderData) => {
        const person = employees.find((e) => e.i_d === orderData.handlerId)
        return person ? `${person.firstName} ${person.lastName} (${orderData.handlerId})` : 'Admin'
    }
    const tableName = (orderData) => orderTables.find((table) => table.i_d === orderData.tableId)?.name || (orderData.tableId ? `Table ${orderData.tableId}` : '')
    const printSlip = (type, slip) => {
        const design = designFor(settings, type)
        printReceiptPage(receiptHtml(design, slipCompany(), slip), design.copies)
    }
    // Kitchen and bar slips are printed by the person serving the order, or by
    // someone who runs sessions.
    const maySendSlips = (orderData) => (orderData.handlerId === (curPosHandler || companyRecord.emailid))
        || companyRecord?.status === 'admin'
        || companyRecord?.permissions?.includes('access_pos_sessions')
    const isKitchenItem = (item) => !!wrhCategories['kitchen']?.includes(item.category)

    const printReceipt = (orderData) => {
        printSlip('payment', {
            orderNumber: orderData.orderNumber,
            table: tableName(orderData),
            place: orderData.wrh,
            handler: slipHandler(orderData),
            date: new Date().toLocaleString(),
            items: orderData.items.map(slipItem),
            total: Number(orderData.totalSales || 0),
            vat: receiptVat({ order: orderData, vip: orderData.wrh === 'vip', products, settings: vatSettings }),
            payments: Object.keys(orderData.salesPosts || {}).filter((payPoint) => Number(orderData[payPoint]) > 0).map((payPoint) => ({
                label: payPoint.toUpperCase(),
                amount: Number(orderData[payPoint]),
                receipt: payPoint === 'cash' ? '' : orderData.receipts?.[payPoint],
            })),
            change: Number(orderData.cashChange || 0),
            paid: Number(orderData.totalPayment || 0),
        })
    };

    const printCustomerOrder = (orderData) => {
        printSlip('bill', {
            orderNumber: orderData.orderNumber,
            table: tableName(orderData),
            place: orderData.wrh,
            handler: slipHandler(orderData),
            date: new Date().toLocaleString(),
            items: orderData.items.map(slipItem),
            total: Number(orderData.totalSales || 0),
            vat: receiptVat({ order: orderData, vip: orderData.wrh === 'vip', products, settings: vatSettings }),
            edited: !!orderData.edited,
        })
    };

    const printKitchenOrder = (orderData) => {
        const items = orderData.items.filter(isKitchenItem)
        if (!items.length || !maySendSlips(orderData)) return
        printSlip('kitchen', {
            orderNumber: orderData.orderNumber,
            table: tableName(orderData),
            place: orderData.wrh,
            handler: slipHandler(orderData),
            date: new Date(orderData.createdAt).toLocaleString(),
            items: items.map(slipItem),
            total: items.map(slipItem).reduce((sum, item) => sum + item.total, 0),
            edited: !!orderData.edited,
        })
    };

    // Used to print for everyone, and even with nothing for the bar on the
    // order: its check had an empty body. It now follows the kitchen's rule.
    const printBarOrder = (orderData) => {
        const items = orderData.items.filter((item) => !isKitchenItem(item))
        if (!items.length || !maySendSlips(orderData)) return
        const design = designFor(settings, 'bar')
        printSlip('bar', {
            title: `${String(orderData.wrh || '').toUpperCase()} ${design.title || 'Order Slip'}`.trim(),
            orderNumber: orderData.orderNumber,
            table: tableName(orderData),
            place: orderData.wrh,
            handler: slipHandler(orderData),
            date: new Date(orderData.createdAt).toLocaleString(),
            items: items.map(slipItem),
            total: items.map(slipItem).reduce((sum, item) => sum + item.total, 0),
            edited: !!orderData.edited,
        })
    };


    // =========================================
    // 7. UI Interaction Handlers
    // =========================================
    const tell = (message, state = 'error', ms = 4000) => {
        setAlertState(state)
        setAlert(message)
        setAlertTimeout(ms)
    }

    const priceOf = (item) => Number(wrh === 'vip' ? (item?.vipPrice || item?.salesPrice) : item?.salesPrice) || 0
    const money = (value) => `₦${Number(value || 0).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`

    // What this till sold most over the orders kept on the device, so the
    // usual items sit on one chip instead of being hunted through categories.
    const mostSoldIds = useMemo(() => {
        const tally = {}
        ;(allOrders || []).forEach((order) => {
            if (!order || order.wrh !== wrh || order.status === 'cancelled') return
            ;(order.items || []).forEach((item) => {
                if (item?.i_d) tally[item.i_d] = (tally[item.i_d] || 0) + Number(item.quantity || 0)
            })
        })
        return Object.entries(tally).sort((a, b) => b[1] - a[1]).slice(0, 24).map(([id]) => id)
    }, [allOrders, wrh])

    const handleCategoryFilter = () => {
        const q = String(productSearch || '').trim().toLowerCase()
        const has = (value) => String(value || '').toLowerCase().includes(q)
        const filtered = products.filter((product) => {
            if (activeCategory === MOST_SOLD) {
                if (!mostSoldIds.includes(product.i_d)) return false
            } else if (activeCategory && product.category !== activeCategory) return false
            if (activeChar && String(product.name || '').toLowerCase()[0] !== activeChar.toLowerCase()) return false
            // Name joins ID and barcode so a cashier can type what they see on the shelf.
            if (q && !(has(product.i_d) || has(product.barcode) || has(product.name))) return false
            return true
        })
        if (activeCategory === MOST_SOLD) filtered.sort((a, b) => mostSoldIds.indexOf(a.i_d) - mostSoldIds.indexOf(b.i_d))
        setFilteredProducts(filtered)
    };

    useEffect(() => {
        if (activeCategory === MOST_SOLD) handleCategoryFilter()
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [mostSoldIds])

    // A tap adds one. The quantity on the order line opens the pad for more.
    // Returns whether the item went on, so a scan only clears the box then.
    const handleProductClick = (product) => {
        if (!currentOrder) return false
        if (sessionEnded) {
            tell('This session has ended, so nothing more can be added. A new session has to be started first.')
            return false
        }
        if (!['new', 'edit'].includes(currentOrder.status)) {
            tell(`Order #${currentOrder.orderNumber} is already placed. Press New order to start another, or open All orders and press Change order.`)
            return false
        }
        if (!product?.salesPrice) {
            tell(`${product?.name || 'This product'} has no sales price. Set one on the product in Products before selling it.`)
            return false
        }
        // A controlled line needs the permission and, once per line, the
        // prescription. More of the same line is the same prescription.
        const mark = controlled.byId.get(product.i_d)
        if (mark) {
            if (!controlled.maySell) {
                tell(`${product.name} is a controlled product. Selling it needs Sell controlled products in Team Access.`)
                return false
            }
            const line = currentOrder.items.find((item) => item.i_d === product.i_d)
            if (!line?.controlledRef) {
                setAskingRx({ product, registerClass: mark.registerClass })
                return true
            }
        }
        handleAddItem(product, 1)
        return true
    };

    // Lowering a placed order is the same act as removing from it, so it
    // needs the same right: admin access or Remove POS items.
    const mayLowerItem = () => currentOrder?.status === 'new'
        || (currentOrder?.status === 'edit' && (companyRecord?.access === 'admin' || companyRecord?.permissions?.includes('remove_pos_items')))

    const setItemQuantity = (itemId, next) => {
        const line = currentOrder?.items?.find((item) => item.i_d === itemId)
        const wanted = Number(next)
        if (!line || !Number.isFinite(wanted) || wanted < 0) return
        const before = Number(line.quantity || 0)
        if (wanted === before) return
        if (wanted < before && !mayLowerItem()) {
            tell('Lowering or removing items on a placed order needs the Remove POS items permission. Ask an admin to change it, or to give you that permission.')
            return
        }
        if (wanted > before && sessionEnded) {
            tell('This session has ended, so nothing more can be added. A new session has to be started first.')
            return
        }
        if (wanted === 0) {
            handleRemoveItem(itemId)
            return
        }
        const updatedItems = repriced(currentOrder.items.map((item) => {
            const itemCopy = structuredClone({ item }).item
            wrhs.forEach((warehouse) => { delete itemCopy[warehouse.name] })
            return itemCopy.i_d === itemId ? { ...itemCopy, quantity: wanted } : itemCopy
        }))
        setCurrentOrder({ ...currentOrder, items: updatedItems, totalSales: calculateTotal(updatedItems) })
    }

    // Change price is offered only to people the server says hold Override
    // prices, and only while the order can still be changed. A price below
    // the floor is refused here and again by the server. Back at or above the
    // list price, the line simply follows the price list again.
    const mayChangePrice = !!priceBook?.active && !!priceBook?.mayOverride
    const saveChangedPrice = () => {
        const line = currentOrder?.items?.find((item) => item.i_d === priceEdit?.item?.i_d)
        const wanted = twoDp(Number(priceEdit?.value))
        if (!line || !Number.isFinite(wanted) || wanted < 0 || priceEdit?.value === '') {
            tell('Type the new price for one unit.')
            return
        }
        const listPrice = Number(line.listPrice ?? priceOf(line))
        const floor = Number(priceEdit.floor || 0)
        if (floor > 0 && wanted < floor - 0.005) {
            tell(`${line.name} cannot go below ${money(floor)} at the till. That is its floor on the price list.`)
            return
        }
        const updatedItems = repriced(currentOrder.items.map((item) => {
            if (item.i_d !== line.i_d) return item
            if (wanted >= listPrice - 0.005) {
                const { priceOverride, ...rest } = item
                return rest
            }
            return { ...item, salesPrice: wanted, vipPrice: wanted, priceOverride: { by: companyRecord?.emailid || '', from: listPrice, at: Date.now() } }
        }))
        setCurrentOrder({ ...currentOrder, items: updatedItems, totalSales: calculateTotal(updatedItems) })
        setPriceEdit(null)
    }
    const openChangePrice = (item) => {
        const now = engine.localMoment(new Date())
        const known = products.find((p) => p.i_d === item.i_d) || item
        const listed = engine.listPriceFor({ product: known, quantity: Number(item.quantity) || 0, salesPoint: wrh, channel: 'pos', lists: priceBook.lists || [], day: now.day })
        setPriceEdit({ item, value: String(priceOf(item)), floor: listed.floor, listPrice: listed.price })
    }

    const closeQtyPad = () => {
        setQuantity('')
        setSelectedProduct(null)
    }

    const handleKeypadEnter = () => {
        if (selectedProduct && quantity !== '') setItemQuantity(selectedProduct.i_d, parseFloat(quantity))
        closeQtyPad()
    };

    // Enter in the search box: a scanner sends the code then Enter. Add the
    // product whose ID or barcode is exactly that, or the only one shown.
    const handleScan = (text) => {
        const q = String(text || '').trim().toLowerCase()
        if (!q) return
        const goods = products.filter((product) => product.type === 'goods')
        const exact = goods.filter((product) => String(product.i_d || '').toLowerCase() === q || String(product.barcode || '').toLowerCase() === q)
        const shown = filteredProducts.filter((product) => product.type === 'goods')
        const pick = exact.length === 1 ? exact[0] : (!exact.length && shown.length === 1 ? shown[0] : null)
        if (!pick) {
            if (exact.length > 1) tell(`More than one product has "${text}" as its ID or barcode. Tap the one you want.`)
            else if (shown.length) tell(`${shown.length} products match "${text}". Tap the one you want.`, 'info', 2500)
            else tell(`No product matches "${text}". Check the ID or barcode, or search by name.`)
            return
        }
        if (handleProductClick(pick)) setProductSearch('')
    }

    // =========================================
    // 8. UI Rendering Functions
    // =========================================
    const handleStartSession = async () => {
        if (startOnHoldMessage && (!currSessionManager || currSessionManager?.end)) {
            say({ title: 'Starting sessions is on hold', message: startOnHoldMessage })
            return
        }
        if (companyRecord.status === 'admin' || companyRecord.permissions.includes('access_pos_sessions')) {
            if (sessionUser !== null) {
                setLoading(true);
                await createSession(sessionUser);
                setLoading(false)
                // Cleared afterwards: cleared first, the open dialog said no
                // sales point was picked for as long as the start took.
                setWrh('')
            } else {
                setLoading(true);
                await createSession();
                setLoading(false);
            }
        } else {
            say({ title: 'Someone else has to start your session', message: 'Your login cannot start sessions.', next: 'Ask an admin, or whoever runs the sessions, to press Start Session on your card on the All Sessions page.' })
            return
        }
    };

    const handleEndSession = async () => {
        if (sessionUser !== null) {
            if (allSessionOrders.length) {
                const allUserOrders = allSessionOrders.filter((order) => {
                    return ((getSessionEnd(order.sessionId) === getSessionEnd((sessionUser.curSession).i_d)) && (order.handlerId === (sessionUser.profile).emailid))
                })
                setLoading(true);
                // Checked again here, at the last step, whatever led to it:
                // closing stock may have been deleted, or the box opened while
                // the Session Manager rule let it skip the first check.
                const allowed = await reconciliationAllowsEnd(
                    { settings, fetchServer, server, formatDateToDefault, session: sessionUser.curSession },
                    { isAdmin: companyRecord?.status === 'admin', say },
                )
                if (!allowed) {
                    setEndReview(null)
                    setLoading(false)
                    return
                }
                await stopSession(sessionUser.curSession, allUserOrders);
                setPosSalesDifference({})
                setEndReview(null)
                setLoading(false)
            } else {
                say({ title: 'The session was not ended', message: 'The orders for this session have not loaded, so its totals cannot be worked out.', next: 'Check the internet connection, wait for the orders to load and try again.' })
                setLoading(false)
                return
            }
        }
    };
    useEffect(() => { if (endSession) setEndStep('check') }, [endSession])

    const renderSessionEntry = () => {
        const allUserOrders = allSessionOrders?.filter((order) => {
            if (sessionUser !== null && sessionUser?.curSession) {
                return ((getSessionEnd(order.sessionId) === getSessionEnd((sessionUser.curSession).i_d)) && (order.handlerId === (sessionUser.profile).emailid))
            } else {
                return ((getSessionEnd(order.sessionId) === getSessionEnd(curSession?.i_d)) && (order.handlerId === companyRecord?.emailid))
            }
        })
        const {
            allSales, totalPendingSales,
            totalCancelledSales, totalCashChange
        } = getSessionSales(allUserOrders)

        var posSalesAccess = []
        if (sessionUser !== null) {
            let wrhsPosObj = {}
            let wrhsDeliveryObj = {}
            wrhs.forEach((wrh) => {
                if (!sellsNow(wrh)) return
                wrhsPosObj[wrh.name] = ((sessionUser.profile).permissions.includes(`pos_${wrh.name}`) || (sessionUser.profile).permissions.includes('all'))
                wrhsDeliveryObj[wrh.name] = ((sessionUser.profile).permissions.includes(`delivery_${wrh.name}`) || (sessionUser.profile).permissions.includes('all'))
            })
            const userSalesWrhAccess = { ...wrhsPosObj }
            Object.keys(userSalesWrhAccess).forEach((wrh) => {
                if (userSalesWrhAccess[wrh]) {
                    posSalesAccess.push(wrh)
                }
            })
        }

        const handleCountedSalesEntry = (e) => {
            const { name, value } = e.target

            setCountedSales((countedSales) => {
                return { ...countedSales, [name]: value }
            })
            setPosSalesDifference((posSalesDifference) => {
                return { ...posSalesDifference, [name]: (Number(value) - Number(allSales[name] || 0)) }
            })
        }

        // Name (ID) of the person whose session this is.
        const sessionPerson = (fallback) => {
            const id = (sessionUser === null) ? curSession?.employee_id : sessionUser.profile.emailid
            const person = employees.find((employee) => employee.i_d === id)
            // Someone with no employee record, such as the owner, is still named by their ID.
            if (person) return `${`${person.firstName || ''} ${person.lastName || ''}`.trim()} (${person.i_d})`
            return id && fallback ? `${fallback} (${id})` : fallback
        }
        const runsSessions = companyRecord.status === 'admin' || companyRecord.permissions?.includes('access_pos_sessions')
        const startPlaces = sessionUser === null
            ? wrhs.filter((warehouse) => posWrhAccess[warehouse.name] && sellsNow(warehouse) && warehouse?.productCategories?.length).map((warehouse) => warehouse.name)
            : posSalesAccess
        const closeEnd = () => {
            setEndSession(false)
            setSessionUser(null)
            setCountedSales({})
            setPosSalesDifference({})
            setEndReview(null)
            setShortfallPick(null)
            setShortfallNote(null)
            setEndStep('check')
        }
        const endSessionRecord = sessionUser?.curSession || curSession
        const openingCashOf = Number(((sessionUser === null) ? curSession?.openingCash : sessionUser?.curSession?.openingCash) || 0)
        const step = endReview ? 'review' : endStep
        const STEPS = [['check', 'Check'], ['count', 'Count'], ['review', 'Review and end']]

        return (
            <>
                {loadSession && (
                    <div className='ux till-wait' role='status'>
                        <div className='ux-card'><Loading label='Loading the session' rows={1} /></div>
                    </div>
                )}
                {startSession && (
                    <Dialog
                        className='till-start-dialog'
                        title={`Start a session${sessionPerson(curSession === null ? '' : 'Admin') ? ` for ${sessionPerson(curSession === null ? '' : 'Admin')}` : ''}`}
                        onClose={runsSessions ? () => {
                            setStartSession(false)
                            setSessionUser(null)
                        } : undefined}
                        footer={(
                            <>
                                {runsSessions ? <Button variant='quiet' disabled={loading} onClick={() => { setStartSession(false); setSessionUser(null) }}>Cancel</Button> : null}
                                <Button variant='primary' className='till-go' onClick={handleStartSession} disabled={loading || !wrh}><IoPlayCircleOutline /> {loading ? 'Starting...' : `Start session${wrh ? ` at ${wrh}` : ''}`}</Button>
                            </>
                        )}
                    >
                        <div className='till-hero is-start'>
                            <IoPlayCircleOutline aria-hidden='true' />
                            <div>
                                <strong>Not selling yet</strong>
                                <small>{`Once started, ${sessionPerson('this person')} can take orders${wrh ? ` at ${wrh}` : ''}.`}</small>
                            </div>
                        </div>
                        <dl className='till-facts'>
                            <div><dt>Seller</dt><dd>{sessionPerson('Admin') || 'You'}</dd></div>
                            <div><dt>Sales point</dt><dd>{wrh || 'Not picked yet'}</dd></div>
                            <div><dt>Closes by itself at</dt><dd>{dayClockText(getSessionEnd(currentTime.getTime()))}</dd></div>
                        </dl>
                        <div>
                            <span className='ux-label'>Sales point</span>
                            {startPlaces.length ? (
                                <div className='till-method-grid' role='group' aria-label='Sales point'>
                                    {startPlaces.map((name) => (
                                        <button
                                            key={name}
                                            type='button'
                                            className='till-method is-place'
                                            aria-pressed={wrh === name}
                                            disabled={loading}
                                            onClick={() => {
                                                setWrh(name)
                                                window.localStorage.setItem('pos-wrh', name)
                                            }}
                                        >
                                            <strong>{name}</strong>
                                            <small>{wrh === name ? 'Selling here' : 'Tap to pick'}</small>
                                        </button>
                                    ))}
                                </div>
                            ) : (
                                <Notice tone='warn' title='No sales point is open to this person'>Give them POS access to a sales point in Settings, Users, then start the session again.</Notice>
                            )}
                        </div>
                        <label className='till-amount'>
                            <span className='ux-label'>Opening cash</span>
                            <span className='till-amount-box'>
                                <b aria-hidden='true'>₦</b>
                                <input
                                    type="number"
                                    inputMode="decimal"
                                    value={twoDp(openingCash)}
                                    onChange={(e) => setOpeningCash(parseFloat(e.target.value) || 0)}
                                    disabled={loading}
                                    placeholder="0.00"
                                />
                            </span>
                            <small className='ux-note'>Cash in the drawer before the first sale. It is added to the cash expected when the session ends.</small>
                        </label>
                        {Number(openingCash || 0) !== 0 ? (
                            <div className='till-dialog-actions is-start'>
                                <Button small variant='quiet' onClick={() => setOpeningCash(0)} disabled={loading}>Clear opening cash</Button>
                            </div>
                        ) : null}
                    </Dialog>
                )}
                {endSession && endSessionRecord && (
                    <Dialog
                        wide
                        title={`${endSessionRecord.end ? 'Correct the ended session of' : 'End the session for'} ${sessionPerson('Admin')}`}
                        onClose={closeEnd}
                        footer={step === 'review' ? null : (
                            <>
                                {step === 'count' ? <Button disabled={loading} onClick={() => setEndStep('check')}>Back</Button> : <Button disabled={loading} onClick={closeEnd}>Cancel</Button>}
                                {step === 'check'
                                    ? <Button variant='primary' onClick={() => setEndStep('count')}>Next: count the money</Button>
                                    : <Button variant='primary' onClick={() => reviewSession(allUserOrders)} disabled={loading}>{loading ? 'Saving the counts...' : toAccounts(endSessionRecord) ? 'Next: see the result' : 'Next: see what is owed'}</Button>}
                            </>
                        )}
                    >
                        <div className={endSessionRecord.end ? 'till-hero is-fix' : 'till-hero is-end'}>
                            {endSessionRecord.end ? <IoStopCircleOutline aria-hidden='true' /> : <span className='till-pulse' aria-hidden='true' />}
                            <div>
                                <strong>{endSessionRecord.end ? 'Session already ended' : 'Session live'}</strong>
                                <small>{`${endSessionRecord.wrh ? `${endSessionRecord.wrh}. ` : ''}Started ${dayClockText(endSessionRecord.start)}${endSessionRecord.end ? `, ended ${dayClockText(endSessionRecord.end)}` : `, running ${runningFor(endSessionRecord.start, currentTime)}`}.${endSessionRecord.end ? '' : ' Ending it stops new orders until a session is started again.'}`}</small>
                            </div>
                        </div>
                        <ol className='till-steps' aria-label='Steps'>
                            {STEPS.map(([key, label], index) => (
                                <li key={key} aria-current={step === key ? 'step' : undefined} className={STEPS.findIndex(([k]) => k === step) > index ? 'is-done' : ''}>
                                    <b>{index + 1}</b>{label}
                                </li>
                            ))}
                        </ol>
                        {endSessionRecord.end ? (
                            <Notice tone='warn' title='This is a correction'>
                                {`Ending it again replaces the counts and the ${toAccounts(endSessionRecord) ? 'shortage' : 'debt'} saved on ${dayClockText(endSessionRecord.end)}${owedOn(endSessionRecord) ? ` (${toAccounts(endSessionRecord) ? 'short by' : 'debt'} ${naira(owedOn(endSessionRecord))})` : ''}. The old figures stay in the session's correction history with your name. If the sales day is already posted, it is adjusted by the difference. A pay slip already saved does not change by itself.`}
                            </Notice>
                        ) : null}

                        {step === 'check' ? (
                            <>
                                <p className='ux-note'>What this session holds before the money is counted.</p>
                                <div className='till-sums'>
                                    <div className='till-sum'><span>Opening cash</span><strong>{naira(openingCashOf)}</strong></div>
                                    <div className='till-sum'><span>Change given</span><strong>{naira(totalCashChange)}</strong></div>
                                    <div className={Number(totalPendingSales) > 0 ? 'till-sum is-over' : 'till-sum'}><span>Delivered, not paid</span><strong>{naira(totalPendingSales)}</strong></div>
                                    <div className='till-sum'><span>Cancelled</span><strong>{naira(totalCancelledSales)}</strong></div>
                                </div>
                                {Number(totalPendingSales) > 0 ? (
                                    <Notice
                                        tone='warn'
                                        title='Delivered but not paid'
                                        action={<Button small onClick={() => say({
                                            tone: 'info',
                                            title: 'Delivered but not paid',
                                            message: toAccounts(endSessionRecord) ? 'These count as a shortage if the session is ended now.' : 'These become debt if the session is ended now.',
                                            lists: [{ title: 'Orders to be paid', lines: orderLines(allUserOrders.filter((order) => order.status === 'pending' && order.delivery === 'completed'), nameOf) }],
                                            next: 'To clear one, close the End Session box and take its payment from POS Tables.',
                                        })}>View the orders</Button>}
                                    >
                                        {`₦${Number(totalPendingSales).toLocaleString()} ${toAccounts(endSessionRecord) ? 'counts as a shortage' : 'becomes debt'} if the session is ended now. To clear it, cancel this and take the payments from the tables.`}
                                    </Notice>
                                ) : null}
                            </>
                        ) : null}

                        {step === 'count' ? (
                            <>
                                {!seesExpectedSales && <BlindCountFields
                                    payPoints={Object.keys(allSales)}
                                    counted={countedSales}
                                    onChange={handleCountedSalesEntry}
                                    disabled={loading}
                                    locked={countsLocked(sessionUser?.curSession)}
                                />}
                                {seesExpectedSales && (
                                    <>
                                        <p className='ux-note'>Type what was counted for each pay point. Cash expected is the opening cash plus cash sales, less change given.</p>
                                        <div className='ux-table-room'>
                                            <table className='ux-table till-count'>
                                                <thead>
                                                    <tr><th>Pay point</th><th className='is-number'>Expected</th><th>Counted</th><th className='is-number'>Difference</th></tr>
                                                </thead>
                                                <tbody>
                                                    {Object.keys(allSales).filter((payPoint) => payPoint !== 'cash').map((payPoint) => {
                                                        const difference = Number(posSalesDifference[payPoint] || 0)
                                                        return (
                                                            <tr key={payPoint}>
                                                                <td>{payPoint.toUpperCase()}</td>
                                                                <td className='is-number'>{naira(allSales[payPoint] || 0)}</td>
                                                                <td>
                                                                    <input
                                                                        className='ux-input'
                                                                        type="number"
                                                                        inputMode="decimal"
                                                                        name={payPoint}
                                                                        aria-label={`Counted ${payPoint.toUpperCase()}`}
                                                                        value={twoDp(countedSales[payPoint])}
                                                                        placeholder={'Counted'}
                                                                        onChange={(e) => handleCountedSalesEntry(e)}
                                                                        disabled={loading}
                                                                    />
                                                                </td>
                                                                <td className={difference < 0 ? 'is-number is-bad' : 'is-number is-good'}>{naira(difference)}</td>
                                                            </tr>
                                                        )
                                                    })}
                                                    {[''].map(() => {
                                                        const expected = openingCashOf + (allSales['cash'] || 0) - totalCashChange
                                                        const difference = (posSalesDifference['cash'] || 0) - openingCashOf + totalCashChange
                                                        return (
                                                            <tr key='cash'>
                                                                <td>CASH</td>
                                                                <td className='is-number'>{naira(expected)}</td>
                                                                <td>
                                                                    <input
                                                                        className='ux-input'
                                                                        type="number"
                                                                        inputMode="decimal"
                                                                        name='cash'
                                                                        aria-label='Counted cash'
                                                                        value={twoDp(countedSales['cash'])}
                                                                        placeholder={'Counted cash'}
                                                                        onChange={(e) => handleCountedSalesEntry(e)}
                                                                        disabled={loading}
                                                                    />
                                                                </td>
                                                                <td className={difference < 0 ? 'is-number is-bad' : 'is-number is-good'}>{naira(difference)}</td>
                                                            </tr>
                                                        )
                                                    })}
                                                </tbody>
                                            </table>
                                        </div>
                                        <CountHistory session={sessionUser?.curSession} nameOf={nameOf} />
                                    </>
                                )}
                            </>
                        ) : null}

                        {step === 'review' ? (
                            <>
                                {!seesExpectedSales && <BlindReview
                                    debt={endReview.debtDue}
                                    toAccounts={toAccounts(endSessionRecord)}
                                    waiting={needsNote(endSessionRecord, Number(endReview.debtDue || 0))}
                                    choice={shortfallChoice(endSessionRecord, Number(endReview.debtDue || 0))}
                                    locked={countsLocked(sessionUser?.curSession)}
                                    loading={loading}
                                    onBack={() => setEndReview(null)}
                                    onEnd={() => handleEndSession()}
                                />}
                                {seesExpectedSales && <>
                                    <div className={Number(endReview.debtDue || 0) > 0 ? 'till-verdict is-owed' : 'till-verdict is-clear'}>
                                        <span>{Number(endReview.debtDue || 0) > 0 ? (toAccounts(endSessionRecord) ? 'Short by' : 'Debt for this session') : (toAccounts(endSessionRecord) ? 'Nothing short' : 'Nothing owed')}</span>
                                        <strong>{naira(endReview.debtDue)}</strong>
                                        {endSessionRecord.end ? <small>{`Before the correction: ${naira(owedOn(endSessionRecord))}`}</small> : <small>Go back to change a count.</small>}
                                    </div>
                                    <div className='ux-table-room'>
                                        <table className='ux-table'>
                                            <thead>
                                                <tr><th>Pay point</th><th className='is-number'>Expected</th><th className='is-number'>Counted</th><th className='is-number'>Difference</th><th className='is-number'>{toAccounts(endSessionRecord) ? 'Short' : 'Debt'}</th></tr>
                                            </thead>
                                            <tbody>
                                                {endReview.lines.map((line) => (
                                                    <tr key={line.payPoint}>
                                                        <td>{line.payPoint.toUpperCase()}</td>
                                                        <td className='is-number'>{naira(line.expected)}</td>
                                                        <td className='is-number'>{naira(line.counted)}</td>
                                                        <td className='is-number'>{naira(line.difference)}</td>
                                                        <td className={line.debt ? 'is-number is-bad' : 'is-number'}>{line.debt ? naira(line.debt) : '-'}</td>
                                                    </tr>
                                                ))}
                                                {Number(endReview.totalPendingSales || 0) > 0 && (
                                                    <tr>
                                                        <td colSpan={4}>Sales delivered but not paid</td>
                                                        <td className='is-number is-bad'>{naira(endReview.totalPendingSales)}</td>
                                                    </tr>
                                                )}
                                            </tbody>
                                            <tfoot>
                                                <tr>
                                                    <td colSpan={4}><strong>{toAccounts(endSessionRecord) ? 'Short in total' : 'Debt for this session'}</strong></td>
                                                    <td className='is-number'><strong>{naira(endReview.debtDue)}</strong></td>
                                                </tr>
                                            </tfoot>
                                        </table>
                                    </div>
                                    {endReview.unAccounted > 0 && <p className='ux-note'>{naira(endReview.unAccounted)} counted above what was expected is recorded as unaccounted, not set against the {toAccounts(endSessionRecord) ? 'shortage' : 'debt'}.</p>}
                                    {shortfallChoice(endSessionRecord, Number(endReview.debtDue || 0))}
                                    <div className='till-dialog-actions'>
                                        <Button onClick={() => setEndReview(null)} disabled={loading}>Back to edit</Button>
                                        <Button variant='primary' className='till-stop' onClick={() => handleEndSession()} disabled={loading || needsNote(endSessionRecord, Number(endReview.debtDue || 0))}><IoStopCircleOutline /> {loading ? 'Ending...' : (endSessionRecord.end ? 'Save the correction' : 'End session')}</Button>
                                    </div>
                                </>}
                            </>
                        ) : null}
                    </Dialog>
                )}
            </>
        )
    }

    const seesAllTables = companyRecord?.status === 'admin' || companyRecord?.permissions?.includes('access_pos_sessions')
    const handlerNow = curPosHandler || companyRecord?.emailid
    const restaurantTill = curPosSettings?.type === 'restaurant'
    const placeName = (name) => String(name || '').replace(/\b\w/g, (c) => c.toUpperCase())
    // This table's changes still on this device: orders placed, changed or
    // paid here that the server has not taken yet. The order screen's sync
    // icon reads it as the queue changes.
    const tableSync = usePendingSync(company, companyRecord?.emailid, (change) => {
        if (change?.entityType !== 'order' || !currentTable) return false
        const order = change.payload || {}
        const number = change.clientId || order.orderNumber
        return (order.tableId === currentTable.i_d && (!order.wrh || order.wrh === wrh))
            || tableOrders.some((own) => own?.orderNumber && own.orderNumber === number)
    })
    // On a phone the order screen shows products or the order, one at a time.
    const [mobilePane, setMobilePane] = useState('products')
    useEffect(() => { setMobilePane('products') }, [currentTable?.i_d])

    const handlerLabel = () => {
        if (!curPosHandler) return companyRecord?.access === 'admin' ? 'Super Admin' : `${getEmployeeName(companyRecord?.emailid)} (${companyRecord?.emailid})`
        return `${getEmployeeName(curPosHandler)} (${curPosHandler})`
    }

    // Stock is shown only where this place keeps stock of the category. The
    // kitchen cooks to order, so a count there would only mislead.
    const stockOf = (product) => {
        if (wrh === 'kitchen' || recipeDishes.has(product.i_d) || !wrhCategories[wrh]?.includes(product.category)) return null
        // No stock movement at this place yet means none here, so the badge
        // says None left instead of showing nothing.
        const left = Number(product.locationStock?.[wrh]?.quantity)
        return Number.isFinite(left) ? left : 0
    }

    const leaveOrderScreen = () => {
        setTableOrders([])
        setActiveScreen('home')
        setCurrentTable(null)
        setCurrentOrder(null)
        setPlacingOrder(false)
        setMakingPayment(false)
    }

    // Restaurants step through tables, shops through the open orders of the till.
    const stepTo = (name) => {
        const e = { target: { name } }
        if (restaurantTill) switchTable(e)
        else switchOrder(e)
    }

    // Every warning says what to do about it.
    const renderSessionNotices = (compact = false) => (
        <>
            {!isLive ? (
                <div className='ux-message'>
                    <Notice tone='bad' title='Not connected to the server' action={<Button small disabled={isSyncing} onClick={handleSyncOfflinePOS}>{isSyncing ? 'Syncing...' : 'Sync now'}</Button>}>
                        {liveErrorMessages ? `${liveErrorMessages}. ` : ''}Sales are kept on this device and sent when the connection is back. Press Sync now once the network returns.
                    </Notice>
                </div>
            ) : null}
            {compact ? null : renderSessionBanner()}
        </>
    )

    // Whose session this screen is selling under, and whether it is open.
    const mySessionState = () => {
        if (!curSession) return loadSession ? 'checking' : 'none'
        if (!sessionEnded) return 'live'
        return (curSession.end || !curSession.active) ? 'ended' : 'over'
    }

    const renderSessionBanner = (compact = false) => {
        const state = mySessionState()
        const owner = curSession ? employees.find((employee) => employee.i_d === curSession.employee_id) : null
        const person = curSession
            ? (owner ? `${`${owner.firstName || ''} ${owner.lastName || ''}`.trim()} (${owner.i_d})` : curSession.employee_id)
            : ''
        const stopped = ['ended', 'over', 'none'].includes(state)
        return (
            <SessionBanner
                state={state}
                person={person}
                place={curSession?.wrh ? placeName(curSession.wrh) : ''}
                start={curSession?.start}
                end={curSession?.end}
                closes={curSession?.start ? getSessionEnd(curSession.start) : null}
                now={currentTime}
                compact={compact}
                onOpen={compact && stopped && seesAllTables ? () => setViewSessions(true) : undefined}
                hint={stopped && !seesAllTables ? 'Ask your supervisor to start one.' : ''}
                action={stopped && seesAllTables ? <Button small onClick={() => setViewSessions(true)}><IoListOutline /> Open all sessions</Button> : null}
            />
        )
    }

    const ORDER_STATE = { new: 'not placed yet', edit: 'being changed', pending: 'placed, not paid', completed: 'paid', cancelled: 'cancelled' }

    const renderOrderActions = () => {
        const mayPrint = ((currentOrder.handlerId === (curPosHandler || companyRecord.emailid))
            || companyRecord?.status === 'admin'
            || companyRecord?.permissions?.includes('access_pos_sessions'))
            && ['pending', 'completed'].includes(currentOrder.status)
            && curPosSettings?.type === 'restaurant'
        const showPlace = currentOrder.status !== 'cancelled' && ['new', 'edit'].includes(currentOrder.status)
        const showPay = currentOrder.status !== 'cancelled' && currentOrder.status === 'pending'
        const showDelivery = (currentOrder.status !== 'cancelled' && ((curPosSettings?.type === 'shop' && currentOrder.delivery === 'pending') || (curPosSettings?.type === 'restaurant' && currentOrder?.status !== 'pending')) && !['new', 'edit'].includes(currentOrder.status))
            && (
                currentOrder.items.filter((item) => {
                    if (wrhCategories[wrh]?.includes(item.category)) {
                        return Number(item?.deliveredQuantity || 0) > 0
                    }
                    return false
                }).length < currentOrder.items.reduce((sum, item) => { return sum + Number(item.quantity) }, 0)
            )
        const printKitchen = mayPrint && currentOrder.items.find((item) => { return wrhCategories['kitchen']?.includes(item.category) })
        const printBar = mayPrint && currentOrder.items.find((item) => { return !wrhCategories['kitchen']?.includes(item.category) })
        const printCustomer = mayPrint && currentOrder.items?.length > 0
        return (
            <>
                {showPlace && <Button
                    variant='primary'
                    onClick={() => {
                        if (currentOrder.status === 'new') {
                            handlePlaceOrder()
                        } else if (currentOrder.status === 'edit') {
                            handleEditOrder()
                        }
                    }}
                    disabled={!currentOrder.items.length || placingOrder || sessionEnded || !curSession.active || curSession.wrh !== wrh}
                >
                    {currentOrder.status === 'new' ? (placingOrder ? 'Placing order...' : 'Place order') : (placingOrder ? 'Saving changes...' : 'Save changes to order')}
                </Button>}
                {showPay && <Button
                    variant='primary'
                    onClick={() => setShowPaymentModal(true)}
                    disabled={!currentOrder.totalSales || makingPayment || currentTable?.status === 'unavailable'}
                >
                    <IoCashOutline /> Take payment
                </Button>}
                {showDelivery && <Button
                    onClick={() => {
                        var totalItems = 0
                        var deliveredQuantity = 0
                        currentOrder.items.forEach((item) => {
                            if (wrhCategories[wrh]?.includes(item.category)) {
                                totalItems += Number(item.quantity)
                                deliveredQuantity += Number(item?.deliveredQuantity || 0)
                            }
                        })
                        if (deliveredQuantity < totalItems) {
                            const orderClone = structuredClone({ placedOrder: currentOrder }).placedOrder
                            handleOrderDelivery(currentOrder, orderClone)
                        } else {
                            setAlertState('error')
                            setAlert('Nothing to Post. You Have Completed Your Delivery!')
                            setAlertTimeout(3000)
                        }
                    }}
                    disabled={!currentOrder.totalSales || makingPayment || currentTable?.status === 'unavailable'}
                >
                    Mark items delivered
                </Button>}
                {(printKitchen || printBar || printCustomer) ? (
                    <div className='till-prints'>
                        {printKitchen && <Button small onClick={() => printKitchenOrder(currentOrder)} disabled={!currentOrder.items.length}><IoPrintOutline /> Kitchen</Button>}
                        {printBar && <Button small onClick={() => printBarOrder(currentOrder)} disabled={!currentOrder.items.length}><IoPrintOutline /> Bar</Button>}
                        {printCustomer && <Button small onClick={() => printCustomerOrder(currentOrder)} disabled={!currentOrder.items.length}><IoPrintOutline /> Customer</Button>}
                    </div>
                ) : null}
            </>
        )
    }

    const renderOrderScreen = () => {
        const canChange = ['new', 'edit'].includes(currentOrder.status)
        const total = currentOrder.totalSales ?? calculateTotal(currentOrder.items)
        const lineCount = currentOrder.items.length
        const shownProducts = filteredProducts.filter((pr) => pr.type === 'goods')
        const unit = restaurantTill ? 'table' : 'order'
        // Letters with nothing under them in this category are greyed out, so a tap never lands on an empty list.
        const lettersWith = new Set(products
            .filter((p) => p.type === 'goods' && (activeCategory === MOST_SOLD ? mostSoldIds.includes(p.i_d) : (!activeCategory || p.category === activeCategory)))
            .map((p) => String(p.name || '').trim().charAt(0).toUpperCase()))
        return (
            <>
                <div className='till-screen'>
                <SectionHead
                    title={(
                        <span className='till-title'>
                            {currentOrder.tableName}{renderSessionBanner(true)}
                            <OrderFacts
                                handler={curPosHandler ? getEmployeeName(curPosHandler) : (companyRecord?.access === 'admin' ? 'Super Admin' : getEmployeeName(companyRecord?.emailid))}
                                handlerNote={handlerLabel()}
                                photo={(() => {
                                    // The handler's own photo from their employee record, when there is one.
                                    const id = String(curPosHandler || companyRecord?.emailid || '').toLowerCase()
                                    const person = (employees || []).find((e) => String(e?.i_d || '').toLowerCase() === id || String(e?.emailid || '').toLowerCase() === id)
                                    return person?.profilePhotoId && fileSrc ? fileSrc(person.profilePhotoId, 'small') : ''
                                })()}
                                orderNumber={currentOrder.orderNumber}
                                place={placeName(wrh)}
                            />
                        </span>
                    )}
                    actions={(
                        <>
                            <Button disabled={placingOrder || makingPayment} onClick={leaveOrderScreen}><IoArrowBack /> {restaurantTill ? 'Back to tables' : 'Back to sales'}</Button>
                            <Button iconOnly aria-label={`Previous ${unit}`} title={`Previous ${unit}`} onClick={() => stepTo('prevTable')}><IoChevronBack /></Button>
                            <Button iconOnly aria-label={`Next ${unit}`} title={`Next ${unit}`} onClick={() => stepTo('nextTable')}><IoChevronForward /></Button>
                            <Button
                                disabled={placingOrder || makingPayment}
                                onClick={() => {
                                    handleTableSelect(currentTable, 'auto')
                                    setShowOrdersModal(true)
                                }}
                            >
                                <IoReceiptOutline /> All orders
                            </Button>
                            <Button disabled={placingOrder || makingPayment || currentTable?.status === 'unavailable'} onClick={() => createNewOrder(currentTable)}><IoAdd /> New order</Button>
                            {maySellVoucher ? <Button disabled={placingOrder || makingPayment} onClick={() => { setVoucherProblem(''); setSellingVoucher(true) }}><IoGiftOutline /> Sell a voucher</Button> : null}
                        </>
                    )}
                />
                {renderSessionNotices(true)}
                <div className='till-panes' role='group' aria-label='Show'>
                    <button type='button' className='till-pane-btn' aria-pressed={mobilePane === 'products'} onClick={() => setMobilePane('products')}>Products</button>
                    <button type='button' className='till-pane-btn' aria-pressed={mobilePane === 'order'} onClick={() => setMobilePane('order')}>
                        Order <span className='till-pane-count'>{lineCount}</span> <b>{money(total)}</b>
                    </button>
                </div>
                <div className='till-work' data-pane={mobilePane}>
                    <Card className='till-pick-card'>
                        <ProductPicker
                            products={shownProducts}
                            categories={categories}
                            extraCategories={mostSoldIds.length ? [{ code: MOST_SOLD, name: 'Most sold' }] : []}
                            category={activeCategory}
                            onCategory={setActiveCategory}
                            letter={activeChar}
                            onLetter={setActiveChar}
                            lettersWith={lettersWith}
                            search={productSearch}
                            onSearch={setProductSearch}
                            onScan={handleScan}
                            priceOf={priceOf}
                            imageOf={getProductImageUrl}
                            stockOf={stockOf}
                            onPick={handleProductClick}
                            money={money}
                            disabled={!!selectedProduct || showPaymentModal || showOrdersModal}
                        />
                    </Card>
                    <Card
                        className='till-order-card'
                        title='Order'
                        description={lineCount ? `${lineCount} ${lineCount === 1 ? 'item' : 'items'}` : 'Nothing added yet'}
                        actions={(
                            <span className='till-card-tags'>
                                <Tag tone={{ pending: 'warn', completed: 'good', cancelled: 'bad' }[currentOrder.status] || 'info'}>{(ORDER_STATE[currentOrder.status] || currentOrder.status || '').replace(/^./, (c) => c.toUpperCase())}</Tag>
                                <SyncBadge sync={{ ...tableSync, live: isLive }} onSync={isSyncing ? undefined : handleSyncOfflinePOS} />
                            </span>
                        )}
                        flush
                    >
                        <Ticket
                            items={currentOrder.items}
                            priceOf={priceOf}
                            money={money}
                            total={total}
                            canAdd={canChange}
                            mayLower={mayLowerItem}
                            onStep={(item, by) => setItemQuantity(item.i_d, Math.max(0, Number(item.quantity || 0) + by))}
                            onType={(item) => { setQuantity(''); setSelectedProduct(item) }}
                            onRemove={(item) => { if (mayLowerItem()) handleRemoveItem(item.i_d) }}
                            onPrice={mayChangePrice ? openChangePrice : undefined}
                            empty={canChange ? 'Tap a product, or scan its barcode, to add it.' : 'This order has no items.'}
                        >
                            {renderOrderActions()}
                        </Ticket>
                    </Card>
                </div>
                </div>
                <Button
                    variant='primary'
                    className='till-see-order'
                    onClick={() => document.querySelector('.till-order-card')?.scrollIntoView({ behavior: 'smooth', block: 'start' })}
                >
                    <span>See the order, {lineCount} {lineCount === 1 ? 'item' : 'items'}</span>
                    <strong>{money(total)}</strong>
                </Button>
                {selectedProduct && <QtyPad
                    title={`Quantity of ${selectedProduct.name}`}
                    note={`Now ${Number(currentOrder.items.find((item) => item.i_d === selectedProduct.i_d)?.quantity || 0).toLocaleString(undefined, { maximumFractionDigits: 2 })}. Type the new quantity. 0 takes it off the order.`}
                    value={quantity}
                    onChange={setQuantity}
                    onEnter={handleKeypadEnter}
                    onClose={closeQtyPad}
                    enterLabel='Set quantity'
                />}
                {priceEdit ? (
                    <Dialog
                        title={`Change the price of ${priceEdit.item.name}`}
                        onClose={() => setPriceEdit(null)}
                        onSubmit={saveChangedPrice}
                        footer={<><Button onClick={() => setPriceEdit(null)}>Cancel</Button><Button type='submit' variant='primary'>Use this price</Button></>}
                    >
                        <p className='ux-note'>{`List price ${money(priceEdit.listPrice)}${priceEdit.floor > 0 ? `, lowest allowed ${money(priceEdit.floor)}` : ''}. A changed price gets no promotion, and the receipt and records show who changed it.`}</p>
                        <Field label='Price for one unit'>
                            <input type='number' min='0' step='0.01' inputMode='decimal' autoFocus value={priceEdit.value} onChange={(e) => setPriceEdit((was) => ({ ...was, value: e.target.value }))} />
                        </Field>
                    </Dialog>
                ) : null}
            </>
        )
    };

    const [currentTime, setCurrentTime] = useState(new Date());

    // Offline, the last book this device fetched for the sales point stands,
    // so the till keeps charging list prices; the server checks once synced.
    const loadPriceBook = async () => {
        if (!wrh || !company) return
        const cacheKey = `pos-pricebook:${company}:${companyRecord?.emailid}:${wrh}`
        if (!isLive) {
            try {
                const kept = JSON.parse(window.localStorage.getItem(cacheKey) || 'null')
                if (kept) setPriceBook(kept)
            } catch { /* nothing kept */ }
            return
        }
        const resp = await fetchServer('POST', { salesPoint: wrh }, 'price-lists/book', server).catch(() => null)
        if (!resp || resp.err || !resp.ok) return
        const next = resp.active ? { active: true, lists: resp.lists || [], promotions: resp.promotions || [], mayOverride: !!resp.mayOverride } : { active: false }
        setPriceBook(next)
        try { window.localStorage.setItem(cacheKey, JSON.stringify(next)) } catch { /* storage full */ }
    }
    useEffect(() => {
        loadPriceBook()
        const timer = setInterval(loadPriceBook, 5 * 60 * 1000)
        return () => clearInterval(timer)
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [wrh, company, isLive])

    const loadHandlers = async () => {
        if (!hasPosAgentPermissions || !wrh || !company) return
        const cacheKey = `pos-handlers:${company}:${companyRecord?.emailid}:${wrh}`
        if (!isLive) {
            // Offline the last list from the server stands, never a wider one.
            try {
                const kept = JSON.parse(window.localStorage.getItem(cacheKey) || 'null')
                if (kept) setHandlerChoices({ ...kept, loaded: true })
            } catch { /* nothing kept */ }
            return
        }
        const resp = await fetchServer('POST', { wrh, tzOffset: new Date().getTimezoneOffset() }, 'pos/handlers', server).catch(() => null)
        if (!resp || resp.err || !resp.ok) {
            setHandlerChoices((was) => ({ ...was, loaded: true, reason: resp?.mess || 'The list of handlers could not be loaded. Sales go under your own name until it does.' }))
            return
        }
        const next = { list: Array.isArray(resp.handlers) ? resp.handlers : [], reason: resp.reason || '' }
        setHandlerChoices({ ...next, loaded: true })
        try { window.localStorage.setItem(cacheKey, JSON.stringify(next)) } catch { /* storage full */ }
    }
    useEffect(() => {
        loadHandlers()
        const timer = setInterval(loadHandlers, 60 * 1000)
        return () => clearInterval(timer)
        // Reloaded when the till, the sales point or the sessions change.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [hasPosAgentPermissions, wrh, company, isLive, curSession?.start, curSession?.end, sessionEnded, allSalesSessions, lastActiveSessions])
    // Someone picked earlier whose session has since ended, or who lost
    // access, cannot go on being sold for.
    useEffect(() => {
        if (!curPosHandler || !handlerChoices.loaded) return
        if (handlerChoices.list.some((h) => h.emailid === curPosHandler)) return
        const gone = curPosHandler
        setCurPosHandler('')
        setAlertState('info')
        setAlert(`${getEmployeeName(gone) || gone} (${gone}) can no longer be sold for: their session is not open, or their access has changed. New orders go under your name.`)
        setAlertTimeout(6000)
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [handlerChoices, curPosHandler])

    // Opening a table, or stepping to the next one, brings the whole order
    // screen into view: header buttons, products and the order together.
    const orderScreenKey = activeScreen === 'order' ? `${currentOrder?.tableName || ''}|${currentOrder?.orderNumber || ''}` : ''
    useEffect(() => {
        if (!orderScreenKey) return
        const frame = window.requestAnimationFrame(() => {
            document.querySelector('.till-screen')?.scrollIntoView({ block: 'start' })
        })
        return () => window.cancelAnimationFrame(frame)
    }, [orderScreenKey])

    useEffect(() => {
        const timer = setInterval(() => {
            setCurrentTime(new Date());
        }, 1000);
        return () => clearInterval(timer);
    }, []);

    const formatTime = (date) => {
        return date.toLocaleTimeString('en-US', {
            hour: '2-digit',
            minute: '2-digit',
            second: '2-digit',
            hour12: true
        });
    };

    // Each table's tile says what it needs next. Whether a table is taken
    // still comes from the server's table list, as before; the amounts come
    // from this device's orders, which is all the tile has to add.
    const tillView = useMemo(() => {
        const sessionDay = getSessionEnd(curSession?.start)
        const today = (allOrders || []).filter((order) => order && order.wrh === wrh && order.status !== 'cancelled'
            && getSessionEnd(new Date(order.createdAt || '01/01/1970').getTime()) === sessionDay)
        // Admins and session supervisors who have not picked a handler see every
        // handler's orders here; picking one narrows the figures to them.
        const everyone = seesAllTables && !curPosHandler
        const counts = (order) => everyone || order.handlerId === handlerNow
        const byTable = {}
        today.forEach((order) => {
            if (!counts(order)) return
            ;(byTable[order.tableId] = byTable[order.tableId] || []).push(order)
        })
        // Older orders carry createdAt as a date string, newer ones as a number.
        const msOf = (v) => (Number.isFinite(Number(v)) ? Number(v) : new Date(v).getTime())
        const timeOf = (ms) => new Date(ms).toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit' })
        const board = [...orderTables]
            .sort((a, b) => parseInt(a.name.replace(/[^0-9]/g, '')) - parseInt(b.name.replace(/[^0-9]/g, '')))
            .map((table) => {
                const mine = byTable[table.i_d] || []
                const unpaid = mine.filter((order) => order.status === 'pending')
                const toDeliver = mine.filter((order) => order.status !== 'pending' && order.delivery === 'pending').length
                const who = table.activeOrders > 0 && table.tableUser ? `${table.tableUser.firstName || ''} ${table.tableUser.lastName || ''}`.trim() : ''
                let state = 'free'
                if (table.status === 'unavailable') state = 'taken'
                else if (table.activeOrders > 0 || unpaid.length) state = 'pay'
                else if (toDeliver) state = 'deliver'
                const first = unpaid.reduce((min, order) => Math.min(min, msOf(order.createdAt) || min), Infinity)
                return {
                    key: table.i_d ?? table.name,
                    name: table.name,
                    state,
                    orders: Math.max(Number(table.activeOrders || 0), unpaid.length),
                    toPay: state === 'taken' && !everyone ? 0 : unpaid.reduce((sum, order) => sum + Number(order.totalSales || 0), 0),
                    toDeliver: state === 'taken' && !everyone ? 0 : toDeliver,
                    who,
                    since: state === 'pay' && Number.isFinite(first) ? timeOf(first) : '',
                    table,
                }
            })
        // A shop works from its open sales, so they lead its screen. The same
        // people who could open them from the till before can open them here.
        const tableIds = new Set(orderTables.map((table) => table.i_d))
        const open = today
            .filter((order) => order.status === 'pending' && tableIds.has(order.tableId)
                && (seesAllTables || (order.handlerId === handlerNow && order.sessionId === curSession?.i_d)))
            .sort((a, b) => (msOf(a.createdAt) || 0) - (msOf(b.createdAt) || 0))
            .map((order) => ({ order, time: order.createdAt ? timeOf(msOf(order.createdAt)) : '' }))
        const paidOrders = today.filter((order) => order.status === 'completed' && counts(order))
        const paid = { count: paidOrders.length, total: paidOrders.reduce((sum, order) => sum + Number(order.totalSales || 0), 0) }
        return { board, open, paid, everyone }
        // getSessionEnd is remade every render; the session start is the real input.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [allOrders, orderTables, wrh, handlerNow, curPosHandler, curSession?.start, curSession?.i_d, seesAllTables])

    const sessionsBusy = () => loadSession || startSession || endSession
    // Someone with no session yet, such as an admin on a new workspace, is
    // asked to start one. An order needs the session it belongs to.
    const needsSession = () => {
        if (curSession?.i_d) return false
        setStartSession(true)
        return true
    }

    const openSale = (order) => {
        const table = orderTables.find((t) => t.i_d === order.tableId)
        if (!table || sessionsBusy() || needsSession()) return
        if (table.status !== 'available' && !seesAllTables) {
            // handleTableSelect says who has it and stops there.
            handleTableSelect(table)
            return
        }
        handleTableSelect(table, 'auto')
        handleOrderSelect(order)
    }

    const newSale = () => {
        if (sessionsBusy() || needsSession()) return
        const sorted = tillView.board.map((t) => t.table)
        const table = sorted.find((t) => t.status === 'available') || (seesAllTables ? sorted[0] : null)
        if (!table) {
            tell('Every till here is in use by someone else. Ask them to finish their sale, or ask an admin to open it.')
            return
        }
        handleTableSelect(table, 'auto')
        createNewOrder(table)
        setActiveScreen('order')
    }

    // Which tables the board shows; the figures above it set this too.
    const [tableShow, setTableShow] = useState('all')

    const renderHome = () => {
        const places = wrhs
            .filter((wh) => wh.productCategories?.length
                && (curSession?.wrh === wh.name || (sellsNow(wh) && seesAllTables))
                && posWrhAccess[wh.name])
            .map((wh) => wh.name)
        const dayText = (date) => date.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' })
        const sessionText = curSession?.start ? dayText(new Date(curSession.start)) : 'none open'
        const selfName = companyRecord?.access === 'admin' ? 'Super Admin' : getEmployeeName(companyRecord?.emailid)
        const shop = curPosSettings?.type === 'shop'
        const board = tillView.board
        const count = (state) => board.filter((t) => t.state === state).length
        const shown = tableShow === 'all' ? board : board.filter((t) => t.state === tableShow)
        const toPay = board.reduce((sum, t) => sum + Number(t.toPay || 0), 0)
        const toDeliver = board.reduce((sum, t) => sum + Number(t.toDeliver || 0), 0)
        const noun = restaurantTill ? 'table' : 'till'
        const showTables = (state) => () => {
            setTableShow(state)
            document.querySelector('.till-board-card')?.scrollIntoView({ behavior: 'smooth', block: 'start' })
        }
        return (
            <>
                <SectionHead
                    title='Point of Sale'
                    description={`${wrh ? `${placeName(wrh)}. ` : ''}Session of ${sessionText}. ${dayText(currentTime)}, ${formatTime(currentTime)}.`}
                    actions={(
                        <>
                            <Button disabled={isSyncing} onClick={handleSyncOfflinePOS}><IoSyncOutline /> {isSyncing ? 'Syncing...' : 'Sync now'}</Button>
                            {seesAllTables ? <Button onClick={() => setViewSessions(true)}><IoListOutline /> All sessions</Button> : null}
                            {shop ? <Button variant='primary' onClick={newSale}><IoAdd /> New sale</Button> : null}
                            {restaurantTill ? <Button variant='primary' onClick={handleAddTableClick}><IoAdd /> Add a table</Button> : null}
                        </>
                    )}
                />
                {renderSessionNotices()}
                {places.length ? (
                    <Tabs
                        label='Sales point'
                        items={places.map((name) => ({ key: name, label: placeName(name) }))}
                        value={wrh}
                        onChange={(name) => {
                            setWrh(name)
                            window.localStorage.setItem('pos-wrh', name)
                        }}
                    />
                ) : null}
                <div className='ux-stats'>
                    <Stat
                        label={restaurantTill ? 'Tables in use' : 'Tills in use'}
                        value={board.length ? `${board.length - count('free')} of ${board.length}` : '-'}
                        note={board.length ? `${count('free')} free` : `No ${noun}s set up`}
                        onOpen={board.length ? showTables('all') : undefined}
                        openLabel={`Show every ${noun}`}
                    />
                    {/* Cashier screens often face the customer, so till money stays with admins. */}
                    {companyRecord?.status === 'admin' ? <Stat
                        label='Waiting to pay'
                        value={money(toPay)}
                        tone={toPay > 0 ? 'warn' : ''}
                        note={count('pay') ? `${count('pay')} ${count('pay') === 1 ? noun : `${noun}s`}` : 'Nothing waiting'}
                        onOpen={count('pay') ? showTables('pay') : undefined}
                        openLabel={`Show the ${noun}s waiting to pay`}
                    /> : null}
                    <Stat
                        label='To deliver'
                        value={toDeliver ? `${toDeliver} ${toDeliver === 1 ? 'order' : 'orders'}` : 'None'}
                        note='Paid, items not all given yet'
                        onOpen={count('deliver') ? showTables('deliver') : undefined}
                        openLabel={`Show the ${noun}s with items to deliver`}
                    />
                    {companyRecord?.status === 'admin' ? <Stat
                        label='Paid this session'
                        value={money(tillView.paid.total)}
                        note={`${tillView.paid.count} ${tillView.paid.count === 1 ? 'order' : 'orders'} ${tillView.everyone ? 'by everyone selling here' : `handled by ${curPosHandler ? getEmployeeName(curPosHandler) : selfName}`}`}
                    /> : null}
                </div>
                {shop ? (
                    <Card title='Open sales' description='Placed and not yet paid, oldest first. Open one to take payment or change it.' flush>
                        {tillView.open.length ? (
                            <Paged rows={tillView.open} label='open sales' size={10} keepAs='pos-open-sales'>
                                {(rows) => (
                                    <table className='ux-table'>
                                        <thead>
                                            <tr><th>Order</th><th>Till</th><th className='is-number'>Amount</th><th>Started</th><th>Handled by</th><th><span className='till-sr'>Open</span></th></tr>
                                        </thead>
                                        <tbody>
                                            {rows.map(({ order, time }) => (
                                                <tr key={order.orderNumber}>
                                                    <td>#{order.orderNumber}</td>
                                                    <td>{order.tableName || `Till ${order.tableId}`}</td>
                                                    <td className='is-number'>{money(order.totalSales)}</td>
                                                    <td>{time}</td>
                                                    <td>{getEmployeeName(order.handlerId) || 'Admin'} ({order.handlerId})</td>
                                                    <td><Button small onClick={() => openSale(order)}>Open the sale</Button></td>
                                                </tr>
                                            ))}
                                        </tbody>
                                    </table>
                                )}
                            </Paged>
                        ) : <Empty title='No open sales'>Press New sale to start one.</Empty>}
                    </Card>
                ) : null}
                <Card
                    className='till-board-card'
                    title={restaurantTill ? 'Tables' : 'Tills'}
                    description={`Open a ${noun} to see its orders or start one.`}
                    actions={(
                        <>
                            <Tag tone={!isLive ? 'bad' : sessionEnded ? 'warn' : 'good'}>{!isLive ? 'Offline' : sessionEnded ? 'Session ended' : 'Live session'}</Tag>
                            {hasPosAgentPermissions ? (
                                <label className='till-inline'>
                                    Handler
                                    <select
                                        className='ux-input'
                                        name='email'
                                        value={curPosHandler}
                                        title={handlerChoices.reason || 'People whose session is open today'}
                                        onFocus={loadHandlers}
                                        onChange={(e) => {
                                            setCurPosHandler(e.target.value)
                                            fetchTables(company)
                                        }}
                                    >
                                        <option value={''}>{selfName}</option>
                                        {handlerChoices.list.map((handler) => (
                                            <option key={handler.emailid} value={handler.emailid}>
                                                {`${handler.name || getEmployeeName(handler.emailid) || handler.emailid} (${handler.emailid}), live since ${new Date(Number(handler.sessionStart)).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}`}
                                            </option>
                                        ))}
                                    </select>
                                    {handlerChoices.loaded && !handlerChoices.list.length && handlerChoices.reason ? <small className='till-hint'>{handlerChoices.reason}</small> : null}
                                </label>
                            ) : <span className='till-inline'>Handler: <strong>{selfName}</strong></span>}
                            <label className='till-inline'>
                                Show
                                <select className='ux-input' value={tableShow} onChange={(e) => setTableShow(e.target.value)}>
                                    <option value='all'>All ({board.length})</option>
                                    <option value='free'>Free ({count('free')})</option>
                                    <option value='pay'>To pay ({count('pay')})</option>
                                    <option value='deliver'>To deliver ({count('deliver')})</option>
                                    <option value='taken'>In use by others ({count('taken')})</option>
                                </select>
                            </label>
                        </>
                    )}
                >
                    <TableBoard
                        tables={shown}
                        onOpen={(t) => handleTableSelect(t.table)}
                        money={money}
                        emptyTitle={board.length ? `No ${noun}s are ${{ free: 'free', pay: 'waiting to pay', deliver: 'waiting for delivery', taken: 'in use by others' }[tableShow] || 'here'}` : `No ${noun}s yet`}
                        emptyText={board.length
                            ? <Button small onClick={() => setTableShow('all')}>Show every {noun}</Button>
                            : (places.length ? `Set the number of ${noun}s in POS settings${restaurantTill ? ', or press Add a table' : ''}.` : 'You have no sales point to sell from. Ask an admin to give you access to one, or to start a session for you.')}
                    />
                </Card>
            </>
        )
    }

    const renderScreen = () => {
        switch (activeScreen) {
            case 'home':
                return renderHome();

            case 'order':
                return currentOrder ? renderOrderScreen() : null;

            default:
                return null;
        }
    };

    // =========================================
    // 9. Modal Components
    // =========================================
    // Called as a function, not mounted as <TableModal />: a component made
    // inside the page is a new one on every render, which dropped focus from
    // the name box after each letter.
    const renderTableModal = () => (
        <Dialog
            title='Add a table'
            onClose={() => setShowNewTableModal(false)}
            onSubmit={handleCreateTable}
            footer={(
                <>
                    <Button onClick={() => setShowNewTableModal(false)}>Cancel</Button>
                    <Button variant='primary' type='submit'>Add the table</Button>
                </>
            )}
        >
            <div className='till-fields'>
                <Field label='Table name'>
                    <input
                        type="text"
                        value={newTableData.name}
                        onChange={(e) => setNewTableData({ ...newTableData, name: e.target.value })}
                    />
                </Field>
                <Field label='Seats'>
                    <input
                        type="number"
                        value={twoDp(newTableData.capacity)}
                        onChange={(e) => setNewTableData({ ...newTableData, capacity: e.target.value })}
                    />
                </Field>
            </div>
        </Dialog>
    );

    // =========================================
    // 10. Utility Functions
    // =========================================
    const generateOrderNumber = () => {
        const date = new Date();
        const year = date.getFullYear().toString().slice(-2);
        const month = (date.getMonth() + 1).toString().padStart(2, '0');
        const day = date.getDate().toString().padStart(2, '0');

        // Per-terminal identifier + a strictly-incrementing per-terminal
        // sequence (not a timestamp), collision-proof across terminals and
        // across orders created in the same millisecond, fully offline, with
        // no server round-trip needed to generate it.
        const terminalId = getTerminalId();
        const seqKey = 'wc-order-seq';
        let nextSeq = 1;
        try {
            nextSeq = (parseInt(window.localStorage.getItem(seqKey), 10) || 0) + 1;
            window.localStorage.setItem(seqKey, String(nextSeq));
        } catch (e) { /* localStorage unavailable; fall back to seq=1 for this call */ }

        return `ORD-${terminalId}-${year}${month}${day}-${String(nextSeq).padStart(6, '0')}`;
    };

    // =========================================
    // 11. Main Render
    // =========================================
    return (
        <div className="pos-container is-kit" ref={posContainerRef}>
            <SessionNotice notice={notice} onClose={() => setNotice(null)} />
            {startOnHoldMessage && <div className='ux till-hold'><Notice tone='warn' title='Starting sessions is on hold'>{startOnHoldMessage}</Notice></div>}
            {reconcileManager && <SessionManagerReconcile
                say={say}
                nameOf={nameOf}
                manager={reconcileManager}
                onApproved={(record, resp) => {
                    if (record) setSessionManagers((prev) => (prev || []).map((m) => (m.start === record.start ? { ...m, ...record } : m)))
                    setReconcileManager(null)
                    if (repairStartAfterReconcile) {
                        const day = repairStartAfterReconcile
                        setRepairStartAfterReconcile(null)
                        if (resp?.alreadyStarted) sayAlreadyRunning(resp.alreadyStarted)
                        else runManagerRepair({ action: 'start', ...day })
                        return
                    }
                    startAfterApproval(resp)
                }}
                onClose={(record) => {
                    if (record) setSessionManagers((prev) => (prev || []).map((m) => (m.start === record.start ? { ...m, ...record } : m)))
                    setReconcileManager(null)
                    setRepairStartAfterReconcile(null)
                }}
            />}
            {(loadSession || startSession || endSession) && renderSessionEntry()}
            {viewSesions ?
                <POSDashboard
                    glDeepLink={glDeepLink}
                    setViewSessions={setViewSessions}
                    setStartSession={setStartSession}
                    setEndSession={setEndSession}
                    curSession={curSession}
                    sales={sales}
                    sessions={sessions}
                    allSalesSessions={allSalesSessions}
                    setAllSalesSessions={setAllSalesSessions}
                    mergeAndPersistOrders={mergeAndPersistOrders}
                    mergeAndPersistSessions={mergeAndPersistSessions}
                    canUpdateSession={canUpdateSession}
                    allSessions={allSessions}
                    setAllSessions={setAllSessions}
                    deliverySessions={deliverySessions}
                    setDeliverySessions={setDeliverySessions}
                    setAllSessionOrders={setAllSessionOrders}
                    allOrders={allOrders}
                    setSessionUser={setSessionUser}
                    currSessionManager={currSessionManager}
                    createSessionManager={requestSessionManagerStart}
                    startOnHoldMessage={startOnHoldMessage}
                    managerStartMessage={managerStartMessage}
                    managerFromEarlierDay={!!currSessionManager && !currSessionManager.end && currSessionManager.active !== false && fromEarlierDay(currSessionManager)}
                    runManagerRepair={runManagerRepair}
                    startTodayRepair={startTodayRepair}
                    stopSessionManager={stopSessionManager}
                    fetchSessionManagers={fetchSessionManagers}
                    getLastActiveSessions={getLastActiveSessions}
                    lastActiveSessions={lastActiveSessions}
                    fetchSessionsByRange={fetchSessionsByRange}
                    fetchOrdersByRange={fetchOrdersByRange}
                    companyRecord={companyRecord}
                    employees={employees}
                    profiles={profiles}
                    isLive={isLive}
                    liveErrorMessages={liveErrorMessages}
                    fetchTables={fetchTables}
                    sessionEnded={sessionEnded}
                    getSessionEnd={getSessionEnd}
                    say={say}
                    nameOf={nameOf}
                    unfinishedIn={unfinishedIn}
                    setWrh={setWrh}
                    posWrhAccess={posWrhAccess}
                    allSessionOrders={allSessionOrders}
                    getSessionSales={getSessionSales}
                    setAlertState={setAlertState}
                    setAlert={setAlert}
                    setAlertTimeout={setAlertTimeout}
                    wrhCategories={wrhCategories}
                /> :
                <main className='ux posx'>
                    {renderScreen()}
                    {showNewTableModal && renderTableModal()}
                    {askingRx ? <ControlledPrompt product={askingRx.product} registerClass={askingRx.registerClass} onCancel={() => setAskingRx(null)} onAdd={(ref) => { handleAddItem(askingRx.product, 1, ref); setAskingRx(null) }} /> : null}
                    {showOrdersModal &&
                        <OrdersModal
                            tableOrders={tableOrders}
                            handleOrderSelect={handleOrderSelect}
                            setShowOrdersModal={setShowOrdersModal}
                            curPosSettings={curPosSettings}
                            handleCancelDelivery={handleCancelDelivery}
                            wrhCategories={wrhCategories}
                            tables={tables}
                            wrh={wrh}
                            currentOrder={currentOrder}
                            setCurrentOrder={setCurrentOrder}
                            createNewOrder={createNewOrder}
                            curSession={curSession}
                            employees={employees}
                        />}
                    {showPaymentModal &&
                        <PaymentModal
                            amount={amount}
                            setAmount={setAmount}
                            currentOrder={currentOrder}
                            method={method}
                            setMethod={setMethod}
                            wrh={wrh}
                            wrhCategories={wrhCategories}
                            curSession={curSession}
                            defaultPaymentDetails={defaultPaymentDetails}
                            paymentDetails={paymentDetails}
                            setPaymentDetails={setPaymentDetails}
                            setShowPaymentModal={setShowPaymentModal}
                            handlePayment={handlePayment}
                            paymentReceipts={paymentReceipts}
                            payPoints={payPoints}
                            companyRecord={companyRecord}
                            folioTender={folioTender}
                            setFolioTender={setFolioTender}
                            voucherTender={voucherTender}
                            setVoucherTender={setVoucherTender}
                            loyaltyTender={loyaltyTender}
                            setLoyaltyTender={setLoyaltyTender}
                        />}
                    {sellingVoucher ? (
                        <VoucherForm
                            payMethods={Object.keys(payPoints).filter((m) => !['moniepoint1', 'moniepoint3'].includes(m))}
                            busy={voucherBusy}
                            problem={voucherProblem}
                            onClose={() => setSellingVoucher(false)}
                            onSave={sellVoucher}
                        />
                    ) : null}
                    {soldVoucher ? (
                        <Dialog title={`Voucher ${soldVoucher.voucherNo}`} onClose={() => setSoldVoucher(null)} footer={<Button variant='primary' onClick={() => setSoldVoucher(null)}>Done</Button>}>
                            <p>{`Sold for ${Number(soldVoucher.amount || 0).toLocaleString(undefined, { minimumFractionDigits: 2 })}. Give the customer this code; whoever has it can spend the voucher. The slip can be printed from Returns, Vouchers.`}</p>
                            <p className='ret-big-code'>{soldVoucher.code}</p>
                        </Dialog>
                    ) : null}
                </main>
            }
        </div>
    );
};

export { reconciliationGap, reconciliationAllowsEnd };
export default PointOfSales;

const PaymentModal = ({
    amount, setAmount,
    currentOrder, companyRecord,
    method, setMethod, wrh, curSession, defaultPaymentDetails,
    paymentDetails, setPaymentDetails, wrhCategories,
    setShowPaymentModal, handlePayment, allPaymentReceipts,
    payPoints, paymentReceipts, folioTender, setFolioTender,
    voucherTender, setVoucherTender, loyaltyTender, setLoyaltyTender,
}) => {
    const { enabledModules } = useContext(ContextProvider)
    // Charge to folio shows where the workspace has Folios and this person
    // may charge one. The server checks both again.
    const mayFolio = (enabledModules || []).includes('folios')
        && (companyRecord?.status === 'admin' || (companyRecord?.permissions || []).some((p) => p === 'all' || p === 'charge_folio'))
    const folioPart = folioTender ? Number(folioTender.amount || 0) : 0
    // Vouchers and loyalty show where the workspace has Returns, loyalty and
    // vouchers. Any till user may take them; the server checks the module,
    // the balance and the points again.
    const mayReturns = (enabledModules || []).includes('returns')
    const voucherPart = voucherTender ? Number(voucherTender.amount || 0) : 0
    const pointsUse = loyaltyTender ? Math.floor(Number(loyaltyTender.use || 0)) : 0
    const pointsPart = loyaltyTender ? Math.round(pointsUse * loyaltyTender.pointValue * 100) / 100 : 0
    const otherPart = folioPart + voucherPart + pointsPart
    const [paymentSum, setPaymentSum] = useState(0)
    const [cashAmount, setCashAmount] = useState(0)
    const [loading, setLoading] = useState(false)
    const [receipts, setReceipts] = useState({})
    // What stops the payment, said in the box beside the amounts.
    const [problem, setProblem] = useState('')
    // The last look before the payment is recorded.
    const [confirming, setConfirming] = useState(false)

    useEffect(() => {
        var paymentAmount = 0
        Object.keys(paymentDetails).forEach((payPoint) => {
            paymentAmount += Number(paymentDetails[payPoint].amount || 0)
        })
        setPaymentSum(paymentAmount + otherPart)
    }, [paymentDetails, otherPart])

    const confirmReceiptsAvailable = (receipts) => {
        let voidReceipts = []
        const maximumPayHours = (companyRecord?.permissions?.includes('override_pos_receipts') || companyRecord?.status === 'admin') ? 1 : 0.1 // 1 hour for admin, 6 minutes for others
        Object.keys(receipts).forEach((payPoint) => {
            const queryReceiptDetails = findUsedReceipt(paymentReceipts, receipts[payPoint], payPoint)
            let hourDiff = 9
            if (queryReceiptDetails) {
                hourDiff = Math.abs((new Date().getTime() - new Date(queryReceiptDetails.paymentModuleRef).getTime()) / 36e5); // Difference in hours
            }
            if (
                queryReceiptDetails
            ) {
                if (queryReceiptDetails?.paymentTable === currentOrder.tableId && hourDiff <= maximumPayHours) {
                } else {
                    voidReceipts.push(payPoint.toUpperCase())
                }
            }
        })
        return { isReceiptsAvailable: (voidReceipts.length === 0), voidReceipts }
    }

    const validatePayment = async () => {
        const named = (list) => list.length > 1 ? `${list.slice(0, -1).join(', ')} and ${list[list.length - 1]}` : list[0]
        const payPointsWithNoReceipts = []
        if (!paymentDetails['cash'].amount || (Number(paymentDetails['cash'].amount || 0) < Number(currentOrder.totalSales || 0))) {
            Object.keys(paymentDetails).forEach((payPoint) => {
                if (payPoint !== 'cash' && Number(paymentDetails[payPoint].amount) > 0 && !paymentDetails[payPoint]['receipt']) {
                    payPointsWithNoReceipts.push(payPoint.toUpperCase())
                }
            })
        }
        if (payPointsWithNoReceipts.length) {
            setProblem(`Enter the receipt number for ${named(payPointsWithNoReceipts)}. Pick the method, then type the number from its receipt.`)
            return
        }
        const { isReceiptsAvailable, voidReceipts } = confirmReceiptsAvailable(receipts)
        if (!isReceiptsAvailable) {
            setProblem(`The receipt number for ${named(voidReceipts)} was already used for another payment. Check the receipt and enter its own number.`)
            return
        }
        if (folioTender && !(folioPart > 0)) {
            setProblem(`Enter the amount charged to folio ${folioTender.folioNo}, or remove it.`)
            return
        }
        if (folioTender?.needsVehicle && (!folioTender.vehicleId || (folioTender.needsDriver && !folioTender.driver))) {
            setProblem(`Folio ${folioTender.folioNo} is a fleet account. Choose the ${folioTender.vehicleId ? 'driver' : 'vehicle'}, or remove the folio.`)
            return
        }
        if (folioTender && folioTender.available !== null && folioPart > folioTender.available + 0.005) {
            setProblem(`Folio ${folioTender.folioNo} has only ${money(folioTender.available)} left of its limit. Charge less to it and take the rest another way.`)
            return
        }
        if (voucherTender && !(voucherPart > 0)) {
            setProblem(`Enter the amount paid from voucher ${voucherTender.voucherNo}, or remove it.`)
            return
        }
        if (voucherTender && voucherPart > voucherTender.balance + 0.005) {
            setProblem(`Voucher ${voucherTender.voucherNo} has only ${money(voucherTender.balance)} on it. Take less from it and the rest another way.`)
            return
        }
        if (loyaltyTender && pointsUse > loyaltyTender.points) {
            setProblem(`${loyaltyTender.name} has only ${loyaltyTender.points} points. Use fewer.`)
            return
        }
        if (loyaltyTender && Number(loyaltyTender.use || 0) < 0) {
            setProblem('The points to use cannot be below zero.')
            return
        }
        if (folioPart > Number(currentOrder.totalSales) + 0.005) {
            setProblem('The folio charge is more than the order total. Lower it.')
            return
        }
        if (otherPart > Number(currentOrder.totalSales) + 0.005) {
            setProblem('The folio, voucher and points together come to more than the order total. Lower one of them.')
            return
        }
        if (Number(currentOrder.totalSales) > paymentSum) {
            setProblem(`${money(Number(currentOrder.totalSales) - paymentSum)} is still to pay. Enter it under a method before completing the payment.`)
            return
        }
        if (Number(currentOrder.totalSales) < (paymentSum - (Number(paymentDetails['cash'].change)))) {
            setProblem('The amounts add up to more than the total. Only cash can be more, as change. Lower the card or transfer amount.')
            return
        }
        setProblem('')
        setConfirming(true)
    }

    const suggestSalesPoint = () => {
        var kc = 0
        var bc = 0

        currentOrder.items.forEach((item) => {
            if (wrhCategories[wrh]?.includes(item.category)) {
                bc++
            } else if (wrhCategories['kitchen']?.includes(item.category)) {
                kc++
            }
        })

        if (bc > 0 && kc > 0) {
            return 'multiple'
        }
        else if (bc > 0 && kc === 0) {
            return wrh
        } else if (kc > 0 && bc === 0) {
            return 'kitchen'
        }
    }

    const handleAmountChange = (e) => {
        setProblem('')
        const name = e.target.getAttribute('name')
        const value = e.target.value;
        setAmount(value);
        if (method === 'cash') {
            const amountNum = parseFloat(value) || 0;
            if (cashAmount === 0) {
                const changeAmount = amountNum - currentOrder.totalSales;
                setPaymentDetails((paymentDetails) => {
                    return {
                        ...paymentDetails, [method]: { ...paymentDetails[method], amount: value, change: amountNum ? changeAmount : 0 }
                    }
                })
            } else {
                const changeAmount = amountNum - cashAmount;
                setPaymentDetails((paymentDetails) => {
                    return {
                        ...paymentDetails, [method]: { ...paymentDetails[method], amount: value, change: amountNum ? changeAmount : 0 }
                    }
                })
            }
        } else {
            setPaymentDetails((paymentDetails) => {
                return {
                    ...paymentDetails, [method]: { ...paymentDetails[method], [name]: value, ...(Number(value) === 0 && { receipt: '' }) }
                }
            })
            if (name === 'receipt') {
                setReceipts((receipts) => {
                    return { ...receipts, [method]: value }
                })
            }
        }
        if (name === 'amount') {
            setPaymentDetails((paymentDetails) => {
                return {
                    ...paymentDetails, [method]: { ...paymentDetails[method], salesPost: suggestSalesPoint() }
                }
            })
        }
    };

    const money = (value) => `₦${Number(value || 0).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
    const due = Number(currentOrder.totalSales || 0)
    const remaining = due - paymentSum
    // Change is figured against what was left when Cash was picked, the same
    // figure handleAmountChange uses, so the quick buttons and the typed
    // amount always agree.
    const cashDue = cashAmount === 0 ? due : cashAmount
    const quickCash = (() => {
        if (method !== 'cash' || !(cashDue > 0)) return []
        const up = (step) => Math.ceil(cashDue / step) * step
        return [...new Set([cashDue, up(500), up(1000), up(5000), up(10000)])].sort((a, b) => a - b).slice(0, 4)
    })()
    const typeIn = (name, value) => handleAmountChange({ target: { getAttribute: () => name, value } })
    const methods = Object.keys(payPoints).filter((payMethod) => !['moniepoint1', 'moniepoint3'].includes(payMethod))
    const entered = methods.filter((payMethod) => Number(paymentDetails[payMethod]?.amount) > 0)
    const lineTotal = (item) => (wrh === 'vip' ? (item.vipPrice || item.salesPrice) : item.salesPrice) * Number(item.quantity || 0) - Number(item.promoDiscount || 0)
    const close = () => {
        setPaymentDetails({ ...payPoints })
        setFolioTender(null)
        setVoucherTender(null)
        setLoyaltyTender(null)
        setShowPaymentModal(false)
    }

    const record = async () => {
        setLoading(true)
        await handlePayment()
        setPaymentDetails(defaultPaymentDetails)
        setFolioTender(null)
        setVoucherTender(null)
        setLoyaltyTender(null)
        setLoading(false)
    }
    const cashIn = Number(paymentDetails['cash']?.amount) > 0
    const change = Number(paymentDetails['cash']?.change || 0)
    const paidShare = due > 0 ? Math.min(100, Math.round((Math.min(paymentSum, due) / due) * 100)) : 0
    const balance = remaining > 0
        ? { tone: 'due', label: 'Still to pay', value: remaining }
        : remaining === 0
            ? { tone: 'paid', label: 'Paid in full', value: 0 }
            : (cashIn && change > 0 && paymentSum - change <= due)
                ? { tone: 'change', label: 'Change to give back', value: change }
                : { tone: 'over', label: 'More than the total by', value: Math.abs(remaining) }
    const post = paymentDetails[method]?.salesPost || suggestSalesPoint() || ''
    const iconOf = (payMethod) => (payMethod === 'cash' ? <IoCashOutline /> : <IoCardOutline />)

    return (
        <Dialog
            wide
            className='till-pay-dialog'
            title={(
                <span className='till-pay-title'>
                    {confirming ? 'Check the payment' : 'Take payment'}
                    <small>{`${currentOrder.tableName}${currentOrder.orderNumber ? `, order #${currentOrder.orderNumber}` : ''}`}</small>
                </span>
            )}
            onClose={() => { if (!loading) setShowPaymentModal(false) }}
            footer={confirming ? (
                <>
                    <Button disabled={loading} onClick={() => setConfirming(false)}><IoArrowBack /> Back to the amounts</Button>
                    <Button variant='primary' className='till-go' disabled={loading} onClick={record}><IoCheckmarkCircle /> {loading ? 'Recording payment...' : `Record payment of ${money(due)}`}</Button>
                </>
            ) : (
                <>
                    <Button variant='quiet' disabled={loading} onClick={close}>Cancel payment</Button>
                    <Button variant='primary' className='till-go' disabled={loading || paymentSum <= 0} onClick={validatePayment}>{`Complete payment${paymentSum > 0 ? `, ${money(Math.min(paymentSum, due))}` : ''}`}</Button>
                </>
            )}
        >
            <div className='till-tender'>
                <aside className='till-tender-sum' aria-label='Order'>
                    <span className='till-eyebrow'>{`${currentOrder.items.length} ${currentOrder.items.length === 1 ? 'item' : 'items'}`}</span>
                    <ul className='till-tender-lines'>
                        {currentOrder.items.map((item) => (
                            <li key={item.i_d}>
                                <span>{item.name}<small>{`${Number(item.quantity || 0).toLocaleString(undefined, { maximumFractionDigits: 2 })} x ${money(wrh === 'vip' ? (item.vipPrice || item.salesPrice) : item.salesPrice)}`}</small></span>
                                <strong>{money(lineTotal(item))}</strong>
                            </li>
                        ))}
                    </ul>
                    <div className='till-tender-due'>
                        <span>Amount due</span>
                        <strong>{money(due)}</strong>
                        <div className='till-progress' role='progressbar' aria-label='Paid so far' aria-valuemin={0} aria-valuemax={100} aria-valuenow={paidShare}><span style={{ width: `${paidShare}%` }} /></div>
                        <small>{`${money(Math.min(paymentSum, due))} of ${money(due)} entered`}</small>
                    </div>
                </aside>

                {confirming ? (
                    <section className='till-tender-main'>
                        <p className='ux-note'>Check these with the customer. Nothing is recorded until you press Record payment.</p>
                        <ul className='till-confirm'>
                            {entered.map((payMethod) => (
                                <li key={payMethod}>
                                    <span className='till-method-icon'>{iconOf(payMethod)}</span>
                                    <span>{payMethod.toUpperCase()}{paymentDetails[payMethod].receipt ? <small>{`Receipt ${paymentDetails[payMethod].receipt}`}</small> : null}</span>
                                    <strong>{money(paymentDetails[payMethod].amount)}</strong>
                                </li>
                            ))}
                            {folioPart > 0 ? (
                                <li>
                                    <span className='till-method-icon'><IoCardOutline /></span>
                                    <span>{`FOLIO ${folioTender.folioNo}`}<small>{folioTender.holderName}</small></span>
                                    <strong>{money(folioPart)}</strong>
                                </li>
                            ) : null}
                            {voucherPart > 0 ? (
                                <li>
                                    <span className='till-method-icon'><IoGiftOutline /></span>
                                    <span>{`VOUCHER ${voucherTender.voucherNo}`}<small>{`${money(voucherTender.balance - voucherPart)} left on it after this`}</small></span>
                                    <strong>{money(voucherPart)}</strong>
                                </li>
                            ) : null}
                            {loyaltyTender ? (
                                <li>
                                    <span className='till-method-icon'><IoStarOutline /></span>
                                    <span>{`POINTS, ${loyaltyTender.name} (${loyaltyTender.accountNo})`}<small>{pointsUse > 0 ? `${pointsUse} points used. The sale earns points on the rest.` : 'No points used. The sale earns points.'}</small></span>
                                    <strong>{money(pointsPart)}</strong>
                                </li>
                            ) : null}
                        </ul>
                        {balance.tone === 'change' ? <div className='till-balance is-change'><span>Change to give back</span><strong>{money(change)}</strong></div> : null}
                        <p className='ux-note'>{`Posted to ${post || 'the sales point'}, set from the items on the order.`}</p>
                    </section>
                ) : (
                    <section className='till-tender-main'>
                        {problem ? <Notice tone='bad' title='The payment is not complete yet'>{problem}</Notice> : null}
                        <div>
                            <span className='ux-label'>Paid by</span>
                            <div className='till-method-grid' role='group' aria-label='Payment method'>
                                {methods.map((payMethod) => {
                                    const has = Number(paymentDetails[payMethod]?.amount) > 0
                                    return (
                                        <button
                                            key={payMethod}
                                            type='button'
                                            className='till-method'
                                            aria-pressed={method === payMethod}
                                            disabled={cashIn && payMethod !== 'cash'}
                                            onClick={() => {
                                                setMethod(payMethod)
                                                if (payMethod === 'cash') {
                                                    setCashAmount(currentOrder.totalSales - paymentSum)
                                                } else {
                                                    setCashAmount(0)
                                                }
                                            }}
                                        >
                                            <span className='till-method-icon'>{iconOf(payMethod)}</span>
                                            <strong>{payMethod.toUpperCase()}</strong>
                                            <small>{has ? money(paymentDetails[payMethod].amount) : 'Not used'}</small>
                                        </button>
                                    )
                                })}
                            </div>
                            {cashIn ? (
                                <p className='till-cash-note'>
                                    Cash is entered last, because the change is worked out from what is left.
                                    {method === 'cash' ? <Button small variant='quiet' onClick={() => typeIn('amount', '')}>Clear the cash amount</Button> : null}
                                </p>
                            ) : null}
                        </div>
                        <label className='till-amount'>
                            <span className='ux-label'>{`Amount paid by ${String(method).toUpperCase()}`}</span>
                            <span className='till-amount-box'>
                                <b aria-hidden='true'>₦</b>
                                <input
                                    type="number"
                                    inputMode="decimal"
                                    name='amount'
                                    value={twoDp(paymentDetails[method].amount)}
                                    onChange={(e) => handleAmountChange(e)}
                                    placeholder="0.00"
                                />
                            </span>
                        </label>
                        {quickCash.length ? (
                            <div className='till-quick' role='group' aria-label='Cash handed over'>
                                {quickCash.map((value) => (
                                    <button key={value} type='button' className='till-quick-btn' onClick={() => typeIn('amount', String(value))}>
                                        <small>{value === cashDue ? 'Exact' : 'Given'}</small>
                                        {money(value)}
                                    </button>
                                ))}
                            </div>
                        ) : null}
                        {method !== 'cash' && Number(paymentDetails[method].amount) > 0 && (
                            <Field label='Receipt number' hint='From the card or transfer receipt. It cannot be used for another payment.'>
                                <input
                                    type="text"
                                    name='receipt'
                                    value={paymentDetails[method].receipt}
                                    onChange={(e) => handleAmountChange(e)}
                                    placeholder="Receipt number"
                                />
                            </Field>
                        )}
                        {mayFolio ? <FolioTender wrh={wrh} remaining={Math.max(0, due - (paymentSum - folioPart))} value={folioTender} onChange={(next) => { setProblem(''); setFolioTender(next) }} /> : null}
                        {mayReturns ? <VoucherTender remaining={Math.max(0, due - (paymentSum - voucherPart))} value={voucherTender} onChange={(next) => { setProblem(''); setVoucherTender(next) }} /> : null}
                        {mayReturns ? <LoyaltyTender remaining={Math.max(0, due - (paymentSum - pointsPart))} value={loyaltyTender} onChange={(next) => { setProblem(''); setLoyaltyTender(next) }} /> : null}
                        <div className={`till-balance is-${balance.tone}`} aria-live='polite'>
                            <span>{balance.tone === 'paid' ? <IoCheckmarkCircle aria-hidden='true' /> : null}{balance.label}</span>
                            {balance.tone === 'paid' ? null : <strong>{money(balance.value)}</strong>}
                        </div>
                        {entered.length ? <p className='ux-note'>{`Posted to ${post || 'the sales point'}, set from the items on the order.`}</p> : null}
                    </section>
                )}
            </div>
        </Dialog>
    );
};

const OrdersModal = ({
    tableOrders,
    wrh,
    handleOrderSelect,
    setShowOrdersModal,
    curPosSettings,
    wrhCategories,
    handleCancelDelivery,
    tables,
    currentOrder,
    setCurrentOrder,
    createNewOrder,
    curSession,
    employees,
}) => {
    // Return items opens Returns on this order, for those who may make
    // returns; the server checks process_return again.
    const linkTo = useModuleLink()
    const {
        companyRecord,
        setAlert,
        setAlertState,
        setAlertTimeout,
        company,
        getProducts,
        getPosOrders,
        fetchTables,
    } = useContext(ContextProvider);

    const [cancelling, setCancelling] = useState(false);
    const [orderKind, setOrderKind] = useState('all');
    const [orderQuery, setOrderQuery] = useState('');
    const [orderSort, setOrderSort] = useState('new');

    const handleCancelOrder = async (order) => {

        if (order.delivery !== 'completed' || curPosSettings?.type === 'shop' || true) {            
            const cancelOrder = await confirmAction(
                `Are you sure you want to Cancel Order #${order.orderNumber}?`
            );
            if (!cancelOrder) return;

            setCancelling(true);
            setAlertState('info');
            setAlert(`Cancelling Order #${order.orderNumber}. Please wait...`);
            // Long enough to outlast the work. It is replaced when the work ends.
            setAlertTimeout(120000);

            try {
                // The server does the whole cancellation in one step: the
                // order, its table, the stock it shipped (whichever till
                // delivered it) and its revenue (wageserver
                // UserModule/POS/posOps.js, cancelOrder). This till only
                // sends the one change, so stock is never returned twice and
                // the cancellation counts the same on every device.
                const cancelledAt = Date.now();
                const cancelledOrder = {
                    ...order,
                    status: 'cancelled',
                    cancelledBy: companyRecord.emailid,
                    cancelledAt,
                };

                // This device's own copy, so the till shows it at once.
                if (company && companyRecord?.emailid) {
                    await putOrder(company, companyRecord.emailid, cancelledOrder);
                    const prevTable = tables.find((table) => table['wrh'] === wrh);
                    if (prevTable) {
                        await putTable(company, companyRecord.emailid, {
                            ...prevTable,
                            activeTables: (prevTable.activeTables || []).filter((tableOrder) => tableOrder.orderNumber !== order.orderNumber),
                        });
                    }
                }
                setCurrentOrder((curr) =>
                    curr && curr.orderNumber === order.orderNumber
                        ? cancelledOrder
                        : curr
                );

                let outcome = null;
                if (company && companyRecord?.emailid) {
                    const changeId = await queuePendingChange(company, companyRecord.emailid, {
                        entityType: 'order',
                        op: 'update',
                        action: 'cancel',
                        clientId: order.orderNumber,
                        payload: {
                            orderNumber: order.orderNumber,
                            cancelledBy: companyRecord.emailid,
                            cancelledAt,
                            cancellingSession: curSession?.i_d ?? null,
                        },
                        snapshot: order,
                    }, { immediate: true });
                    outcome = getChangeResult(changeId);
                }

                if (outcome?.status === 'applied') {
                    setAlertState('success');
                    setAlert(`Order #${order.orderNumber} cancelled${outcome.message ? `. ${outcome.message}` : ''}`);
                    setAlertTimeout(3000);
                    getProducts(company);
                    getPosOrders({ company, companyRecord });
                    fetchTables(company);
                } else if (outcome?.status === 'conflict') {
                    setAlertState('error');
                    setAlert(outcome.message || `The server kept the cancellation of #${order.orderNumber} for review.`);
                    setAlertTimeout(8000);
                } else {
                    setAlertState('info');
                    setAlert(`Cancellation of #${order.orderNumber} is saved on this device. The server returns its stock and reverses the sale as soon as it receives it.`);
                    setAlertTimeout(8000);
                }

                if (currentOrder?.orderNumber === order.orderNumber) {
                    createNewOrder({
                        i_d: currentOrder.tableId,
                        name: currentOrder.tableName,
                    });
                }

                setCancelling(false);
                setShowOrdersModal(false);
                return;
            } catch (e) {
                setAlertState('error');
                setAlert('Error cancelling order locally');
                setAlertTimeout(3000);
                setCancelling(false);
                return;
            }
        } else {
            setAlertState('error');
            setAlert('Please Cancel Delivery First Before Cancelling Order!');
            setAlertTimeout(3000);
            setCancelling(false);
            return;
        }
    };

    const money = (value) => `₦${Number(value || 0).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
    const STATUS = { pending: ['Not paid', 'warn'], completed: ['Paid', 'good'], cancelled: ['Cancelled', 'bad'], new: ['Not placed', 'info'], edit: ['Being changed', 'info'] }
    const placedBy = (order) => {
        const person = employees.find((emp) => emp.i_d === order.handlerId)
        return person ? `${person.firstName || ''} ${person.lastName || ''}`.trim() || person.i_d : 'Admin'
    }
    const whenOf = (value) => {
        const date = new Date(Number.isFinite(Number(value)) ? Number(value) : value)
        return Number.isNaN(date.getTime()) ? '' : date.toLocaleString()
    }
    const closePanel = () => { if (!cancelling) setShowOrdersModal(false) }
    const shop = curPosSettings?.type === 'shop'
    const list = tableOrders || []
    // Big buttons and a search, so an order is found by touch without scrolling a long list.
    const msOf = (v) => (Number.isFinite(Number(v)) ? Number(v) : new Date(v).getTime() || 0)
    const KINDS = [
        { key: 'all', label: 'All', test: () => true },
        { key: 'pending', label: 'Not paid', test: (o) => o.status === 'pending' },
        { key: 'deliver', label: 'To deliver', test: (o) => o.status !== 'cancelled' && o.delivery !== 'completed' },
        { key: 'completed', label: 'Paid', test: (o) => o.status === 'completed' },
        { key: 'cancelled', label: 'Cancelled', test: (o) => o.status === 'cancelled' },
    ]
    const SORTS = [
        { key: 'new', label: 'Newest first', by: (a, b) => msOf(b.createdAt) - msOf(a.createdAt) },
        { key: 'old', label: 'Oldest first', by: (a, b) => msOf(a.createdAt) - msOf(b.createdAt) },
        { key: 'high', label: 'Highest amount', by: (a, b) => Number(b.totalSales || 0) - Number(a.totalSales || 0) },
        { key: 'low', label: 'Lowest amount', by: (a, b) => Number(a.totalSales || 0) - Number(b.totalSales || 0) },
    ]
    const kind = KINDS.find((k) => k.key === orderKind) || KINDS[0]
    const q = orderQuery.trim().toLowerCase()
    const shown = list
        .filter(kind.test)
        .filter((order) => !q || [order.orderNumber, order.tableName, placedBy(order), order.handlerId, String(order.totalSales ?? '')]
            .some((v) => String(v || '').toLowerCase().includes(q)))
        .sort((SORTS.find((x) => x.key === orderSort) || SORTS[0]).by)

    return (
        <SlideOver
            title={shop ? 'Orders at this till' : 'Orders at this table'}
            subtitle={`${currentOrder?.tableName || ''}${list.length ? `. ${list.length} ${list.length === 1 ? 'order' : 'orders'} in this session` : ''}`}
            wide
            onClose={closePanel}
        >
            {cancelling ? <Notice tone='info'>Cancelling the order. Please wait...</Notice> : null}
            {list.length ? (
                <div className='till-order-tools'>
                    <div className='ux-search'>
                        <IoSearch aria-hidden='true' />
                        <input type='search' className='ux-input' placeholder='Order number, amount or who placed it' aria-label='Search orders' value={orderQuery} onChange={(e) => setOrderQuery(e.target.value)} />
                    </div>
                    <div className='till-strip' role='group' aria-label='Show orders'>
                        {KINDS.map((k) => (
                            <button key={k.key} type='button' className='till-chip' aria-pressed={orderKind === k.key} onClick={() => setOrderKind(k.key)}>
                                {k.label}<span>{list.filter(k.test).length}</span>
                            </button>
                        ))}
                    </div>
                    <div className='till-strip' role='group' aria-label='Order of the list'>
                        {SORTS.map((x) => (
                            <button key={x.key} type='button' className='till-chip' aria-pressed={orderSort === x.key} onClick={() => setOrderSort(x.key)}>{x.label}</button>
                        ))}
                    </div>
                </div>
            ) : null}
            {shown.length ? (
                <Paged rows={shown} label='orders' size={10} resetKey={`${orderKind}|${orderQuery}|${orderSort}`}>
                {(rows) => (
                <div className='till-orders'>
                    {rows.map((order) => {
                        const [statusText, tone] = STATUS[order.status] || [order.status, '']
                        return (
                            <div key={order.i_d || order.orderNumber} className={`till-order is-${order.status}`}>
                                <button type='button' className='till-order-open' onClick={() => handleOrderSelect(order)} aria-label={`Open order #${order.orderNumber}`}>
                                    <strong>Order #{order.orderNumber}</strong>
                                    <span className='till-order-amt'>{money(order.totalSales)}</span>
                                    <span>{order.tableName || `${shop ? 'Till' : 'Table'} ${order.tableId}`}</span>
                                    <span className='till-order-tags'>
                                        <Tag tone={tone}>{statusText}</Tag>
                                        <Tag tone={order.delivery === 'completed' ? 'good' : ''}>Delivery {order.delivery || 'pending'}</Tag>
                                    </span>
                                    <span className='ux-note'>Placed by {placedBy(order)}{whenOf(order.createdAt) ? `, ${whenOf(order.createdAt)}` : ''}</span>
                                </button>
                                <div className='till-order-acts'>
                                    {(companyRecord?.status === 'admin' ||
                                        companyRecord?.permissions.includes(
                                            'edit_pos_order'
                                        )) &&
                                        !['cancelled', 'completed'].includes(
                                            order.status
                                        ) && (
                                            <Button
                                                small
                                                onClick={() => {
                                                    var deliveredQuantity = 0
                                                    order.items.forEach((item) => {
                                                        if (wrhCategories[wrh]?.includes(item.category) && wrh !=='kitchen') {
                                                            deliveredQuantity += Number(item?.deliveredQuantity || 0)
                                                            return Number(item?.deliveredQuantity || 0) > 0
                                                        }
                                                        if (wrhCategories["kitchen"]?.includes(item.category) && curPosSettings?.automateKitchenDelivery) {
                                                            deliveredQuantity += Number(item?.deliveredQuantity || 0)
                                                            return Number(item?.deliveredQuantity || 0) > 0
                                                        }
                                                    })

                                                    if (deliveredQuantity){
                                                        handleCancelDelivery(order, 'edit')
                                                    }

                                                    const orderToEdit = {
                                                        ...(currentOrder?.orderNumber === order.orderNumber ? currentOrder : order),
                                                        status: 'edit'
                                                    }
                                                    handleOrderSelect(orderToEdit, 'edit')
                                                }}
                                            >
                                                Change order
                                            </Button>
                                        )
                                    }
                                    {(companyRecord?.status === 'admin' ||
                                        companyRecord?.permissions.includes(
                                            'cancel_pos_order'
                                        )) &&
                                        !['cancelled', 'completed'].includes(
                                            order.status
                                        ) && (
                                            <Button
                                                small
                                                variant='danger'
                                                disabled={cancelling}
                                                onClick={() => handleCancelOrder(order)}
                                            >
                                                Cancel order
                                            </Button>
                                        )
                                    }
                                    {(companyRecord?.status === 'admin' ||
                                        companyRecord?.permissions.includes(
                                            'cancel_paid_orders'
                                        )) &&
                                        ['completed'].includes(
                                            order.status
                                        ) && (
                                            <Button
                                                small
                                                variant='danger'
                                                disabled={cancelling}
                                                onClick={() => handleCancelOrder(order)}
                                            >
                                                {cancelling ? 'Cancelling...' : 'Cancel paid order'}
                                            </Button>
                                        )
                                    }
                                    {order.status === 'completed' && (companyRecord?.status === 'admin' || (companyRecord?.permissions || []).some((p) => p === 'all' || p === 'process_return'))
                                        ? (() => {
                                            const go = linkTo('returns', { order: order.orderNumber }, 'POS')
                                            return go ? <Button small onClick={go}>Return items</Button> : null
                                        })()
                                        : null}
                                </div>
                            </div>
                        )
                    })}
                </div>
                )}
                </Paged>
            ) : list.length ? (
                <Empty title='No orders match'><Button small onClick={() => { setOrderKind('all'); setOrderQuery('') }}>Show every order</Button></Empty>
            ) : (
                <Empty title={shop ? 'No orders at this till yet' : 'No orders at this table yet'}>Close this and press New order to start one.</Empty>
            )}
        </SlideOver>
    );
};

const POSDashboard = ({
    sessions, allSalesSessions, setAllSalesSessions, profiles, employees, companyRecord, sales, canUpdateSession,
    isLive, liveErrorMessages, sessionEnded, setEndSession, setStartSession, mergeAndPersistOrders, mergeAndPersistSessions,
    setViewSessions, allSessions, setAllSessions, deliverySessions, setDeliverySessions, setAllSessionOrders, setSessionUser, getSessionEnd,
    setWrh, posWrhAccess, allSessionOrders, getSessionSales, curSession,currSessionManager, createSessionManager, stopSessionManager,
    fetchSessionManagers, getLastActiveSessions, fetchSessionsByRange, fetchOrdersByRange, lastActiveSessions,
    setAlertState, setAlert, setAlertTimeout, fetchTables, tables, wrhCategories, glDeepLink, startOnHoldMessage, managerStartMessage,
    managerFromEarlierDay, runManagerRepair, startTodayRepair, say, nameOf, unfinishedIn
}) => {
    const { getPendingSalesDates, fetchServer, server, company, wrhs, formatDateToDefault, settings, posSettings, sessionManagerRequired, sessionManagerStopRequired, getSessionStart, allowBacklogs } = useContext(ContextProvider);

    const canRunSessionManager = companyRecord?.status === 'admin' || companyRecord?.permissions?.includes('manage_session_manager')
    // Admin sessions are hidden from everyone but the Super Admin. This lets
    // someone else see them and end one that is open; starting one stays
    // with the Super Admin.
    const canEndAdminSessions = companyRecord?.status !== 'admin' && (companyRecord?.permissions?.includes('end_admin_sessions') || companyRecord?.permissions?.includes('all'))

    // Devices still holding POS changes the server has not received, and
    // changes it refused. Shown to admins and session runners so a missing
    // sale can be traced to the till that has it.
    const [unsynced, setUnsynced] = useState({ tills: [], refused: [] })
    const seesAllTills = companyRecord?.status === 'admin' || companyRecord?.permissions?.includes('access_pos_sessions') || canRunSessionManager
    const unsyncedAlive = useRef(true)
    const loadUnsynced = async () => {
        const resp = await fetchServer("POST", {}, "pos/outbox/status", server).catch(() => null)
        if (unsyncedAlive.current && resp?.ok) setUnsynced({ tills: resp.tills || [], refused: resp.refused || [] })
    }
    useEffect(() => {
        if (!seesAllTills || !server) return
        unsyncedAlive.current = true
        loadUnsynced()
        const timer = setInterval(loadUnsynced, 30000)
        return () => { unsyncedAlive.current = false; clearInterval(timer) }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [server, company, seesAllTills])

    // For a device that is gone for good. The server keeps what it listed.
    const clearDeviceList = async (till) => {
        if (!await confirmAction(`Clear the ${till.count} change(s) listed for ${till.user}'s device ${till.terminalId}?\n\nDo this only if the device is lost, reset or replaced. If it comes back online, anything still on it is listed again.`)) return
        const resp = await fetchServer("POST", { user: till.user, terminalId: till.terminalId }, "pos/outbox/dismiss", server).catch(() => null)
        setAlertState(resp?.ok ? 'success' : 'error')
        setAlert(resp?.ok ? 'Device list cleared.' : (resp?.mess || 'Could not clear the device list.'))
        setAlertTimeout(4000)
        loadUnsynced()
    }

    // Configured in Settings > General Config > POS Reconciliation, instead of
    // a fixed list, so admins control which locations gate session-end without
    // a code change.
    const posReconciliationSetting = settings.find((setting) => setting.name === 'posReconciliation')
    const reconciliationEnabled = !!posReconciliationSetting?.enabled
    const reconciliationRequiredLocations = countedPlaces(posReconciliationSetting?.locations, settings.find((setting) => setting.name === 'warehouses')?.warehouses)

    // Manual re-run of Settings > Payment Methods > "Automatic Account
    // Clearing", lets an admin re-trigger it from the Session Manager panel
    // if the automatic run (after Session Manager stop / automatic sales
    // posting) failed for some reason, without waiting for the next cycle.
    const [showClearingModal, setShowClearingModal] = useState(false)
    const [clearingPreview, setClearingPreview] = useState([])
    const [clearingPostingDate, setClearingPostingDate] = useState('')
    const [clearingLoading, setClearingLoading] = useState(false)
    // 'day' is the current business day's own money. 'earlier' is whatever is
    // still on the accounts from before it.
    const [clearingScope, setClearingScope] = useState('day')
    // One line per payment method while a clearing is being posted, and after.
    const [clearingSteps, setClearingSteps] = useState([])
    const [clearingFinishedAt, setClearingFinishedAt] = useState(null)
    // What is left from earlier days, checked when the page opens and after every run.
    const [earlierUncleared, setEarlierUncleared] = useState([])
    const [pendingSessions, setPendingSessions] = useState([]);
    const [showReports, setShowReports] = useState(false);
    const [stableSalesSessions, setStableSalesSessions] = useState([]);
    const [activeSessions, setActiveSessions] = useState([])
    const [filteredSessions, setFilteredSessions] = useState(null);
    const [sessionsState, setSessionsState] = useState('general');
    const [peopleQuery, setPeopleQuery] = useState('');
    // Correcting ended sessions: the days to load, and the range shown.
    const dayOf = (value) => {
        const d = new Date(value)
        return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
    }
    const [correctFrom, setCorrectFrom] = useState(() => dayOf(Date.now()))
    const [correctTo, setCorrectTo] = useState(() => dayOf(Date.now()))
    const [correctRange, setCorrectRange] = useState(null)
    const [correctLoading, setCorrectLoading] = useState(false)
    const [peopleShow, setPeopleShow] = useState('all');

    const Navigate = useNavigate()

    // glDeepLink is detected up in the outer PointOfSales component (it has
    // to be, that's what's mounted the instant /pos loads; this
    // POSDashboard component only mounts once "All Sessions" is clicked/
    // viewSesions becomes true, which is too late to catch the query
    // param on a fresh navigation). Once it arrives as a prop, just open
    // View Reports, TransactionReports itself does the date-window/
    // session/order matching via the initialOrderId/initialSessionSourceId/
    // initialDateHint props already wired up below.
    useEffect(() => {
        if (glDeepLink) setShowReports(true)
    }, [glDeepLink])

    useEffect(() => {
        const isAdminUser = companyRecord?.access === 'admin'
        if (!Array.isArray(filteredSessions)) {
            var pendingSessions = allSessions.filter((session) => {
                return (session.employee_id !== (isAdminUser ? companyRecord?.emailid : 'theplantainplanet22@gmail.com') &&
                    session.active && (getSessionEnd(new Date().getTime()) > getSessionEnd(session.start))
                )
            })
            // console.log(curSession)
            setPendingSessions(pendingSessions)
        } else {
            setPendingSessions([])
        }
        // getSessionEnd is remade on every render, so listing it would rerun this
        // each render. The listed values are the real triggers.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [stableSalesSessions, filteredSessions, allSessions, companyRecord?.access, companyRecord?.emailid])

    
    useEffect(() => {
        
        if (allSalesSessions?.length && Array.isArray(allSalesSessions)) {
            setStableSalesSessions(allSalesSessions)
            setActiveSessions(allSalesSessions?.filter((salesSession)=>{return salesSession.active}))
        }
        if (lastActiveSessions?.length && Array.isArray(lastActiveSessions)) {            
            // setStableSalesSessions(lastActiveSessions.filter((session)=>{return session.type === 'sales'}))
            setActiveSessions(lastActiveSessions?.filter((session)=>{return session.active && session.type === 'sales'}))
        }
        // const getSessionsData = async ()=>{
        //     const orderDays = 50 * 24 * 60 * 60 * 1000
        //     const allowedFromDays = Date.now() - orderDays
        //     const ordersResponse = await fetchServer("POST", {
        //         database: company,
        //         collection: "Orders",
        //         prop: {createdAt: {$gte: allowedFromDays}}
        //     }, "getDocsDetails", server); 
        //     if(!ordersResponse.err){
        //         if (Array.isArray(ordersResponse.record)){
        //             mergeAndPersistOrders(ordersResponse.record)
        //         }
        //     }
        // }
        // getSessionsData()
    }, [lastActiveSessions, allSalesSessions])

    useEffect(()=>{
        if (Array.isArray(lastActiveSessions)){
            let activeSessions = lastActiveSessions.filter(s => s.active && getSessionEnd(s.start) <= Date.now())
            let endedCount = (lastActiveSessions.filter(s => s.end))?.length
            // Only where the Session Manager is in use.
            if (sessionManagerRequired && activeSessions.length > 0 && (companyRecord?.status === 'admin' || companyRecord?.permissions?.includes('manage_session_manager'))){
                sayOnce(`over-${activeSessions.map((session) => session.start).sort().join()}`, {
                    tone: 'info',
                    title: 'The business day has ended',
                    message: 'These sessions are past their closing hour and still open.',
                    lists: [{ title: `${activeSessions.length} open session${activeSessions.length === 1 ? '' : 's'}`, lines: sessionLines(activeSessions, nameOf, allSessionOrders || []) }],
                    next: sessionManagerStopRequired ? 'Stop the Session Manager, then end each session.' : 'End each session, then stop the Session Manager.',
                })
            }

            if (sessionManagerRequired && endedCount && endedCount === lastActiveSessions.length && (companyRecord?.status === 'admin' || companyRecord?.permissions?.includes('manage_session_manager'))){
                sayOnce(`ended-${Math.max(...lastActiveSessions.map((session) => Number(session.start) || 0))}`, { tone: 'info', title: 'Every session has been ended', message: 'No session is open now.', next: 'Start the Session Manager when the next business day begins. Sessions can start after that.' })
            }
        }
        // getSessionEnd, setAlert, setAlertState, setAlertTimeout are remade on
        // every render, so listing them would rerun this each render. The listed
        // values are the real triggers.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    },[lastActiveSessions, companyRecord, sessionManagerRequired])

    useEffect(() => {
        (async () => {
            getLastActiveSessions(company, companyRecord)
            const sessionDays = 31 * 24 * 60 * 60 * 1000
            const allowedFromDays1 = Date.now() - sessionDays
            const sessionsResponse = await fetchServer("POST", {
                database: company,
                collection: "POSSessions",
                prop: {
                    type: 'sales',
                    start: { $gte: allowedFromDays1 }
                },
                // Without orders; View Reports fetches them for the dates it shows.
                project: { orders: 0 }
            }, "getDocsDetails", server);
            if (!sessionsResponse.err && Array.isArray(sessionsResponse?.record)) {
                setStableSalesSessions(sessionsResponse.record)
                setActiveSessions((sessionsResponse?.record || []).filter((salesSession)=>{return salesSession.active}))
                mergeAndPersistSessions(sessionsResponse.record)
            }
        })()
        // Runs once when the screen opens; the helpers it calls are remade on every
        // render.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [server])

    // Dry-run first: fetches what WOULD move (method, debit/credit account
    // code+name, amount) without posting anything, so the admin can see
    // exactly what's about to happen before committing to it. Dated to the
    // current active Session Manager's day (matching the automatic trigger
    // after Session Manager stop) rather than "today", this button exists
    // specifically to re-run clearing for the day that manager covers,
    // falling back to today only if no Session Manager is active at all.
    // The business day clearing works on.
    //   Session Manager in use: the day its current (or last) run started.
    //   Session Manager off: today's business day, worked out from the clock
    //   and the POS mode's Session-End Hour. Until that hour passes, it is
    //   still the previous day's business. That is the same rule the rest of
    //   the app uses to decide which day a sale belongs to.
    const clearingBusinessDate = () => formatDateToDefault((sessionManagerRequired && currSessionManager?.start) || getSessionStart(Date.now()))

    const canRunClearing = sessionManagerRequired
        ? (companyRecord?.status === 'admin' || companyRecord?.permissions?.includes('manage_session_manager'))
        : companyRecord?.status === 'admin'

    // Asks what is still on the accounts from before the current business
    // day, so the button for it can say how much, or stay hidden.
    const checkEarlierUncleared = async () => {
        if (!canRunClearing || !server) return
        const resp = await fetchServer("POST", { postingDate: clearingBusinessDate(), dryRun: true, scope: 'earlier' }, "accounting/runPaymentMethodClearing", server).catch(() => null)
        if (resp?.ok) setEarlierUncleared(Array.isArray(resp.results) ? resp.results : [])
    }
    useEffect(() => {
        checkEarlierUncleared()
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [server, company, sessionManagerRequired, currSessionManager?.start, currSessionManager?.end])

    const openClearingPreview = async (scope = 'day') => {
        setClearingLoading(true)
        const previewDate = clearingBusinessDate()
        const resp = await fetchServer("POST", { postingDate: previewDate, dryRun: true, scope }, "accounting/runPaymentMethodClearing", server)
        setClearingLoading(false)
        if (resp?.err || !resp?.ok) {
            setAlertState('error')
            setAlert(resp?.mess || 'Could not preview account clearing.')
            setAlertTimeout(4000)
            return
        }
        setClearingScope(scope)
        setClearingPostingDate(previewDate)
        setClearingPreview(Array.isArray(resp.results) ? resp.results : [])
        setClearingSteps([])
        setClearingFinishedAt(null)
        setShowClearingModal(true)
    }

    // Posts the clearing one payment method at a time, so each one's outcome
    // can be shown as it happens. Each request is worked out again on the
    // server from the ledger as it stands (the preview's amounts are never
    // trusted), and the same sweep asked for twice at the same moment posts
    // once: its identity is the method, the date and its number for the day.
    const confirmClearing = async () => {
        setClearingLoading(true)
        setClearingFinishedAt(null)
        const steps = clearingPreview.map((row) => ({ ...row, state: 'waiting', note: 'Waiting its turn' }))
        setClearingSteps(steps)
        const update = (index, patch) => { steps[index] = { ...steps[index], ...patch }; setClearingSteps([...steps]) }
        for (let index = 0; index < steps.length; index += 1) {
            const row = steps[index]
            update(index, { state: 'posting', note: `Posting: debit ${row.debitAccountCode} ${row.debitAccountName}, credit ${row.creditAccountCode} ${row.creditAccountName}` })
            // eslint-disable-next-line no-await-in-loop
            const resp = await fetchServer("POST", { postingDate: clearingPostingDate, scope: clearingScope, method: row.methodId || row.method }, "accounting/runPaymentMethodClearing", server).catch((error) => ({ err: true, mess: error?.message }))
            const result = (resp?.results || [])[0]
            if (resp?.err || !resp?.ok) update(index, { state: 'failed', note: resp?.mess || 'The server did not answer.' })
            else if (!result) update(index, { state: 'nothing', note: 'Nothing left to clear. It was already at zero when its turn came.' })
            else if (result.error) update(index, { state: 'failed', note: result.error })
            else if (result.created === false) update(index, { state: 'nothing', note: 'Already posted by another run at the same moment. Nothing was posted twice.' })
            else update(index, { state: 'posted', amount: result.amount, postingDate: result.postingDate, note: `Posted ${'₦' + Number(result.amount || 0).toLocaleString()} dated ${result.postingDate}${result.documentNo ? `, journal ${result.documentNo}` : ''}, at ${new Date().toLocaleTimeString()}` })
        }
        setClearingLoading(false)
        setClearingFinishedAt(Date.now())
        const posted = steps.filter((row) => row.state === 'posted')
        const failed = steps.filter((row) => row.state === 'failed')
        setAlertState(failed.length ? 'error' : 'success')
        setAlert(failed.length
            ? `Account clearing finished with ${failed.length} failure${failed.length === 1 ? '' : 's'}. See the list for what went wrong.`
            : (posted.length ? `Account clearing posted (${posted.length} entr${posted.length === 1 ? 'y' : 'ies'}).` : 'Nothing left to clear.'))
        setAlertTimeout(4000)
        checkEarlierUncleared()
    }


    const showPendingSessionAlert = () => {
        say({
            title: 'Earlier sessions have to be ended first',
            message: 'A new session cannot start while sessions from an earlier business day are still open.',
            lists: [
                { title: `${pendingSessions.length} session${pendingSessions.length === 1 ? '' : 's'} still open`, lines: sessionLines(pendingSessions, nameOf, allSessionOrders || []) },
                ...unfinishedIn(pendingSessions),
            ],
            next: 'End each one on this page. Delivery sessions are ended from Delivery, All Sessions.',
        })
    }
    // Said by the page itself each time the sessions refresh, so it is said
    // once and does not come back after being closed.
    const said = useRef(new Set())
    const sayOnce = (key, next) => {
        if (said.current.has(key)) return
        said.current.add(key)
        say(next)
    }
    
    // One row per person who sells, or who still has a session open. The
    // rules for who is listed are the ones the session cards used.
    const peopleRows = (profiles || []).map((profile) => {
        if (!(profile.status !== 'admin' || companyRecord.status === 'admin' || canEndAdminSessions)) return null
        var hasPosSalesAccess = false
        let wrhsPosObj = {}
        let wrhsDeliveryObj = {}
        wrhs.forEach((wrh) => {
            if (!soldFrom(wrh)) return
            wrhsPosObj[wrh.name] = (profile.permissions.includes(`pos_${wrh.name}`) || profile.permissions.includes('all'))
            wrhsDeliveryObj[wrh.name] = (profile.permissions.includes(`delivery_${wrh.name}`) || profile.permissions.includes('all'))
        })
        const userSalesWrhAccess = { ...wrhsPosObj }
        Object.keys(userSalesWrhAccess).forEach((wrh) => {
            if (userSalesWrhAccess[wrh]) {
                hasPosSalesAccess = true
                return
            }
        })
        // Someone with a session still open is listed even without POS
        // permissions (dismissed, or access changed mid-session), so the
        // session can still be ended and the Session Manager is not held up by
        // a session nobody can see.
        const hasOpenSession = (filteredSessions || stableSalesSessions || []).some((session) => session.employee_id === profile.emailid && !session.end)
        if (!((profile?.permissions.includes('pos') && hasPosSalesAccess) || profile?.permissions.includes('all') || hasOpenSession)) return null
        const { firstName, lastName } = ((profile.status === 'admin' && profile.access === 'admin') ? {
            firstName: 'Admin', lastName: ''
        } : (employees.find(employee => { return employee.i_d === profile.emailid }) || { firstName: profile.emailid, lastName: '' }))

        const employeeSessions = (filteredSessions || stableSalesSessions)?.filter(session => {
            return (
                session.employee_id === profile.emailid
            )
        }).sort((a, b) => a.start - b.start)
        var employeeSession = null
        var sessionLive = false
        if (employeeSessions.length > 0) {
            employeeSession = employeeSessions.find((session) => { return !session.end })
            if ([null, undefined].includes(employeeSession)) {
                employeeSession = employeeSessions[employeeSessions.length - 1]
            }
            if (((new Date().getTime()) >= getSessionEnd(employeeSession.start)) || employeeSession.end) {
                sessionLive = false
            } else {
                sessionLive = true
            }
        }
        const none = [null, undefined].includes(employeeSession)
        // Who may not start a session, by the rules the server applies
        // (wageserver POS/posAccess.js). Their open session can still be
        // ended; a new one cannot be started.
        const record = employees.find((employee) => employee.i_d === profile.emailid)
        const dismissedOn = record?.dismissalDate ? String(record.dismissalDate).slice(0, 10) : ''
        const blocked = profile.access === 'admin' ? ''
            : profile.enableLogin === false ? 'Login switched off'
                : (dismissedOn && dismissedOn <= new Date().toISOString().slice(0, 10)) ? `Dismissed on ${dismissedOn}`
                    : !(hasPosSalesAccess || profile?.permissions.includes('all')) ? 'No POS sales point' : ''
        const openNow = !none && !employeeSession.end
        const state = (blocked && !openNow && !Array.isArray(filteredSessions)) ? 'blocked'
            : none ? 'none' : (sessionLive ? 'live' : (employeeSession.end ? 'ended' : 'over'))
        const actionLabel = sessionLive ? 'End Session' : (none ? 'Start Session' : (employeeSession.end ? (Array.isArray(filteredSessions) ? 'End Session' : 'Start Session') : 'End Session'))
        return { profile, firstName, lastName, employeeSession, sessionLive, state, actionLabel, blocked, name: `${firstName} ${lastName}`.trim() }
    }).filter(Boolean)

    // The same rule as View reports: without admin status or backlog access,
    // only the current business day can be opened.
    const backlogFree = companyRecord?.status === 'admin' || allowBacklogs
    const mayCorrect = companyRecord?.status === 'admin' || companyRecord?.permissions?.includes('edit_ended_sessions')
    const showCorrection = async () => {
        let range
        if (backlogFree) {
            const [from, to] = correctFrom <= correctTo ? [correctFrom, correctTo] : [correctTo, correctFrom]
            range = { start: new Date(`${from}T00:00:00`), end: new Date(`${to}T23:59:59.999`) }
        } else {
            range = { start: new Date(getSessionStart(Date.now())), end: new Date(getSessionEnd(Date.now())) }
        }
        setCorrectLoading(true)
        try {
            await Promise.all([
                fetchSessionsByRange(company, companyRecord, range),
                fetchOrdersByRange(company, companyRecord, range),
            ])
            setCorrectRange(range)
        } finally {
            setCorrectLoading(false)
        }
    }
    useEffect(() => {
        if (sessionsState !== 'edit' || !correctRange) return
        const from = correctRange.start.getTime()
        const to = correctRange.end.getTime()
        setFilteredSessions((stableSalesSessions || []).filter((session) => session?.i_d && Number(session.start) >= from && Number(session.start) <= to))
    }, [sessionsState, correctRange, stableSalesSessions])

    const actOn = async ({ profile, employeeSession, sessionLive, state, blocked }) => {
        if (state === 'blocked') {
            say({ title: `${nameOf(profile.emailid)} cannot start a session`, message: `${blocked}.`, next: 'Give them their login and POS access back in Settings, Team Access, then start the session.' })
            return
        }
        const endingOpenSession = !!employeeSession && !employeeSession.end
        if (profile.status !== 'admin' || companyRecord.status === 'admin' || (canEndAdminSessions && endingOpenSession)) {
            var viewModal = true
            const validateUserSession = async () => {
                if (!allSessionOrders.length) {
                    viewModal = false
                    say({ tone: 'info', title: 'Loading the orders', message: 'The orders are needed to check this session and have not loaded on this device yet. They are being fetched now.', next: 'This message changes when they are ready.' })
                    const orderDays = 31 * 24 * 60 * 60 * 1000
                    const allowedFromDays = Date.now() - orderDays
                    const ordersResponse = await fetchServer("POST", {
                        database: company,
                        collection: "Orders",
                        prop: {
                            createdAt: { $gte: allowedFromDays }
                        }
                    }, "getDocsDetails", server);
                    if (ordersResponse.err) {
                        say({ title: 'The orders did not load', message: `Without them this session cannot be checked or ended. ${ordersResponse.mess || ''}`.trim(), next: 'Check the internet connection and press End Session again.' })
                        return
                    } else {
                        if (ordersResponse.record && Array.isArray(ordersResponse.record)) {
                            mergeAndPersistOrders(ordersResponse.record)
                            say({ tone: 'info', title: 'The orders have loaded', message: `${nameOf(profile.emailid)}'s session can be checked now.`, next: 'Press End Session again.' })
                        }
                    }
                } else {
                    if (sessionManagerStopRequired && currSessionManager && currSessionManager?.active) {
                        viewModal = false
                        say({
                            title: 'Stop the Session Manager first',
                            message: `It has been running since ${whenText(currSessionManager.start)}, started by ${nameOf(currSessionManager.startedBy)}. Sessions are ended after it is stopped.`,
                            next: canRunSessionManager ? 'Press Stop under Session Manager on this page, then end the session.' : 'Ask an admin, or someone who runs the Session Manager, to stop it. Then end the session.',
                        })
                        return
                    }
                    const allUserOrders = allSessionOrders.filter((order) => {
                        return ((getSessionEnd(order.sessionId) === getSessionEnd(employeeSession.i_d)) && (order.handlerId === profile.emailid))
                    })
                    const {
                        totalUnattendedSales,
                        totalPendngDeliveries
                    } = getSessionSales(allUserOrders)
                    if (totalUnattendedSales || totalPendngDeliveries) {
                        viewModal = false
                        say(unfinishedOrdersNotice(allUserOrders, nameOf(profile.emailid), nameOf))
                    }
                    // Waited for: the box used to open before this answer
                    // came back, so it never stopped anyone.
                    if (viewModal && reconciliationEnabled && reconciliationRequiredLocations.length) {
                        const allowed = await reconciliationAllowsEnd(
                            { settings, fetchServer, server, formatDateToDefault, session: employeeSession },
                            { isAdmin: companyRecord?.status === 'admin', say },
                        )
                        if (!allowed) viewModal = false
                    }
                }
            }
            if (sessionLive) {
                await validateUserSession()
            } else {
                if (![null, undefined].includes(employeeSession)) {
                    if (!employeeSession.end) {
                        await validateUserSession()
                    }
                }
            }
            if (viewModal) {
                if (sessionLive) {
                    setSessionUser({
                        profile: profile,
                        curSession: employeeSession
                    })
                    setEndSession(true)
                } else {
                    const managerBlock = managerStartMessage(currSessionManager)
                    const canStartSession = !managerBlock
                    setSessionUser({
                        profile: profile,
                    })
                    if ([null, undefined].includes(employeeSession)) {
                        if (pendingSessions.length) {
                            showPendingSessionAlert()
                        } else {
                            if (!Array.isArray(filteredSessions)) {
                                if (canStartSession){
                                    setWrh('')
                                    setStartSession(true)
                                }else{
                                    say({ title: 'The session was not started', message: managerBlock })
                                }
                            }
                        }
                    } else {
                        if (employeeSession.end) {
                            if (pendingSessions.length) {
                                showPendingSessionAlert()
                            } else {
                                if (Array.isArray(filteredSessions)) {
                                    setSessionUser({
                                        profile: profile,
                                        curSession: employeeSession
                                    })
                                    setEndSession(true)
                                } else {
                                    if (!Array.isArray(filteredSessions)) {
                                        if(canStartSession){
                                            setWrh('')
                                            setStartSession(true)
                                        }else{
                                            say({ title: 'The session was not started', message: managerBlock })
                                        }
                                    }
                                }
                            }
                        } else {
                            setSessionUser({
                                profile: profile,
                                curSession: employeeSession
                            })
                            setEndSession(true)
                        }
                    }
                }
            }
        } else {
            say({
                title: 'This is an admin session',
                message: canEndAdminSessions ? 'You can end an admin session while it is open. Only the Super Admin can start one.' : 'Only the Super Admin can start or end it.',
                next: 'Ask the Super Admin to do this.',
            })
        }
    }

    const toggleSessionManager = () => {
        if ((currSessionManager === null || currSessionManager?.end)){
            if (!activeSessions.length){
                if (canUpdateSession){
                    createSessionManager()
                }else{
                    const days = getPendingSalesDates?.(sales) || []
                    const dayList = days.length ? ` Days without posted sales: ${[...days].sort().join(', ')}.` : ''
                    say({ title: 'Earlier sales have to be posted first', message: `Today's Session Manager starts once the sales of the days before it are posted.${dayList}`, next: 'Taking you to Sales, where they are posted automatically.' })
                    window.localStorage.setItem('auto-sales', `Posting the sales of earlier days. Keep this page open until it finishes.${dayList}`)
                    setTimeout(() => {
                        Navigate('/sales')
                    }, 1500)
                }
            }else{
                say({
                    title: 'Sessions have to be ended first',
                    message: 'The Session Manager cannot start while sessions are still open.',
                    lists: [
                        { title: `${activeSessions.length} open session${activeSessions.length === 1 ? '' : 's'}`, lines: sessionLines(activeSessions, nameOf, allSessionOrders || []) },
                        ...unfinishedIn(activeSessions),
                    ],
                    next: 'End each session, then start the Session Manager.',
                })
            }
        }else{
            // A running manager can be stopped with no session open. Where
            // sessions may end before the manager stops (POS Settings), they
            // often all have, and the manager used to be left running for
            // good because Stop asked for an open session first.
            if (managerFromEarlierDay){
                // Stopped now, it would claim to have run over the days after its own.
                say({ title: 'This Session Manager is from an earlier business day', message: `It was started ${whenText(currSessionManager?.start)} by ${nameOf(currSessionManager?.startedBy)}.`, next: 'Stop it from "Session Manager needs putting right" above, at the time that day closed.' })
            }else if (currSessionManager && Array.isArray(activeSessions)){
                stopSessionManager(activeSessions)
            }else{
                say({ tone: 'info', title: 'The sessions are still loading', message: 'The Session Manager can be stopped once the open sessions are known.', next: 'Wait a moment and press Stop again.' })
            }
        }
    }

    const STATE_TAG = { live: 'Live', ended: 'Ended', over: 'Past closing hour', none: 'No session yet', blocked: 'Cannot start' }
    const q = peopleQuery.trim().toLowerCase()
    const shownPeople = peopleRows
        .filter((row) => peopleShow === 'all' || row.state === peopleShow || (peopleShow === 'open' && (row.state === 'live' || row.state === 'over')))
        .filter((row) => !q || `${row.name} ${row.profile.emailid} ${row.employeeSession?.wrh || ''}`.toLowerCase().includes(q))
    const countState = (key) => peopleRows.filter((row) => (key === 'open' ? (row.state === 'live' || row.state === 'over') : row.state === key)).length
    const managerRunning = !(currSessionManager === null || currSessionManager?.end)
    const showsManagerStrip = sessionManagerRequired ? (companyRecord?.status === 'admin' || companyRecord?.permissions?.includes('manage_session_manager')) : companyRecord?.status === 'admin'
    const mayReport = companyRecord?.status === 'admin' || companyRecord?.permissions.includes('export_pos_report')
    const timeText = (value) => (value ? new Date(value).toLocaleString() : '')

    return (
        <main className='ux posx'>
            <SectionHead
                title='POS sessions'
                description={`Start and end each person's session${sessionManagerRequired ? ', and run the Session Manager for the business day' : ''}.`}
                actions={(
                    <>
                        {(companyRecord?.status === 'admin' || companyRecord?.permissions.includes('access_pos_sessions')) && <Button
                            onClick={() => {
                                var wrhAccess = Object.keys(posWrhAccess).filter((wrh) => {
                                    return posWrhAccess[wrh]
                                })
                                setWrh(wrhAccess[0])
                                setViewSessions(false)
                                fetchTables(company)
                            }}
                        >
                            <IoArrowBack /> {posSettings?.posSettings?.find((mode) => mode.active)?.type === 'shop' ? 'Back to the tills' : 'Back to the tables'}
                        </Button>}
                        {mayReport && <Button variant='primary' onClick={() => setShowReports(true)}><IoDocumentTextOutline /> View reports</Button>}
                    </>
                )}
            />
            {!isLive ? <div className='ux-message'><Notice tone='bad' title='Not connected to the server'>{liveErrorMessages ? `${liveErrorMessages}. ` : ''}Sessions shown may be out of date until the connection is back.</Notice></div> : null}
            <div className='ux-stats'>
                <Stat label='Open sessions' value={countState('open')} tone={countState('over') ? 'warn' : ''} note={countState('over') ? `${countState('over')} past the closing hour` : 'Selling now'} onOpen={() => setPeopleShow('open')} openLabel='Show the open sessions' />
                <Stat label='Ended' value={countState('ended')} note='Most recent session ended' onOpen={() => setPeopleShow('ended')} openLabel='Show the ended sessions' />
                <Stat label='No session yet' value={countState('none')} note='Can be started' onOpen={() => setPeopleShow('none')} openLabel='Show who has no session' />
                <Stat label={sessionManagerRequired ? 'Session Manager' : 'This device'} value={sessionManagerRequired ? (managerRunning ? 'Running' : 'Stopped') : (isLive ? 'Online' : 'Offline')} tone={sessionManagerRequired && !managerRunning ? 'warn' : ''} note={sessionManagerRequired && currSessionManager?.start ? `Started ${whenText(currSessionManager.start)}` : (isLive ? (sessionEnded ? 'Your session has ended' : 'Live session') : 'Not connected')} />
            </div>
            {seesAllTills && (
                <UnsyncedDevices
                    tills={unsynced.tills}
                    refused={unsynced.refused}
                    canClear={companyRecord?.status === 'admin'}
                    onClear={clearDeviceList}
                />
            )}
            {sessionManagerRequired && canRunSessionManager && (
                <SessionManagerRepair
                    sessions={lastActiveSessions}
                    onRepair={runManagerRepair}
                    onStartToday={startTodayRepair}
                />
            )}
            {showsManagerStrip && (
                <Card
                    title={sessionManagerRequired ? 'Session Manager and account clearing' : 'Account clearing'}
                    description={sessionManagerRequired
                        ? 'The Session Manager opens and closes the business day. Account clearing moves what each auto-clear payment method received to its receiving account.'
                        : 'Moves what each auto-clear payment method received to its receiving account (Settings > Payment Methods). It shows what it will post first.'}
                    actions={(
                        <>
                            {sessionManagerRequired && <Tag tone={managerRunning ? 'good' : 'warn'}>{managerRunning ? 'Running' : 'Stopped'}</Tag>}
                            {sessionManagerRequired && <Button variant={managerRunning ? 'danger' : 'primary'} onClick={toggleSessionManager}>{managerRunning ? 'Stop the Session Manager' : 'Start the Session Manager'}</Button>}
                            {/* The day's own clearing: once every session has ended, or the
                                Session Manager is stopped (or was never started), or the
                                workspace does not use it. While people are still selling
                                there is more to come, so it waits. */}
                            {(!sessionManagerRequired || !currSessionManager || currSessionManager?.end || !activeSessions?.length) && <Button
                                disabled={clearingLoading}
                                onClick={() => openClearingPreview('day')}
                                title="Moves what each auto-clear payment method received on the current business day to its receiving account (Settings > Payment Methods). Shows what it will post before posting."
                            >
                                {clearingLoading && clearingScope === 'day' ? 'Checking...' : 'Run account clearing'}
                            </Button>}
                            {/* Money still on the accounts from before the current business
                                day. Offered whatever the sessions or the Session Manager are
                                doing, for as long as there is any. */}
                            {earlierUncleared.length > 0 && <Button
                                disabled={clearingLoading}
                                onClick={() => openClearingPreview('earlier')}
                                title='Moves what is still on the auto-clear accounts from earlier days to their receiving accounts. Shows what it will post before posting.'
                            >
                                {`Clear ₦${Math.round(earlierUncleared.reduce((sum, row) => sum + Number(row.amount || 0), 0)).toLocaleString()} left from earlier days`}
                            </Button>}
                        </>
                    )}
                />
            )}
            {showClearingModal && (
                <Dialog
                    wide
                    title={clearingScope === 'earlier' ? `Clear money left from before ${clearingPostingDate}` : `Account clearing for ${clearingPostingDate}`}
                    onClose={() => { if (!clearingLoading) setShowClearingModal(false) }}
                    footer={(
                        <>
                            <Button disabled={clearingLoading} onClick={() => setShowClearingModal(false)}>{clearingFinishedAt ? 'Close' : 'Cancel'}</Button>
                            {!!clearingPreview.length && !clearingFinishedAt && (
                                <Button variant='primary' disabled={clearingLoading} onClick={confirmClearing}>
                                    {clearingLoading ? 'Posting...' : 'Confirm and post'}
                                </Button>
                            )}
                        </>
                    )}
                >
                    {!clearingPreview.length ? (
                        <p>{clearingScope === 'earlier'
                            ? 'Nothing is left from earlier days. Every auto-clear payment method had already been cleared up to the day before.'
                            : `Nothing to clear for ${clearingPostingDate}. No auto-clear payment method has received anything that day that is still on its account, or none are set up (Settings > Payment Methods).`}</p>
                    ) : (
                        <>
                            <p className='ux-note'>
                                {clearingScope === 'earlier'
                                    ? `This moves everything still on each account below from before ${clearingPostingDate}, whenever it came in. One journal entry is posted per payment method, dated the day before, so the figures for ${clearingPostingDate} are left alone.`
                                    : `This moves what each payment method below received on ${clearingPostingDate}. One journal entry is posted per payment method, dated that day.`}
                                {' '}Each entry debits the receiving account and credits the payment method's own account.
                            </p>
                            <div className='ux-table-room'>
                                <table className='ux-table'>
                                    <thead>
                                        <tr>
                                            <th>Payment method</th>
                                            <th>Debit (Dr)</th>
                                            <th>Credit (Cr)</th>
                                            <th className='is-number'>Amount</th>
                                            <th>Progress</th>
                                        </tr>
                                    </thead>
                                    <tbody>
                                        {(clearingSteps.length ? clearingSteps : clearingPreview).map((row, index) => (
                                            <tr key={index}>
                                                <td>{row.method}</td>
                                                <td>{`${row.debitAccountCode} ${row.debitAccountName}`}</td>
                                                <td>{`${row.creditAccountCode} ${row.creditAccountName}`}</td>
                                                <td className='is-number'>{'₦' + Number(row.amount || 0).toLocaleString()}</td>
                                                <td className={row.state === 'failed' ? 'is-bad' : (row.state === 'posted' ? 'is-good' : '')}>
                                                    {row.state ? row.note : 'Not started'}
                                                </td>
                                            </tr>
                                        ))}
                                    </tbody>
                                    <tfoot>
                                        <tr>
                                            <td colSpan={3}><strong>Total</strong></td>
                                            <td className='is-number'><strong>{'₦' + (clearingSteps.length ? clearingSteps : clearingPreview).reduce((sum, row) => sum + Number(row.amount || 0), 0).toLocaleString()}</strong></td>
                                            <td></td>
                                        </tr>
                                    </tfoot>
                                </table>
                            </div>
                            {clearingSteps.length > 0 && (
                                <p role='status' className='till-status-line'>
                                    {clearingFinishedAt
                                        ? `Finished at ${new Date(clearingFinishedAt).toLocaleTimeString()}: ${clearingSteps.filter((row) => row.state === 'posted').length} posted (₦${clearingSteps.filter((row) => row.state === 'posted').reduce((sum, row) => sum + Number(row.amount || 0), 0).toLocaleString()}), ${clearingSteps.filter((row) => row.state === 'nothing').length} with nothing left, ${clearingSteps.filter((row) => row.state === 'failed').length} failed.`
                                        : `Posting ${clearingSteps.filter((row) => ['posted', 'nothing', 'failed'].includes(row.state)).length + 1} of ${clearingSteps.length}. Keep this window open until it finishes.`}
                                </p>
                            )}
                        </>
                    )}
                </Dialog>
            )}
            <Card
                title='People'
                description={sessionsState === 'edit'
                    ? 'Sessions from the days picked below. Press Correct and end again on one to count it again. Switch back to Current sessions when done.'
                    : 'Everyone who sells at a sales point. Start a session before they sell; end it after the money is counted.'}
                actions={(mayReport || mayCorrect) ? (
                    <label className='till-inline'>
                        Sessions shown
                        <select
                            className='ux-input'
                            value={sessionsState}
                            onChange={(e) => {
                                const val = e.target.value
                                setSessionsState(val)
                                if (val === 'general') {
                                    setFilteredSessions(null)
                                    setCorrectRange(null)
                                }
                            }}
                        >
                            <option value={'general'}>Current sessions</option>
                            {/* Correcting changes money already counted; the server allows it to admins and edit_ended_sessions only. */}
                            <option value={'edit'} disabled={!mayCorrect}>{mayCorrect ? 'Correct ended sessions' : 'Correct ended sessions (needs Edit ended sessions)'}</option>
                        </select>
                    </label>
                ) : null}
                flush
            >
                {sessionsState === 'edit' ? (
                    <div className='till-correct'>
                        <div className='till-correct-row'>
                            {backlogFree ? (
                                <>
                                    <Field label='From'>
                                        <input type='date' className='ux-input' value={correctFrom} max={dayOf(Date.now())} onChange={(e) => setCorrectFrom(e.target.value)} />
                                    </Field>
                                    <Field label='To'>
                                        <input type='date' className='ux-input' value={correctTo} max={dayOf(Date.now())} onChange={(e) => setCorrectTo(e.target.value)} />
                                    </Field>
                                </>
                            ) : <p className='ux-note'>Sessions of the current business day. Earlier days need admin status or backlog access.</p>}
                            <Button variant='primary' onClick={showCorrection} disabled={correctLoading}>{correctLoading ? 'Loading the sessions...' : 'Show sessions'}</Button>
                        </div>
                        {correctRange ? (
                            <p className='ux-note'>{`${(filteredSessions || []).length} session${(filteredSessions || []).length === 1 ? '' : 's'} started ${correctRange.start.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })} to ${correctRange.end.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })}. Each person shows their session from these days.`}</p>
                        ) : <p className='ux-note'>Pick the days and press Show sessions. View reports can also pick them, as before.</p>}
                    </div>
                ) : null}
                <div className='till-people-tools'>
                    <SearchBox label='Search by name, ID or sales point' value={peopleQuery} onChange={(e) => setPeopleQuery(e.target.value)} />
                    <div className='till-strip' role='group' aria-label='Show people'>
                        {[['all', 'Everyone', peopleRows.length], ['open', 'Open', countState('open')], ['ended', 'Ended', countState('ended')], ['none', 'No session yet', countState('none')], ['blocked', 'Cannot start', countState('blocked')]].map(([key, label, n]) => (
                            <button key={key} type='button' className='till-chip' aria-pressed={peopleShow === key} onClick={() => setPeopleShow(key)}>{label}<span>{n}</span></button>
                        ))}
                    </div>
                </div>
                {shownPeople.length ? (
                    <Paged rows={shownPeople} label='people' size={20} resetKey={`${peopleShow}|${peopleQuery}`} keepAs='pos-sessions-people'>
                        {(rows) => (
                            <table className='ux-table till-people'>
                                <thead>
                                    <tr><th>Person</th><th>Sales point</th><th>State</th><th>Started</th><th>Ended</th><th><span className='till-sr'>Action</span></th></tr>
                                </thead>
                                <tbody>
                                    {rows.map((row) => {
                                        const stateText = STATE_TAG[row.state]
                                        const session = row.employeeSession
                                        const isEnd = row.actionLabel === 'End Session'
                                        return (
                                            <tr key={row.profile.emailid} className={`till-person is-${row.state}`}>
                                                <td className='till-person-name'>{row.name} ({row.profile.emailid})</td>
                                                <td data-label='Sales point' className='till-person-wrh'>{session?.wrh || '-'}</td>
                                                <td className='till-person-state'><span className={`till-state is-${row.state}`}>{row.state === 'live' ? <span className='till-pulse' aria-hidden='true' /> : null}{stateText}</span></td>
                                                <td data-label='Started' className='till-when'>{session ? timeText(session.start) : '-'}{row.state === 'live' ? <small>running {runningFor(session.start, Date.now())}</small> : null}</td>
                                                <td data-label='Ended' className='till-when'>{session?.end ? timeText(session.end) : '-'}</td>
                                                <td className='till-act'>
                                                    {row.state === 'blocked' ? (
                                                        <span className='till-blocked'>{row.blocked}</span>
                                                    ) : (
                                                        <Button small variant={isEnd ? 'danger' : 'primary'} className={isEnd ? 'till-end-btn' : 'till-go'} onClick={() => actOn(row)}>
                                                            {isEnd ? <IoStopCircleOutline /> : <IoPlayCircleOutline />} {isEnd ? (Array.isArray(filteredSessions) && session?.end ? 'Correct and end again' : 'End session') : 'Start session'}
                                                        </Button>
                                                    )}
                                                </td>
                                            </tr>
                                        )
                                    })}
                                </tbody>
                            </table>
                        )}
                    </Paged>
                ) : (
                    <Empty title={peopleRows.length ? 'Nobody matches' : 'Nobody sells at a sales point yet'}>
                        {peopleRows.length
                            ? <Button small onClick={() => { setPeopleShow('all'); setPeopleQuery('') }}>Show everyone</Button>
                            : 'Give people POS access to a sales point in Settings, then they are listed here.'}
                    </Empty>
                )}
            </Card>
            {showReports && (
                <TransactionReports
                    key={glDeepLink?.asked || 'reports'}
                    type="sales"
                    sessions={stableSalesSessions}
                    setFilteredSessions={(processedData) => {
                        if (sessionsState === 'edit') {
                            setFilteredSessions(processedData)
                        }
                    }}
                    orders={allSessionOrders}
                    tables={tables}
                    employees={employees}
                    onClose={() => setShowReports(false)}
                    wrhCategories={wrhCategories}
                    fetchSessionsByRange={(range) => fetchSessionsByRange(company, companyRecord, range)}
                    fetchOrdersByRange={(range) => fetchOrdersByRange(company, companyRecord, range)}
                    initialOrderId={glDeepLink?.sourceType === 'Orders' ? glDeepLink.sourceId : null}
                    initialSessionSourceId={glDeepLink?.sourceType === 'POSSessions' ? glDeepLink.sourceId : null}
                    initialDateHint={glDeepLink?.postingDate || null}
                    backTo={glDeepLink?.from ? { label: glDeepLink.from, onBack: () => window.history.back() } : null}
                />
            )}
        </main>
    )
}
