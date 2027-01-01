import React, { useState, useEffect, useContext, useRef } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import {
    IoArrowBack, IoChevronBack, IoChevronForward, IoSyncOutline, IoListOutline, IoPlayCircleOutline,
    IoStopCircleOutline, IoCheckmarkCircle, IoCheckmarkDoneOutline, IoClose, IoAdd, IoRemove, IoSearch,
    IoClipboardOutline, IoDocumentTextOutline,
} from 'react-icons/io5';
import ContextProvider from '../../Resources/ContextProvider';
import { Button, Card, Dialog, Empty, Field, Loading, Notice, Paged, SearchBox, SectionHead, Stat, Tabs, Tag } from '../Shared/ui/kit';
import TableBoard from '../PointOfSales/parts/TableBoard';
import { fitsIndustry } from '../Shared/industryFit';
import QtyPad from '../PointOfSales/parts/QtyPad';
import SessionBanner, { dayClockText, runningFor } from '../PointOfSales/parts/SessionBanner';
import '../PointOfSales/parts/posParts.css';
import './Delivery.css';
import SessionNotice from '../Shared/SessionNotice/SessionNotice'
import { namesFrom, orderLines, sessionLines, humanise } from '../../Resources/sessionNotices'
import TransactionReports from '../Shared/TransactionReports/TransactionReports';
import useRecipeDishes from '../Shared/useRecipeDishes';
import { useTillProducts } from '../Shared/vat';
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
import { getTerminalId } from '../../Resources/clientTxnId';
import { confirmAction } from '../../Resources/confirmAction'
import { sellsNow, soldFrom } from '../../Resources/locations'
import { twoDp } from '../../Resources/twoDp';

// What the till calls the places orders come from. A shop has tills where a
// restaurant has tables. A workspace without an industry reads as it always has.
const usePlaceWord = () => {
    const { posSettings, centralCompany, enabledModules } = useContext(ContextProvider)
    const mode = posSettings?.posSettings?.find((setting) => setting.active)
    const noun = fitsIndustry(centralCompany, enabledModules).chosen && mode?.type !== 'restaurant' ? 'till' : 'table'
    return { noun, Noun: noun === 'till' ? 'Till' : 'Table' }
}

const Delivery = () => {
    const { noun, Noun } = usePlaceWord()
    // =========================================
    // 1. Context and State Management
    // =========================================
    const {
        storePath, intervalPeriod, posSettings, paymentMethods,
        fetchServer, server, company, companyRecord,
        setAlert, setAlertState, setAlertTimeout, settings, deliveryWrhAccess, employees,
        profiles, fetchProfiles, getProductsWithStock,
        products: ownProducts, setProducts, getProducts, getEmployeeName,
        fetchTables, tables, tablesRead, setTables, fetchSessions, fetchAllSessions, posOrders, getPosOrders,
        getSessionEnd, getSessionStart, allSessions, setAllSessions, isLive, setIsLive, liveErrorMessages, setLiveErrorMessages,
        deliverySessions, allDeliverySessions, setAllDeliverySessions, setDeliverySessions,
        mergeAndPersistOrders, mergeAndPersistSessions, fetchSessionsByRange, fetchOrdersByRange,
    } = useContext(ContextProvider);
    const products = useTillProducts(ownProducts)
    const recipeDishes = useRecipeDishes()

    // Core States
    const [loading, setLoading] = useState(false);
    const [isSyncing, setIsSyncing] = useState(false);
    const [activeScreen, setActiveScreen] = useState('home');
    const [orderTables, setOrderTables] = useState([]);
    const [currentTable, setCurrentTable] = useState(null)
    const [, setOpeningCash] = useState(0);
    const [, setCountedSales] = useState({})
    const [, setPosSalesDifference] = useState({})
    // Counting stock and the reconciliation reports moved to Inventory,
    // Reconciliation. Links that still ask for them here, including General
    // Ledger links to a shortage recovery saved before the move, are sent on
    // with what they asked for, so the same record opens there.
    const deepLinkLocation = useLocation()
    const navigateTo = useNavigate()
    useEffect(() => {
        const params = new URLSearchParams(deepLinkLocation.search)
        const open = params.get('open')
        if (open === 'reconcile' || open === 'review') {
            navigateTo(`/inventory?tab=reconcile&view=${open === 'review' ? 'reports' : 'count'}`, { replace: true })
            return;
        }
        const openGlSource = params.get('openGlSource')
        if (!openGlSource || openGlSource.split(':')[0] !== 'POSSessions') return;
        const onward = new URLSearchParams({ openGlSource, openGlDate: params.get('openGlDate') || '' })
        if (params.get('openGlHandler')) onward.set('openGlHandler', params.get('openGlHandler'))
        navigateTo(`/inventory?${onward.toString()}`, { replace: true })
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [])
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
        if ((tables?.length || tablesRead) && sessions !== null && companyRecord?.emailid) {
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
    }, [tables, tablesRead, sessions, companyRecord, setIsLive])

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
            getProductsWithStock(company, ownProducts)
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
                // The copies kept on the table go stale and some have no
                // createdAt, so orders waiting for delivery were missed. The
                // orders themselves decide; a copy only stands in for an order
                // this device has not loaded yet.
                const known = new Map((allOrders || []).filter((order) => order?.orderNumber).map((order) => [order.orderNumber, order]))
                const waiting = new Map()
                activeOrders.forEach((copy) => {
                    if (!known.has(copy.orderNumber)) waiting.set(copy.orderNumber, copy)
                })
                known.forEach((order) => {
                    if (order.delivery === 'pending' && order.status !== 'cancelled' && order.tableId !== undefined) waiting.set(order.orderNumber, order)
                })
                activeOrders.length = 0
                waiting.forEach((order) => activeOrders.push(order))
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
                            const before = wrhPendingItems.length
                            let actualOrder = allOrders.find(order => order.orderNumber === activeOrder.orderNumber)
                            // console.log(actualOrder)                       
                            if (![null, undefined].includes(actualOrder)) {
                                actualOrder.items.forEach((item) => {
                                    if (wrhCategories[wrh].includes(item.category) && item.delivery !== 'completed') {
                                        wrhPendingItems.push(item)
                                    }
                                })
                            }

                            // Only an order with something for this place counts.
                            if (wrhPendingItems.length > before) {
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
            products: ownProducts,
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
        ownProducts,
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
                (ownProducts.length && getProductsWithStock(company, ownProducts)),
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
                getProductsWithStock(company, ownProducts)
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
        // No session yet: ask for one, since an order belongs to a session.
        if (table && !loadSession && !startSession && !curSession?.i_d) { setStartSession(true); return }
        if (!loadSession && !startSession && !endSession) {
            if (
                table.status !== 'available' &&
                (companyRecord?.status !== 'admin' &&
                    !companyRecord?.permissions.includes('access_delivery_sessions'))
            ) {
                setAlertState('error');
                setAlert(`${Noun} ${table.name} is not available. Still in use!`);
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
        //     getProductsWithStock(company, ownProducts);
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
            // A dish made from a recipe is checked by its ingredients on the server.
            const product = recipeDishes.has(entry.i_d) ? null : products.find((p) => p.i_d === entry.i_d);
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
            }
        })

        // Name (ID) of the person whose session this is.
        const sessionPerson = (fallback) => {
            const id = (sessionUser === null) ? curSession?.employee_id : sessionUser.profile.emailid
            const person = employees.find((employee) => employee.i_d === id)
            // Someone with no employee record, such as the owner, is still named by their ID.
            if (person) return `${`${person.firstName || ''} ${person.lastName || ''}`.trim()} (${person.i_d})`
            return id && fallback ? `${fallback} (${id})` : fallback
        }
        const runsSessions = companyRecord.status === 'admin' || companyRecord.permissions?.includes('access_pos_deliveries')
        const startPlaces = sessionUser === null
            ? wrhs.filter((warehouse) => deliveryWrhAccess[warehouse.name] && sellsNow(warehouse)).map((warehouse) => warehouse.name)
            : posDeliveryAccess
        const closeStart = () => {
            setStartSession(false)
            setSessionUser(null)
        }
        const closeEnd = () => {
            setEndSession(false)
            setSessionUser(null)
            setCountedSales({})
            setPosSalesDifference({})
        }
        const endRecord = sessionUser?.curSession || curSession
        const startFor = sessionPerson(curSession === null ? '' : 'Admin')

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
                        title={`Start a delivery session${startFor ? ` for ${startFor}` : ''}`}
                        onClose={runsSessions ? closeStart : undefined}
                        footer={(
                            <>
                                {runsSessions ? <Button variant='quiet' disabled={loading} onClick={closeStart}>Cancel</Button> : null}
                                <Button variant='primary' className='till-go' onClick={handleStartSession} disabled={loading || !wrh}><IoPlayCircleOutline /> {loading ? 'Starting...' : `Start session${wrh ? ` at ${wrh}` : ''}`}</Button>
                            </>
                        )}
                    >
                        <div className='till-hero is-start'>
                            <IoPlayCircleOutline aria-hidden='true' />
                            <div>
                                <strong>Not delivering yet</strong>
                                <small>{`Once started, ${sessionPerson('this person') || 'this person'} can deliver orders${wrh ? ` at ${wrh}` : ''}.`}</small>
                            </div>
                        </div>
                        <dl className='till-facts'>
                            <div><dt>Delivers</dt><dd>{sessionPerson('Admin') || 'You'}</dd></div>
                            <div><dt>Sales post</dt><dd>{wrh || 'Not picked yet'}</dd></div>
                            <div><dt>Closes by itself at</dt><dd>{dayClockText(getSessionEnd(currentTime.getTime()))}</dd></div>
                        </dl>
                        <div>
                            <span className='ux-label'>Sales post</span>
                            {startPlaces.length ? (
                                <div className='till-method-grid' role='group' aria-label='Sales post'>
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
                                            <small>{wrh === name ? 'Delivering here' : 'Tap to pick'}</small>
                                        </button>
                                    ))}
                                </div>
                            ) : (
                                <Notice tone='warn' title='No sales post is open to this person'>Give them Delivery access to a sales post in Settings, Users, then start the session again.</Notice>
                            )}
                        </div>
                    </Dialog>
                )}
                {endSession && endRecord && (
                    <Dialog
                        title={`End the delivery session for ${sessionPerson('Admin') || 'Admin'}`}
                        onClose={closeEnd}
                        footer={(
                            <>
                                <Button disabled={loading} onClick={closeEnd}>Cancel</Button>
                                <Button variant='primary' className='till-stop' onClick={() => handleEndSession(salesShortages)} disabled={loading}><IoStopCircleOutline /> {loading ? 'Ending...' : 'End session'}</Button>
                            </>
                        )}
                    >
                        <div className='till-hero is-end'>
                            <span className='till-pulse' aria-hidden='true' />
                            <div>
                                <strong>Session live</strong>
                                <small>{`${endRecord.wrh ? `${endRecord.wrh}. ` : ''}Started ${dayClockText(endRecord.start)}, running ${runningFor(endRecord.start, currentTime)}. Ending it stops deliveries until a session is started again.`}</small>
                            </div>
                        </div>
                        <div className='till-sums'>
                            <div className={salesShortages > 0 ? 'till-sum is-over' : 'till-sum'}>
                                <span>Not delivered, product shortage</span>
                                <strong>{money(salesShortages)}</strong>
                            </div>
                            <div className='till-sum'>
                                <span>Orders not fully delivered</span>
                                <strong>{shortOrders.size}</strong>
                            </div>
                        </div>
                        {shortOrders.size > 0 ? (
                            <Notice
                                tone='warn'
                                title={`${shortOrders.size} order${shortOrders.size === 1 ? '' : 's'} not fully delivered`}
                                action={<Button small onClick={() => say({
                                    tone: 'info',
                                    title: `${shortOrders.size} order${shortOrders.size === 1 ? '' : 's'} not fully delivered`,
                                    message: 'The amount on each is what is still to be delivered.',
                                    lists: [{ title: 'Orders to deliver', lines: orderLines([...shortOrders.values()], nameOf) }],
                                    next: `To clear one, close the End Session box and deliver it from the ${noun}s.`,
                                })}>View the orders</Button>}
                            >
                                These make up the shortage above. To clear it, cancel this and deliver them from the {noun}s.
                            </Notice>
                        ) : <p className='ux-note'>Everything ordered at this person's sales posts has been delivered.</p>}
                    </Dialog>
                )}
            </>
        );
    };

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

    const money = (value) => `₦${Number(value || 0).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
    const placeName = (name) => String(name || '').replace(/\b\w/g, (c) => c.toUpperCase())
    const seesAllSessions = companyRecord?.status === 'admin' || companyRecord?.permissions?.includes('access_pos_deliveries')
    const selfName = companyRecord?.access === 'admin' ? 'Super Admin' : `${getEmployeeName(companyRecord?.emailid)} (${companyRecord?.emailid})`

    const leaveOrderScreen = () => {
        fetchTables(company)
        setTableOrders([])
        setActiveScreen('home')
        setCurrentTable(null)
        setCurrentOrder(null)
        setPlacingOrder(false)
        setMakingPayment(false)
        setDeliveryCompleted(false)
    }

    // Every warning says what to do about it.
    const renderSessionNotices = (compact = false) => (
        <>
            {!isLive ? (
                <div className='ux-message'>
                    <Notice tone='bad' title='Not connected to the server' action={<Button small disabled={isSyncing} onClick={handleSyncOfflineDelivery}>{isSyncing ? 'Syncing...' : 'Sync now'}</Button>}>
                        {liveErrorMessages ? `${liveErrorMessages}. ` : ''}Deliveries are kept on this device and sent when the connection is back. Press Sync now once the network returns.
                    </Notice>
                </div>
            ) : null}
            {compact ? null : renderSessionBanner()}
        </>
    )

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
                onOpen={compact && stopped && seesAllSessions ? () => setViewSessions(true) : undefined}
                hint={stopped && !seesAllSessions ? 'Ask your supervisor to start one.' : ''}
                action={stopped && seesAllSessions ? <Button small onClick={() => setViewSessions(true)}><IoListOutline /> Open all sessions</Button> : null}
            />
        )
    }

    // How many of an item this delivery takes, and how many are still owed.
    const takeOf = (item) => Number(item.orderQuantity || (item.remainingQuantity || item.quantity))
    const leftOf = (item) => {
        const placed = (posCurrentOrder?.items || []).find((itm) => itm.i_d === item.i_d) || item
        return Number(placed.quantity || 0) - Number(placed.deliveredQuantity || 0)
    }
    const setTake = (item, next) => {
        if (next <= 0) handleRemoveItem(item.i_d)
        else handleAddItem(item, next)
    }
    const closeQtyPad = () => {
        setSelectedProduct(null)
        setQuantity('')
    }
    const enterQty = () => {
        // 0 takes the item off this delivery, as the minus button does.
        if (selectedProduct && quantity !== '' && Number(quantity) <= 0) {
            handleRemoveItem(selectedProduct.i_d)
            closeQtyPad()
            return
        }
        handleKeypadEnter()
    }

    const placeDelivery = () => {
        var totalItems = 0
        var deliveredQuantity = 0
        currentOrder.items.forEach((item) => {
            if (wrhCategories[wrh].includes(item.category)) {
                totalItems += Number(item.quantity)
                deliveredQuantity += Number(item?.deliveredQuantity || 0)
            }
        })
        if (deliveredQuantity < totalItems) {
            handleOrderDelivery(currentOrder, posCurrentOrder)
        } else {
            setAlertState('error')
            setAlert('Nothing to Post. You Have Completed Your Delivery!')
            setAlertTimeout(3000)
        }
    }

    const DELIVERY_STATE = { pending: 'waiting for delivery', completed: 'delivered', cancelled: 'cancelled' }

    const renderOrderScreen = () => {
        const lines = currentOrder.items.filter((item) => item.delivery !== 'completed' && wrhCategories[wrh]?.includes(item.category))
        const canChange = currentOrder.status === 'new' || currentOrder.delivery === 'pending'
        const deliverable = currentOrder.delivery !== 'cancelled' && currentOrder.delivery !== 'completed'
        const blocked = currentOrder?.items.length === 0 || placingOrder
            || ((companyRecord?.status !== 'admin' && !companyRecord?.permissions.includes('access_pos_sessions')) && (curSession.wrh !== wrh))
            || !curSession.active || currentOrder.status === 'cancelled'
        const taking = lines.reduce((sum, item) => sum + takeOf(item), 0)
        const deliveryText = currentOrder.status === 'new' ? 'no order picked' : (DELIVERY_STATE[currentOrder.delivery] || currentOrder.delivery || 'not started')
        return (
            <>
                <div className='till-screen'>
                    <SectionHead
                        title={<span className='till-title'>{currentOrder.tableName}{renderSessionBanner(true)}</span>}
                        description={`${currentOrder.orderNumber ? `Order #${currentOrder.orderNumber}, ` : ''}${deliveryText}. ${placeName(wrh)}, delivered by ${selfName}.`}
                        actions={(
                            <>
                                <Button disabled={placingOrder} onClick={leaveOrderScreen}><IoArrowBack /> Back to {noun}s</Button>
                                <Button iconOnly aria-label={`Previous ${noun}`} title={`Previous ${noun}`} onClick={() => switchTable({ target: { name: 'prevTable' } })}><IoChevronBack /></Button>
                                <Button iconOnly aria-label={`Next ${noun}`} title={`Next ${noun}`} onClick={() => switchTable({ target: { name: 'nextTable' } })}><IoChevronForward /></Button>
                                {(companyRecord?.status === 'admin' || companyRecord?.permissions.includes('place_multiple_deliveries')) && (
                                    <Button disabled={placingOrder} onClick={() => postAllDeliveries()} title={`Delivers what is left on every order at this ${noun}`}>
                                        <IoCheckmarkDoneOutline /> Deliver every order here
                                    </Button>
                                )}
                            </>
                        )}
                    />
                    {renderSessionNotices(true)}
                    <div className='till-work'>
                        <Card title={`Orders at this ${noun}`} description='Pick an order to deliver what is left on it.' flush>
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
                        </Card>
                        <Card
                            className='till-order-card'
                            title='To deliver'
                            description={lines.length ? `${lines.length} ${lines.length === 1 ? 'item' : 'items'} from ${placeName(wrh)}` : 'Nothing left here'}
                            actions={currentOrder.orderNumber && currentOrder.status !== 'new'
                                ? <Tag tone={{ pending: 'warn', completed: 'good', cancelled: 'bad' }[currentOrder.delivery] || 'info'}>{deliveryText.replace(/^./, (c) => c.toUpperCase())}</Tag>
                                : null}
                            flush
                        >
                            <div className='till-ticket'>
                                <div className='till-lines'>
                                    {lines.length ? lines.map((item) => {
                                        const take = takeOf(item)
                                        const left = leftOf(item)
                                        return (
                                            <div key={item.i_d} className='till-line'>
                                                <div className='till-line-name'>
                                                    <strong>{item.name}</strong>
                                                    <span className='ux-note'>{`${item.i_d}. ${left.toLocaleString(undefined, { maximumFractionDigits: 2 })} of ${Number(item.quantity || 0).toLocaleString(undefined, { maximumFractionDigits: 2 })} still to deliver`}</span>
                                                </div>
                                                {canChange ? (
                                                    <div className='till-step' role='group' aria-label={`Quantity of ${item.name} to deliver`}>
                                                        <Button small iconOnly aria-label={`One less ${item.name}`} title={take <= 1 ? 'Take it off this delivery' : 'One less'} onClick={() => setTake(item, take - 1)}><IoRemove /></Button>
                                                        <button type='button' className='till-qty' aria-label={`Type how many ${item.name} to deliver`} title='Type a quantity' onClick={() => { setQuantity(''); setSelectedProduct(item) }}>{take.toLocaleString(undefined, { maximumFractionDigits: 2 })}</button>
                                                        <Button small iconOnly aria-label={`One more ${item.name}`} title={take >= left ? 'That is all that is left to deliver' : 'One more'} disabled={take >= left} onClick={() => setTake(item, take + 1)}><IoAdd /></Button>
                                                    </div>
                                                ) : <span className='till-qty is-fixed'>x {take.toLocaleString(undefined, { maximumFractionDigits: 2 })}</span>}
                                                {canChange ? <Button small iconOnly variant='quiet' aria-label={`Leave ${item.name} out of this delivery`} title='Leave out of this delivery' onClick={() => handleRemoveItem(item.i_d)}><IoClose /></Button> : null}
                                            </div>
                                        )
                                    }) : (
                                        <Empty title={currentOrder.status === 'new' ? 'Pick an order' : 'Nothing left to deliver here'}>
                                            {currentOrder.status === 'new'
                                                ? `Pick one from the orders at this ${noun} to see what is left to deliver.`
                                                : `Every item from ${placeName(wrh)} on this order has been delivered, or was left out. Pick the order again to bring back an item you left out.`}
                                        </Empty>
                                    )}
                                </div>
                                <div className='till-foot'>
                                    <div className='till-total'><span>Delivering now</span><strong>{taking.toLocaleString(undefined, { maximumFractionDigits: 2 })} {taking === 1 ? 'item' : 'items'}</strong></div>
                                    {deliverable && currentOrder.orderNumber && currentOrder.status !== 'new' ? <small className='dlv-foot-note'>Order #{currentOrder.orderNumber}</small> : null}
                                    {deliverable ? (
                                        <Button variant='primary' className='till-go' onClick={placeDelivery} disabled={blocked}>
                                            <IoCheckmarkCircle /> {placingOrder ? 'Delivering...' : 'Deliver this order'}
                                        </Button>
                                    ) : null}
                                    {deliverable && !curSession.active ? <small className='dlv-foot-note'>Your session has ended. Ask your supervisor to start one before delivering.</small> : null}
                                </div>
                            </div>
                        </Card>
                    </div>
                </div>
                <Button
                    variant='primary'
                    className='till-see-order'
                    onClick={() => document.querySelector('.till-order-card')?.scrollIntoView({ behavior: 'smooth', block: 'start' })}
                >
                    <span>See what to deliver</span>
                    <strong>{taking.toLocaleString(undefined, { maximumFractionDigits: 2 })} {taking === 1 ? 'item' : 'items'}</strong>
                </Button>
                {selectedProduct && <QtyPad
                    title={`How many ${selectedProduct.name} to deliver`}
                    note={`Up to ${leftOf(selectedProduct).toLocaleString(undefined, { maximumFractionDigits: 2 })} are left to deliver. 0 leaves it out of this delivery.`}
                    value={quantity}
                    onChange={setQuantity}
                    onEnter={enterQty}
                    onClose={closeQtyPad}
                    enterLabel='Set quantity'
                />}
            </>
        )
    };

    // Opening a table, or stepping to the next one, brings the whole order
    // screen into view: header buttons, orders and what to deliver together.
    const orderScreenKey = activeScreen === 'order' ? `${currentOrder?.tableName || ''}|${currentOrder?.orderNumber || ''}` : ''
    useEffect(() => {
        if (!orderScreenKey) return
        const frame = window.requestAnimationFrame(() => {
            document.querySelector('.till-screen')?.scrollIntoView({ block: 'start' })
        })
        return () => window.cancelAnimationFrame(frame)
    }, [orderScreenKey])

    // Which tables the board shows; the figures above it set this too.
    const [tableShow, setTableShow] = useState('all')

    const renderHome = () => {
        const places = wrhs
            .filter((wh) => wh?.productCategories?.length
                && (curSession?.wrh === wh.name || (sellsNow(wh) && (companyRecord?.status === 'admin' || companyRecord?.permissions.includes('access_pos_sessions'))))
                && deliveryWrhAccess[wh.name])
            .map((wh) => wh.name)
        const dayText = (date) => date.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' })
        const sessionText = curSession?.start ? dayText(new Date(curSession.start)) : 'none open'
        const board = [...orderTables]
            .sort((a, b) => parseInt(a.name.replace(/[^0-9]/g, '')) - parseInt(b.name.replace(/[^0-9]/g, '')))
            .map((table) => {
                const who = table.activeOrders > 0 && table.tableUser ? `${table.tableUser.firstName || ''} ${table.tableUser.lastName || ''}`.trim() : ''
                const state = table.status !== 'available' ? 'taken' : (table.activeOrders > 0 ? 'deliver' : 'free')
                return { key: table.i_d ?? table.name, name: table.name, state, toDeliver: state === 'taken' ? 0 : Number(table.activeOrders || 0), who, table }
            })
        const count = (state) => board.filter((t) => t.state === state).length
        const shown = tableShow === 'all' ? board : board.filter((t) => t.state === tableShow)
        const ordersWaiting = board.reduce((sum, t) => sum + Number(t.toDeliver || 0), 0)
        const itemsWaiting = orderTables.reduce((sum, table) => sum + (table.pendingItems || []).reduce((n, item) => n + Math.max(0, Number(item.quantity || 0) - Number(item.deliveredQuantity || 0)), 0), 0)
        const showTables = (state) => () => {
            setTableShow(state)
            document.querySelector('.till-board-card')?.scrollIntoView({ behavior: 'smooth', block: 'start' })
        }
        return (
            <>
                <SectionHead
                    title='Delivery'
                    description={`${wrh ? `${placeName(wrh)}. ` : ''}Session of ${sessionText}. ${dayText(currentTime)}, ${formatTime(currentTime)}. Signed in as ${selfName}.`}
                    actions={(
                        <>
                            <Button disabled={isSyncing} onClick={handleSyncOfflineDelivery}><IoSyncOutline /> {isSyncing ? 'Syncing...' : 'Sync now'}</Button>
                            {seesAllSessions ? <Button onClick={() => setViewSessions(true)}><IoListOutline /> All sessions</Button> : null}
                        </>
                    )}
                />
                {renderSessionNotices()}
                {places.length ? (
                    <Tabs
                        label='Sales post'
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
                        label={`${Noun}s waiting`}
                        value={board.length ? `${count('deliver')} of ${board.length}` : '-'}
                        tone={count('deliver') ? 'warn' : ''}
                        note={count('deliver') ? 'Have items to deliver' : 'Nothing waiting'}
                        onOpen={count('deliver') ? showTables('deliver') : undefined}
                        openLabel={`Show the ${noun}s waiting for delivery`}
                    />
                    <Stat label='Orders to deliver' value={ordersWaiting || 'None'} note={`From ${placeName(wrh) || 'this sales post'}`} onOpen={count('deliver') ? showTables('deliver') : undefined} openLabel={`Show the ${noun}s waiting for delivery`} />
                    <Stat label='Items to deliver' value={itemsWaiting ? itemsWaiting.toLocaleString(undefined, { maximumFractionDigits: 2 }) : 'None'} note='Ordered, not yet given' />
                    <Stat label='This device' value={isLive ? 'Online' : 'Offline'} tone={isLive ? '' : 'bad'} note={isLive ? (sessionEnded ? 'Your session has ended' : 'Live session') : 'Not connected'} />
                </div>
                <Card
                    className='till-board-card'
                    title={`${Noun}s`}
                    description={`Open a ${noun} to deliver what was ordered there.`}
                    actions={(
                        <>
                            <Tag tone={!isLive ? 'bad' : sessionEnded ? 'warn' : 'good'}>{!isLive ? 'Offline' : sessionEnded ? 'Session ended' : 'Live session'}</Tag>
                            <label className='till-inline'>
                                Show
                                <select className='ux-input' value={tableShow} onChange={(e) => setTableShow(e.target.value)}>
                                    <option value='all'>All ({board.length})</option>
                                    <option value='deliver'>To deliver ({count('deliver')})</option>
                                    <option value='free'>Nothing to deliver ({count('free')})</option>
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
                        emptyTitle={board.length ? `No ${noun}s are ${{ deliver: 'waiting for delivery', free: 'clear', taken: 'in use by others' }[tableShow] || 'here'}` : `No ${noun}s yet`}
                        emptyText={board.length
                            ? <Button small onClick={() => setTableShow('all')}>Show every {noun}</Button>
                            : (places.length ? `Set the number of ${noun}s in POS settings.` : 'You have no sales post to deliver from. Ask an admin to give you access to one, or to start a session for you.')}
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
    // Called as a function, not mounted as a component made inside the page,
    // which would be a new one on every render and drop focus after each letter.
    const renderTableModal = () => (
        <Dialog
            title={`Add a ${noun}`}
            onClose={() => setShowNewTableModal(false)}
            onSubmit={handleCreateTable}
            footer={(
                <>
                    <Button onClick={() => setShowNewTableModal(false)}>Cancel</Button>
                    <Button variant='primary' type='submit'>Add the {noun}</Button>
                </>
            )}
        >
            <div className='till-fields'>
                <Field label={`${Noun} name`}>
                    <input type="text" value={newTableData.name} onChange={(e) => setNewTableData({ ...newTableData, name: e.target.value })} />
                </Field>
                <Field label='Seats'>
                    <input type="number" value={twoDp(newTableData.capacity)} onChange={(e) => setNewTableData({ ...newTableData, capacity: e.target.value })} />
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
        <div className="pos-container is-kit" ref={posContainerRef}>
            <SessionNotice notice={notice} onClose={() => setNotice(null)} />
            {(loadSession || startSession || endSession) && renderSessionEntry()}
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
                    fetchSessionsByRange={(range) => fetchSessionsByRange(company, companyRecord, range)}
                    fetchOrdersByRange={(range) => fetchOrdersByRange(company, companyRecord, range)}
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
                    getSessionSales={getSessionSales}
                    setAlertState={setAlertState}
                    setAlert={setAlert}
                    setAlertTimeout={setAlertTimeout}
                /> :
                <main className='ux posx'>
                    {renderScreen()}
                    {showNewTableModal && renderTableModal()}
                </main>
            }
        </div>
    );
};

export default Delivery;

const ORDER_KINDS = [
    { key: 'all', label: 'All', test: () => true },
    { key: 'pending', label: 'To deliver', test: (order) => order.delivery === 'pending' && order.status !== 'cancelled' },
    { key: 'completed', label: 'Delivered', test: (order) => order.delivery === 'completed' },
    { key: 'cancelled', label: 'Cancelled', test: (order) => order.status === 'cancelled' },
]
const PAYMENT = { new: ['Not placed', ''], pending: ['Not paid', 'warn'], completed: ['Paid', 'good'], cancelled: ['Cancelled', 'bad'] }

const OrdersModal = ({ tableOrders, wrh, wrhCategories, handleOrderSelect,
    tables, currentOrder, setCurrentOrder, curSession, employees,
    updateInventory, cancelling, setCancelling
}) => {
    const { noun, Noun } = usePlaceWord()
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
    const [kind, setKind] = useState('all')
    const [query, setQuery] = useState('')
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

        // The order whose button was pressed. It used to read whichever order
        // was open on the right, so a cancel pressed on another card undid
        // the wrong order's items under this order's number.
        const target = currentOrder?.orderNumber === order.orderNumber ? currentOrder : order

        setCancelling(true);
        setAlertState('info');
        setAlert('Cancelling Delivery...');
        setAlertTimeout(5000);

        let orderItemsQuantity = 0;
        let deliveredItemsQuantity = 0;

        const deliveredItems = target.items.filter((item) => {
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
                    (table) => table['wrh'] === target.wrh
                );
                if (prevTable) {
                    const activeTablesUpdate = [
                        ...(prevTable.activeTables || []).filter((table) => {
                            return !(
                                table.tableId === target.tableId &&
                                table.sessionId === target.sessionId &&
                                table.orderNumber === target.orderNumber
                            );
                        }),
                        {
                            ...(prevTable.activeTables || []).find((table) => {
                                return (
                                    table.tableId === target.tableId &&
                                    table.sessionId === target.sessionId &&
                                    table.orderNumber === target.orderNumber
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
                    ...(target?.cancelDetails || []),
                    {
                        items: itemsToCancel.deliveredItems,
                        deliveryCancelledBy: companyRecord.emailid,
                        deliveryCancelledAt: new Date().getTime(),
                        cancellingSession: curSession.i_d,
                    },
                ],
                lastCancelledAt: new Date().getTime(),
            };

            const itemUpdate = target.items.map((item) => {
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
                ...target,
                ...deliveryUpdate,
            };

            // 3) Update Orders locally (IndexedDB + React state)
            if (company && companyRecord?.emailid) {
                await putOrder(company, companyRecord.emailid, updatedOrder);
            }

            // Opened on the right with its delivered counts cleared, so a
            // delivery made next starts from what is really left.
            handleOrderSelect(updatedOrder);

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
                    target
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

    const placedBy = (order) => {
        const person = employees.find((emp) => emp.i_d === order.handlerId)
        const name = person ? `${person.firstName || ''} ${person.lastName || ''}`.trim() : 'Admin'
        return order.handlerId ? `${name} (${order.handlerId})` : name
    }
    const counts = (order) => {
        let totalItems = 0;
        let deliveredQuantity = 0;
        order.items.forEach((item) => {
            if (wrhCategories[wrh].includes(item.category)) {
                totalItems += Number(item.quantity);
                deliveredQuantity += Number(item.deliveredQuantity || 0);
            }
        });
        return { totalItems, deliveredQuantity }
    }
    const mayCancel = companyRecord?.status === 'admin' || companyRecord?.permissions.includes('cancel_delivery_order')
    const test = (ORDER_KINDS.find((k) => k.key === kind) || ORDER_KINDS[0]).test
    const q = query.trim().toLowerCase()
    const shown = (tableOrders || [])
        .filter(test)
        .filter((order) => !q || [order.orderNumber, order.tableName, placedBy(order)].some((v) => String(v || '').toLowerCase().includes(q)))

    return (
        <div className='dlv-orders'>
            {cancelling ? <Notice tone='info'>Cancelling the delivery. Please wait...</Notice> : null}
            {tableOrders?.length ? (
                <div className='till-order-tools'>
                    <div className='ux-search'>
                        <IoSearch aria-hidden='true' />
                        <input type='search' className='ux-input' placeholder='Order number or who placed it' aria-label='Search orders' value={query} onChange={(e) => setQuery(e.target.value)} />
                    </div>
                    <div className='till-strip' role='group' aria-label='Show orders'>
                        {ORDER_KINDS.map((k) => (
                            <button key={k.key} type='button' className='till-chip' aria-pressed={kind === k.key} onClick={() => setKind(k.key)}>
                                {k.label}<span>{k.key === 'pending' ? pendingDeliveries.length : tableOrders.filter(k.test).length}</span>
                            </button>
                        ))}
                    </div>
                </div>
            ) : null}
            {shown.length ? (
                <Paged rows={shown} label='orders' size={10} resetKey={`${kind}|${query}`}>
                    {(rows) => (
                        <div className='till-orders'>
                            {rows.map((order) => {
                                const { totalItems, deliveredQuantity } = counts(order)
                                const picked = order.orderNumber === currentOrder.orderNumber
                                const [payText, payTone] = PAYMENT[order.status] || [order.status, '']
                                return (
                                    <div key={order.i_d || order.orderNumber} className={`till-order is-${order.status === 'cancelled' ? 'cancelled' : order.delivery}${picked ? ' is-picked' : ''}`}>
                                        <button type='button' className='till-order-open' aria-current={picked ? 'true' : undefined} onClick={() => handleOrderSelect(order)} aria-label={`Open order #${order.orderNumber}`}>
                                            <strong>Order #{order.orderNumber}</strong>
                                            <span className='till-order-amt'>{`${deliveredQuantity.toLocaleString(undefined, { maximumFractionDigits: 2 })} of ${totalItems.toLocaleString(undefined, { maximumFractionDigits: 2 })} delivered`}</span>
                                            <span>{order.tableName || `${Noun} ${order.tableId}`}</span>
                                            <span className='till-order-tags'>
                                                <Tag tone={order.delivery === 'completed' ? 'good' : order.delivery === 'pending' ? 'warn' : ''}>Delivery {order.delivery || 'not started'}</Tag>
                                                <Tag tone={payTone}>{payText}</Tag>
                                            </span>
                                            <span className='ux-note'>Placed by {placedBy(order)}, {new Date(order.createdAt).toLocaleString()}</span>
                                        </button>
                                        {mayCancel && deliveredQuantity > 0 && !['completed'].includes(order.status) && curSession.active ? (
                                            <div className='till-order-acts'>
                                                <Button small variant='danger' disabled={cancelling} onClick={() => handleCancelDelivery(order)} title='Puts the delivered items back in stock and marks them not delivered'>
                                                    {cancelling ? 'Cancelling...' : 'Cancel delivery'}
                                                </Button>
                                            </div>
                                        ) : null}
                                    </div>
                                )
                            })}
                        </div>
                    )}
                </Paged>
            ) : tableOrders?.length ? (
                <Empty title='No orders match'><Button small onClick={() => { setKind('all'); setQuery('') }}>Show every order</Button></Empty>
            ) : (
                <Empty title={`No orders at this ${noun} yet`}>Orders placed on POS for this {noun} in this session show here.</Empty>
            )}
        </div>
    );
};

const DeliveryDashboard = ({
    sessions, allDeliverySessions, setAllDeliverySessions, profiles, employees, companyRecord,
    isLive, liveErrorMessages, sessionEnded, setEndSession, setStartSession, wrhs,
    setViewSessions, deliveryWrhAccess, allSessions, setAllSessions, setAllSessionOrders, setSessionUser, getSessionEnd,
    setWrh, allSessionOrders, getPosOrders, getSessionSales, curSession,
    setAlertState, setAlert, setAlertTimeout, tables, mergeAndPersistOrders, mergeAndPersistSessions, say, nameOf,
    fetchSessionsByRange, fetchOrdersByRange,
}) => {
    const { noun } = usePlaceWord()
    const { fetchServer, server, company } = useContext(ContextProvider)
    const navigateTo = useNavigate()
    const [pendingSessions, setPendingSessions] = useState([])
    const [showReports, setShowReports] = useState(false);
    const [peopleQuery, setPeopleQuery] = useState('')
    const [peopleShow, setPeopleShow] = useState('all')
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
                },
                // Without orders; View Reports fetches them for the dates it shows.
                project: { orders: 0 }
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

    // Everyone who delivers, by the same rules as before: someone with
    // Delivery and a delivery sales post, or every permission. Admin profiles
    // are listed to admins only.
    const peopleRows = (profiles || []).map((profile) => {
        if (!(profile.status !== 'admin' || companyRecord.status === 'admin')) return null
        var hasPosDeliveryAccess = false
        let wrhsDeliveryObj = {}
        wrhs.forEach((wrh) => {
            if (!soldFrom(wrh)) return
            wrhsDeliveryObj[wrh.name] = (profile.permissions.includes(`delivery_${wrh.name}`) || profile.permissions.includes('all'))
        })
        Object.keys(wrhsDeliveryObj).forEach((wrh) => {
            if (wrhsDeliveryObj[wrh]) hasPosDeliveryAccess = true
        })
        if (!((profile.permissions.includes('delivery') && hasPosDeliveryAccess) || profile.permissions.includes('all'))) return null
        const { firstName, lastName } = ((profile.status === 'admin' && profile.access === 'admin') ? {
            firstName: 'Admin', lastName: ''
        } : (employees.find(employee => { return employee.i_d === profile.emailid }) || { firstName: profile.emailid, lastName: '' }))

        const employeeSessions = (allDeliverySessions || []).filter(session => session.employee_id === profile.emailid).sort((a, b) => a.start - b.start)
        var employeeSession = null
        var sessionLive = false
        if (employeeSessions.length > 0) {
            employeeSession = employeeSessions.find((session) => { return !session.end })
            if ([null, undefined].includes(employeeSession)) {
                employeeSession = employeeSessions[employeeSessions.length - 1]
            }
            sessionLive = !((new Date().getTime()) >= getSessionEnd(employeeSession.start) || employeeSession.end)
        }
        const none = [null, undefined].includes(employeeSession)
        const state = none ? 'none' : (sessionLive ? 'live' : (employeeSession.end ? 'ended' : 'over'))
        const isEnd = sessionLive || (!none && !employeeSession.end)
        return { profile, employeeSession, sessionLive, state, isEnd, name: `${firstName} ${lastName}`.trim() }
    }).filter(Boolean)

    const actOn = ({ profile, employeeSession, sessionLive }) => {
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
    }

    const STATE_TAG = { live: 'Live', ended: 'Ended', over: 'Past closing hour', none: 'No session yet' }
    const q = peopleQuery.trim().toLowerCase()
    const shownPeople = peopleRows
        .filter((row) => peopleShow === 'all' || row.state === peopleShow || (peopleShow === 'open' && (row.state === 'live' || row.state === 'over')))
        .filter((row) => !q || `${row.name} ${row.profile.emailid} ${row.employeeSession?.wrh || ''}`.toLowerCase().includes(q))
    const countState = (key) => peopleRows.filter((row) => (key === 'open' ? (row.state === 'live' || row.state === 'over') : row.state === key)).length
    const timeText = (value) => (value ? new Date(value).toLocaleString() : '')
    const mayCount = companyRecord?.status === 'admin' || companyRecord?.permissions.includes('reconcile_inventory')
    const mayReview = companyRecord?.status === 'admin' || companyRecord?.permissions.includes('review_inventory_reconciliation')

    return (
        <main className='ux posx'>
            <SectionHead
                title='Delivery sessions'
                description="Start and end each person's delivery session. Stock counts and their reports are in Inventory, Reconciliation."
                actions={(
                    <>
                        {(companyRecord?.status === 'admin' || companyRecord?.permissions.includes('access_pos_deliveries')) && <Button
                            onClick={() => {
                                var wrhAccess = Object.keys(deliveryWrhAccess).filter((wrh) => {
                                    return deliveryWrhAccess[wrh]
                                })
                                setWrh(wrhAccess[0])
                                setViewSessions(false)
                            }}
                        >
                            <IoArrowBack /> Back to the {noun}s
                        </Button>}
                        {mayCount && <Button onClick={() => navigateTo('/inventory?tab=reconcile&view=count', { state: { from: 'Delivery' } })} title='Counting stock moved to Inventory, Reconciliation'>
                            <IoClipboardOutline /> Count stock in Inventory
                        </Button>}
                        {mayReview && <Button onClick={() => navigateTo('/inventory?tab=reconcile&view=reports', { state: { from: 'Delivery' } })} title='The reconciliation reports moved to Inventory, Reconciliation'>
                            <IoDocumentTextOutline /> Reconciliation reports in Inventory
                        </Button>}
                    </>
                )}
            />
            {!isLive ? <div className='ux-message'><Notice tone='bad' title='Not connected to the server'>{liveErrorMessages ? `${liveErrorMessages}. ` : ''}Sessions shown may be out of date until the connection is back.</Notice></div> : null}
            <div className='ux-stats'>
                <Stat label='Open sessions' value={countState('open')} tone={countState('over') ? 'warn' : ''} note={countState('over') ? `${countState('over')} past the closing hour` : 'Delivering now'} onOpen={() => setPeopleShow('open')} openLabel='Show the open sessions' />
                <Stat label='Ended' value={countState('ended')} note='Most recent session ended' onOpen={() => setPeopleShow('ended')} openLabel='Show the ended sessions' />
                <Stat label='No session yet' value={countState('none')} note='Can be started' onOpen={() => setPeopleShow('none')} openLabel='Show who has no session' />
                <Stat label='This device' value={isLive ? 'Online' : 'Offline'} tone={isLive ? '' : 'bad'} note={isLive ? (sessionEnded ? 'Your session has ended' : 'Live session') : 'Not connected'} />
            </div>
            {pendingSessions.length ? (
                <div className='ux-message'>
                    <Notice tone='warn' title={`${pendingSessions.length} delivery session${pendingSessions.length === 1 ? '' : 's'} from an earlier day still open`} action={<Button small onClick={() => setPeopleShow('open')}>Show the open sessions</Button>}>
                        No new delivery session can start until these are ended.
                    </Notice>
                </div>
            ) : null}
            <Card title='People' description='Everyone who delivers at a sales post. Start a session before they deliver; end it at the close of the day.' flush>
                <div className='till-people-tools'>
                    <SearchBox label='Search by name, ID or sales post' value={peopleQuery} onChange={(e) => setPeopleQuery(e.target.value)} />
                    <div className='till-strip' role='group' aria-label='Show people'>
                        {[['all', 'Everyone', peopleRows.length], ['open', 'Open', countState('open')], ['ended', 'Ended', countState('ended')], ['none', 'No session yet', countState('none')]].map(([key, label, n]) => (
                            <button key={key} type='button' className='till-chip' aria-pressed={peopleShow === key} onClick={() => setPeopleShow(key)}>{label}<span>{n}</span></button>
                        ))}
                    </div>
                </div>
                {shownPeople.length ? (
                    <Paged rows={shownPeople} label='people' size={20} resetKey={`${peopleShow}|${peopleQuery}`} keepAs='delivery-sessions-people'>
                        {(rows) => (
                            <table className='ux-table till-people'>
                                <thead>
                                    <tr><th>Person</th><th>Sales post</th><th>State</th><th>Started</th><th>Ended</th><th><span className='till-sr'>Action</span></th></tr>
                                </thead>
                                <tbody>
                                    {rows.map((row) => {
                                        const session = row.employeeSession
                                        return (
                                            <tr key={row.profile.emailid} className={`till-person is-${row.state}`}>
                                                <td className='till-person-name'>{row.name} ({row.profile.emailid})</td>
                                                <td data-label='Sales post' className='till-person-wrh'>{session?.wrh || '-'}</td>
                                                <td className='till-person-state'><span className={`till-state is-${row.state}`}>{row.state === 'live' ? <span className='till-pulse' aria-hidden='true' /> : null}{STATE_TAG[row.state]}</span></td>
                                                <td data-label='Started' className='till-when'>{session ? timeText(session.start) : '-'}{row.state === 'live' ? <small>running {runningFor(session.start, Date.now())}</small> : null}</td>
                                                <td data-label='Ended' className='till-when'>{session?.end ? timeText(session.end) : '-'}</td>
                                                <td className='till-act'>
                                                    <Button small variant={row.isEnd ? 'danger' : 'primary'} className={row.isEnd ? 'till-end-btn' : 'till-go'} onClick={() => actOn(row)}>
                                                        {row.isEnd ? <IoStopCircleOutline /> : <IoPlayCircleOutline />} {row.isEnd ? 'End session' : 'Start session'}
                                                    </Button>
                                                </td>
                                            </tr>
                                        )
                                    })}
                                </tbody>
                            </table>
                        )}
                    </Paged>
                ) : (
                    <Empty title={peopleRows.length ? 'Nobody matches' : 'Nobody delivers at a sales post yet'}>
                        {peopleRows.length
                            ? <Button small onClick={() => { setPeopleShow('all'); setPeopleQuery('') }}>Show everyone</Button>
                            : 'Give people Delivery access to a sales post in Settings, then they are listed here.'}
                    </Empty>
                )}
            </Card>
            {showReports && (
                <TransactionReports
                    type="delivery"
                    sessions={allDeliverySessions}
                    orders={allSessionOrders}
                    tables={tables}
                    employees={employees}
                    onClose={() => setShowReports(false)}
                    fetchSessionsByRange={fetchSessionsByRange}
                    fetchOrdersByRange={fetchOrdersByRange}
                />
            )}
        </main>
    )
}
