import './Delivery.css'

import React, { useState, useEffect, useContext, useRef } from 'react';
import { useLocation } from 'react-router-dom';
import ContextProvider from '../../Resources/ContextProvider';
import '../PointOfSales/PointOfSales.css'
import SessionNotice from '../Shared/SessionNotice/SessionNotice'
import { namesFrom, orderLines, sessionLines, humanise } from '../../Resources/sessionNotices'
import TransactionReports from '../Shared/TransactionReports/TransactionReports';
import {
    loadDeliverySnapshot,
    saveDeliverySnapshot,
    loadPendingChanges,
    loadAllOrders,
    loadAllTables,
    loadAllSessionsLocal,
    putOrder,
    putTable,
    putSession,
    putInventoryTransactions,
} from '../../Resources/offlineDb';
// queuePendingChange here is submitChange: written to this device's queue,
// then sent at once (see offlineSync.js). Order changes carry an action and
// the full order, so the server can rebuild an order that never reached it.
import { syncPendingChanges, submitChange as queuePendingChange, getChangeResult } from '../../Resources/offlineSync';
import { businessDayOf, deliveryBusinessFields } from '../../Resources/businessDay';
import { getTerminalId, generateClientTxnId } from '../../Resources/clientTxnId';
import { uploadFile, UPLOAD_ACCEPT } from '../../Resources/ClientServerAPIConn/API/fileCrudApi';
import { exportReconciliationExcel, exportReconciliationPDF } from '../../utils/reconciliationExport';
import ReconciliationReview from './ReconciliationReview';
import './Reconciliation.css';
import { confirmAction } from '../../Resources/confirmAction'
import { sellsNow, soldFrom } from '../../Resources/locations'
import { twoDp } from '../../Resources/twoDp';

const Delivery = () => {
    // =========================================
    // 1. Context and State Management
    // =========================================
    const {
        storePath, intervalPeriod, posSettings, paymentMethods,
        fetchServer, server, company, companyRecord,
        setAlert, setAlertState, setAlertTimeout, settings, deliveryWrhAccess, employees,
        profiles, fetchProfiles, getProductsWithStock,
        products, setProducts, getProducts, getEmployeeName,
        fetchTables, tables, setTables, fetchSessions, fetchAllSessions, posOrders, getPosOrders,
        getSessionEnd, getSessionStart, allSessions, setAllSessions, isLive, setIsLive, liveErrorMessages, setLiveErrorMessages,
        deliverySessions, allDeliverySessions, setAllDeliverySessions, setDeliverySessions,
        mergeAndPersistOrders, mergeAndPersistSessions,
    } = useContext(ContextProvider);

    // Core States
    const [loading, setLoading] = useState(false);
    const [isSyncing, setIsSyncing] = useState(false);
    const [activeScreen, setActiveScreen] = useState('home');
    const [orderTables, setOrderTables] = useState([]);
    const [currentTable, setCurrentTable] = useState(null)
    const [categories, setCategories] = useState([]);
    const [, setOpeningCash] = useState(0);
    const [, setCountedSales] = useState({})
    const [, setPosSalesDifference] = useState({})
    const [countedStockList, setCountedStockList] = useState([])
    const [productAdd, setProductAdd] = useState(false)
    const [reviewOpen, setReviewOpen] = useState(false)
    const [reviewDeepLink, setReviewDeepLink] = useState(null)
    // Deep-link from the General Ledger table (Journals module): every
    // POSSessions-sourced GL entry is an inventory shortage charge/recovery
    // (deriveInventoryShortageRecoveryEntries), so it belongs here, not on
    // the live POS terminal. This outer component mounts the instant
    // /delivery loads, so detection lives here, it opens the reconciliation
    // review directly (it isn't gated behind another screen the way
    // POSDashboard is on /pos) and hands the target down so it can select
    // the right posting date and expand the location holding the matching
    // employee's shortage charge.
    const deepLinkLocation = useLocation()
    useEffect(() => {
        const params = new URLSearchParams(deepLinkLocation.search)
        // Other pages send people here to count stock (a purchase whose
        // opening stock is below zero, for one). The server still checks
        // reconcile_inventory when the count is posted.
        if (params.get('open') === 'reconcile' && (companyRecord?.status === 'admin' || companyRecord?.permissions?.includes('reconcile_inventory'))) {
            setProductAdd(true)
            return;
        }
        const openGlSource = params.get('openGlSource')
        if (!openGlSource) return;
        const [sourceType] = openGlSource.split(':')
        if (sourceType !== 'POSSessions') return;
        setReviewDeepLink({
            postingDate: params.get('openGlDate') || '',
            employeeId: params.get('openGlHandler') || '',
        })
        setReviewOpen(true)
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [])
    const [addingProducts, setAddingProducts] = useState(false)
    const [startSession, setStartSession] = useState(false);
    const [endSession, setEndSession] = useState(false);
    // What is stopping a session from opening or closing (SessionNotice).
    const [notice, setNotice] = useState(null);
    const say = (next) => {
        setAlert('')
        setAlertState(null)
        setNotice({ ...next, at: Date.now() })
    }
    const nameOf = namesFrom(employees)
    // The server can refuse a start or an end this device already shows as done.
    const sayIfRefused = async (changeId, what) => {
        const answer = getChangeResult(await changeId)
        if (answer?.status !== 'rejected') return
        say({
            title: `The server refused this: the delivery session was not ${what}`,
            message: humanise(answer.message, nameOf),
            next: 'Do what it asks, then try again. If the session still looks wrong here, reload the page.',
        })
    }
    const [sessions, setSessions] = useState(null)
    const [sessionEnded, setSessionEnded] = useState(false);
    const [curSession, setCurrSession] = useState(null);
    const [sessionUser, setSessionUser] = useState(null);
    const [viewSesions, setViewSessions] = useState(false);
    const [loadSession, setLoadSession] = useState(true);
    const posContainerRef = useRef(null)
    const orderControllerRef = useRef(null)
    useEffect(() => {
        storePath('delivery')
        document.title = 'Delivery | Enterprise Compute Central' 
    }, [storePath])

    // =========================================
    // 1a. Offline snapshot hydration (read from local, then server refresh)
    // =========================================

    // Order States
    const [currentOrder, setCurrentOrder] = useState(null);
    const [posCurrentOrder, setPosCurrentOrder] = useState(null);
    const [allSessionOrders, setAllSessionOrders] = useState([])
    const [allOrders, setAllOrders] = useState([]);
    const [tableOrders, setTableOrders] = useState([]);
    const [cancelling, setCancelling] = useState(false)
    const [, setDeliveryCompleted] = useState(false)

    // Product States
    const [selectedProduct, setSelectedProduct] = useState(null);
    const [activeCategory] = useState(null);
    const [, setFilteredProducts] = useState([]);
    const [quantity, setQuantity] = useState('');
    const [, setPostCount] = useState(0)

    // Modal States
    const [showNewTableModal, setShowNewTableModal] = useState(false);

    // Form States
    const [newTableData, setNewTableData] = useState({
        name: '',
        capacity: '',
        status: 'available'
    });
    const [placingOrder, setPlacingOrder] = useState(false)
    const [makingPayment, setMakingPayment] = useState(false)
    const paymentDetail = {
        amount: '',
        change: '',
        receipt: '',
    }
    const paymentDetailClone = structuredClone({ paymentDetail })
    // Only payment methods assigned to Product Sales in Settings are offered
    // here as checkout payment points (this is the delivery-terminal
    // counterpart of PointOfSales.js's checkout, same category).
    const [payPoints] = useState(paymentMethods.filter((method) => !Array.isArray(method.modules) || method.modules.includes('productSales')).reduce((acc, method) => {
        acc[method.name] = { ...paymentDetailClone.paymentDetail };
        return acc;
    }, {}));
    const [paymentDetails] = useState({ ...structuredClone({ payPoints }).payPoints });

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

    useEffect(() => {
        if (!company || !companyRecord?.emailid) return;

        let cancelled = false;
        (async () => {
            const snap = await loadDeliverySnapshot(company, companyRecord.emailid);
            if (!snap || cancelled) return;

            try {
                const {
                    // deliverySessions: snapSessions,
                    // curSession: snapCurSession,
                    // allOrders: snapAllOrders,
                    // orderTables: snapOrderTables,
                    allSessions: snapAllSessions,
                    tables: snapTables,
                    allSessionOrders: snapAllOrders,
                    products: snapProducts,
                } = snap;

                // if (Array.isArray(snapSessions)) {
                //     setDeliverySessions(snapSessions);
                // }
                // if (Array.isArray(snapAllSessions)) {
                //     setAllDeliverySessions(snapAllSessions)
                // }
                // if (Array.isArray(snapTables)) {
                //     setTables(snapTables);
                // }
                // if (snapCurSession) {
                //     setCurrSession(snapCurSession);
                // }
                // if (Array.isArray(snapOrderTables) && !orderTables.length) {
                //     setOrderTables(snapOrderTables);
                // }
                if (Array.isArray(snapAllOrders)) {
                    setAllSessionOrders(snapAllOrders);
                }
                if (Array.isArray(snapProducts) && !products.length) {
                    setProducts(snapProducts);
                }

                // Also mirror snapshot into entity stores so Offline Debug panel sees data immediately
                if (company && companyRecord?.emailid) {
                    if (Array.isArray(snapAllSessions)) {
                        for (const s of snapAllSessions) {
                            await putSession(company, companyRecord.emailid, s);
                        }
                    }
                    if (Array.isArray(snapTables)) {
                        for (const t of snapTables) {
                            await putTable(company, companyRecord.emailid, t);
                        }
                    }
                    if (Array.isArray(snapAllOrders)) {
                        for (const o of snapAllOrders) {
                            await putOrder(company, companyRecord.emailid, o);
                        }
                    }
                }
            } catch (e) {
                // Fail silently; server fetch will still run.
                console.warn('Delivery snapshot hydrate failed', e);
            }
        })();


        return () => {
            cancelled = true;
        };
        // Restores the saved snapshot once per user and workspace; products.length
        // only stops it overwriting a list that already loaded.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [company, companyRecord?.emailid, setProducts]);

    // Hydrate orders, sessions, and tables from IndexedDB on mount
    useEffect(() => {
        if (!company || !companyRecord?.emailid) return;

        (async () => {
            try {
                const [orders, sessionsLocal, tablesLocal] = await Promise.all([
                    loadAllOrders(company, companyRecord.emailid),
                    loadAllSessionsLocal(company, companyRecord.emailid),
                    loadAllTables(company, companyRecord.emailid),
                ]);

                if (Array.isArray(orders) && orders?.length) {
                    setAllSessionOrders(orders);
                }

                if (Array.isArray(sessionsLocal) && sessionsLocal.length) {
                    const localDeliverySessions = sessionsLocal.filter(s => s.type === 'delivery');
                    setAllDeliverySessions(localDeliverySessions);
                    setAllSessions(localDeliverySessions);

                    const localCurDeliverySessions = localDeliverySessions.filter(s => s.employee_id === companyRecord?.emailid)
                    setDeliverySessions(localCurDeliverySessions);

                    // Immediately derive curSession from locally cached sales sessions
                    // UpdateSessionState(localSalesSessions, false);
                }

                if (Array.isArray(tablesLocal) && tablesLocal.length) {
                    setTables(tablesLocal);
                }
            } catch (e) {
                console.warn('POS hydrateFromIndexedDb failed', e);
            }
        })();
    }, [company, companyRecord?.emailid, setAllDeliverySessions, setAllSessions, setDeliverySessions, setTables]);

    useEffect(() => {
        loadTableData()
        if (window.localStorage.getItem('pos-wrh')) {
            setWrh(window.localStorage.getItem('pos-wrh'))
        } else {
            if (curSession) {
                setWrh(curSession.wrh || Object.keys(deliveryWrhAccess)[0])
            }
        }
        // Loads when the values listed change. The helpers and records it passes
        // along are remade or refreshed often; listing them would repeat the load
        // each time.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [curSession])

    useEffect(() => {
        handleCategoryFilter();
        // handleCategoryFilter is remade on every render, so listing it would rerun
        // this each render. The listed values are the real triggers.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [activeCategory, products]);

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
        if (Array.isArray(deliverySessions)) {
            setSessions(deliverySessions)
            const syncToIndexDB = async () => {
                try {
                    const pending = await loadPendingChanges(company, companyRecord.emailid);
                    const pendingSessionIds = new Set(pending.filter(c => c.entityType === 'session').map(c => (c.clientId || c.payload?.start)).filter(Boolean));
                    for (const s of deliverySessions) {
                        if (s && s.start != null && !pendingSessionIds.has(s.start)) {
                            await putSession(company, companyRecord.emailid, s);
                        }
                    }
                } catch (e) {
                    console.warn('Delivery: sync sessions to IndexedDB failed', e);
                }
            }
            syncToIndexDB()
        }
    }, [deliverySessions, company, companyRecord?.emailid])

    useEffect(() => {
        if (tables?.length && sessions !== null && companyRecord?.emailid) {
            if (sessions.length) {
                setIsLive(true)
                setLoadSession(false)
                UpdateSessionState(sessions, false)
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

    const refreshDeliveryTables = async () => {
        const cmp_val = window.localStorage.getItem('sessn-cmp')
        if (!cmp_val) return;
        try {
            await fetchTables(cmp_val)
        } catch (e) { }
    }

    const storedCompany = window.localStorage.getItem('sessn-cmp')
    useEffect(() => {
        var cmp_val = window.localStorage.getItem('sessn-cmp')
        fetchTables(cmp_val)
        const intervalId = setInterval(() => { refreshDeliveryTables(); }, 300000)
        return () => clearInterval(intervalId);
        // fetchTables, refreshDeliveryTables are remade on every render, so listing
        // them would rerun this each render. The listed values are the real
        // triggers.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [storedCompany])

    const refreshDeliveryData = async () => {
        const cmp_val = window.localStorage.getItem('sessn-cmp')
        if (!cmp_val) return;
        try {
            await Promise.all([
                getProducts(cmp_val),
                loadInitialData(),
                getPosOrders({ company, companyRecord }),
            ])
        } catch (e) { }
    }

    useEffect(() => {
        // loadInitialData()
        // getPosOrders({company, companyRecord})
        const intervalId = setInterval(() => { refreshDeliveryData(); }, intervalPeriod)
        // run once
        // refreshDeliveryData();
        return () => clearInterval(intervalId);
        // refreshDeliveryData is remade on every render, so listing it would rerun
        // this each render. The listed values are the real triggers.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [storedCompany, intervalPeriod])

    useEffect(() => {
        if (Array.isArray(posOrders) && posOrders.length) {
            setAllSessionOrders(posOrders)
            // console.log('line 334 ', new Date(posOrders[0].sessionId))
            // const syncToIndexDB = async ()=>{
            //     for (const o of posOrders) {
            //         if (o && o.orderNumber != null) {
            //             await putOrder(company, companyRecord.emailid, o);
            //         }
            //     }
            // }
            // syncToIndexDB()
        }
    }, [posOrders])

    useEffect(() => {
        // Fetch products
        if (products.length) {
            getProductsWithStock(company, products)
        }

        loadInitialData()

        // Fetch prpfiles
        fetchProfiles(company)

        // Fetch All sessions
        fetchAllSessions({ company, companyRecord })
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
        if (curSession !== null && allSessionOrders.length) {
            // console.log('line 376: ', 'current session:',new Date(curSession.start),'orderDate:',new Date(allSessionOrders[0].sessionId))
            setAllOrders(allSessionOrders?.filter((order, i) => {
                if (getSessionEnd(new Date(order.createdAt).getTime()) === getSessionEnd(curSession.start)) {
                    if (!i) {
                        // console.log('line 378: ', new Date(order.sessionId))
                    }
                    return order
                }
                return false
            }))
        }
        // getSessionEnd is remade on every render, so listing it would rerun this
        // each render. The listed values are the real triggers.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [allSessionOrders, curSession])

    // useEffect(()=>{        
    //     if (Array.isArray(allOrders) && allOrders.length){
    //         console.log('line 387: ', new Date(allOrders[allOrders.length -1].sessionId))
    //     }else{
    //         console.log('line 390:', allOrders)
    //     }
    // },[allOrders])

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
                    console.warn('Delivery: sync tables to IndexedDB failed', e);
                }
            }
            syncToIndexDB()
            setOrderTables((orderTables) => {
                const activeOrders = []
                wrhs.forEach((warehouse) => {
                    const prevTable = tables.find((table) => { return table['wrh'] === warehouse.name })
                    prevTable?.activeTables?.forEach((activeOrder) => {
                        if (activeOrder.delivery === 'pending') {
                            activeOrders.push(activeOrder)
                        }
                    })
                })
                // console.log('current Session:', new Date(curSession.start))
                // console.log(new Date(allOrders[0].sessionId))
                orderTables.forEach((orderTable) => {
                    const myTableOrders = []
                    const otherTableOrders = []
                    var tableUser = null
                    var wrhPendingItems = []
                    activeOrders.forEach((activeOrder) => {
                        var orderDate = '01/01/1970'
                        if (activeOrder.createdAt) {
                            orderDate = activeOrder.createdAt
                        }
                        if (
                            activeOrder.tableId === orderTable.i_d &&
                            (activeOrder.wrh === wrh || wrh === 'kitchen') &&
                            getSessionEnd(new Date(orderDate).getTime()) === getSessionEnd(curSession.start)
                        ) {
                            let actualOrder = allOrders.find(order => order.orderNumber === activeOrder.orderNumber)
                            // console.log(actualOrder)                       
                            if (![null, undefined].includes(actualOrder)) {
                                actualOrder.items.forEach((item) => {
                                    if (wrhCategories[wrh].includes(item.category) && item.delivery !== 'completed') {
                                        wrhPendingItems.push(item)
                                    }
                                })
                            }

                            if (wrhPendingItems.length) {
                                tableUser = employees.find(employee => employee.i_d === activeOrder.handlerId)
                                myTableOrders.push(activeOrder)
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
                    orderTable.pendingItems = wrhPendingItems
                })
                return [...orderTables]
            })
        }
        // getSessionEnd, wrhCategories, wrhs are remade on every render, so listing
        // them would rerun this each render. The listed values are the real
        // triggers.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [tables, curSession, wrh, employees, allOrders, company, companyRecord?.emailid])

    useEffect(() => {
        if (!company || !companyRecord?.emailid) return;

        const snapshot = {
            sessions,
            allSessions,
            tables,
            allSessionOrders,
            allOrders,
            products,
            curSession,
            orderTables,
            activeScreen,
            currentOrder,
        };

        saveDeliverySnapshot(company, companyRecord.emailid, snapshot);
    }, [
        company,
        companyRecord?.emailid,
        sessions,
        allSessions,
        tables,
        allSessionOrders,
        allOrders,
        products,
        curSession,
        orderTables,
        activeScreen,
        currentOrder,
    ]);

    const handleSyncOfflineDelivery = async () => {
        if (!company || !companyRecord?.emailid) return;
        setIsSyncing(true);
        setAlertState('info');
        setAlert('Syncing offline Delivery changes...');
        setAlertTimeout(10000);

        try {
            const results = await syncPendingChanges(company, companyRecord.emailid, fetchServer, server)

            // Refresh related data via shared refresh function
            await Promise.all([
                refreshDeliveryTables(),
                refreshDeliveryData(),
                fetchSessions(company, "delivery", companyRecord),
                (products.length && getProductsWithStock(company, products)),
                fetchProfiles(company),
                fetchAllSessions({ company, companyRecord }),
            ]).catch(() => { });

            if (Array.isArray(results)) {
                const failed = results.filter(r => r.status === 'error');
                if (failed.length) {
                    setAlertState('error');
                    setAlert(`${failed.length} change(s) failed to sync; retry later.`);
                    setAlertTimeout(5000);
                } else {
                    setAlertState('success');
                    setAlert('Offline Delivery Sync complete');
                    setAlertTimeout(1000);
                }
            } else {
                setAlertState('success');
                setAlert('Offline Delivery Sync complete');
                setAlertTimeout(1000);
            }
        } catch (e) {
            setAlertState('error');
            setAlert('Offline Delivery Sync failed. Please try again.');
            setAlertTimeout(3000);
        } finally {
            setIsSyncing(false);
        }
    };

    const getSessionSales = (orders) => {
        const payPointList = Object.keys(payPoints)
        // See PointOfSales.js's getSessionSales for why: an order paid under
        // a payment method's prior name (before a rename in Settings) still
        // has its amount stored on that old field.
        const paymentKeysByPoint = {}
        payPointList.forEach((payPoint) => {
            const method = (paymentMethods || []).find((m) => m.name === payPoint)
            const aliases = Array.isArray(method?.aliases) ? method.aliases : []
            paymentKeysByPoint[payPoint] = [payPoint, ...aliases]
        })
        const allSales = {}
        var totalCashChange = 0
        var totalPendingSales = 0
        var totalCancelledSales = 0
        var totalUnattendedSales = 0
        payPointList.forEach((payPoint) => {
            allSales[payPoint] = 0
        })
        orders.forEach((order) => {
            if (order.status !== 'cancelled') {
                if (order.status === 'pending') {
                    if (order.delivery === 'completed') {
                        totalPendingSales += Number(order.totalSales || 0)
                    } else {
                        totalUnattendedSales += Number(order.totalSales || 0)
                    }
                } else {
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
        return { allSales, totalPendingSales, totalUnattendedSales, totalCancelledSales, totalCashChange }
    }

    const createSession = async (sessionUser) => {
        if (!wrh) {
            say({ title: 'Choose a sales post', message: 'A delivery session is for one sales post, and none is chosen.', next: 'Pick one under Sales Post, then press Start Session.' })
            return;
        }

        const deliveryDate = new Date().getTime()
        const newSession = {
            employee_id: ![null, undefined].includes(sessionUser)
                ? sessionUser.profile.emailid
                : companyRecord.emailid,
            i_d: deliveryDate,
            type: 'delivery',
            wrh: wrh,
            start: deliveryDate,
            startedBy: companyRecord.emailid,
            end: null,
            active: true,
            shortage: 0,
        };

        try {
            // 1) Local write
            if (company && companyRecord?.emailid) {
                await putSession(company, companyRecord.emailid, newSession);
            }

            // 3) Queue for sync
            if (company && companyRecord?.emailid) {
                setNotice(null)
                const changeId = queuePendingChange(company, companyRecord.emailid, {
                    entityType: 'session',
                    op: 'create',
                    clientId: newSession.start,
                    payload: newSession,
                });
                // Immediate sync attempt, failures are fine, queue remains
                try {
                    // 2) State
                    setAlertState('success');
                    if (![null, undefined].includes(sessionUser)) {
                        setAlert('User Session Started Successfully!');
                    } else {
                        setAlert('Welcome Back!');
                    }
                    setAlertTimeout(1000);
                    setStartSession(false);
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
                    await syncPendingChanges(company, companyRecord.emailid, fetchServer, server);
                    await sayIfRefused(changeId, 'started')
                    fetchAllSessions({ company, companyRecord })
                } catch (e) {
                    // Still queued; the background sync retries it every 30 seconds
                }
            }

            return;
        } catch (e) {
            say({ title: 'The delivery session was not started', message: 'It could not be saved on this device.', next: 'Check the internet connection, reload the page and try again.' })
            return;
        }
    };

    const stopSession = async (session, salesShortages) => {
        const sessionUpdate = {
            end: new Date().getTime(),
            endedby: companyRecord.emailid,
            active: false,
            shortage: salesShortages,
        };

        const closedSession = {
            ...session,
            ...sessionUpdate,
        };

        let changeId = null
        try {
            // 1) Local update
            if (company && companyRecord?.emailid) {
                await putSession(company, companyRecord.emailid, closedSession);
            }

            // 3) Queue for sync
            if (company && companyRecord?.emailid) {
                setNotice(null)
                changeId = queuePendingChange(company, companyRecord.emailid, {
                    entityType: 'session',
                    op: 'update',
                    clientId: session.start,
                    payload: closedSession,
                });
            }
            // Immediate sync attempt, failures are fine, queue remains
            try {
                // 2) State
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
                setLoadSession(false);
                await syncPendingChanges(company, companyRecord.emailid, fetchServer, server);
                await sayIfRefused(changeId, 'ended')
            } catch (e) {
                // Still queued; the background sync retries it every 30 seconds
            }

            return;
        } catch (e) {
            say({ title: 'The delivery session was not ended', message: 'It could not be saved on this device.', next: 'Check the internet connection, reload the page and try again.' })
            return;
        }
    };


    const UpdateSessionState = (sessions, loadSession) => {
        if (!loadSession && sessions?.length) {
            const previousSession = sessions.filter((session) => session.active)
            let lastSessionIndex = 0
            if (previousSession.length) {
                lastSessionIndex = previousSession.length - 1
                // console.log ('line 792','previousSession:',new Date(previousSession[lastSessionIndex].start))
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
                    // console.log ('line 809','oldSession:',new Date(oldSession?.start), oldSessions)
                    setCurrSession(oldSession)
                    setSessionEnded(true)
                    setOpeningCash((Number(oldSession.openingCash || 0) + Number(oldSession.cash || 0) - Number(oldSession.totalCashChange || 0)))
                }
                if (companyRecord.status !== 'admin' && !companyRecord.permissions.includes('access_pos_deliveries')) {
                    setStartSession(true)
                }
                // setEndSession(false)
            }
        }
    }

    useEffect(() => {
        if (Array.isArray(sessions)) {
            // console.log('line 825, on Mount:',sessions.find(session=>session.active))
            UpdateSessionState(sessions, loadSession)
        }
        // UpdateSessionState is remade on every render, so listing it would rerun
        // this each render. The listed values are the real triggers.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [loadSession, sessions])

    // =========================================
    // 3. Data Loading Functions
    // =========================================

    const loadTableData = () => {
        const curPosSettings = posSettings?.posSettings?.find((setting) => setting.active)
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
        } else {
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
        //abort previous request if it exists
        if (orderControllerRef.current) {
            orderControllerRef.current.abort();
        }

        const orderController = new AbortController();

        // Store the controllers in refs
        orderControllerRef.current = orderController;

        // Local-first: show locally persisted orders immediately
        let localOrders = [];
        try {
            localOrders = await loadAllOrders(company, companyRecord.emailid);
            if (Array.isArray(localOrders) && localOrders.length) {
                setAllSessionOrders(localOrders);
            }
        } catch (e) {
            console.warn('Delivery: loadAllOrders failed', e);
        }

        // Fetch Orders from server and merge with local pending changes
        if (curSession) {
            const ordersResponse = await fetchServer("POST", {
                database: company,
                collection: "Orders"
            }, "getDocsDetails", server, orderController.signal);

            if (!ordersResponse.err) {
                setIsLive(true)
                if (Array.isArray(ordersResponse.record) && ordersResponse.record.length) {
                    try {
                        const pending = await loadPendingChanges(company, companyRecord.emailid);
                        const pendingOrderNums = new Set(pending.filter(c => c.entityType === 'order').map(c => (c.clientId || c.payload?.orderNumber)).filter(Boolean));
                        const serverOrders = ordersResponse.record || [];
                        const map = {};
                        for (const s of serverOrders) {
                            if (s && s.orderNumber) map[s.orderNumber] = s;
                        }
                        for (const l of localOrders) {
                            if (l && l.orderNumber) {
                                if (pendingOrderNums.has(l.orderNumber)) {
                                    map[l.orderNumber] = l;
                                } else {
                                    map[l.orderNumber] = map[l.orderNumber] || l;
                                }
                            }
                        }
                        const merged = Object.values(map);
                        setAllSessionOrders(merged);

                        // write-through server orders to IndexedDB, but skip pending ones
                        for (const o of serverOrders) {
                            if (o && o.orderNumber != null && !pendingOrderNums.has(o.orderNumber)) {
                                await putOrder(company, companyRecord.emailid, o);
                            }
                        }
                    } catch (e) {
                        console.warn('Delivery: merging server orders failed', e);
                        setAllSessionOrders(ordersResponse.record);
                    }

                    setAllOrders(ordersResponse.record.filter((order) => getSessionEnd(new Date(order.createdAt).getTime()) === getSessionEnd(curSession.start)));
                    setPlacingOrder(false);
                    var ordersUpdate = ordersResponse.record
                    if (currentOrder !== null) {
                        if (companyRecord?.status === 'admin' || companyRecord?.permissions.includes('access_pos_deliveries')) {
                            setTableOrders(ordersUpdate.filter((order) => {
                                var orderDate = '01/01/1970'
                                if (order.createdAt) {
                                    orderDate = order.createdAt
                                }
                                if (
                                    order.tableId === currentTable.i_d
                                    && (order.wrh === wrh || wrh === 'kitchen')
                                ) {
                                    return getSessionEnd(new Date(orderDate).getTime()) === getSessionEnd(curSession.start)
                                }
                                return false
                            }))
                        } else {
                            const myTableOrders = ordersUpdate.filter((order) => {
                                return order.tableId === currentTable.i_d
                                    && order.wrh === wrh
                                    && getSessionEnd(new Date(order.createdAt).getTime()) === getSessionEnd(curSession.i_d)
                            })
                            setTableOrders(myTableOrders)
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
            handlerId: companyRecord.emailid,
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

    const switchTable = (e) => {
        let nextIndex
        const { name } = e.target

        if (!placingOrder && !makingPayment && name) {
            if (products.length) {
                getProductsWithStock(company, products)
            }

            getPosOrders({ company, companyRecord })
            fetchAllSessions({ company, companyRecord })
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
            setDeliveryCompleted(false)
            handleTableSelect(sortedOrderTables[nextIndex])
        }
    }

    const handleTableSelect = async (table) => {
        if (!loadSession && !startSession && !endSession) {
            if (
                table.status !== 'available' &&
                (companyRecord?.status !== 'admin' &&
                    !companyRecord?.permissions.includes('access_delivery_sessions'))
            ) {
                setAlertState('error');
                setAlert(`Table ${table.name} is not available. Still in use!`);
                setAlertTimeout(2000);
                return;
            }

            setSelectedProduct(null);
            setAlertState('info');
            setAlert(`Loading ${table.name} Orders...`);
            setAlertTimeout(100000)

            // 1) Use locally available orders (mirrored from IndexedDB) as primary
            const baseOrders =
                Array.isArray(allOrders) && allOrders.length
                    ? allOrders : []
            let localOrders = [];
            if (Array.isArray(baseOrders)) {
                localOrders = baseOrders.filter((order) => {
                    if (!order) return false;
                    if (order.tableId !== table.i_d) return false;
                    if (order.wrh !== wrh && wrh !== 'kitchen') return false;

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
                if (pendingLocal.length) {
                    setCurrentOrder(pendingLocal[0]);
                    setPosCurrentOrder(pendingLocal[0]);
                } else {
                    createNewOrder(table);
                }
                setActiveScreen('order');
                setAlertState('info');
                setAlert('Loaded orders from local cache...');
                setAlertTimeout(500);
            } else {
                // No local orders; optimistic new order
                setCurrentTable(table);
                createNewOrder(table);
                setActiveScreen('order');
                setAlertState('info');
                setAlert('Loaded orders (no local orders found)...');
                setAlertTimeout(500);
            }

            // 2) Background refresh from server and mirror into IndexedDB
            // setAlertState('info');
            // setAlert(`Refreshing Table ${table.i_d} orders from server...`);
            // setAlertTimeout(100);

            const orderFilter = {
                tableId: table.i_d,
                start: curSession.start,
                type: 'delivery',
                wrh: wrh,
            };

            const response = await getPosOrders({ company, option: 'tableOrders', filter: orderFilter, companyRecord })
            const filteredOrders = response?.record ?? []
            if (!response.err && Array.isArray(filteredOrders)) {
                if (!localOrders.length) {
                    setIsLive(true)
                    if (filteredOrders.length) {
                        // console.log('my table', currentTable)
                        // console.log(table?.i_d, filteredOrders[0]?.tableId)
                        if (table?.i_d === filteredOrders[0]?.tableId) {
                            // setCurrentTable(table);
                            // setTableOrders(filteredOrders);
                            // const pendingRemote = filteredOrders.filter(
                            //     (order) => order.status === 'pending'
                            // );
                            // if (pendingRemote.length) {
                            //     setCurrentOrder(pendingRemote[0]);
                            //     setPosCurrentOrder(pendingRemote[0]);
                            // } else {
                            //     createNewOrder(table);
                            // }
                            // if (company && companyRecord?.emailid) {
                            //     for (const o of filteredOrders) {
                            //         if (o && o.orderNumber !== null) {
                            //             await putOrder(company, companyRecord.emailid, o);
                            //         }
                            //     }
                            // }
                            // setActiveScreen('order');
                            // setAlertState('info');
                            // setAlert('Loaded table orders from server...');
                            // setAlertTimeout(500);
                            // Mirror into IndexedDB orders store
                            // getPosOrders({company, option: 'tableOrders', filter: orderFilter, companyRecord})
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





    // =========================================
    // 5. Order Management
    // =========================================

    // Update the handleAddItem function to separate selection from adding
    const handleAddItem = (product, quantity = 1) => {
        if (!product) return;
        const originalItem = posCurrentOrder.items.find(item => item.i_d === product.i_d);
        const existingItem = currentOrder.items.find(item => item.i_d === product.i_d);

        let updatedItems;

        if (existingItem) {
            updatedItems = currentOrder.items.map(item =>
                item.i_d === product.i_d
                    ? { ...item, orderQuantity: quantity ? quantity : item.quantity + 1 }
                    : item
            );
        } else {
            updatedItems = [...currentOrder.items, {
                ...product,
                i_d: product.i_d,
                orderQuantity: quantity || 1,
                orderNumber: currentOrder.orderNumber,
                tableId: currentOrder.tableId
            }];
        }

        let updatedItem = updatedItems.find(item => item.i_d === product.i_d)
        if (Number(updatedItem.orderQuantity) > (Number(originalItem.quantity) - Number(originalItem.deliveredQuantity || 0))) {
            setAlertState('error');
            setAlert('Delivery quantity cannot be greater than ordered quantity!');
            setAlertTimeout(3000)
            return
        }
        setCurrentOrder({
            ...currentOrder,
            items: updatedItems,
        });
    };

    const handleRemoveItem = (itemId) => {
        const updatedItems = currentOrder.items.filter(item => item.i_d !== itemId);
        setCurrentOrder({
            ...currentOrder,
            items: updatedItems,
        });
        setSelectedProduct(null)
    };



    const handleOrderSelect = (order) => {
        const orderClone = structuredClone({ order });
        const posOrderClone = structuredClone({ order })
        setSelectedProduct(null);
        setCurrentOrder(orderClone.order);
        setPosCurrentOrder(posOrderClone.order)
    };

    // =========================================
    // 6. Delivery Processing
    // =========================================

    const updateInventory = async (action, items, deliveryDataUpdate, currentOrder, count) => {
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
        const curPosSettings = posSettings?.posSettings?.find((setting) => setting.active)
        const useOrderDateForPosting = curPosSettings?.useOrderDateForPosting !== false;
        const processedDay = businessDayOf(createdAt, getSessionStart);
        const orderDay = currentOrder.businessDate
            ? { businessDate: currentOrder.businessDate, effectiveAt: Number(currentOrder.postingStamp) || businessDayOf(currentOrder.createdAt || createdAt, getSessionStart).effectiveAt }
            : businessDayOf(currentOrder.createdAt || createdAt, getSessionStart);
        const transactions = [];

        for (const item of items) {
            const quantityUpdate = isDeplete
                ? -1 * Math.abs(Number(item.depletedQuantity))
                : Math.abs(Number(item.deliveredQuantity));

            const uom1 = uoms.filter((uom) => {
                return uom.code === item.purchaseUom;
            });

            if (!products.length) {
                setAlertState('error');
                setAlert('Wait for Products to load, or refresh and try again!');
                setAlertTimeout(3000);
                return;
            }

            const itemWrh = wrh;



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
                await queuePendingChange(company, companyRecord.emailid, {
                    entityType: 'inventory',
                    op: 'create',
                    payload: { transactions },
                });
                setAlertState('success');
                setAlert((count || 0) + 1, 'Order(s) Inventory updated successfully');
                setAlertTimeout(1000);
                // Immediate sync attempt, failures are fine, queue remains
                try {
                    // 3) Update local order state with deliveryDataUpdate
                    if (action === 'deplete') {
                        setCurrentOrder((currentOrder) => {
                            return { ...currentOrder, ...deliveryDataUpdate };
                        });
                        setTableOrders((tableOrders) => {
                            const updated = tableOrders.map((tableOrder) =>
                                tableOrder.orderNumber === currentOrder.orderNumber
                                    ? { ...tableOrder, ...deliveryDataUpdate }
                                    : tableOrder
                            );
                            return updated;
                        });
                    } else {
                        setCurrentOrder((currentOrder) => {
                            return { ...currentOrder, ...deliveryDataUpdate };
                        });
                        setTableOrders((tableOrders) => {
                            const updated = tableOrders.map((tableOrder) =>
                                tableOrder.orderNumber === currentOrder.orderNumber
                                    ? { ...tableOrder, ...deliveryDataUpdate }
                                    : tableOrder
                            );
                            return updated;
                        });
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
        }
    };

    const postAllDeliveries = async () => {
        if (tableOrders.length) {
            let count = 0
            for (const order of tableOrders) {
                let totalItems = 0;
                let deliveredQuantity = 0;
                order.items.forEach((item) => {
                    if (wrhCategories[wrh].includes(item.category)) {
                        totalItems += Number(item.quantity);
                        deliveredQuantity += Number(
                            item.deliveredQuantity || 0
                        );
                        return Number(item.deliveredQuantity || 0) > 0;
                    }
                    return false;
                });
                if (order.delivery === 'pending' && deliveredQuantity < totalItems) {
                    await handleOrderDelivery(order, order, count)
                    count += 1
                }
            }
        }
    }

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

        edittedOrderItems.forEach((item) => {
            const previousItemState = pendingOrderItems.find((itm) => {
                return itm.i_d === item.i_d;
            });

            if (wrhCategories[wrh].includes(item.category)) {
                if (item.delivery !== 'completed') {
                    const depletedQuantity = Number(
                        item.orderQuantity ||
                        item.remainingQuantity ||
                        item.quantity
                    );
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
                    item.depletedQuantity = depletedQuantity;
                    itemsToDeplete.push(item);

                    if (Number(previousItemState.remainingQuantity) === 0) {
                        previousItemState.delivery = 'completed';
                    }
                }
                deliveredOrderItems.push(previousItemState);
            }
        });

        const insufficientProducts = [];
        for (const entry of itemsToDeplete) {
            const product = products.find((p) => p.i_d === entry.i_d);
            if (product) {
                let countBaseQuantity = 0;
                const { quantity } =
                    product.locationStock?.[wrh] || { cost: 0, quantity: 0 };
                countBaseQuantity = Number(quantity || 0);
                if (countBaseQuantity < Number(entry.depletedQuantity)) {
                    insufficientProducts.push(
                        `[${entry.i_d}] ${entry.name} (${countBaseQuantity.toLocaleString()})`
                    );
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
            return;
        }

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
                    queuePendingChange(company, companyRecord.emailid, {
                        entityType: 'table',
                        op: 'update',
                        clientId: updatedTable.i_d,
                        payload: updatedTable,
                    });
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
                setTableOrders((tableOrders) =>
                    tableOrders.map((o) =>
                        o.orderNumber === updatedOrder.orderNumber
                            ? updatedOrder
                            : o
                    )
                );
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
                    await queuePendingChange(company, companyRecord.emailid, {
                        entityType: 'order',
                        op: 'update',
                        action: 'deliver',
                        clientId: currentOrder.orderNumber,
                        payload: {
                            orderNumber: currentOrder.orderNumber,
                            ...deliveryDataUpdate,
                        },
                        snapshot: updatedOrder,
                    });
                    // Immediate sync attempt, failures are fine, queue remains
                    try {
                        // 3) Kick off local inventory update + queue
                        setTimeout(() => {
                            updateInventory('deplete', itemsToDeplete, deliveryDataUpdate, currentOrder, count);
                        }, 500);
                        await syncPendingChanges(company, companyRecord.emailid, fetchServer, server);
                    } catch (e) {
                        // Still queued; the background sync retries it every 30 seconds
                    }
                }
            } else {
                setAlertState('error');
                setAlert('Nothing to Post Here!');
                setAlertTimeout(2000);
                setPlacingOrder(false)
            }
        } catch (e) {
            setAlertState('error');
            setAlert('Error processing delivery locally');
            setAlertTimeout(2000);
            setPlacingOrder(false)
        }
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
        if (activeCategory) {
            const filtered = products.filter(product => product.category === activeCategory);
            setFilteredProducts(filtered);
        } else {
            setFilteredProducts(products);
        }
    };

    // Update the click handler in the products grid to only select the product

    // =========================================
    // 8. UI Rendering Functions
    // =========================================
    const handleStartSession = async () => {
        if (companyRecord.status === 'admin' || companyRecord.permissions.includes('access_pos_deliveries')) {
            if (sessionUser !== null) {
                setWrh('')
                setLoading(true);
                await createSession(sessionUser);
                setLoading(false);
            } else {
                setLoading(true);
                await createSession();
                setLoading(false);
            }
        } else {
            say({ title: 'Someone else has to start your session', message: 'Your login cannot start delivery sessions.', next: 'Ask an admin, or whoever runs the deliveries, to press Start Session on your card on the All Sessions page.' })
            return
        }
    };

    const handleEndSession = async (salesShortages) => {
        if (sessionUser !== null) {
            if (allSessionOrders.length) {
                setLoading(true);
                await stopSession(sessionUser.curSession, salesShortages);
                setPosSalesDifference({})
            } else {
                say({ title: 'The delivery session was not ended', message: 'The orders have not loaded, so what is left to deliver cannot be worked out.', next: 'Check the internet connection, wait for the orders to load and try again.' })
                setLoading(false)
                return
            }
        }
    };
    const renderSessionEntry = () => {
        var posDeliveryAccess = []
        if (sessionUser !== null) {
            let wrhsPosObj = {}
            let wrhsDeliveryObj = {}
            wrhs.forEach((wrh) => {
                if (!sellsNow(wrh)) return
                wrhsPosObj[wrh.name] = ((sessionUser.profile).permissions.includes(`pos_${wrh.name}`) || (sessionUser.profile).permissions.includes('all'))
                wrhsDeliveryObj[wrh.name] = ((sessionUser.profile).permissions.includes(`delivery_${wrh.name}`) || (sessionUser.profile).permissions.includes('all'))
            })
            const userDeliveryWrhAccess = { ...wrhsDeliveryObj }
            Object.keys(userDeliveryWrhAccess).forEach((wrh) => {
                if (userDeliveryWrhAccess[wrh]) {
                    posDeliveryAccess.push(wrh)
                }
            })
        } else {
            // wrhs.forEach((wrh)=>{
            //     if (deliveryWrhAccess[wrh.name] && !wrh.purchase){
            //         posDeliveryAccess.push(wrh.name)
            //     }
            // })
        }

        var salesShortages = 0
        // The orders behind that figure, so they can be found and delivered.
        const shortOrders = new Map()
        allSessionOrders.forEach((order) => {
            if (sessionUser !== null && sessionUser?.curSession) {
                if (getSessionEnd(order.createdAt) === getSessionEnd((sessionUser.curSession).start)
                    && order.status !== 'cancelled' && order.delivery !== 'completed'
                ) {
                    order.items.forEach((item) => {
                        posDeliveryAccess.forEach((posWrh) => {
                            if (item.delivery !== 'completed' && (order.wrh === posWrh || posWrh === 'kitchen') && wrhCategories[posWrh].includes(item.category)) {
                                const worth = (Number(item.quantity) - Number(item.deliveredQuantity || 0)) * (order.wrh === 'vip' ? Number(item.vipPrice || item.salesPrice) : Number(item.salesPrice))
                                salesShortages += worth
                                const found = shortOrders.get(order.orderNumber) || { ...order, items: [], totalSales: 0 }
                                if (!found.items.includes(item)) found.items.push(item)
                                found.totalSales += worth
                                shortOrders.set(order.orderNumber, found)
                            }
                        })
                    })
                }
                return ((order.sessionId === (sessionUser.curSession).i_d) && (order.handlerId === (sessionUser.profile).emailid))
            }

            // else{
            //     if (getSessionEnd(new Date(order.createdAt).getTime()) === getSessionEnd(curSession.start)
            //         && order.delivery !== 'completed'
            //     ){                    
            //         order.items.forEach((item)=>{
            //             posDeliveryAccess.forEach((posWrh)=>{
            //                 if (item.delivery !== 'completed' && wrhCategories[posWrh].includes(item.category)){
            //                     salesShortages += (Number(item.quantity) - Number(item.deliveredQuantity || 0)) * (order.wrh === 'vip' ? Number(item.vipPrice || item.salesPrice) : Number(item.salesPrice))
            //                 }
            //             })
            //         })
            //     }
            // }
        })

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
                                        return (userProfile ? <span>{`(${userProfile.firstName})`}</span> : <span>{(curSession === null) ? '' : `(Admin)`}</span>)
                                    })
                                }</h2>
                                {(companyRecord.status === 'admin' || companyRecord.permissions?.includes('access_pos_deliveries')) &&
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
                                <div className='entry-row'>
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
                                            deliveryWrhAccess[warehouse.name] && sellsNow(warehouse) && <option key={index} value={warehouse.name}>
                                                {warehouse.name}
                                            </option>
                                        )) :
                                            posDeliveryAccess.map((warehouse, index) => (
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
                        <div className="pos-session-entry">
                            <div className="modal-header">
                                <h2>End Session {
                                    [''].map((args) => {
                                        const userProfile = employees.find((employee) => { return (employee.i_d === ((sessionUser === null) ? curSession?.employee_id : sessionUser.profile.emailid)) })
                                        return (userProfile ? <span>{`(${userProfile.firstName})`}</span> : <span>(Admin)</span>)
                                    })
                                }</h2>
                                <button
                                    className="close-btn"
                                    onClick={() => {
                                        setEndSession(false)
                                        setSessionUser(null)
                                        setCountedSales({})
                                        setPosSalesDifference({})
                                    }}
                                >×</button>
                            </div>
                            <div className="form-group">
                                <div className='entry-row'>
                                    <label>Total Product Shortages</label>
                                    <input
                                        style={{ cursor: 'not-allowed' }}
                                        type="number"
                                        value={twoDp(salesShortages)}
                                        disabled={true}
                                        readOnly
                                    />
                                </div>
                                {shortOrders.size > 0 && (
                                    <div className="pos-pending-orders">
                                        <h4>{`${shortOrders.size} order${shortOrders.size === 1 ? '' : 's'} not fully delivered`}</h4>
                                        <p>These make up the shortage above.</p>
                                        <button type="button" className="pos-session-btn" onClick={() => say({
                                            tone: 'info',
                                            title: `${shortOrders.size} order${shortOrders.size === 1 ? '' : 's'} not fully delivered`,
                                            message: 'The amount on each is what is still to be delivered.',
                                            lists: [{ title: 'Orders to deliver', lines: orderLines([...shortOrders.values()], nameOf) }],
                                            next: 'To clear one, close the End Session box and deliver it from POS Tables.',
                                        })}>View the orders</button>
                                    </div>
                                )}
                            </div>
                            <div className="pos-session-actions">
                                <button
                                    className="pos-session-btn end"
                                    onClick={() => {
                                        handleEndSession(salesShortages)
                                    }}
                                    disabled={loading}
                                >
                                    {loading ? 'Ending...' : 'End Session'}
                                </button>
                            </div>
                        </div>
                    </div>
                )}
            </>
        );
    };

    const renderKeypad = () => (
        <div className="keypad-section">
            <div className="quantity-display">{quantity || '0'}</div>
            <div className="keypad-grid">
                {['7', '8', '9', '4', '5', '6', '1', '2', '3', 'C', '0', '.'].map(key => (
                    <button
                        key={key}
                        className="keypad-btn"
                        onClick={() => handleKeypadClick(key)}
                    >
                        {key}
                    </button>
                ))}
                <button
                    className="keypad-btn enter"
                    onClick={() => handleKeypadEnter()}
                    disabled={!selectedProduct || !quantity}
                >
                    Enter
                </button>
            </div>
        </div>
    );

    const renderOrderScreen = () => (
        <div className="order-screen">
            <div className="order-entry">
                <div className="selected-items">
                    {currentOrder.items.map(item => (
                        (item.delivery !== 'completed') && wrhCategories[wrh].includes(item.category) &&
                        <div
                            key={item.id}
                            className="selected-item"
                            onClick={() => {
                                if (selectedProduct?.i_d !== item.i_d) {
                                    setSelectedProduct(item)
                                }
                            }}
                        >
                            <span>{`[${item.i_d}] ${item.name}`}</span>
                            <span>{Number(item.orderQuantity || (item.remainingQuantity || item.quantity))}</span>
                            {/* {!curSession.type === 'delivery' && <span>₦{wrh === 'vip' ? ((item.vipPrice || item.salesPrice) * item.quantity) : (item.salesPrice * item.quantity)}</span>} */}
                            {(currentOrder.status === 'new' || currentOrder.delivery === 'pending') && <button
                                className="remove-btn"
                                onClick={() => {
                                    if (selectedProduct?.i_d === item.i_d) {
                                        handleRemoveItem(item.i_d)
                                    }
                                }}
                            >
                                ×
                            </button>}
                        </div>
                    ))}
                </div>
                {selectedProduct && renderKeypad()}
                {(currentOrder.delivery !== 'cancelled' && currentOrder.delivery !== 'completed')
                    && <button
                        className="place-order-btn"
                        onClick={() => {
                            var totalItems = 0
                            var deliveredQuantity = 0
                            currentOrder.items.forEach((item) => {
                                if (wrhCategories[wrh].includes(item.category)) {
                                    totalItems += Number(item.quantity)
                                    deliveredQuantity += Number(item?.deliveredQuantity || 0)
                                    return Number(item?.deliveredQuantity || 0) > 0
                                }
                            })
                            if (deliveredQuantity < totalItems) {
                                handleOrderDelivery(currentOrder, posCurrentOrder)
                            } else {
                                setAlertState('error')
                                setAlert('Nothing to Post. You Have Completed Your Delivery!')
                                setAlertTimeout(3000)
                            }
                        }}
                        disabled={currentOrder?.items.length === 0 || placingOrder || ((companyRecord?.status !== 'admin' && !companyRecord?.permissions.includes('access_pos_sessions')) && (curSession.wrh !== wrh)) || !curSession.active || currentOrder.status === 'cancelled'}
                    >
                        Place Delivery (#{currentOrder.orderNumber})
                    </button>}
            </div>
            <div className="products-panel">

                <div className="orders-grid">
                    <OrdersModal
                        tableOrders={tableOrders}
                        handleOrderSelect={handleOrderSelect}
                        tables={tables}
                        wrh={wrh}
                        wrhCategories={wrhCategories}
                        currentOrder={currentOrder}
                        setCurrentOrder={setCurrentOrder}
                        curSession={curSession}
                        employees={employees}
                        updateInventory={updateInventory}
                        cancelling={cancelling}
                        setCancelling={setCancelling}
                    />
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
                                    if (wh?.productCategories?.length && (curSession?.wrh === wh.name || (sellsNow(wh) && (companyRecord?.status === 'admin' || companyRecord?.permissions.includes('access_pos_sessions'))))) {
                                        return (deliveryWrhAccess[wh.name] && <div key={id} className={'slprwh ' + (wrh === wh.name ? 'slprwh-clicked' : '')} name={wh.name}>{wh.name}</div>)
                                    }
                                    return undefined
                                })
                            }

                            {
                                <div className={'live-nav'}>
                                    {<button
                                        className="delivery-page-action-btn"
                                        onClick={handleSyncOfflineDelivery}
                                        disabled={isSyncing}
                                    >
                                        {isSyncing ? 'Syncing...' : 'Sync()'}
                                    </button>}
                                    {(companyRecord?.status === 'admin' || companyRecord?.permissions.includes('access_pos_deliveries')) && <button
                                        className="delivery-page-action-btn"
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
                            <div style={{ fontWeight: 'bold' }}>User: {companyRecord?.access === 'admin' ? 'Super Admin' : getEmployeeName(companyRecord?.emailid)}</div>
                        </div>
                        <div className="pos-tables-layout">
                            {/* <div 
                                className="add-table-box"
                                onClick={handleAddTableClick}
                            >
                                <div className="plus-icon">+</div>
                                <div className="add-text">Add Table</div>
                            </div> */}
                            {[...orderTables]
                                .sort((a, b) => {
                                    const numA = parseInt(a.name.replace(/[^0-9]/g, ''));
                                    const numB = parseInt(b.name.replace(/[^0-9]/g, ''));
                                    return numA - numB;
                                })
                                .map(table => (
                                    <div
                                        key={table.i_d}
                                        className={`pos-table1 tables-${table.status}`}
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
        // sequence (not a random 0-999 guess), collision-proof across
        // terminals and across orders created in quick succession, fully
        // offline, with no server round-trip needed to generate it.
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
            {(loadSession || startSession || endSession) && renderSessionEntry()}
            {productAdd && <AddProduct
                companyRecord={companyRecord}
                products={products}
                setProductAdd={setProductAdd}
                uoms={uoms}
                categories={categories}
                wrhs={wrhs}
                countedStockList={countedStockList}
                setCountedStockList={setCountedStockList}
                addingProducts={addingProducts}
                setAddingProducts={setAddingProducts}
                setAlert={setAlert}
                setAlertState={setAlertState}
                setAlertTimeout={setAlertTimeout}
            />}
            {reviewOpen && <ReconciliationReview
                companyRecord={companyRecord}
                getEmployeeName={getEmployeeName}
                allSessions={allSessions}
                allDeliverySessions={allDeliverySessions}
                setReviewOpen={(open) => { setReviewOpen(open); if (!open) setReviewDeepLink(null); }}
                setAlert={setAlert}
                setAlertState={setAlertState}
                setAlertTimeout={setAlertTimeout}
                initialPostingDate={reviewDeepLink?.postingDate || null}
                initialEmployeeId={reviewDeepLink?.employeeId || null}
            />}
            {viewSesions ?
                <DeliveryDashboard
                    say={say}
                    nameOf={nameOf}
                    setViewSessions={setViewSessions}
                    setStartSession={setStartSession}
                    setEndSession={setEndSession}
                    curSession={curSession}
                    sessions={sessions}
                    allDeliverySessions={allDeliverySessions}
                    setAllDeliverySessions={setAllDeliverySessions}
                    mergeAndPersistOrders={mergeAndPersistOrders}
                    mergeAndPersistSessions={mergeAndPersistSessions}
                    allSessions={allSessions}
                    setAllSessions={setAllSessions}
                    setAllSessionOrders={setAllSessionOrders}
                    allOrders={allOrders}
                    setSessionUser={setSessionUser}
                    companyRecord={companyRecord}
                    employees={employees}
                    profiles={profiles}
                    isLive={isLive}
                    liveErrorMessages={liveErrorMessages}
                    sessionEnded={sessionEnded}
                    getSessionEnd={getSessionEnd}
                    wrhs={wrhs}
                    setWrh={setWrh}
                    deliveryWrhAccess={deliveryWrhAccess}
                    allSessionOrders={allSessionOrders}
                    getPosOrders={getPosOrders}
                    setProductAdd={setProductAdd}
                    setReviewOpen={setReviewOpen}
                    getSessionSales={getSessionSales}
                    setAlertState={setAlertState}
                    setAlert={setAlert}
                    setAlertTimeout={setAlertTimeout}
                /> :
                <div>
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
                                {(companyRecord?.status === 'admin' || companyRecord?.permissions.includes('place_multiple_deliveries')) && <button
                                    className="delivery-page-action-btn"
                                    disabled={placingOrder}
                                    onClick={() => {
                                        postAllDeliveries()
                                    }}
                                >
                                    Post All Deliveries
                                </button>}
                                <button
                                    name="prevTable"
                                    className='delivery-page-action-btn'
                                    onClick={switchTable}
                                >
                                    {'<'}
                                </button>
                                <span style={{ margin: "auto" }}>{'.'}</span>
                                <button
                                    name="nextTable"
                                    className='delivery-page-action-btn'
                                    onClick={switchTable}
                                >
                                    {'>'}
                                </button>
                                <button
                                    className="delivery-page-action-btn"
                                    // disabled={makingPayment}
                                    onClick={() => {
                                        fetchTables(company)
                                        setTableOrders([])
                                        setActiveScreen('home')
                                        setCurrentTable(null)
                                        setCurrentOrder(null)
                                        setPlacingOrder(false)
                                        setMakingPayment(false)
                                        setDeliveryCompleted(false)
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
                </div>
            }
        </div>
    );
};

export default Delivery;

const OrdersModal = ({ tableOrders, wrh, wrhCategories, handleOrderSelect,
    tables, currentOrder, setCurrentOrder, curSession, employees,
    updateInventory, cancelling, setCancelling
}) => {
    const {
        companyRecord,
        fetchServer,
        setAlert,
        setAlertState,
        setAlertTimeout,
        server,
        company,
    } = useContext(ContextProvider);
    const [pendingDeliveries, setPendingDeliveries] = useState([])
    useEffect(() => {
        setPendingDeliveries(tableOrders.filter((tableOrder) => {
            return tableOrder.delivery === 'pending'
        }))
    }, [tableOrders])
    const handleCancelDelivery = async (order) => {
        const cancelOrder = await confirmAction(
            `Are you sure you want to Cancel Order Delivery #${order.orderNumber}?`
        );
        if (!cancelOrder) return;

        setCancelling(true);
        setAlertState('info');
        setAlert('Cancelling Delivery...');
        setAlertTimeout(5000);

        let orderItemsQuantity = 0;
        let deliveredItemsQuantity = 0;

        const deliveredItems = currentOrder.items.filter((item) => {
            orderItemsQuantity += Number(item.quantity);
            if (wrhCategories[wrh].includes(item.category)) {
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
                    (table) => table['wrh'] === currentOrder.wrh
                );
                if (prevTable) {
                    const activeTablesUpdate = [
                        ...(prevTable.activeTables || []).filter((table) => {
                            return !(
                                table.tableId === currentOrder.tableId &&
                                table.sessionId === currentOrder.sessionId &&
                                table.orderNumber === currentOrder.orderNumber
                            );
                        }),
                        {
                            ...(prevTable.activeTables || []).find((table) => {
                                return (
                                    table.tableId === currentOrder.tableId &&
                                    table.sessionId === currentOrder.sessionId &&
                                    table.orderNumber === currentOrder.orderNumber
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
                        queuePendingChange(company, companyRecord.emailid, {
                            entityType: 'table',
                            op: 'update',
                            clientId: updatedTable.i_d,
                            payload: updatedTable,
                        });
                    }
                }
            }

            // 2) Build order deliveryUpdate locally
            const deliveryUpdate = {
                delivery: 'pending',
                cancelDetails: [
                    ...(currentOrder?.cancelDetails || []),
                    {
                        items: itemsToCancel.deliveredItems,
                        deliveryCancelledBy: companyRecord.emailid,
                        deliveryCancelledAt: new Date().getTime(),
                        cancellingSession: curSession.i_d,
                    },
                ],
                lastCancelledAt: new Date().getTime(),
            };

            const itemUpdate = currentOrder.items.map((item) => {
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
                ...currentOrder,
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
                await queuePendingChange(company, companyRecord.emailid, {
                    entityType: 'order',
                    op: 'update',
                    action: 'reverseDelivery',
                    clientId: order.orderNumber,
                    payload: {
                        orderNumber: order.orderNumber,
                        ...deliveryUpdate,
                    },
                    snapshot: updatedOrder,
                });
                // Immediate sync attempt, failures are fine, queue remains
                try {
                    await syncPendingChanges(company, companyRecord.emailid, fetchServer, server);
                    setAlert('Delivery cancelled successfully');
                    setAlertState('success');
                    setAlertTimeout(1000);
                } catch (e) {
                    // Still queued; the background sync retries it every 30 seconds
                }
            }

            // 5) Local success + inventory rollback (already offline-first)
            setAlertState('info');
            setAlert('Delivery Cancelled!');
            setTimeout(() => {
                updateInventory(
                    'cancel',
                    itemsToCancel.deliveredItems,
                    deliveryUpdate,
                    currentOrder
                );
            }, 1000);

            setCancelling(false);
            return;
        } catch (e) {
            setAlertState('error');
            setAlert('Error cancelling delivery locally');
            setAlertTimeout(3000);
            setCancelling(false);
            return;
        }
    };

    return (
        <div>
            <div className="modal-header">
                <h3>{`All Orders (${pendingDeliveries.length} Pending)`}</h3>
            </div>
            <div className="orders-list">
                {tableOrders?.map((order) => {
                    let totalItems = 0;
                    let deliveredQuantity = 0;
                    order.items.forEach((item) => {
                        if (wrhCategories[wrh].includes(item.category)) {
                            totalItems += Number(item.quantity);
                            deliveredQuantity += Number(
                                item.deliveredQuantity || 0
                            );
                            return Number(item.deliveredQuantity || 0) > 0;
                        }
                        return false;
                    });
                    return (
                        <div
                            key={order.i_d}
                            className={`order-card ${order.status === 'cancelled'
                                ? order.status
                                : order.delivery
                                } ${order.orderNumber === currentOrder.orderNumber
                                    ? 'selected-delivery'
                                    : ''
                                }`}
                        >
                            <div
                                onClick={() => {
                                    handleOrderSelect(order);
                                }}
                            >
                                <div>Order: #{order.orderNumber}</div>
                                <div>{`Placed Delivery (${deliveredQuantity}/${totalItems}): `}{`${order.delivery}`}</div>
                                <div>Payment: {order.status}</div>
                                <div>Table: {order.tableId}</div>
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
                                    'cancel_delivery_order'
                                )) &&
                                deliveredQuantity > 0 &&
                                !['completed'].includes(order.status) &&
                                curSession.active && (
                                    <button
                                        disabled={cancelling}
                                        style={{
                                            padding: '5px',
                                            borderRadius: '5px',
                                        }}
                                        className="cancel-order-btn cancel-delivery-btn"
                                        onClick={() => handleCancelDelivery(order)}
                                        title="Cancel Delivery"
                                    >
                                        Cancel Delivery
                                    </button>
                                )}
                        </div>
                    );
                })}
            </div>
        </div>
    );
};

const AddProduct = ({
    products, setProductAdd, categories, uoms, wrhs,
    countedStockList, setCountedStockList,
    companyRecord, addingProducts, setAddingProducts,
    setAlertState, setAlert, setAlertTimeout,
}) => {
    const { fetchServer, server, company, centralCompany, allowBacklogs, settings, fileSrc } = useContext(ContextProvider)
    const isAdmin = companyRecord?.status === 'admin'
    const canBacklog = isAdmin || allowBacklogs
    const todayStr = new Date().toISOString().slice(0, 10)

    // Configured in Settings > General Config > POS Reconciliation. Falls
    // back to all non-purchase warehouses while that setting hasn't loaded
    // yet, so the modal isn't briefly empty on first render.
    const posReconciliationSetting = settings.find((setting) => setting.name === 'posReconciliation')
    const configuredLocations = posReconciliationSetting?.locations
    const reconciliationWrhs = wrhs.filter((wh) => soldFrom(wh) && (!Array.isArray(configuredLocations) || configuredLocations.includes(wh.name)))

    const [category, setCategory] = useState('all')
    const [wrh1, setWrh1] = useState(reconciliationWrhs[0]?.name || 'default')
    const [postingDate, setPostingDate] = useState(todayStr)
    const [reconciliationRecord, setReconciliationRecord] = useState(null)
    const [loadingRecord, setLoadingRecord] = useState(false)
    const [pendingImages, setPendingImages] = useState({})
    const [uploadingImage, setUploadingImage] = useState(false)
    const [saving, setSaving] = useState(false)
    const [exporting, setExporting] = useState(false)

    const currentLocationRecord = reconciliationRecord?.locations?.find((loc) => loc.location === wrh1) || null
    const isLocationLocked = !!currentLocationRecord?.locked
    const isReadOnlyForUser = !!currentLocationRecord && !isAdmin
    const savedImages = currentLocationRecord?.images || []
    const pendingImagesForLoc = pendingImages[wrh1] || []
    const entryLocked = isLocationLocked || isReadOnlyForUser

    const buildFreshEntries = () => {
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
                countedQuantity: '',
                baseQuantity: 0,
                salesUom: product.salesUom,
                baseUom: uom1[0]?.base,
                costPrice: Number(product.costPrice),
                salesPrice: product.salesPrice,
                vipPrice: product.vipPrice,
                totalSales: '',
            }
        })
        reconciliationWrhs.forEach((wh) => {
            allEntries[wh.name] = [...wrhEntries]
        })
        return allEntries
    }

    const resetSalesEntries = () => {
        setCountedStockList(buildFreshEntries())
    }

    const applyRecordToEntries = (record) => {
        const base = buildFreshEntries()
        ;(record?.locations || []).forEach((loc) => {
            if (!base[loc.location]) return
            base[loc.location] = (loc.lines || []).map((line, index) => {
                const uom2 = uoms.filter((u) => u.code === line.salesUom)
                const multiple = Number(uom2[0]?.multiple) || 1
                const hasCounted = line.countedQuantity !== null && line.countedQuantity !== undefined
                return {
                    productId: line.productId,
                    index,
                    name: line.name,
                    category: line.category,
                    countedQuantity: hasCounted ? Math.round((line.countedQuantity / multiple) * 100) / 100 : '',
                    baseQuantity: hasCounted ? line.countedQuantity : 0,
                    salesUom: line.salesUom,
                    baseUom: line.baseUom,
                    costPrice: line.costPrice,
                    salesPrice: line.salesPrice,
                    vipPrice: line.vipPrice,
                    totalSales: hasCounted ? line.countedSalesValue : '',
                }
            })
        })
        setCountedStockList(base)
    }

    const fetchExistingReconciliation = async (date) => {
        setLoadingRecord(true)
        try {
            const resp = await fetchServer("POST", { postingDate: date }, "inventoryReconciliation/getForDate", server)
            if (resp?.err) {
                setAlertState('error')
                setAlert(resp?.mess || 'Failed to load reconciliation for this date.')
                setAlertTimeout(4000)
                setReconciliationRecord(null)
                resetSalesEntries()
                return
            }
            if (resp?.exists) {
                setReconciliationRecord(resp.record)
                applyRecordToEntries(resp.record)
            } else {
                setReconciliationRecord(null)
                resetSalesEntries()
            }
        } finally {
            setLoadingRecord(false)
        }
    }

    useEffect(() => {
        setAddingProducts(false)
        fetchExistingReconciliation(postingDate)
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [postingDate])

    useEffect(() => {
        if (reconciliationWrhs.length && !reconciliationWrhs.some((wh) => wh.name === wrh1)) {
            setWrh1(reconciliationWrhs[0].name)
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [reconciliationWrhs.map((wh) => wh.name).join(',')])

    const handleSalesUdpate = (e, index) => {
        const name = e.target.getAttribute('name')
        const value = e.target.value
        if (name && !entryLocked) {
            if (name === 'countedQuantity') {
                const uom2 = uoms.filter((uom) => {
                    return uom.code === countedStockList[wrh1][index].salesUom
                })
                const originalEntries = structuredClone({ countedStockList })
                var updatedWrh = [...countedStockList[wrh1]]
                updatedWrh[index][name] = value === '' ? '' : Number(value)
                updatedWrh[index].baseQuantity = value === '' ? 0 : Number(value) * Number(uom2[0]?.multiple || 1)
                if (wrh1 === 'vip') {
                    updatedWrh[index].totalSales = updatedWrh[index].baseQuantity * (Number(updatedWrh[index].vipPrice) || Number(updatedWrh[index].salesPrice))
                } else {
                    updatedWrh[index].totalSales = updatedWrh[index].baseQuantity * Number(updatedWrh[index].salesPrice)
                }
                setCountedStockList({ ...(originalEntries.countedStockList), [wrh1]: updatedWrh })
            }
        }
    }

    const handleImageFilesSelected = async (fileList) => {
        if (!fileList?.length || entryLocked) return
        setUploadingImage(true)
        try {
            const uploaded = []
            for (const file of Array.from(fileList)) {
                const folderPath = `${company}/Inventory Reconciliation/${postingDate}/${wrh1}`
                const uniqueMarker = `reconciliation-${postingDate}-${wrh1}-${Date.now()}-${Math.random().toString(36).slice(2)}`
                // eslint-disable-next-line no-await-in-loop
                const res = await uploadFile(file, folderPath, uniqueMarker, company, 'InventoryReconciliations', server)
                if (res?.err || (!res?.imgId && !res?.downloadLink)) {
                    setAlertState('error')
                    setAlert(res?.mess || `Failed to upload ${file.name}`)
                    setAlertTimeout(4000)
                    continue
                }
                uploaded.push({
                    imgId: res.imgId || '',
                    downloadLink: res.downloadLink || '',
                    viewLink: res.viewLink || '',
                    webViewLink: res.webViewLink || '',
                    fileName: file.name,
                    mimeType: file.type,
                    uploadedBy: companyRecord?.emailid || '',
                    uploadedAt: Date.now(),
                })
            }
            if (uploaded.length) {
                setPendingImages((prev) => ({ ...prev, [wrh1]: [...(prev[wrh1] || []), ...uploaded] }))
                setAlertState('success')
                setAlert(`${uploaded.length} file(s) ready to save.`)
                setAlertTimeout(2000)
            }
        } finally {
            setUploadingImage(false)
        }
    }

    const handleSaveReconciliation = async () => {
        if (saving || entryLocked) return
        const entries = countedStockList[wrh1] || []
        const totalImages = savedImages.length + pendingImagesForLoc.length
        if (!totalImages) {
            setAlertState('error')
            setAlert('Please upload at least one photo or file of the counted stock before saving.')
            setAlertTimeout(4000)
            return
        }
        const countedLines = entries
            .filter((entry) => entry.countedQuantity !== '' && entry.countedQuantity !== undefined && entry.countedQuantity !== null)
            .map((entry) => ({ productId: entry.productId, countedQuantity: entry.baseQuantity }))
        if (!countedLines.length) {
            setAlertState('error')
            setAlert('Enter at least one counted quantity before saving.')
            setAlertTimeout(4000)
            return
        }
        setSaving(true)
        setAlertState('info')
        setAlert('Saving reconciliation...')
        setAlertTimeout(60000)
        try {
            const resp = await fetchServer("POST", {
                postingDate,
                location: wrh1,
                newImages: pendingImagesForLoc,
                countedLines,
                clientTxnId: generateClientTxnId(),
            }, "inventoryReconciliation/save", server)
            if (resp?.err) {
                setAlertState('error')
                setAlert(resp?.mess || 'Failed to save reconciliation.')
                setAlertTimeout(5000)
                return
            }
            setReconciliationRecord(resp.record)
            setPendingImages((prev) => ({ ...prev, [wrh1]: [] }))
            const totals = resp.totals || {}
            setAlertState('success')
            setAlert(`Saved. Over: ${Number(totals.positiveDifferenceQty || 0)} / Short: ${Math.abs(Number(totals.negativeDifferenceQty || 0))}`)
            setAlertTimeout(5000)
        } catch (e) {
            setAlertState('error')
            setAlert('Network error while saving reconciliation.')
            setAlertTimeout(4000)
        } finally {
            setSaving(false)
        }
    }

    const handleExport = async (format) => {
        if (!currentLocationRecord) return
        setExporting(true)
        try {
            const fn = format === 'excel' ? exportReconciliationExcel : exportReconciliationPDF
            await fn({
                companyInfo: { name: company, logoUrl: centralCompany?.logoUrl || null },
                postingDate,
                location: wrh1,
                lines: currentLocationRecord.lines || [],
            })
        } finally {
            setExporting(false)
        }
    }

    return (
        <>
            <div className='reconcileproduct'>
                <div className='add-products'>
                    <div className='reconcile-date-row'>
                        <label>Posting Date</label>
                        <input
                            type='date'
                            value={postingDate}
                            disabled={!canBacklog}
                            min={!canBacklog ? todayStr : undefined}
                            max={!canBacklog ? todayStr : undefined}
                            onChange={(e) => {
                                if (!canBacklog) return
                                setPostingDate(e.target.value)
                            }}
                        />
                        {loadingRecord && <span className='reconcile-loading-tag'>Loading...</span>}
                        {isLocationLocked && <span className='reconcile-locked-tag'>Locked ({currentLocationRecord?.lockedReason})</span>}
                        {isReadOnlyForUser && !isLocationLocked && <span className='reconcile-readonly-tag'>Already saved, read only</span>}
                    </div>
                    <div className='slprwh-cover' onClick={(e) => {
                        const name = e.target.getAttribute('name')
                        if (name) {
                            setCategory('all')
                            setWrh1(name)
                        }
                    }}>
                        {
                            reconciliationWrhs.map((wh, id) => (
                                <div key={id} className={'slprwh ' + (wrh1 === wh.name ? 'slprwh-clicked' : '')} name={wh.name}>{wh.name}</div>
                            ))
                        }
                        {!entryLocked && <div
                            className='slprwh-print'
                            onClick={() => {
                                resetSalesEntries()
                            }}
                        >Reset</div>}
                    </div>
                    <div className='reconcile-image-section'>
                        <div className='reconcile-image-list'>
                            {savedImages.map((img, idx) => (
                                <a key={`saved-${idx}`} href={(img.imgId && fileSrc(img.imgId)) || img.viewLink || img.downloadLink} target='_blank' rel='noreferrer' className='reconcile-image-thumb saved'>{img.fileName || 'File'}</a>
                            ))}
                            {pendingImagesForLoc.map((img, idx) => (
                                <span key={`pending-${idx}`} className='reconcile-image-thumb pending'>{img.fileName || 'File'} (unsaved)</span>
                            ))}
                        </div>
                        {!entryLocked && <label className='reconcile-upload-btn'>
                            {uploadingImage ? 'Uploading...' : 'Upload Closing Stock Photo(s) or File(s)'}
                            <input
                                type='file'
                                accept={UPLOAD_ACCEPT}
                                multiple
                                disabled={uploadingImage}
                                style={{ display: 'none' }}
                                onChange={(e) => { handleImageFilesSelected(e.target.files); e.target.value = '' }}
                            />
                        </label>}
                    </div>
                    <div className='add-products-button'>
                        {!entryLocked && <div
                            className='add-products-button-add'
                            style={{ cursor: (saving || addingProducts) ? 'not-allowed' : 'pointer' }}
                            onClick={() => { if (!saving) handleSaveReconciliation() }}
                        >{saving ? 'Saving...' : 'Save'}</div>}
                        {currentLocationRecord && <div
                            className='add-products-button-add'
                            style={{ cursor: exporting ? 'not-allowed' : 'pointer' }}
                            onClick={() => handleExport('excel')}
                        >Export Excel</div>}
                        {currentLocationRecord && <div
                            className='add-products-button-add'
                            style={{ cursor: exporting ? 'not-allowed' : 'pointer' }}
                            onClick={() => handleExport('pdf')}
                        >Export PDF</div>}
                        <div
                            className='add-products-button-cancel'
                            onClick={() => {
                                setProductAdd(false)
                                setCountedStockList({})
                            }}
                        >Close</div>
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
                                return (wrhs.find((wh) => { return wh.name === wrh1 })?.productCategories?.includes(cat.code) && <option key={id} value={cat.code}>{cat.name}</option>)
                            })}
                        </select>
                    </div>
                    <div className='add-products-title slprwh-add'>Enter Counted Closing Stock</div>
                    <div className='add-products-content-wrapper'>
                        <div className='add-products-content-header'>
                            <div>Product Name</div>
                            <div>Product ID</div>
                            <div>Counted Quantity</div>
                            <div>Sales UOM</div>
                            <div>{
                                `Counted Sales Value (${countedStockList[wrh1]?.reduce((sum, entry) => sum + Math.abs(Number(entry.totalSales || 0)), 0).toLocaleString()})`
                            }</div>
                        </div>
                        {Object.keys(countedStockList).length === 0 && <div className='load-products'><span>Loading Products...</span></div>}
                        {countedStockList[wrh1]?.filter((flent) => {
                            if (flent.salesPrice || flent.vipPrice) {
                                if (category === 'all') {
                                    if (wrhs.find((wh) => { return wh.name === wrh1 })?.productCategories?.includes(flent.category)) {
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
                                            name='countedQuantity'
                                            placeholder={entry.name}
                                            value={twoDp(entry.countedQuantity)}
                                            onChange={(e) => { handleSalesUdpate(e, entry.index) }}
                                            disabled={entryLocked}
                                        />
                                    </div>
                                    <div>
                                        <select
                                            name='salesUom'
                                            value={entry.salesUom}
                                            onChange={(e) => { handleSalesUdpate(e, entry.index) }}
                                            disabled={true}
                                        >
                                            {uoms.map((uom, idx) => {
                                                return (
                                                    <option key={idx} value={uom.code}>{uom.name}</option>
                                                )
                                            })}
                                        </select>
                                    </div>
                                    <div>
                                        {Number(entry.totalSales || 0).toLocaleString()}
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

const DeliveryDashboard = ({
    sessions, allDeliverySessions, setAllDeliverySessions, profiles, employees, companyRecord,
    isLive, liveErrorMessages, sessionEnded, setEndSession, setStartSession, wrhs,
    setViewSessions, deliveryWrhAccess, allSessions, setAllSessions, setAllSessionOrders, setSessionUser, getSessionEnd,
    setWrh, allSessionOrders, getPosOrders, getSessionSales, curSession,
    setAlertState, setAlert, setAlertTimeout, tables, setProductAdd, setReviewOpen, mergeAndPersistOrders, mergeAndPersistSessions, say, nameOf,
}) => {
    const { fetchServer, server, company } = useContext(ContextProvider)
    const [pendingSessions, setPendingSessions] = useState([])
    const [showReports, setShowReports] = useState(false);
    useEffect(() => {
        var pendingSessions = allDeliverySessions?.filter((session) => {
            return (session.employee_id !== 'theplantainplanet22@gmail.com' &&
                session.active && (getSessionEnd(new Date().getTime()) > getSessionEnd(session.start))
            )
        })
        setPendingSessions(pendingSessions)
        // getSessionEnd is remade on every render, so listing it would rerun this
        // each render. The listed values are the real triggers.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [allDeliverySessions])

    useEffect(() => {
        const getSessionsData = async () => {
            getPosOrders({ company, companyRecord })
            const sessionDays = 50 * 24 * 60 * 60 * 1000
            const allowedFromDays = Date.now() - sessionDays
            const sessionsResponse = await fetchServer("POST", {
                database: company,
                collection: "POSSessions",
                prop: {
                    type: 'delivery',
                    start: { $gte: allowedFromDays }
                }
            }, "getDocsDetails", server);
            if (!sessionsResponse?.err && Array.isArray(sessionsResponse?.record)) {
                mergeAndPersistSessions(sessionsResponse.record)
            }
        }
        getSessionsData()
        // Runs once when the screen opens; the helpers it calls are remade on every
        // render.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [server])

    const showPendingSessionAlert = () => {
        say({
            title: 'Earlier delivery sessions have to be ended first',
            message: 'A new session cannot start while delivery sessions from an earlier business day are still open.',
            lists: [{ title: `${pendingSessions.length} session${pendingSessions.length === 1 ? '' : 's'} still open`, lines: sessionLines(pendingSessions, nameOf) }],
            next: 'End each one on this page, then start the new one.',
        })
    }
    return (
        <>
            <div className='pos-container'>
                <div className='pos-session-board-nav'>
                    <div className={'live-nav'}>
                        {(companyRecord?.status === 'admin' || companyRecord?.permissions.includes('reconcile_inventory')) && <button
                            className="action-btn"
                            onClick={() => setProductAdd(true)}
                            style={{ marginRight: '10px' }}
                        >
                            Reconcile Inventory
                        </button>}
                        {(companyRecord?.status === 'admin' || companyRecord?.permissions.includes('review_inventory_reconciliation')) && <button
                            className="action-btn"
                            onClick={() => setReviewOpen(true)}
                            style={{ marginRight: '10px' }}
                        >
                            Review Reconciliations
                        </button>}
                        {(companyRecord?.status === 'admin' || companyRecord?.permissions.includes('access_pos_deliveries')) && <button
                            className="action-btn"
                            onClick={() => {
                                var wrhAccess = Object.keys(deliveryWrhAccess).filter((wrh) => {
                                    return deliveryWrhAccess[wrh]
                                })
                                setWrh(wrhAccess[0])
                                setViewSessions(false)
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

                <div className='pos-session-board-view'>
                    <div className='pos-session-card-list'>
                        {profiles?.map((profile) => {
                            if (profile.status !== 'admin' || companyRecord.status === 'admin') {
                                var hasPosDeliveryAccess = false
                                let wrhsPosObj = {}
                                let wrhsDeliveryObj = {}
                                wrhs.forEach((wrh) => {
                                    if (!soldFrom(wrh)) return
                                    wrhsPosObj[wrh.name] = (profile.permissions.includes(`pos_${wrh.name}`) || profile.permissions.includes('all'))
                                    wrhsDeliveryObj[wrh.name] = (profile.permissions.includes(`delivery_${wrh.name}`) || profile.permissions.includes('all'))
                                })
                                const userDeliveryWrhAccess = { ...wrhsDeliveryObj }
                                Object.keys(userDeliveryWrhAccess).forEach((wrh) => {
                                    if (userDeliveryWrhAccess[wrh]) {
                                        hasPosDeliveryAccess = true
                                        return
                                    }
                                })
                                if ((profile.permissions.includes('delivery') && hasPosDeliveryAccess) || profile.permissions.includes('all')) {
                                    const { firstName, lastName } = ((profile.status === 'admin' && profile.access === 'admin') ? {
                                        firstName: 'Admin', lastName: ''
                                    } : employees.find(employee => { return employee.i_d === profile.emailid }))

                                    const employeeSessions = allDeliverySessions?.filter(session => {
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

                                        if ((new Date().getTime()) >= getSessionEnd(employeeSession.start) || employeeSession.end) {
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
                                                    onClick={() => {
                                                        if (profile.status !== 'admin' || companyRecord?.status === 'admin') {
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
                                                                        if (![null, undefined].includes(ordersResponse.record && Array.isArray(ordersResponse.record))) {
                                                                            mergeAndPersistOrders(ordersResponse.record)
                                                                            say({ tone: 'info', title: 'The orders have loaded', message: `${nameOf(profile.emailid)}'s session can be checked now.`, next: 'Press End Session again.' })
                                                                        }
                                                                    }
                                                                }
                                                            }
                                                            if (sessionLive) {
                                                                validateUserSession()
                                                            } else {
                                                                if (![null, undefined].includes(employeeSession)) {
                                                                    if (!employeeSession.end) {
                                                                        validateUserSession()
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
                                                                    setSessionUser({
                                                                        profile: profile,
                                                                    })
                                                                    if ([null, undefined].includes(employeeSession)) {
                                                                        if (pendingSessions.length) {
                                                                            showPendingSessionAlert()
                                                                        } else {
                                                                            setWrh('')
                                                                            setStartSession(true)
                                                                        }
                                                                    } else {
                                                                        if (employeeSession.end) {
                                                                            if (pendingSessions.length) {
                                                                                showPendingSessionAlert()
                                                                            } else {
                                                                                setWrh('')
                                                                                setStartSession(true)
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
                                                            say({ title: 'This is an admin session', message: 'Only the Super Admin can start or end it.', next: 'Ask the Super Admin to do this.' })
                                                        }
                                                    }}
                                                >{sessionLive ? 'End Session' : ([null, undefined].includes(employeeSession) ? 'Start Session' : (employeeSession.end ? 'Start Session' : 'End Session'))}</div>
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
                        type="delivery"
                        sessions={allDeliverySessions}
                        orders={allSessionOrders}
                        tables={tables}
                        employees={employees}
                        onClose={() => setShowReports(false)}
                    />
                )}
            </div>
        </>
    )
}
