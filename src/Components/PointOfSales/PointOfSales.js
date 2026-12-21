import { escapeHtml } from '../../utils/escapeHtml'
import { findUsedReceipt } from '../../Resources/receiptMatch';
import React, { useState, useEffect, useContext, useRef } from 'react';
import { createPortal } from 'react-dom';
import { useNavigate, useLocation } from 'react-router-dom';
import ContextProvider from '../../Resources/ContextProvider';
import './PointOfSales.css';
import { MdShoppingBasket } from 'react-icons/md';
import TransactionReports from '../Shared/TransactionReports/TransactionReports';
import Notify from '../../Resources/Notify/Notify';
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
import { sellsNow, soldFrom } from '../../Resources/locations'
import { confirmAction } from '../../Resources/confirmAction'
import { twoDp } from '../../Resources/twoDp';

// Which locations set in Settings, POS Reconciliation, still have no closing
// stock saved for a session's business day. Asked of the server when the
// session is about to end, so a count saved on another device is seen.
// `unchecked` carries the reason when the server could not be asked.
const reconciliationGap = async ({ settings, fetchServer, server, formatDateToDefault, session }) => {
    const setting = (settings || []).find((entry) => entry.name === 'posReconciliation')
    const required = setting?.enabled ? (setting.locations || []) : []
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
        setAlert, setAlertState, setAlertTimeout, setActionMessage,
        alert, alertState, alertTimeout, actionMessage,
        settings, posWrhAccess, employees,
        profiles, fetchProfiles, getSessionEnd, getSessionStart, formatDateToDefault,
        products, getProducts, getEmployeeName,
        fetchAllSessions, sessions, setSessions, posOrders,
        fetchSessionManagers, sessionManagers, setSessionManagers, sessionManagerRequired,
        getLastActiveSessions, lastActiveSessions, 
        fetchSessionsByRange, fetchOrdersByRange,
        isLive, setIsLive, liveErrorMessages, setLiveErrorMessages,
        allSessions, setAllSessions, tables, setTables, fetchTables,
        salesSessions, allSalesSessions, setAllSalesSessions,
        paymentReceipts, getPosOrders, mergeAndPersistOrders, mergeAndPersistSessions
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
    useEffect(() => {
        const params = new URLSearchParams(location.search)
        const openGlSource = params.get('openGlSource')
        if (!openGlSource) return;
        const [sourceType, sourceId] = openGlSource.split(':')
        if (!['Orders', 'POSSessions'].includes(sourceType)) return;
        setGlDeepLink({ sourceType, sourceId, postingDate: params.get('openGlDate') || '', asked: location.key })
        setViewSessions(true)
        // location.key, so a second link opened from this page is followed too.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [location.key])
    const posContainerRef = useRef(null)
    const orderControllerRef = useRef(null)
    const [hasPosAgentPermissions, setHasPosAgentPermissions] = useState(false)
    const [curPosHandler, setCurPosHandler] = useState('')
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


    // Settings States
    const [uoms, setUoms] = useState([]);
    const [wrhs, setWrhs] = useState([]);
    const [wrh, setWrh] = useState('');
    const [wrhCategories, setWrhCategories] = useState({})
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
        if (tables?.length && sessions !== null && companyRecord?.emailid) {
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
    }, [tables, sessions, companyRecord, setIsLive])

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
    }, [tables, curSession, wrh, employees, curPosHandler, company, companyRecord?.emailid])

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
                        stopSession(curSession, allUserOrders)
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
                ? fetchServer("POST", { database: company, collection: "POSSessions", prop: { employee_id: forUser, type: 'sales', end: { $in: [null, ''] } } }, "getDocsDetails", server).catch(() => null)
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
    const sessionSettlement = (session, sessionOrders, counted) => {
        const { allSales, totalPendingSales, totalCancelledSales, totalCashChange } = getSessionSales(sessionOrders)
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
                expected = Number(openingCash) + Number(allSales[payPoint] || 0) - Number(totalCashChange)
                allSalesAmount += Number(allSales[payPoint] || 0) - Number(totalCashChange)
            } else {
                expected = Number(allSales[payPoint] || 0)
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

    // The unfinished orders of some sessions, as a list for a message.
    const unfinishedIn = (list) => {
        const left = (allSessionOrders || []).filter((order) => isUnfinishedOrder(order) && list.some((session) => (
            order.handlerId === session.employee_id && getSessionEnd(order.sessionId) === getSessionEnd(session.start))))
        return left.length ? [{ title: 'Orders still to be finished', next: 'Delivered orders that are not paid do not stop a session from ending, but they become debt.', lines: orderLines(left, nameOf) }] : []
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
            setEndReview(sessionSettlement(sessionUser.curSession, sessionOrders, countedSales))
            return
        }
        const session = withLatestCount(sessionUser.curSession, (allSalesSessions || []).find((entry) => entry.start === sessionUser.curSession.start))
        const { counts, closingCount } = takeCount(session, countedSales, Object.keys(payPoints), { by: companyRecord?.emailid, at: Date.now() })
        const counted = closingCount ? { ...session, closingCount } : session
        if (closingCount) {
            // Saved before the debt is shown, or a reload would give the try back.
            setLoading(true)
            try {
                // Only the count is sent. The whole session, from a till that
                // had not heard it was ended elsewhere, would open it again.
                await queuePendingChange(company, companyRecord.emailid, {
                    entityType: 'session',
                    op: 'update',
                    clientId: session.start,
                    payload: { start: session.start, closingCount },
                })
                await mergeAndPersistSessions([counted])
            } catch (e) {
                say({ title: 'Your counts were not saved', message: 'The total debt is shown only once your counts are saved. What you typed is still in the boxes.', next: 'Check the internet connection and press Confirm & End Session again.' })
                return
            } finally {
                setLoading(false)
            }
        }
        setSessionUser((user) => (user ? { ...user, curSession: counted } : user))
        setCountedSales(counts)
        setEndReview(sessionSettlement(counted, sessionOrders, counts))
    }

    const stopSession = async (session, sessionOrders) => {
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
            debtDue: netBalance < 0 ? Math.abs(netBalance) : 0,
            unAccountedSales: unAccounted,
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
                totalSales:
                    currentOrder.wrh === 'vip'
                        ? quantityUpdate * Number(item.vipPrice || item.salesPrice)
                        : quantityUpdate * Number(item.salesPrice),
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
            const product = products.find((p) => p.i_d === entry.i_d);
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
                const product = products.find((p) => p.i_d === entry.i_d);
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


    // Update the handleAddItem function to separate selection from adding
    const handleAddItem = (product, quantity = 1) => {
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
            }];
        }

        const updatedOrder = {
            ...currentOrder,
            items: updatedItems,
            totalSales: calculateTotal(updatedItems)
        }
        setCurrentOrder(updatedOrder);
    };

    const handleRemoveItem = (itemId) => {
        const updatedItems = currentOrder.items.filter(item => item.i_d !== itemId);
        setCurrentOrder({
            ...currentOrder,
            items: updatedItems,
            totalSales: calculateTotal(updatedItems)
        });
    };


    const calculateTotal = (items) => {
        if (wrh === 'vip') {
            return items.reduce((sum, item) => sum + ((item.vipPrice || item.salesPrice) * item.quantity), 0);
        }
        return items.reduce((sum, item) => sum + (item.salesPrice * item.quantity), 0);
    };

    const handleOrderSelect = (order, status) => {
        const orderClone = structuredClone({ order });
        const posOrderClone = structuredClone({ order })
        setSelectedProduct(null);   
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

    const printReceipt = (orderData) => {
        const orderEmployee = employees.find((e) => e.i_d === orderData.handlerId);
        const table = orderTables.find((table) => { return table.i_d === orderData.tableId })
        const receiptContent = `
            <div class="receipt">
                <h2>${escapeHtml(companyRecord.name)} Payment Receipt</h2>
                <p>From: ${escapeHtml(table?.name)} (${escapeHtml(orderData.wrh)})</p>
                <p>Order: #${escapeHtml(orderData.orderNumber)}</p>
                <p>Placed By: ${orderEmployee ? `${escapeHtml(orderEmployee.firstName)} ${escapeHtml(orderEmployee.lastName)} (${escapeHtml(orderData.handlerId)})` : 'Admin'}</p>
                <p>Date: ${new Date().toLocaleString()}</p>
                <hr/>
                ${orderData.items.map(item => `
                    <div class="receipt-item">
                        <span>${escapeHtml(item.name)} x ${escapeHtml(item.quantity)}</span>
                        <span>₦${wrh === 'vip' ? ((item.vipPrice || item.salesPrice) * item.quantity).toFixed(2) : (item.salesPrice * item.quantity).toFixed(2)}</span>
                    </div>
                `).join('')}
                <hr/>
                <div class="receipt-total">
                    <p>Subtotal: ₦${(Number(orderData.totalSales || 0) * 0.925).toFixed(2)}</p>
                    <p>Tax: ₦${(Number(orderData.totalSales || 0) * 0.075).toFixed(2)}</p>
                    <p>Total: ₦${(Number(orderData.totalSales || 0) * 1).toFixed(2)}</p>
                    ${Object.keys(orderData.salesPosts).map(payPoint => `
                        ${orderData[payPoint] ? `<p>${escapeHtml(payPoint)}(${payPoint === 'cash' ? 'cash' : escapeHtml(orderData.receipts?.[payPoint])}): ₦${escapeHtml(orderData[payPoint])}</p>` : ''}                    
                    `).join('')}
                    ${orderData.cashChange ? `<p>Change: ₦${escapeHtml(orderData.cashChange)}</p>` : ''}
                    <p>Paid: ₦${escapeHtml(orderData.totalPayment)}</p>
                </div>

                <p>Thank you for your business!</p>
            </div>
        `;

        // Create a hidden iframe
        const iframe = document.createElement('iframe');
        iframe.style.position = 'absolute';
        iframe.style.width = '0';
        iframe.style.height = '0';
        iframe.style.border = 'none';
        document.body.appendChild(iframe);

        // Write your content into it
        iframe.contentDocument.open();
        iframe.contentDocument.write(`
            <html>
                <head>
                    <style>
                        .receipt { font-family: monospace; width: 300px; padding: 20px; }
                        .receipt-item { display: flex; justify-content: space-between; }
                        .receipt-total { margin-top: 20px; }
                    </style>
                </head>
                <body>${receiptContent}</body>
            </html>
        `);
        iframe.contentDocument.close();

        // Print directly from the iframe
        iframe.contentWindow.focus();
        iframe.contentWindow.print();

        // Cleanup
        setTimeout(() => iframe.remove(), 1000);
    };
    
    const printCustomerOrder = (orderData) => {
        const orderEmployee = employees.find((e) => e.i_d === orderData.handlerId);
        const table = orderTables.find((table) => { return table.i_d === orderData.tableId })
        const receiptContent = `
            <div class="receipt">
                <h2>${escapeHtml(companyRecord.name)} Customer Order ${orderData.edited ? '(Edited)' : ''}</h2>
                <p>From: ${escapeHtml(table?.name)} (${escapeHtml(orderData.wrh)})</p>
                <p>Order: #${escapeHtml(orderData.orderNumber)}</p>
                <p>Placed By: ${orderEmployee ? `${escapeHtml(orderEmployee.firstName)} ${escapeHtml(orderEmployee.lastName)} (${escapeHtml(orderData.handlerId)})` : 'Admin'}</p>
                <p>Date: ${new Date().toLocaleString()}</p>
                <hr/>
                ${orderData.items.map(item => `
                    <div class="receipt-item">
                        <span>${escapeHtml(item.name)} x ${escapeHtml(item.quantity)}</span>
                        <span>₦${wrh === 'vip' ? ((item.vipPrice || item.salesPrice) * item.quantity).toFixed(2) : (item.salesPrice * item.quantity).toFixed(2)}</span>
                    </div>
                `).join('')}
                <hr/>
                <div class="receipt-total">
                    <p>Subtotal: ₦${(Number(orderData.totalSales || 0) * 0.925).toFixed(2)}</p>
                    <p>Tax: ₦${(Number(orderData.totalSales || 0) * 0.075).toFixed(2)}</p>
                    <h2>Total: ₦${(Number(orderData.totalSales || 0) * 1).toFixed(2)}</h2>                    
                </div>

                <p>Kindly Pay Only To Company Account. Thank You!</p>
            </div>
        `;

        // Create a hidden iframe
        const iframe = document.createElement('iframe');
        iframe.style.position = 'absolute';
        iframe.style.width = '0';
        iframe.style.height = '0';
        iframe.style.border = 'none';
        document.body.appendChild(iframe);

        // Write your content into it
        iframe.contentDocument.open();
        iframe.contentDocument.write(`
            <html>
                <head>
                    <style>
                        .receipt { font-family: monospace; width: 300px; padding: 20px; }
                        .receipt-item { display: flex; justify-content: space-between; }
                        .receipt-total { margin-top: 20px; }
                    </style>
                </head>
                <body>${receiptContent}</body>
            </html>
        `);
        iframe.contentDocument.close();

        // Print directly from the iframe
        iframe.contentWindow.focus();
        iframe.contentWindow.print();

        // Cleanup
        setTimeout(() => iframe.remove(), 1000);
    };

    const printKitchenOrder = (orderData) => {
        if (
            orderData.items.find((item) => { return wrhCategories['kitchen']?.includes(item.category) })
            && ((orderData.handlerId === (curPosHandler || companyRecord.emailid))
                || companyRecord?.status === 'admin'
                || companyRecord?.permissions?.includes('access_pos_sessions')
            )
        ) {
            const orderEmployee = employees.find((e) => e.i_d === orderData.handlerId);
            const receiptContent = `
                <div class="receipt">
                    <h2>Kitchen Order Slip ${orderData.edited ? '(Edited)' : ''}</h2>
                    <p>Placed By: ${orderEmployee ? `${escapeHtml(orderEmployee.firstName)} ${escapeHtml(orderEmployee.lastName)} (${escapeHtml(orderData.handlerId)})` : 'Admin'}</p>
                    <p>From: Table ${escapeHtml(orderData.tableId)} (${escapeHtml(orderData.wrh)})</p>
                    <p>Order: #${escapeHtml(orderData.orderNumber)}</p>
                    <p>Date: ${new Date(orderData.createdAt).toLocaleString()}</p>
                    <hr/>
                        ${orderData.items.map(item => (
                wrhCategories['kitchen']?.includes(item.category) ? `
                                <div class="receipt-item">
                                    <span>${escapeHtml(item.name)} x ${escapeHtml(item.quantity)}</span>
                                    <span>₦${wrh === 'vip' ? ((item.vipPrice || item.salesPrice) * item.quantity).toFixed(2) : (item.salesPrice * item.quantity).toFixed(2)}</span>
                                </div>` : ''
            )).join('')}
                    <hr/>
                    <div class="receipt-total">
                        <p>Total: ₦${(Number(orderData.items.reduce((sum, item) =>
                sum + (wrhCategories['kitchen']?.includes(item.category)
                    ? Number(item.quantity) * (wrh === 'vip' ? Number(item.vipPrice) : Number(item.salesPrice)) : 0)
                , 0)) || 0).toFixed(2)}</p>                    
                    </div>
                    <p>Printed For Kitchen Use Only!</p>
                </div>
            `;

            // Create a hidden iframe
            const iframe = document.createElement('iframe');
            iframe.style.position = 'absolute';
            iframe.style.width = '0';
            iframe.style.height = '0';
            iframe.style.border = 'none';
            document.body.appendChild(iframe);

            // Write your content into it
            iframe.contentDocument.open();
            iframe.contentDocument.write(`
                <html>
                    <head>
                        <style>
                            .receipt { font-family: monospace; width: 300px; padding: 20px; }
                            .receipt-item { display: flex; justify-content: space-between; }
                            .receipt-total { margin-top: 20px; }
                        </style>
                    </head>
                    <body>${receiptContent}</body>
                </html>
            `);
            iframe.contentDocument.close();

            // Print directly from the iframe
            iframe.contentWindow.focus();
            iframe.contentWindow.print();

            // Cleanup
            setTimeout(() => iframe.remove(), 1000);
        }
    };

    const printBarOrder = (orderData) => {
        if (
            orderData.items.find((item) => { return !wrhCategories['kitchen']?.includes(item.category) })
            && ((orderData.handlerId === (curPosHandler || companyRecord.emailid))
                || companyRecord?.status === 'admin'
                || companyRecord?.permissions?.includes('access_pos_sessions')
            )
        ) { }
        const orderEmployee = employees.find((e) => e.i_d === orderData.handlerId);
        const receiptContent = `
            <div class="receipt">
                <h2>${escapeHtml(orderData.wrh)} - Order Slip For Bars ${orderData.edited ? '(Edited)' : ''}</h2>
                <p>Placed By: ${orderEmployee ? `${escapeHtml(orderEmployee.firstName)} ${escapeHtml(orderEmployee.lastName)} (${escapeHtml(orderData.handlerId)})` : 'Admin'}</p>
                <p>From: Table ${escapeHtml(orderData.tableId)} (${escapeHtml(orderData.wrh)})</p>
                <p>Order: #${escapeHtml(orderData.orderNumber)}</p>
                <p>Date: ${new Date(orderData.createdAt).toLocaleString()}</p>
                <hr/>
                    ${orderData.items.map(item => (
            !wrhCategories['kitchen']?.includes(item.category) ? `
                            <div class="receipt-item">
                                <span>${escapeHtml(item.name)} x ${escapeHtml(item.quantity)}</span>
                                <span>₦${wrh === 'vip' ? ((item.vipPrice || item.salesPrice) * item.quantity).toFixed(2) : (item.salesPrice * item.quantity).toFixed(2)}</span>
                            </div>` : ''
        )).join('')}
                <hr/>
                <div class="receipt-total">
                    <p>Total: ₦${(Number(orderData.items.reduce((sum, item) =>
            sum + (!wrhCategories['kitchen']?.includes(item.category)
                ? (wrh === 'vip' ? (Number(item.quantity) * Number(item.vipPrice || item.salesPrice)) : (Number(item.quantity) * Number(item.salesPrice))) : 0)
            , 0)) || 0).toFixed(2)}</p>                    
                </div>
                <p>Printed For ${escapeHtml(orderData.wrh)} Use Only!</p>
            </div>
        `;

        // Create a hidden iframe
        const iframe = document.createElement('iframe');
        iframe.style.position = 'absolute';
        iframe.style.width = '0';
        iframe.style.height = '0';
        iframe.style.border = 'none';
        document.body.appendChild(iframe);

        // Write your content into it
        iframe.contentDocument.open();
        iframe.contentDocument.write(`
            <html>
                <head>
                    <style>
                        .receipt { font-family: monospace; width: 300px; padding: 20px; }
                        .receipt-item { display: flex; justify-content: space-between; }
                        .receipt-total { margin-top: 20px; }
                    </style>
                </head>
                <body>${receiptContent}</body>
            </html>
        `);
        iframe.contentDocument.close();

        // Print directly from the iframe
        iframe.contentWindow.focus();
        iframe.contentWindow.print();

        // Cleanup
        setTimeout(() => iframe.remove(), 1000);
    };


    // =========================================
    // 7. UI Interaction Handlers
    // =========================================
    const handleKeypadClick = (value) => {
        if (value === 'C') {
            setQuantity('');
        } else if (value === '.') {
            if (!quantity.includes('.')) {
                setQuantity(prev => prev + value);
            }
        } else {
            setQuantity(prev => prev + value);
        }
    };

    const handleKeypadEnter = () => {
        if (selectedProduct && quantity) {
            handleAddItem(selectedProduct, parseFloat(quantity));
            setQuantity('');
            setSelectedProduct(null);
        }
    };


    const handleCategoryFilter = () => {
        if (activeCategory && activeChar) {
            const filtered = products.filter((product) => {
                const productName = product.name.toLowerCase()[0]
                const foundProduct = product.i_d.toLowerCase()?.includes(productSearch.toLowerCase()) || product.barcode?.toLowerCase()?.includes(productSearch.toLowerCase())
                if (!productSearch) {
                    return (
                        product.category === activeCategory && productName === activeChar.toLowerCase()
                    )
                } else {
                    return (
                        product.category === activeCategory && productName === activeChar.toLowerCase() && foundProduct
                    )
                }
            });
            setFilteredProducts(filtered);
        } else if (activeCategory) {
            const filtered = products.filter((product) => {
                const foundProduct = product.i_d.toLowerCase()?.includes(productSearch.toLowerCase()) || product.barcode?.toLowerCase()?.includes(productSearch.toLowerCase())
                return product.category === activeCategory && foundProduct
            });
            setFilteredProducts(filtered);
        } else if (activeChar) {
            const filtered = products.filter((product) => {
                const productName = product.name.toLowerCase()[0]
                const foundProduct = product.i_d.toLowerCase()?.includes(productSearch.toLowerCase()) || product.barcode?.toLowerCase()?.includes(productSearch.toLowerCase())
                return productName === activeChar.toLowerCase() && foundProduct
            });
            setFilteredProducts(filtered);
        } else if (productSearch) {
            const filtered = products.filter((product) => {
                const foundProduct = product.i_d.toLowerCase()?.includes(productSearch.toLowerCase()) || product.barcode?.toLowerCase()?.includes(productSearch.toLowerCase())
                return foundProduct
            });
            setFilteredProducts(filtered);
        } else {
            setFilteredProducts(products);

        }
    };

    // Update the click handler in the products grid to only select the product
    const handleProductClick = (product) => {
        if (!sessionEnded && ['new', 'edit'].includes(currentOrder.status) && product?.salesPrice) {
            setSelectedProduct(product);
            setQuantity(''); // Reset quantity when new product is selected
        }
    };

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
                setWrh('')
                setLoading(true);
                await createSession(sessionUser);
                setLoading(false)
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

        return (
            <>
                {loadSession && (
                    <div className='openingsession' style={{ color: 'white', fontSize: '1.2rem', fontWeight: '600' }}>
                        Loading Session...
                    </div>
                )}
                {startSession && (
                    <div className='openingsession'>
                        <div className="pos-session-entry">
                            <div className="modal-header">
                                <h2>Start Session {
                                    [''].map((args) => {
                                        const userProfile = employees.find((employee) => { return (employee.i_d === ((sessionUser === null) ? curSession?.employee_id : sessionUser.profile.emailid)) })
                                        return (userProfile ? <span key={userProfile.i_d}>{`(${userProfile.firstName})`}</span> : <span>{(curSession === null) ? '' : `(Admin)`}</span>)
                                    })
                                }</h2>
                                {(companyRecord.status === 'admin' || companyRecord.permissions?.includes('access_pos_sessions')) &&
                                    <button
                                        className="close-btn"
                                        onClick={() => {
                                            setStartSession(false)
                                            setSessionUser(null)
                                        }}
                                    >×</button>
                                }
                            </div>
                            <div className="form-group">
                                <div className="entry-row">
                                    <label>Opening Cash</label>
                                    <input
                                        type="number"
                                        value={twoDp(openingCash)}
                                        onChange={(e) => setOpeningCash(parseFloat(e.target.value) || 0)}
                                        disabled={loading}
                                        placeholder="Enter starting cash amount"
                                    />
                                    {Number(openingCash || 0) !== 0 && <button
                                        type="button"
                                        className="pos-opening-cash-clear"
                                        onClick={() => setOpeningCash(0)}
                                        disabled={loading}
                                    >Clear opening cash</button>}
                                </div>
                                <div className="entry-row">
                                    <label>Sales Post</label>
                                    <select
                                        value={wrh}
                                        onChange={(e) => {
                                            setWrh(e.target.value)
                                            window.localStorage.setItem('pos-wrh', e.target.value)
                                        }}
                                        disabled={loading}
                                    >
                                        <option value={''}>Select Sales Post</option>
                                        {sessionUser === null ? wrhs.map((warehouse, index) => (
                                            posWrhAccess[warehouse.name] && sellsNow(warehouse) && warehouse?.productCategories?.length && <option key={index} value={warehouse.name}>
                                                {warehouse.name}
                                            </option>
                                        )) :
                                            posSalesAccess.map((warehouse, index) => (
                                                <option key={index} value={warehouse}>
                                                    {warehouse}
                                                </option>
                                            ))
                                        }
                                    </select>
                                </div>
                            </div>
                            <div className="pos-session-actions">
                                <button
                                    className="pos-session-btn start"
                                    onClick={handleStartSession}
                                    disabled={loading}
                                >
                                    {loading ? 'Starting...' : 'Start Session'}
                                </button>
                            </div>
                        </div>
                    </div>
                )}
                {endSession && (sessionUser?.curSession || curSession) && (
                    <div className='closingsession'>
                        <div className="pos-session-entry pos-end-form">
                            <div className="modal-header">
                                <h2>End Session {
                                    [''].map((args) => {
                                        const userProfile = employees.find((employee) => { return (employee.i_d === ((sessionUser === null) ? curSession?.employee_id : sessionUser.profile.emailid)) })
                                        return (userProfile ? <span key={userProfile.i_d}>{`(${userProfile.firstName})`}</span> : <span>(Admin)</span>)
                                    })
                                }</h2>
                                <button
                                    className="close-btn"
                                    onClick={() => {
                                        setEndSession(false)
                                        setSessionUser(null)
                                        setCountedSales({})
                                        setPosSalesDifference({})
                                        setEndReview(null)
                                    }}
                                >×</button>
                            </div>
                            <div className="form-group">
                                {!seesExpectedSales && <BlindCountFields
                                    payPoints={Object.keys(allSales)}
                                    counted={countedSales}
                                    onChange={handleCountedSalesEntry}
                                    disabled={loading}
                                    locked={countsLocked(sessionUser?.curSession)}
                                />}
                                {seesExpectedSales && <div className="entry-row">
                                    <label>Digital Sales Breakdown</label>
                                    <div className="pos-count-grid">{Object.keys(allSales).map((payPoint) => {
                                        if (payPoint !== 'cash') {
                                            return (
                                                <div key={payPoint}>
                                                    <label style={{ fontSize: '0.75rem', opacity: 0.8 }}>{payPoint.toUpperCase()}</label>
                                                    <div className='session-entry-inputs'>
                                                        <input
                                                            style={{ cursor: 'not-allowed', background: '#f0f4f1' }}
                                                            type="number"
                                                            value={allSales[payPoint] || 0}
                                                            disabled={true}
                                                            readOnly
                                                        />
                                                        <span>→</span>
                                                        <input
                                                            type="number"
                                                            name={payPoint}
                                                            value={twoDp(countedSales[payPoint])}
                                                            placeholder={'Counted'}
                                                            onChange={(e) => handleCountedSalesEntry(e)}
                                                            disabled={loading}
                                                        />
                                                    </div>
                                                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                                                        <span style={{ fontSize: '0.7rem', color: 'var(--pos-ink-soft)' }}>Difference:</span>
                                                        <span style={{ 
                                                            fontWeight: 'bold', 
                                                            color: (posSalesDifference[payPoint] || 0) < 0 ? 'var(--pos-danger)' : 'var(--pos-success)',
                                                            fontSize: '0.9rem'
                                                        }}>
                                                            {posSalesDifference[payPoint] || 0}
                                                        </span>
                                                    </div>
                                                </div>
                                            );
                                        }
                                        return null;
                                    })}</div>
                                </div>}

                                {seesExpectedSales && <div className="entry-row">
                                    <label>Cash Reconciliation</label>
                                    <div className='session-entry-inputs'>
                                        <input
                                            style={{ cursor: 'not-allowed', background: '#f0f4f1' }}
                                            type="number"
                                            value={
                                                ((sessionUser === null) ? curSession.openingCash : sessionUser.curSession.openingCash)
                                                + (allSales['cash'] || 0)
                                                - totalCashChange
                                            }
                                            disabled={true}
                                            readOnly
                                        />
                                        <span>→</span>
                                        <input
                                            type="number"
                                            value={twoDp(countedSales['cash'])}
                                            name='cash'
                                            placeholder={'Counted Cash'}
                                            onChange={(e) => handleCountedSalesEntry(e)}
                                            disabled={loading}
                                        />
                                    </div>
                                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                                        <span style={{ fontSize: '0.7rem', color: 'var(--pos-ink-soft)' }}>Cash Difference:</span>
                                        <span style={{ 
                                            fontWeight: 'bold', 
                                            color: ((posSalesDifference['cash'] || 0) - ((sessionUser === null) ? curSession.openingCash : sessionUser.curSession.openingCash) + totalCashChange) < 0 ? 'var(--pos-danger)' : 'var(--pos-success)',
                                            fontSize: '0.9rem'
                                        }}>
                                            {(posSalesDifference['cash'] || 0) - ((sessionUser === null) ? curSession.openingCash : sessionUser.curSession.openingCash) + totalCashChange}
                                        </span>
                                    </div>
                                </div>}

                                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px' }}>
                                    <div className="entry-row" style={{ padding: '12px' }}>
                                        <label style={{ fontSize: '0.7rem' }}>Opening Cash</label>
                                        <div style={{ fontWeight: 'bold', fontSize: '1.1rem' }}>
                                            {(sessionUser === null) ? curSession.openingCash : sessionUser.curSession.openingCash}
                                        </div>
                                    </div>
                                    <div className="entry-row" style={{ padding: '12px' }}>
                                        <label style={{ fontSize: '0.7rem' }}>Total Change</label>
                                        <div style={{ fontWeight: 'bold', fontSize: '1.1rem' }}>
                                            {totalCashChange}
                                        </div>
                                    </div>
                                </div>

                                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px' }}>
                                    <div className="entry-row" style={{ padding: '12px', borderLeft: '4px solid var(--pos-warning)' }}>
                                        <label style={{ fontSize: '0.7rem' }}>Pending Sales</label>
                                        <div style={{ fontWeight: 'bold' }}>{Number(twoDp(totalPendingSales) || 0).toLocaleString()}</div>
                                    </div>
                                    <div className="entry-row" style={{ padding: '12px', borderLeft: '4px solid var(--pos-danger)' }}>
                                        <label style={{ fontSize: '0.7rem' }}>Cancelled Sales</label>
                                        <div style={{ fontWeight: 'bold' }}>{Number(twoDp(totalCancelledSales) || 0).toLocaleString()}</div>
                                    </div>
                                </div>
                                {Number(totalPendingSales) > 0 && (
                                    <div className="pos-pending-orders">
                                        <h4>Delivered but not paid</h4>
                                        <p>{`₦${Number(totalPendingSales).toLocaleString()} becomes debt if the session is ended now.`}</p>
                                        <button type="button" className="pos-session-btn" onClick={() => say({
                                            tone: 'info',
                                            title: 'Delivered but not paid',
                                            message: 'These become debt if the session is ended now.',
                                            lists: [{ title: 'Orders to be paid', lines: orderLines(allUserOrders.filter((order) => order.status === 'pending' && order.delivery === 'completed'), nameOf) }],
                                            next: 'To clear one, close the End Session box and take its payment from POS Tables.',
                                        })}>View the orders</button>
                                    </div>
                                )}
                                {seesExpectedSales && <CountHistory session={sessionUser?.curSession} nameOf={nameOf} />}
                            </div>
                            <div className="pos-session-actions" style={{ marginTop: '20px' }}>
                                <button
                                    className="pos-session-btn end"
                                    onClick={() => reviewSession(allUserOrders)}
                                    disabled={loading}
                                >
                                    {loading ? 'Ending...' : 'Confirm & End Session'}
                                </button>
                            </div>
                        </div>
                    </div>
                )}
                {endSession && endReview && (
                    <div className='closingsession pos-end-review-overlay'>
                        <div className="pos-session-entry pos-end-review" role="dialog" aria-modal="true" aria-labelledby="pos-end-review-title">
                            <div className="modal-header">
                                <h2 id="pos-end-review-title">Debt from this session</h2>
                            </div>
                            {!seesExpectedSales && <BlindReview
                                debt={endReview.debtDue}
                                locked={countsLocked(sessionUser?.curSession)}
                                loading={loading}
                                onBack={() => setEndReview(null)}
                                onEnd={() => handleEndSession()}
                            />}
                            {seesExpectedSales && <>
                            <p className="pos-end-review-note">Check what this session leaves owing before it is ended. Go back to change a count.</p>
                            <table className="pos-end-review-table">
                                <thead>
                                    <tr><th>Paypoint</th><th>Expected</th><th>Counted</th><th>Difference</th><th>Debt</th></tr>
                                </thead>
                                <tbody>
                                    {endReview.lines.map((line) => (
                                        <tr key={line.payPoint} className={line.debt ? 'owing' : ''}>
                                            <td>{line.payPoint.toUpperCase()}</td>
                                            <td>{naira(line.expected)}</td>
                                            <td>{naira(line.counted)}</td>
                                            <td>{naira(line.difference)}</td>
                                            <td>{line.debt ? naira(line.debt) : '-'}</td>
                                        </tr>
                                    ))}
                                    {Number(endReview.totalPendingSales || 0) > 0 && (
                                        <tr className="owing">
                                            <td colSpan={4}>Sales delivered but not paid</td>
                                            <td>{naira(endReview.totalPendingSales)}</td>
                                        </tr>
                                    )}
                                </tbody>
                                <tfoot>
                                    <tr>
                                        <td colSpan={4}>Debt for this session</td>
                                        <td>{naira(endReview.debtDue)}</td>
                                    </tr>
                                </tfoot>
                            </table>
                            {endReview.unAccounted > 0 && <p className="pos-end-review-note">{naira(endReview.unAccounted)} counted above what was expected is recorded as unaccounted, not set against the debt.</p>}
                            <div className="pos-session-actions pos-end-review-actions">
                                <button type="button" className="pos-session-btn" onClick={() => setEndReview(null)} disabled={loading}>Back to edit</button>
                                <button type="button" className="pos-session-btn end" onClick={() => handleEndSession()} disabled={loading}>{loading ? 'Ending...' : 'End Session'}</button>
                            </div>
                            </>}
                        </div>
                    </div>
                )}
            </>
        )
    }

    // The quantity keypad opens as a pop-up over the till. Inside the order
    // panel it sat under the picked items, so on most screens Enter was out
    // of view until the cashier scrolled. Rendered on document.body so no
    // parent's overflow or transform can clip or shift it.
    const closeKeypad = () => {
        setQuantity('')
        setSelectedProduct(null)
    }
    const renderKeypad = () => createPortal(
        <div className="pos-keypad-overlay" onClick={closeKeypad}>
            <div
                className="pos-keypad-modal"
                role="dialog"
                aria-modal="true"
                aria-label={`Quantity for ${selectedProduct?.name || 'item'}`}
                onClick={(e) => e.stopPropagation()}
            >
                <div className="pos-keypad-head">
                    <div className="pos-keypad-title">
                        <strong>{selectedProduct?.name}</strong>
                        <span>₦{Number(wrh === 'vip' ? (selectedProduct?.vipPrice || selectedProduct?.salesPrice) : selectedProduct?.salesPrice || 0).toLocaleString()} each</span>
                    </div>
                    <button type="button" className="pos-keypad-close" aria-label="Close keypad" onClick={closeKeypad}>×</button>
                </div>
                <div className="pos-keypad-display" aria-live="polite">{quantity || '0'}</div>
                <div className="pos-keypad-grid">
                    {['7', '8', '9', '4', '5', '6', '1', '2', '3', 'C', '0', '.'].map(key => (
                        <button
                            type="button"
                            key={key}
                            className={`pos-keypad-key${key === 'C' ? ' clear' : ''}`}
                            onClick={() => handleKeypadClick(key)}
                        >
                            {key}
                        </button>
                    ))}
                    <button
                        type="button"
                        className="pos-keypad-key enter"
                        onClick={() => handleKeypadEnter()}
                        disabled={!selectedProduct || !quantity}
                    >
                        Enter
                    </button>
                </div>
            </div>
        </div>,
        document.body
    );

    // A physical keyboard or a scanner keypad types into the pop-up too.
    useEffect(() => {
        if (!selectedProduct) return undefined
        const onKey = (e) => {
            if (/^[0-9]$/.test(e.key) || e.key === '.') { e.preventDefault(); handleKeypadClick(e.key) }
            else if (e.key === 'Backspace') { e.preventDefault(); setQuantity((prev) => String(prev || '').slice(0, -1)) }
            else if (e.key === 'Enter') { e.preventDefault(); handleKeypadEnter() }
            else if (e.key === 'Escape') { e.preventDefault(); closeKeypad() }
        }
        window.addEventListener('keydown', onKey)
        return () => window.removeEventListener('keydown', onKey)
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [selectedProduct, quantity])

    const renderOrderScreen = () => (
        <div className="order-screen">
            <div className="order-entry">
                <div className="selected-items">
                    {currentOrder.items.map(item => (
                        <div key={item.id} className="selected-item">
                            <span>{item.name}</span>
                            <span>{twoDp(item.quantity)}</span>
                            <span>₦{wrh === 'vip' ? ((item.vipPrice || item.salesPrice) * item.quantity) : (item.salesPrice * item.quantity)}</span>
                            {['new', 'edit'].includes(currentOrder.status) && <button
                                className="remove-btn"
                                onClick={() => {
                                    if (currentOrder.status === 'new') {
                                        handleRemoveItem(item.i_d)
                                    } else {
                                        if (currentOrder.status === 'edit' && (companyRecord?.access === 'admin' || companyRecord?.permissions?.includes('remove_pos_items'))) {
                                            handleRemoveItem(item.i_d)
                                        }
                                    }
                                }}
                            >
                                ×
                            </button>}
                        </div>
                    ))}
                </div>
                {selectedProduct && renderKeypad()}
                {(currentOrder.status !== 'cancelled' && ['new', 'edit'].includes(currentOrder.status)) && <button
                    className="place-order-btn"
                    onClick={() => {
                        if (currentOrder.status === 'new') {
                            handlePlaceOrder()
                        } else if (currentOrder.status === 'edit') {                                    
                            handleEditOrder()
                        }
                    }}
                    disabled={!currentOrder.items.length || placingOrder || sessionEnded || !curSession.active || curSession.wrh !== wrh}
                >
                    {currentOrder.status === 'new' ? `Place Order` : 'Edit Order'} (₦{currentOrder.totalSales?.toFixed(2)})
                </button>}
                {(currentOrder.status !== 'cancelled' && currentOrder.status === 'pending') && <button
                    className="place-order-btn"
                    onClick={() => setShowPaymentModal(true)}
                    disabled={!currentOrder.totalSales || makingPayment || currentTable?.status === 'unavailable'}
                >
                    Make Payment (₦{currentOrder.totalSales?.toFixed(2)})
                </button>}
                {(currentOrder.status !== 'cancelled' && ((curPosSettings?.type === 'shop' && currentOrder.delivery === 'pending') || (curPosSettings?.type === 'restaurant' && currentOrder?.status !== 'pending')) && !['new', 'edit'].includes(currentOrder.status))
                && (
                    currentOrder.items.filter((item) => {
                        if (wrhCategories[wrh]?.includes(item.category)) {
                            return Number(item?.deliveredQuantity || 0) > 0
                        }
                        return false
                    }).length < currentOrder.items.reduce((sum, item) => { return sum + Number(item.quantity) }, 0)
                ) && <button
                    className="place-order-btn"
                    onClick={() => {
                        var totalItems = 0
                        var deliveredQuantity = 0
                        currentOrder.items.forEach((item) => {
                            if (wrhCategories[wrh]?.includes(item.category)) {
                                totalItems += Number(item.quantity)
                                deliveredQuantity += Number(item?.deliveredQuantity || 0)
                                return Number(item?.deliveredQuantity || 0) > 0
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
                    Place Delivery
                </button>}
                {currentOrder.items.find((item) => { return wrhCategories['kitchen']?.includes(item.category) })
                && ((currentOrder.handlerId === (curPosHandler || companyRecord.emailid))
                    || companyRecord?.status === 'admin'
                    || companyRecord?.permissions?.includes('access_pos_sessions')
                ) && ['pending', 'completed'].includes(currentOrder.status)
                && curPosSettings?.type === 'restaurant' && <button
                    className="place-order-btn"
                    onClick={() => printKitchenOrder(currentOrder)}
                    disabled={!currentOrder.items.length}
                >
                    Print For Kitchen
                </button>}
                {currentOrder.items.find((item) => { return !wrhCategories['kitchen']?.includes(item.category) })
                && ((currentOrder.handlerId === (curPosHandler || companyRecord.emailid))
                    || companyRecord?.status === 'admin'
                    || companyRecord?.permissions?.includes('access_pos_sessions')
                ) && ['pending', 'completed'].includes(currentOrder.status)
                && curPosSettings?.type === 'restaurant' && <button
                    className="place-order-btn"
                    onClick={() => printBarOrder(currentOrder)}
                    disabled={!currentOrder.items.length}
                >
                    Print For Bar
                </button>}
                {currentOrder.items?.length > 0
                && ((currentOrder.handlerId === (curPosHandler || companyRecord.emailid))
                    || companyRecord?.status === 'admin'
                    || companyRecord?.permissions?.includes('access_pos_sessions')
                ) && ['pending', 'completed'].includes(currentOrder.status)
                && curPosSettings?.type === 'restaurant' && <button
                    className="place-order-btn"
                    onClick={() => printCustomerOrder(currentOrder)}
                    disabled={!currentOrder.items.length}
                >
                    Print Customer Order
                </button>}
            </div>
            <div className="products-panel">
                <div className="categories-bar">
                    <input className='product-finder' placeholder='Enter ID / Barcode' value={productSearch} onChange={(e) => { setProductSearch(e.target.value) }} />
                    <button
                        className={`category-btn ${!activeCategory ? 'active' : ''}`}
                        onClick={() => setActiveCategory(null)}
                    >
                        All
                    </button>
                    {categories.map(category => (
                        <button
                            key={category.code}
                            className={`category-btn ${activeCategory === category.code ? 'active' : ''}`}
                            onClick={() => setActiveCategory(category.code)}
                        >
                            {category.name}
                        </button>
                    ))}
                </div>
                <div className='categories-bar'>
                    <button
                        className={`category-btn ${!activeChar ? 'active' : ''}`}
                        onClick={() => setActiveChar(null)}
                    >
                        All
                    </button>
                    {['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H', 'I', 'J', 'K', 'L', 'M', 'N', 'O', 'P', 'Q', 'R', 'S', 'T', 'U', 'V', 'W', 'X', 'Y', 'Z'].map((char) => {
                        return (
                            <button
                                key={char}
                                className={`category-btn ${activeChar === char ? 'active' : ''}`}
                                onClick={() => setActiveChar(char)}
                            >
                                {char}
                            </button>
                        )
                    })}
                </div>
                <div className="products-grid">
                    {filteredProducts.filter((pr)=>pr.type === 'goods').map(product => (
                        <div
                            key={product.i_d}
                            className={`product-card ${selectedProduct?.i_d === product.i_d ? 'active' : ''}`}
                            onClick={() => handleProductClick(product)}
                        >
                            <div className="product-icon">
                                {getProductImageUrl(product) ? (
                                    <img
                                        src={getProductImageUrl(product)}
                                        alt={product.name}
                                        className="product-thumb-img"
                                    />
                                ) : (
                                    <MdShoppingBasket />
                                )}
                            </div>
                            <div className="product-name">{product.name}</div>
                            <div className="product-price">₦{wrh === 'vip' ? (product.vipPrice || product.salesPrice) : product.salesPrice}</div>
                        </div>
                    ))}
                </div>
            </div>
        </div>
    );

    const [currentTime, setCurrentTime] = useState(new Date());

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

    const renderScreen = () => {
        switch (activeScreen) {
            case 'home':
                return (
                    <>

                        <div className='pos-wh-cover' onClick={(e) => {
                            const name = e.target.getAttribute('name')
                            if (name) {
                                setWrh(name)
                                window.localStorage.setItem('pos-wrh', name)
                            }
                        }}>
                            {
                                wrhs.map((wh, id) => {
                                    if (wh.productCategories?.length && (curSession?.wrh === wh.name || (sellsNow(wh) && (companyRecord?.status === 'admin' || companyRecord?.permissions.includes('access_pos_sessions'))))) {
                                        return (posWrhAccess[wh.name] && <div key={id} className={'slprwh ' + (wrh === wh.name ? 'slprwh-clicked' : '')} name={wh.name}>{wh.name}</div>)
                                    }
                                    return undefined
                                })
                            }

                            {
                                <div className={'live-nav'}>
                                    {
                                        <div className={'live-nav'}>
                                            {<button
                                                className="action-btn"
                                                onClick={handleSyncOfflinePOS}
                                                disabled={isSyncing}
                                            >
                                                {isSyncing ? 'Syncing...' : 'Sync()'}
                                            </button>}
                                        </div>

                                    }
                                    {(companyRecord?.status === 'admin' || companyRecord?.permissions.includes('access_pos_sessions')) && <button
                                        className="action-btn"
                                        onClick={() => setViewSessions(true)}
                                    >
                                        All Sessions
                                    </button>}
                                    <span className={isLive ? (sessionEnded ? "session-ended" : "live-state") : "error-state"}>{isLive ? (sessionEnded ? 'Session Ended' : 'Live Session') : liveErrorMessages}</span>
                                </div>

                            }

                        </div>
                        <div className="pos-time-display">
                            <div>Session: {new Date(curSession?.start).toLocaleDateString('en-US', { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' })}</div>
                            <p></p>
                            <div>Date: {currentTime.toLocaleDateString('en-US', { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' })}</div>
                            <div className="time">{formatTime(currentTime)}</div>
                            {hasPosAgentPermissions ?
                                <div style={{ fontWeight: 'bold' }}>Handler:
                                    <select
                                        className='forminp'
                                        name='email'
                                        type='text'
                                        placeholder='Select POS Handler'
                                        value={curPosHandler}
                                        onChange={(e)=>{
                                            setCurPosHandler(e.target.value) 
                                            fetchTables(company)
                                        }}
                                    >
                                        <option value={''}>
                                            {companyRecord?.access === 'admin' ? 'Super Admin' : getEmployeeName(companyRecord?.emailid)}
                                        </option>
                                        {employees.map((employee, index) => {
                                            const profile = profiles.find((profile) => { return profile.emailid === employee.i_d })
                                            if (!employee.dismissalDate && !(employee.i_d === companyRecord?.emailid) && profile?.permissions?.includes(`pos_${wrh}`)) {
                                                return (
                                                    <option key={index} value={employee.i_d}>
                                                        {employee.firstName} {employee.lastName} {`(${employee.i_d})`}
                                                    </option>
                                                )
                                            }
                                            return undefined
                                        })}
                                    </select>
                                </div>
                                : <div style={{ fontWeight: 'bold' }}>Handler: {companyRecord?.access === 'admin' ? 'Super Admin' : getEmployeeName(companyRecord?.emailid)}</div>
                            }
                        </div>
                        <div className="pos-tables-layout">
                            {curPosSettings?.type === 'restaurant' && <div
                                className="add-table-box"
                                onClick={handleAddTableClick}
                            >
                                <div className="plus-icon">+</div>
                                <div className="add-text">Add Table</div>
                            </div>}
                            {[...orderTables]
                                .sort((a, b) => {
                                    const numA = parseInt(a.name.replace(/[^0-9]/g, ''));
                                    const numB = parseInt(b.name.replace(/[^0-9]/g, ''));
                                    return numA - numB;
                                })
                                .map(table => (
                                    <div
                                        key={table.i_d}
                                        className={`pos-table ${table.status}`}
                                        onClick={() => handleTableSelect(table)}
                                    >
                                        {table.name}
                                        {table.activeOrders > 0 && (
                                            <div className={table.status === 'available' ? "order-count" : "order-count table-unavailable"}>
                                                {table.activeOrders}
                                            </div>
                                        )}
                                        {table.activeOrders > 0 && (
                                            <div className="table-user">
                                                {`${table.tableUser.firstName} ${table.tableUser.lastName}`}
                                            </div>
                                        )}
                                    </div>
                                ))}
                        </div>
                    </>
                );

            case 'order':
                return renderOrderScreen();

            default:
                return null;
        }
    };

    // =========================================
    // 9. Modal Components
    // =========================================
    const TableModal = () => (
        <div className="modal-overlay">
            <div className="modal-content">
                <div className="modal-header">
                    <h3>Create New Table</h3>
                </div>

                <div className="form-group">
                    <label>Table Name</label>
                    <input
                        type="text"
                        value={newTableData.name}
                        onChange={(e) => setNewTableData({ ...newTableData, name: e.target.value })}
                    />
                </div>
                <div className="form-group">
                    <label>Capacity</label>
                    <input
                        type="number"
                        value={twoDp(newTableData.capacity)}
                        onChange={(e) => setNewTableData({ ...newTableData, capacity: e.target.value })}
                    />
                </div>
                <div className="modal-actions">
                    <button className="modal-btn cancel" onClick={() => setShowNewTableModal(false)}>
                        Cancel
                    </button>
                    <button className="modal-btn save" onClick={handleCreateTable}>
                        Create Table
                    </button>
                </div>
            </div>
        </div>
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
        <div className="pos-container" ref={posContainerRef}>
            <SessionNotice notice={notice} onClose={() => setNotice(null)} />
            {startOnHoldMessage && <div className="pos-start-on-hold" role="alert">{startOnHoldMessage}</div>}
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
                <div className="pos-main-shell">
                    {activeScreen === 'order' && (
                        <div className="pos-mini-header">
                            <div className="header-info">
                                <span className="table-name">{currentOrder.tableName}</span>
                                {currentOrder.orderNumber && (
                                    <span className="order-number">#{currentOrder.orderNumber}</span>
                                )}
                                {
                                    <span className={isLive ? (sessionEnded ? "session-ended" : "live-state") : "error-state"}>{isLive ? (sessionEnded ? 'Session Ended' : 'Live Session') : liveErrorMessages}</span>
                                }
                            </div>
                            <div className="header-actions">
                                <button
                                    className="action-btn"
                                    disabled={placingOrder || makingPayment || currentTable?.status === 'unavailable'}
                                    onClick={() => createNewOrder(currentTable)}
                                >
                                    New Order
                                </button>
                                <button
                                    className="action-btn"
                                    disabled={placingOrder || makingPayment}
                                    onClick={() => {
                                        handleTableSelect(currentTable, 'auto')
                                        setShowOrdersModal(true)
                                    }}
                                >
                                    All Orders
                                </button>
                                <button
                                    name="prevTable"
                                    className='action-btn'
                                    onClick={
                                        (e)=>{
                                            if (curPosSettings?.type === 'restaurant'){
                                                switchTable(e)
                                            }else{
                                                switchOrder(e)
                                            }
                                        }
                                    }
                                >
                                    {'<'}
                                </button>
                                <span style={{ margin: "auto" }}>{'.'}</span>
                                <button
                                    name="nextTable"
                                    className='action-btn'
                                    onClick={
                                        (e)=>{
                                            if (curPosSettings?.type === 'restaurant'){
                                                switchTable(e)
                                            }else{
                                                switchOrder(e)
                                            }
                                        }
                                    }
                                >
                                    {'>'}
                                </button>
                                <button
                                    className="action-btn"
                                    disabled={placingOrder || makingPayment}
                                    onClick={() => {
                                        setTableOrders([])
                                        setActiveScreen('home')
                                        setCurrentTable(null)
                                        setCurrentOrder(null)
                                        setPlacingOrder(false)
                                        setMakingPayment(false)
                                    }}
                                >
                                    Back to Tables
                                </button>
                            </div>
                        </div>
                    )}
                    <div className="pos-content">
                        {renderScreen()}
                    </div>
                    {showNewTableModal && <TableModal />}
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
                            setAlert={setAlert}
                            setAlertState={setAlertState}
                            setAlertTimeout={setAlertTimeout}
                            setActionMessage={setActionMessage}
                            alert={alert}
                            alertTimeout={alertTimeout}
                            alertState={alertState}
                            actionMessage={actionMessage}
                            companyRecord={companyRecord}
                        />}
                </div>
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
    payPoints, setAlertState, setAlert, setAlertTimeout, setActionMessage, alert, alertState, alertTimeout, actionMessage,
    paymentReceipts
}) => {
    const [paymentSum, setPaymentSum] = useState(0)
    const [cashAmount, setCashAmount] = useState(0)
    const [loading, setLoading] = useState(false)
    const [receipts, setReceipts] = useState({})

    useEffect(() => {
        var paymentAmount = 0
        Object.keys(paymentDetails).forEach((payPoint) => {
            paymentAmount += Number(paymentDetails[payPoint].amount || 0)
        })
        setPaymentSum(paymentAmount)
    }, [paymentDetails])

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
        var payPointsWithNoReceipts = []
        if (!paymentDetails['cash'].amount || (Number(paymentDetails['cash'].amount || 0) < Number(currentOrder.totalSales || 0))) {
            Object.keys(paymentDetails).forEach((payPoint) => {
                if (payPoint !== 'cash') {
                    if (Number(paymentDetails[payPoint].amount) > 0 && !paymentDetails[payPoint]['receipt']) {
                        payPointsWithNoReceipts.push(payPoint.toUpperCase())
                    }
                }
            })
        }
        if (!payPointsWithNoReceipts.length) {
            const { isReceiptsAvailable, voidReceipts } = confirmReceiptsAvailable(receipts)
            if (isReceiptsAvailable) {
                if (Number(currentOrder.totalSales) > paymentSum) {
                    const remainingDifference = Number(currentOrder.totalSales) - paymentSum
                    setAlertState('error')
                    setAlert(`Insufficient payment amount. Remaining ${Number(remainingDifference).toLocaleString()}!`)
                    setAlertTimeout(3000)
                } else if ((Number(currentOrder.totalSales) < (paymentSum - (Number(paymentDetails['cash'].change))))) {
                    setAlertState('error')
                    setAlert(`Payment Amount is greater than Total Sales. Total amount remaining should be 0.00`)
                    setAlertTimeout(3000)
                } else {
                    var actmess = ''
                    Object.keys(paymentDetails).forEach((payPoint, index)=>{
                        if (paymentDetails[payPoint]?.amount){
                            if (index) {
                                actmess += ', '
                            }
                            actmess += `${payPoint.toUpperCase()}: ${Number(paymentDetails[payPoint].amount).toLocaleString()}`
                        }
                    })
                    setAlertState('info')
                    setActionMessage('Confirm Payment')
                    setAlert(`Please Confirm That The Following Payment Details Are Correct: ${actmess}`)
                    setAlertTimeout(10000)
                }
            } else {
                setAlertState('error');
                setAlert(`Receipt Number Already Used for the Following Pay Points: ${voidReceipts.join(', ')}!`);
                setAlertTimeout(3000)
            }
        } else {
            var errmess = ''
            payPointsWithNoReceipts.forEach((payPoint, index) => {
                if (!index) {
                    errmess += String(payPoint)
                } else {
                    if (index === payPointsWithNoReceipts.length - 1) {
                        errmess += ' and ' + String(payPoint)
                    } else {
                        errmess += ', ' + String(payPoint)
                    }
                }
            })
            console.log('no receipt number.')
            setAlertState('error')
            setAlert(`Please Enter Receipt Number for the following Pay Points: ${errmess} !`)
            setAlertTimeout(3000)
        }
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

    return (
        <div className="modal-overlay">
            {actionMessage && <Notify
                notifyMessage={alert}
                notifyState={alertState}
                timeout={alertTimeout}
                actionMessage={actionMessage}
                cancel={() => {
                    setLoading(false)
                }}
                action={async () => {
                    // setActionMessage('')
                    setLoading(true)
                    await handlePayment()
                    setPaymentDetails(defaultPaymentDetails)
                    setLoading(false)
                }}
            />}
            <div className="modal-content payment-modal">
                <div className="modal-header">
                    <h3>Payment</h3>
                    <button disabled={loading} onClick={() => setShowPaymentModal(false)}>×</button>
                </div>
                <div className="payment-methods">
                    {Object.keys(payPoints).map((payMethod) => {
                        if (!['moniepoint1', 'moniepoint3'].includes(payMethod)) {
                            return (
                                <button
                                    key={payMethod}
                                    className={`payment-method-btn ${method === payMethod ? 'active' : ''}`}
                                    disabled={paymentDetails['cash'].amount}
                                    onClick={() => {
                                        setMethod(payMethod)
                                        if (payMethod === 'cash') {
                                            setCashAmount(currentOrder.totalSales - paymentSum)
                                        } else {
                                            setCashAmount(0)
                                        }
                                    }}
                                >
                                    {payMethod.toUpperCase()}
                                </button>
                            )
                        }
                        return undefined
                    })}
                </div>
                <div className="form-group">
                    <label>Total Amount Remaining: ₦{(currentOrder.totalSales - paymentSum).toFixed(2)}</label>
                </div>
                <div className="form-group">
                    <label>Payment Amount:</label>
                    <input
                        type="number"
                        name='amount'
                        value={twoDp(paymentDetails[method].amount)}
                        onChange={(e) => handleAmountChange(e)}
                        placeholder="Enter amount"
                    />
                </div>
                {method === 'cash' && amount && (
                    <div className="form-group">
                        <label>Change: ₦{Number(paymentDetails[method].change).toFixed(2)}</label>
                    </div>
                )}
                {method !== 'cash' && Number(paymentDetails[method].amount) > 0 && (
                    <div className="form-group">
                        <label>Receipt No:</label>
                        <input
                            type="text"
                            name='receipt'
                            value={paymentDetails[method].receipt}
                            onChange={(e) => handleAmountChange(e)}
                            placeholder="Enter Receipt No"
                        />
                    </div>
                )}
                {Number(paymentDetails[method].amount) > 0 && (
                    <div className="form-group">
                        <label>Payment Post:</label>
                        <select
                            type="text"
                            name='salesPost'
                            value={paymentDetails[method]['salesPost']}
                            onChange={(e) => handleAmountChange(e)}
                            disabled={true}
                            readOnly
                        >
                            <option value=''>Payment Post</option>
                            <option value='multiple'>{'multiple'}</option>
                            <option value={wrh}>{wrh}</option>
                            <option value={'kitchen'}>{'kitchen'}</option>
                        </select>
                    </div>
                )}

                <div className="modal-actions">
                    <button
                        className="modal-btn cancel"
                        diabled={loading}
                        onClick={() => {
                            setPaymentDetails({ ...payPoints })
                            setShowPaymentModal(false)
                        }}
                    >
                        Cancel
                    </button>
                    <button
                        disabled={loading}
                        className="modal-btn save"
                        onClick={validatePayment}
                    >
                        Complete Payment
                    </button>
                </div>
            </div>
        </div>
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

    return (
        <div className="modal-overlay">
            <div className="modal-content orders-modal">
                <div className="modal-header">
                    <h3>All Orders</h3>
                    {cancelling && <span className='live-state' role='status'>Cancelling order. Please wait...</span>}
                    <button
                        disabled={cancelling}
                        onClick={() => setShowOrdersModal(false)}
                    >
                        ×
                    </button>
                </div>
                <div className="orders-list">
                    {tableOrders?.map((order) => (
                        <div
                            key={order.i_d}
                            className={`order-card ${order.status}`}
                        >
                            <div onClick={() => handleOrderSelect(order)}>
                                <div>Order: #{order.orderNumber}</div>
                                <div>Table: {order.tableId}</div>
                                <div>Total: ₦{order.totalSales}</div>
                                <div>Status: {order.status}</div>
                                <div>Delivery: {order.delivery || 'pending'}</div>
                                <div>
                                    Placed By:{' '}
                                    {employees.find(
                                        (emp) => emp.i_d === order.handlerId
                                    )?.firstName || 'Admin'}
                                </div>
                                <div>
                                    {new Date(order.createdAt).toLocaleString()}
                                </div>
                            </div>
                            {(companyRecord?.status === 'admin' ||
                                companyRecord?.permissions.includes(
                                    'edit_pos_order'
                                )) &&
                                !['cancelled', 'completed'].includes(
                                    order.status
                                ) && (
                                    <button
                                        className="edit-order-btn"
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
                                        title="Edit Order"
                                    >
                                        Edit
                                    </button>
                                )
                            }
                            {(companyRecord?.status === 'admin' ||
                                companyRecord?.permissions.includes(
                                    'cancel_pos_order'
                                )) &&
                                !['cancelled', 'completed'].includes(
                                    order.status
                                ) && (
                                    <button
                                        disabled={cancelling}
                                        className="cancel-order-btn"
                                        onClick={() => handleCancelOrder(order)}
                                        title="Cancel Order"
                                    >
                                        🗑️
                                    </button>
                                )
                            }
                            {(companyRecord?.status === 'admin' ||
                                companyRecord?.permissions.includes(
                                    'cancel_paid_orders'
                                )) &&
                                ['completed'].includes(
                                    order.status
                                ) && (
                                    <button
                                        disabled={cancelling}
                                        className="edit-order-btn"
                                        onClick={() => handleCancelOrder(order)}
                                        title="Cancel Order"
                                    >
                                        {cancelling ? 'Cancelling...' : 'Cancel Order'}
                                    </button>
                                )
                            }
                        </div>
                    ))}
                </div>
            </div>
        </div>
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
    const { getPendingSalesDates, fetchServer, server, company, wrhs, formatDateToDefault, settings, sessionManagerRequired, sessionManagerStopRequired, getSessionStart } = useContext(ContextProvider);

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
    const reconciliationRequiredLocations = posReconciliationSetting?.locations || []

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
                }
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
    
    return (
        <>
            <div className='pos-session-board'>
                <div className='pos-session-board-nav'>
                    <div className={'live-nav'}>
                        {(companyRecord?.status === 'admin' || companyRecord?.permissions.includes('export_pos_report')) && <select
                            className="action-btn"
                            value={sessionsState}
                            onChange={(e) => {
                                const val = e.target.value
                                setSessionsState(val)
                                if (val === 'general') {
                                    setFilteredSessions(null)
                                }
                            }}
                            disabled={!companyRecord?.status === 'admin' && !companyRecord?.permissions.includes('edit_ended_sessions')}
                        >
                            <option value={'general'}>General</option>
                            <option value={'edit'}>Edit</option>
                        </select>}
                        {(companyRecord?.status === 'admin' || companyRecord?.permissions.includes('export_pos_report')) && <button
                            className="action-btn"
                            onClick={() => setShowReports(true)}
                        >
                            View Reports
                        </button>}
                        {(companyRecord?.status === 'admin' || companyRecord?.permissions.includes('access_pos_sessions')) && <button
                            className="action-btn"
                            onClick={() => {
                                var wrhAccess = Object.keys(posWrhAccess).filter((wrh) => {
                                    return posWrhAccess[wrh]
                                })
                                setWrh(wrhAccess[0])
                                setViewSessions(false)
                                fetchTables(company)
                            }}
                        >
                            POS Tables
                        </button>}
                        <span
                            className={isLive ? (sessionEnded ? "session-ended" : "live-state") : "error-state"}>
                            {isLive ? (sessionEnded ? 'Session Ended' : 'Live Session') : liveErrorMessages}
                        </span>
                    </div>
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
                <div className='pos-session-board-view'>
                    {(sessionManagerRequired ? (companyRecord?.status === 'admin' || companyRecord?.permissions?.includes('manage_session_manager')) : companyRecord?.status === 'admin') && <div className='pos-session-manager-panel'>
                        <label className='pos-session-manager-label'>{sessionManagerRequired ? 'Session Manager' : 'Account Clearing'}</label>
                        {sessionManagerRequired && <div 
                            className='pos-session-manager-toggle'
                            onClick={()=>{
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
                                    // A running manager can be stopped with no
                                    // session open. Where sessions may end before
                                    // the manager stops (POS Settings), they often
                                    // all have, and the manager used to be left
                                    // running for good because Stop asked for an
                                    // open session first.
                                    if (managerFromEarlierDay){
                                        // Stopped now, it would claim to have run
                                        // over the days after its own.
                                        say({ title: 'This Session Manager is from an earlier business day', message: `It was started ${whenText(currSessionManager?.start)} by ${nameOf(currSessionManager?.startedBy)}.`, next: 'Stop it from "Session Manager needs putting right" above, at the time that day closed.' })
                                    }else if (currSessionManager && Array.isArray(activeSessions)){
                                        stopSessionManager(activeSessions)
                                    }else{
                                        say({ tone: 'info', title: 'The sessions are still loading', message: 'The Session Manager can be stopped once the open sessions are known.', next: 'Wait a moment and press Stop again.' })
                                    }
                                }
                            }}
                        >
                            {((currSessionManager === null || currSessionManager?.end)) ? 'Start' : 'Stop'}
                        </div>}
                        {/* Only once there's an actual stopped Session Manager to clear
                            for, clearing sweeps that manager's own day (still its
                            `start` date even after stopping), so there's nothing
                            meaningful to run while it's still active or before one has
                            ever been started. */}
                        {/* The day's own clearing: once every session has ended, or the
                            Session Manager is stopped (or was never started), or
                            the workspace does not use it. While people are still
                            selling there is more to come, so it waits. */}
                        {(!sessionManagerRequired || !currSessionManager || currSessionManager?.end || !activeSessions?.length) && <button
                            className='pos-session-board-btn'
                            style={{ marginTop: '12px' }}
                            disabled={clearingLoading}
                            onClick={() => openClearingPreview('day')}
                            title="Moves what each auto-clear payment method received on the current business day to its receiving account (Settings > Payment Methods). Shows what it will post before posting."
                        >
                            {clearingLoading && clearingScope === 'day' ? 'Checking...' : 'Run Account Clearing'}
                        </button>}
                        {/* Money still on the accounts from before the current
                            business day. Offered whatever the sessions or the
                            Session Manager are doing, for as long as there is any. */}
                        {earlierUncleared.length > 0 && <button
                            className='pos-session-board-btn'
                            style={{ marginTop: '12px' }}
                            disabled={clearingLoading}
                            onClick={() => openClearingPreview('earlier')}
                            title='Moves what is still on the auto-clear accounts from earlier days to their receiving accounts. Shows what it will post before posting.'
                        >
                            {`Clear ₦${Math.round(earlierUncleared.reduce((sum, row) => sum + Number(row.amount || 0), 0)).toLocaleString()} left from earlier days`}
                        </button>}
                    </div>}
                    {showClearingModal && (
                        <div className='closingsession' onClick={() => { if (!clearingLoading) setShowClearingModal(false) }}>
                            <div className='modal-content' onClick={(e) => e.stopPropagation()}>
                                <div className='modal-header'>
                                    <h2>{clearingScope === 'earlier' ? `Clear money left from before ${clearingPostingDate}` : `Account Clearing (${clearingPostingDate})`}</h2>
                                    <button className='close-btn' disabled={clearingLoading} onClick={() => setShowClearingModal(false)}>×</button>
                                </div>
                                {!clearingPreview.length ? (
                                    <p>{clearingScope === 'earlier'
                                        ? 'Nothing is left from earlier days. Every auto-clear payment method had already been cleared up to the day before.'
                                        : `Nothing to clear for ${clearingPostingDate}. No auto-clear payment method has received anything that day that is still on its account, or none are set up (Settings > Payment Methods).`}</p>
                                ) : (
                                    <>
                                        <p>
                                            {clearingScope === 'earlier'
                                                ? `This moves everything still on each account below from before ${clearingPostingDate}, whenever it came in. One journal entry is posted per payment method, dated the day before, so the figures for ${clearingPostingDate} are left alone.`
                                                : `This moves what each payment method below received on ${clearingPostingDate}. One journal entry is posted per payment method, dated that day.`}
                                            {' '}Each entry debits the receiving account and credits the payment method's own account.
                                        </p>
                                        <div style={{ overflowX: 'auto' }}>
                                            <table className='dd-table'>
                                                <thead>
                                                    <tr>
                                                        <th>Payment Method</th>
                                                        <th>Debit (Dr)</th>
                                                        <th>Credit (Cr)</th>
                                                        <th>Amount</th>
                                                        <th>Progress</th>
                                                    </tr>
                                                </thead>
                                                <tbody>
                                                    {(clearingSteps.length ? clearingSteps : clearingPreview).map((row, index) => (
                                                        <tr key={index}>
                                                            <td>{row.method}</td>
                                                            <td>{`${row.debitAccountCode} - ${row.debitAccountName}`}</td>
                                                            <td>{`${row.creditAccountCode} - ${row.creditAccountName}`}</td>
                                                            <td>{'₦' + Number(row.amount || 0).toLocaleString()}</td>
                                                            <td style={{ color: row.state === 'failed' ? '#b91c1c' : (row.state === 'posted' ? '#15803d' : undefined), fontWeight: row.state === 'posting' ? 700 : undefined }}>
                                                                {row.state ? row.note : 'Not started'}
                                                            </td>
                                                        </tr>
                                                    ))}
                                                    <tr>
                                                        <td colSpan={3}><strong>Total</strong></td>
                                                        <td><strong>{'₦' + (clearingSteps.length ? clearingSteps : clearingPreview).reduce((sum, row) => sum + Number(row.amount || 0), 0).toLocaleString()}</strong></td>
                                                        <td></td>
                                                    </tr>
                                                </tbody>
                                            </table>
                                        </div>
                                        {clearingSteps.length > 0 && (
                                            <p role='status' style={{ marginTop: '12px', fontWeight: 600 }}>
                                                {clearingFinishedAt
                                                    ? `Finished at ${new Date(clearingFinishedAt).toLocaleTimeString()}: ${clearingSteps.filter((row) => row.state === 'posted').length} posted (₦${clearingSteps.filter((row) => row.state === 'posted').reduce((sum, row) => sum + Number(row.amount || 0), 0).toLocaleString()}), ${clearingSteps.filter((row) => row.state === 'nothing').length} with nothing left, ${clearingSteps.filter((row) => row.state === 'failed').length} failed.`
                                                    : `Posting ${clearingSteps.filter((row) => ['posted', 'nothing', 'failed'].includes(row.state)).length + 1} of ${clearingSteps.length}. Keep this window open until it finishes.`}
                                            </p>
                                        )}
                                    </>
                                )}
                                <div style={{ display: 'flex', gap: '10px', marginTop: '20px' }}>
                                    <button className='pos-session-board-btn' disabled={clearingLoading} onClick={() => setShowClearingModal(false)}>{clearingFinishedAt ? 'Close' : 'Cancel'}</button>
                                    {!!clearingPreview.length && !clearingFinishedAt && (
                                        <button className='pos-session-board-btn' disabled={clearingLoading} onClick={confirmClearing}>
                                            {clearingLoading ? 'Posting...' : 'Confirm & Post'}
                                        </button>
                                    )}
                                </div>
                            </div>
                        </div>
                    )}
                    <div className='pos-session-card-list' style={{ display: 'flex', flexWrap: 'wrap' }}>
                        {profiles?.map((profile) => {
                            if (profile.status !== 'admin' || companyRecord.status === 'admin' || canEndAdminSessions) {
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
                                // Someone with a session still open is listed even
                                // without POS permissions (dismissed, or access
                                // changed mid-session), so the session can still be
                                // ended and the Session Manager is not held up by
                                // a session nobody can see.
                                const hasOpenSession = (filteredSessions || stableSalesSessions || []).some((session) => session.employee_id === profile.emailid && !session.end)
                                if ((profile?.permissions.includes('pos') && hasPosSalesAccess) || profile?.permissions.includes('all') || hasOpenSession) {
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
                                    return (
                                        <div className='pos-session-card' key={profile.emailid}>
                                            <span className='pos-session-card-name'>{`${firstName} ${lastName} ${employeeSession ? `(${employeeSession.wrh})` : ''}`}</span>
                                            <span className='pos-session-card-time'>{([null, undefined].includes(employeeSession)) ? 'No Sessions' : (sessionLive ? `Started: ${new Date(employeeSession.start).toLocaleString()}` : (employeeSession.end ? `Ended: ${new Date(employeeSession.end).toLocaleString()}` : `Started: ${new Date(employeeSession.start).toLocaleString()}`))}</span>
                                            <div>
                                                <h4 className='pos-session-card-status'>{([null, undefined].includes(employeeSession)) ? 'No Sessions' : (sessionLive ? 'Session Live' : 'Session Ended')}</h4>
                                                <div
                                                    className='pos-session-card-action'
                                                    onClick={async () => {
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
                                                                    // Waited for: the box used to open before this
                                                                    // answer came back, so it never stopped anyone.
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
                                                    }}
                                                >{sessionLive ? 'End Session' : ([null, undefined].includes(employeeSession) ? 'Start Session' : (employeeSession.end ? (Array.isArray(filteredSessions) ? 'End Session' : 'Start Session') : 'End Session'))}</div>
                                            </div>
                                        </div>
                                    )
                                }
                            }
                            return undefined
                        })}
                    </div>
                </div>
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
                        fetchSessionsByRange = {(range)=>{
                            fetchSessionsByRange(company, companyRecord, range)
                        }}
                        fetchOrdersByRange = {(range)=>{
                            fetchOrdersByRange(company, companyRecord, range)
                        }}
                        initialOrderId={glDeepLink?.sourceType === 'Orders' ? glDeepLink.sourceId : null}
                        initialSessionSourceId={glDeepLink?.sourceType === 'POSSessions' ? glDeepLink.sourceId : null}
                        initialDateHint={glDeepLink?.postingDate || null}
                    />
                )}
            </div>
        </>
    )
}
