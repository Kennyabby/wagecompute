import React, { useState, useEffect, useContext, useMemo, useRef } from 'react';
import DatePicker from 'react-datepicker';
import PaymentReceiptsModal, { useReopenReceipts } from '../../DashView/PaymentReceiptsModal';
import 'react-datepicker/dist/react-datepicker.css';
import { IoArrowBack, IoChevronDown, IoDocumentTextOutline, IoGridOutline, IoOptionsOutline, IoReceiptOutline, IoContractOutline, IoExpandOutline } from 'react-icons/io5';
import { Button, Card, Empty, Field, LoadFailed, Loading, Notice, Paged, SearchBox, SlideOver, Stat, Tag } from '../ui/kit';
import { format } from 'date-fns';
import ContextProvider from '../../../Resources/ContextProvider';
import { currentDayWindow } from '../../../Resources/viewWindow';
import { exportToExcel, exportToPDF } from './exportUtils';
import { sessionsForViewer, HIDDEN_AMOUNT } from '../../../Resources/openSessionSales';
import { namesFrom } from '../../../Resources/sessionNotices';
import { CountHistory } from '../../PointOfSales/SessionCount';
// The old sheet stays loaded: Delivery's own cards still lean on some of its classes.
import './TransactionReports.css';
import './trx.css';
import { confirmAction } from '../../../Resources/confirmAction'
import { fitsIndustry } from '../industryFit'
import { linesInWords, useShortageAccounts, useStaffDebt } from '../staffDebt'

const TransactionReports = ({
    type = 'sales', // 'sales' or 'delivery'
    sessions = [],
    setFilteredSessions,
    orders = [],
    tables = [],
    employees = [],
    onClose,
    // { label, onBack } when the report was opened from a link in another
    // page, such as the General Ledger or Inventory's stock lines.
    backTo = null,
    wrhCategories,
    fetchSessionsByRange,
    fetchOrdersByRange,
    // Deep-link from the General Ledger table (Journals module), see
    // PointOfSales.js's glDeepLink / Delivery.js's equivalent wiring.
    // initialOrderId auto-expands that order's session + the order card
    // itself once loaded; initialSessionSourceId does the same for a
    // session matched by _id/i_d/start (POS-session-shortage GL rows,
    // which don't carry a clean order id). initialDateHint widens the
    // default "today only" filter window so a historical entry is even in
    // the loaded range to begin with.
    initialOrderId = null,
    initialSessionSourceId = null,
    initialDateHint = null,
}) => {
    const {
        company, server, fetchServer, companyRecord, centralCompany, enabledModules, allowBacklogs,
        paymentReceipts, getPosOrders, fetchSessions, paymentMethods,
        setAlert, setAlertState, setAlertTimeout, getSessionStart
    } = useContext(ContextProvider);
    const { on: staffDebt } = useStaffDebt();
    const tableWord = fitsIndustry(centralCompany, enabledModules).part('pos:restaurant') ? 'Table' : 'Till';
    const shortageAccounts = useShortageAccounts(sessions.some((session) => session?.shortfallLines?.length));
    // Whether the dates asked for have arrived, so loading, failed and
    // nothing-found are told apart. A loader that returns nothing counts as
    // done, which is how Delivery calls this.
    const [fetchState, setFetchState] = useState({ loading: false, failed: false, tries: 0 });
    // Brings the page holding a General Ledger target into view.
    const [sessionShow, setSessionShow] = useState(null);
    const [orderShow, setOrderShow] = useState({});
    const [showFilters, setShowFilters] = useState(false);
    const [expandedSessions, setExpandedSessions] = useState({});
    const [showReceiptsModal, setShowReceiptsModal] = useState(false)
    useReopenReceipts(() => setShowReceiptsModal(true))
    const [payPointAccounts, setPayPointAccounts] = useState({})
    const [glDeepLinkApplied, setGlDeepLinkApplied] = useState(false)
    // Populated by ref callbacks on each session/order card as they render
    // (session.i_d / order._id -> DOM node), used only to scroll the
    // deep-link target into view once it exists; not used for anything
    // else, so a plain mutable ref (not state) is correct here.
    const sessionCardRefs = useRef({})
    const orderCardRefs = useRef({})
    const [glDeepLinkScrollTarget, setGlDeepLinkScrollTarget] = useState(null)

    const initialDateRange = (() => {
        if (!initialDateHint) return null;
        const target = new Date(`${initialDateHint}T00:00:00`);
        if (Number.isNaN(target.getTime())) return null;
        // A few days of buffer either side, a shortage/recovery event's own
        // date can differ slightly from the GL posting date, and this is
        // cheap since it's just widening a client-side filter window.
        const start = new Date(target); start.setDate(start.getDate() - 3); start.setHours(0, 0, 0, 0);
        const end = new Date(target); end.setDate(end.getDate() + 3); end.setHours(23, 59, 59, 999);
        return { start, end };
    })();

    // State for filters
    const [filters, setFilters] = useState({
        startDate: initialDateRange ? initialDateRange.start : new Date(new Date().setHours(0, 0, 0, 0)),
        endDate: initialDateRange ? initialDateRange.end : new Date(new Date().setHours(23, 59, 59, 999)),
        sessionId: '',
        handlerId: '',
        wrh: '',
        employee_id: '',
        table_name: '',
        orderNumber: '',
        status: '',
        delivery: '',
        category: '',
        lastDeliveredBy: '',
        sessionOperator: ''
    });

    // Without admin status or allowBacklogs, only the current day is shown.
    const isNonAdmin = companyRecord?.status !== 'admin' && !allowBacklogs;
    // The current day only (Resources/viewWindow.js), as local start and
    // end of day.
    const getNonAdminDateBounds = () => {
        const { start, end } = currentDayWindow(getSessionStart);
        const [y1, m1, d1] = start.split('-').map(Number);
        const [y2, m2, d2] = end.split('-').map(Number);
        return {
            minDate: new Date(y1, m1 - 1, d1, 0, 0, 0, 0),
            maxDate: new Date(y2, m2 - 1, d2, 23, 59, 59, 999)
        };
    };

    // Get unique filter options from the actual data
    const filterOptions = useMemo(() => {
        // Get unique locations from sessions (filter out undefined/null/empty)
        const locations = [...new Set(sessions
            .map(s => s.wrh)
            .filter(wrh => wrh && wrh.trim() !== '')
        )].sort();

        // Get unique categories from order items
        const categories = [...new Set(orders.flatMap(order =>
            (order.items || []).map(item => item?.category) || []
        ))].filter(Boolean).sort();

        // Get unique delivery persons from orders
        const deliveryPersons = [...new Set(orders
            .filter(order => order.lastDeliveredBy)
            .map(order => order.lastDeliveredBy)
        )].filter(Boolean).sort();

        // Get unique tables from orders
        const tableNames = [...new Set(orders
            .filter(order => order.tableName)
            .map(order => order.tableName)
        )].filter(Boolean).sort();

        // Get unique statuses from orders
        const statuses = [...new Set(orders
            .map(order => order.status)
            .filter(Boolean)
        )].sort();

        // Get unique delivery statuses from orders
        const deliveryStatuses = [...new Set(orders
            .map(order => order.delivery)
            .filter(Boolean)
        )].sort();

        // Get unique employees from sessions and orders
        const employeeIds = new Set([
            ...sessions.map(s => s.employee_id)
        ].filter(Boolean));

        const sessionOperators = new Set([
            ...sessions.map(s => s.startedBy),
            ...sessions.map(s => s.endedby),
        ].filter(Boolean));

        return {
            locations: locations.filter(Boolean).sort(),
            categories,
            deliveryPersons,
            handlers: Array.from(employeeIds),
            tableNames,
            statuses: statuses.length ? statuses : ['pending', 'completed', 'cancelled'],
            deliveryStatuses: deliveryStatuses.length ? deliveryStatuses : ['pending', 'compeleted', 'cancelled'],
            employeeIds: Array.from(employeeIds),
            sessionOperators: Array.from(sessionOperators)
        };
    }, [sessions, orders]);

    useEffect(() => {
        const payPoints = paymentMethods.reduce((obj, method) => {
            if (method.name !== 'cash') {
                obj[method.name] = `${method.i_d}-${method.account}`
            } else {
                obj[method.name] = `${method.i_d}`
            }
            return obj
        }, {})
        setPayPointAccounts({ ...payPoints, 'Employee': 'EMPLOYEE' })
    }, [paymentMethods])

    // Clamp the date filters to the current day on mount.
    // But never when a GL "Go to source" deep-link pointed at a specific
    // historical date, or this clamp silently overwrites that target date
    // with "today" right after mount and the session/order it's trying to
    // reach can never be found (this was a real, confirmed bug: the deep
    // link's initialDateRange was being reset before the auto-expand effect
    // below ever got a chance to run against the right window).
    useEffect(() => {
        if (isNonAdmin && !initialDateRange) {
            const { minDate, maxDate } = getNonAdminDateBounds();
            setFilters(prev => ({
                ...prev,
                startDate: minDate,
                endDate: maxDate
            }));
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [companyRecord, allowBacklogs]);

    // Belt-and-suspenders re-assertion of the deep-link's date window: the
    // useState(initialDateRange...) initializer above only ever runs once,
    // the very first time this component mounts, if initialDateHint arrives
    // a render late for any reason (or another effect resets the filters
    // first), the target date would silently never take effect and the
    // auto-expand below would have nothing to find. Runs once, guarded by
    // glDeepLinkApplied so it doesn't fight the user's own date changes
    // afterward.
    useEffect(() => {
        if (glDeepLinkApplied || !initialDateRange) return;
        setFilters(prev => ({ ...prev, startDate: initialDateRange.start, endDate: initialDateRange.end }));
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [initialDateHint]);

    useEffect(() => {
        if (!filters.startDate || !filters.endDate) return undefined
        const dateRange = {
            start: filters.startDate,
            end: filters.endDate
        }
        let cancelled = false
        setFetchState((prev) => ({ ...prev, loading: true, failed: false }))
        Promise.all([fetchSessionsByRange?.(dateRange), fetchOrdersByRange?.(dateRange)])
            .then((results) => { if (!cancelled) setFetchState((prev) => ({ ...prev, loading: false, failed: results.some((ok) => ok === false) })) })
            .catch(() => { if (!cancelled) setFetchState((prev) => ({ ...prev, loading: false, failed: true })) })
        return () => { cancelled = true }
      // Fetches when the date range changes, or Try again is pressed; the
      // fetch helpers come from the parent and are remade on every render.
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [filters.startDate, filters.endDate, fetchState.tries])
    // Detect Duplicate Orders
    const getDuplicates = (array, prop) => {
        const groupedByProp = array.reduce((acc, elem) => {
            const key = elem[prop];

            if (!acc[key]) {
                acc[key] = [];
            }

            acc[key].push(elem);
            return acc;
        }, {})
        const groupKeys = Object.keys(groupedByProp)
        const duplicateGroups = {}
        let duplicateCount = 0
        groupKeys.forEach((key) => {
            if (groupedByProp[key].length > 1) {
                duplicateGroups[key] = groupedByProp[key]
                duplicateCount += groupedByProp[key].length - 1
            }
        })
        return { duplicates: duplicateGroups, count: duplicateCount }
    }

    const deleteDuplicates = async (duplicateGroups, type) => {
        let toDelete = []
        let toInspect = []
        Object.keys(duplicateGroups).forEach((key) => {
            if (type === 'order') {
                toInspect = []
                let ct = 0
                duplicateGroups[key].forEach((elem) => {
                    if (elem.delivery === 'pending' && elem.status === 'pending') {
                        toInspect.push(elem)
                    } else {
                        ct++
                    }
                })
                if (ct) {
                    toDelete = toDelete.concat(toInspect)
                } else {
                    toInspect = []
                }
            }
            if (!toInspect.length) {
                duplicateGroups[key].forEach((elem, i) => {
                    if (i) {
                        toDelete.push(elem)
                    }
                })
            }
        })

        // console.log(toDelete)
        const confirmDelete = await confirmAction(
            `Delete ${toDelete.length} duplicate ${type}${toDelete.length > 1 ? 's' : ''}?`
        );
        if (!confirmDelete) return;

        try {
            setAlertState('info')
            setAlert(`Deleting duplicate ${type}${toDelete.length > 1 ? 's' : ''}`)
            setAlertTimeout(100000)

            let dct = 0
            for (const elem of toDelete) {
                dct++
                const resp = await fetchServer(
                    'POST',
                    {
                        database: company,
                        collection: type === 'order' ? 'Orders' : 'POSSessions',
                        update: { _id: elem._id },
                    },
                    'removeDoc',
                    server
                );

                if (resp && resp.err) {
                    throw new Error(resp.mess || 'Failed to delete one of the duplicates');
                }

                setAlertState('success')
                setAlert(`Deleted ${dct}/${toDelete.length}`)
                setAlertTimeout(100000)
            }


            setAlertState('success');
            setAlert('duplicates deleted successfully');
            setAlertTimeout(1000);
        } catch (error) {
            console.error('Duplicate delete failed', error);
            setAlertState('error');
            setAlert('Failed to delete one or more duplicates');
            setAlertTimeout(2000);
        } finally {
            getPosOrders({ company, companyRecord })
            fetchSessions(company, "sales", companyRecord)
            fetchSessions(company, "delivery", companyRecord)
        }
    }

    // Process and filter data
    const reportData = useMemo(() => {
        if (!sessions || !sessions.length) return [];
        let result = [];
        // Process sessions with their orders
        sessions.forEach(session => {
            // Skip invalid sessions
            if (!session || !session.i_d) return;

            let initSessionOrders = orders || []
            if (!initSessionOrders.length) {
                initSessionOrders = session?.orders || []
            }

            let sessionOrders = initSessionOrders.filter(order =>
                order.sessionId === session.i_d
            );

            const sessionData = {
                ...session,
                orders: sessionOrders?.length ? sessionOrders : (session?.order || []),
                totalSales: sessionOrders.reduce((sum, order) => sum + (parseFloat(order.totalSales) || 0), 0),
                totalItems: sessionOrders.reduce((sum, order) => sum + ((order.items || []).length || 0), 0),
                startDate: session.start ? new Date(session.start) : null,
                endDate: session.end ? new Date(session.end) : null,
                isActive: Boolean(session.active)
            };
            result.push(sessionData);
        });

        // Apply filters
        result = result.filter(session => {
            // Date filter - handle null dates (clamp for non-admin users)
            let effectiveStartDate = filters.startDate;
            let effectiveEndDate = filters.endDate;
            if (isNonAdmin) {
                const { minDate, maxDate } = getNonAdminDateBounds();
                if (effectiveStartDate && effectiveStartDate < minDate) effectiveStartDate = minDate;
                if (effectiveEndDate && effectiveEndDate > maxDate) effectiveEndDate = maxDate;
            }
            if (effectiveStartDate && (!session.startDate || new Date(session.startDate) < effectiveStartDate)) {
                return false;
            }
            if (effectiveEndDate && (!session.startDate || new Date(session.startDate) > effectiveEndDate)) {
                return false;
            }

            // Session ID filter (exact match)
            if (filters.sessionId && session.i_d.toString() !== filters.sessionId.toString()) {
                return false;
            }

            // Location filter (case-insensitive partial match)
            if (filters.wrh) {
                const sessionWrh = (session.wrh || '').toString().toLowerCase();
                const filterWrh = filters.wrh.toLowerCase();
                if (!sessionWrh.includes(filterWrh)) {
                    return false;
                }
            }

            // Who started or ended the session.
            if (filters.sessionOperator) {
                const operator = String(filters.sessionOperator).toLowerCase();
                if (String(session.startedBy || '').toLowerCase() !== operator && String(session.endedby || '').toLowerCase() !== operator) {
                    return false;
                }
            }

            // Employee filter - check all possible employee fields (case-insensitive)
            if (filters.employee_id) {
                const employeeId = filters.employee_id.toString().toLowerCase();
                const sessionEmployee = (session.employee_id || '').toString().toLowerCase();
                const sessionStartedBy = (session.startedBy || '').toString().toLowerCase();
                const sessionEndedBy = (session.endedby || '').toString().toLowerCase();

                if (sessionEmployee !== employeeId &&
                    sessionStartedBy !== employeeId &&
                    sessionEndedBy !== employeeId) {
                    return false;
                }
            }

            return true;
        });

        // Filter orders within each session
        result = result.map(session => ({
            ...session,
            orders: (session.orders || []).filter(order => {
                if (!order) return false;

                // Order number filter (case-insensitive partial match)
                if (filters.orderNumber) {
                    const orderNumber = (order.orderNumber || '').toString().toLowerCase();
                    const searchTerm = filters.orderNumber.toString().toLowerCase();
                    if (!orderNumber.includes(searchTerm)) {
                        return false;
                    }
                }

                // Status filter (case-insensitive match)
                if (filters.status) {
                    const orderStatus = (order.status || '').toString().toLowerCase();
                    if (orderStatus !== filters.status.toLowerCase()) {
                        return false;
                    }
                }

                // Delivery status filter - case-insensitive match
                if (filters.delivery &&
                    order.delivery?.toLowerCase() !== filters.delivery.toLowerCase()) {
                    return false;
                }

                // Table filter - case-insensitive partial match
                if (filters.table_name &&
                    !order.tableName?.toLowerCase().includes(filters.table_name.toLowerCase())) {
                    return false;
                }

                // Item category filter - check if any item matches the category (case-insensitive)
                if (filters.category &&
                    !order.items?.some(item =>
                        item.category?.toLowerCase() === filters.category.toLowerCase()
                    )) {
                    return false;
                }

                // Delivered by filter - case-insensitive partial match
                if (filters.lastDeliveredBy &&
                    !order.lastDeliveredBy?.toLowerCase().includes(filters.lastDeliveredBy.toLowerCase())) {
                    return false;
                }

                // Placecd by filter - case-insensitive partial match
                if (filters.handlerId &&
                    !order.handlerId?.toLowerCase().includes(filters.handlerId.toLowerCase())) {
                    return false;
                }

                return true;
            })
        }));

        // The sessions themselves, never the trimmed ones below: in Edit they are
        // what a session is ended from, and its opening cash must be there.
        setFilteredSessions?.(result)
        return result;
        // getNonAdminDateBounds, setFilteredSessions are remade on every render, so
        // listing them would rerun this each render. The listed values are the real
        // triggers.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [sessions, orders, filters, isNonAdmin]);

    // What this person may see. Everything below, the totals and both exports
    // included, is built from this.
    const processedData = useMemo(() => sessionsForViewer(reportData, companyRecord), [reportData, companyRecord]);
    const hiddenSessions = processedData.filter((session) => session.salesHidden).length;
    const money = (value, hidden) => (hidden ? HIDDEN_AMOUNT : formatCurrency(value));

    // Auto-expand the session/order a GL table "Go to source" link pointed
    // at, once its data has actually loaded (widening the date filter above
    // only fetches it, the match itself has to wait for that data to
    // arrive). Runs once; glDeepLinkApplied stops it from re-fighting the
    // user if they manually collapse the card afterward.
    useEffect(() => {
        if (glDeepLinkApplied) return;
        if (!initialOrderId && !initialSessionSourceId) return;

        let matchedOrder = null;
        let matchedSession = null;
        if (initialOrderId) {
            matchedOrder = (orders || []).find((o) => [o._id, o.orderNumber].some((id) => String(id) === String(initialOrderId)));
            if (matchedOrder) {
                setExpandedSessions((prev) => ({
                    ...prev,
                    [matchedOrder.sessionId]: true,
                    [`order-${matchedOrder._id}`]: true,
                }));
                setGlDeepLinkApplied(true);
                setSessionShow({ find: (s) => String(s.i_d) === String(matchedOrder.sessionId) });
                setOrderShow({ [matchedOrder.sessionId]: { find: (o) => String(o._id) === String(matchedOrder._id) } });
                // Scrolling has to wait for the order card to actually be in
                // the DOM, which only happens once its session is expanded
                // (a render or two after the state update above), the
                // scroll effect below polls for the ref rather than trying
                // to scroll synchronously here.
                setGlDeepLinkScrollTarget(matchedOrder._id);
            }
        } else if (initialSessionSourceId) {
            matchedSession = (sessions || []).find((s) => (
                String(s._id) === String(initialSessionSourceId)
                || String(s.i_d) === String(initialSessionSourceId)
                || String(s.start) === String(initialSessionSourceId)
            ));
            if (matchedSession) {
                setExpandedSessions((prev) => ({ ...prev, [matchedSession.i_d]: true }));
                setGlDeepLinkApplied(true);
                setSessionShow({ find: (s) => String(s.i_d) === String(matchedSession.i_d) });
                setGlDeepLinkScrollTarget(matchedSession.i_d);
            }
        }

        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [orders, sessions, initialOrderId, initialSessionSourceId, glDeepLinkApplied]);

    // Scrolls the deep-link target into view once its card actually exists
    // in the DOM. Deliberately no dependency array, it needs to re-check
    // on every render because expanding a session is what makes the order
    // card's own ref exist in the first place, and that happens a render
    // (or a few, given nested expand state) after glDeepLinkScrollTarget is
    // set above; polling on every render until the ref shows up is simpler
    // and more robust here than trying to predict exactly which render.
    // No dependency list on purpose: it runs after each render until the target
    // row has been drawn (it may load later than the jump), then clears the
    // target, which stops it. With a list, a late row would never scroll.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    useEffect(() => {
        if (!glDeepLinkScrollTarget) return;
        const el = orderCardRefs.current[glDeepLinkScrollTarget] || sessionCardRefs.current[glDeepLinkScrollTarget];
        if (!el) return;
        el.scrollIntoView({ behavior: 'smooth', block: 'center' });
        el.classList.add('gl-deep-link-highlight', 'trx-highlight');
        setGlDeepLinkScrollTarget(null);
    });

    // Separate, once-only on-screen alert, fires 15s after mount (giving the
    // fetch a chance to land) if still no match, so there's a visible signal
    // even if nobody happens to have devtools open, without spamming a toast
    // on every one of the console-logged attempts above.
    //
    // glDeepLinkAppliedRef mirrors the glDeepLinkApplied state on every
    // render, the timeout callback below reads the ref, not the state
    // variable, because this effect intentionally has an empty dependency
    // array (it should only ever schedule once) and a plain closure over
    // glDeepLinkApplied would freeze at its value from the very first
    // render (false) forever, firing this alert even after a real match
    // succeeded moments later. This was a real bug, confirmed live: the
    // match-attempt log showed found:true, yet this alert still fired.
    const glDeepLinkAppliedRef = useRef(glDeepLinkApplied)
    useEffect(() => { glDeepLinkAppliedRef.current = glDeepLinkApplied }, [glDeepLinkApplied])

    useEffect(() => {
        if (!initialOrderId && !initialSessionSourceId) return;
        const timer = setTimeout(() => {
            if (glDeepLinkAppliedRef.current) return;
            setAlertState('error')
            setAlert(`The ${initialOrderId ? 'order' : 'session'} this ledger entry came from was not found within three days of its date. It may have been removed, or it sits in a session outside these dates. Widen the dates in the filters to look further.`)
            setAlertTimeout(10000)
        }, 15000)
        return () => clearTimeout(timer)
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [])

    // Toggle session expansion
    const toggleSession = (sessionId) => {
        setExpandedSessions(prev => ({
            ...prev,
            [sessionId]: !prev[sessionId]
        }));
    };

    // Toggle all sessions
    const toggleAllSessions = (expand) => {
        const newExpandedState = {};
        sessions.forEach(session => {
            newExpandedState[session.i_d] = expand;
        });
        setExpandedSessions(newExpandedState);
    };

    // Render order items with details

    // Every pay point that took money for the order, with its amount and
    // receipt. An order paid partly by card and partly in cash used to show
    // only the last method found.
    const paymentsOf = (order) => {
        if (!order) return []
        const names = [...new Set([...(paymentMethods || []).map((pay) => pay.name), ...Object.keys(order.salesPosts || {})].filter(Boolean))]
        return names
            .filter((name) => Number(order[name]) > 0)
            .map((name) => ({ name, amount: Number(order[name]), receipt: order.receipts?.[name] || '' }))
    };

    // Toggle order expansion
    const toggleOrderExpansion = (orderId) => {
        setExpandedSessions(prev => ({
            ...prev,
            [orderId]: !prev[orderId]
        }));
    };

    // Name (ID) for anyone the report mentions.
    const personLabel = (id) => (id ? `${getEmployeeName(id)} (${id})` : 'Nobody')
    const STATUS_TONE = { completed: 'good', paid: 'good', cancelled: 'bad', canceled: 'bad', pending: 'warn' }
    const statusTag = (value, fallback = 'Pending') => <Tag tone={STATUS_TONE[String(value || '').toLowerCase()] || 'warn'}>{value ? `${String(value).charAt(0).toUpperCase()}${String(value).slice(1)}` : fallback}</Tag>
    const setFilter = (key, value) => setFilters((prev) => ({ ...prev, [key]: value }))
    const MORE_FILTERS = ['sessionOperator', 'employee_id', 'handlerId', 'status', 'delivery', 'category', 'lastDeliveredBy']
    const moreOn = MORE_FILTERS.filter((key) => filters[key]).length
    const anyFilterOn = moreOn > 0 || Boolean(filters.wrh) || Boolean(filters.orderNumber)
    const clearFilters = () => setFilters((prev) => ({ ...prev, sessionId: '', handlerId: '', wrh: '', employee_id: '', table_name: '', orderNumber: '', status: '', delivery: '', category: '', lastDeliveredBy: '', sessionOperator: '' }))
    const peopleOptions = (ids) => [...new Set(ids.filter(Boolean))]
        .map((id) => ({ id, label: personLabel(id) }))
        .sort((a, b) => a.label.localeCompare(b.label))

    const pickDate = (key) => (date) => {
        if (!date) return;
        if (isNonAdmin) {
            const { minDate, maxDate } = getNonAdminDateBounds();
            if (date < minDate) date = minDate;
            if (date > maxDate) date = maxDate;
        }
        setFilter(key, date);
    }

    const renderFilterControls = () => (
        <Card
            className='trx-filters'
            title='Filters'
            description={isNonAdmin ? 'You can see the current business day only.' : 'Pick the dates first. The rest narrows what those dates hold.'}
            actions={(
                <>
                    {anyFilterOn ? <Button small variant='quiet' onClick={clearFilters}>Clear filters</Button> : null}
                    <Button small aria-expanded={showFilters} onClick={() => setShowFilters(!showFilters)}>
                        <IoOptionsOutline /> {showFilters ? 'Fewer filters' : `More filters${moreOn ? ` (${moreOn} on)` : ''}`}
                    </Button>
                </>
            )}
        >
            <div className='trx-filter-grid'>
                <Field label='From'>
                    <DatePicker
                        selected={filters.startDate}
                        onChange={pickDate('startDate')}
                        selectsStart
                        startDate={filters.startDate}
                        endDate={filters.endDate}
                        minDate={isNonAdmin ? getNonAdminDateBounds().minDate : undefined}
                        maxDate={isNonAdmin ? getNonAdminDateBounds().maxDate : new Date()}
                        className="ux-input"
                        dateFormat="MMM d, yyyy"
                        isClearable={!isNonAdmin}
                        placeholderText="Start date"
                    />
                </Field>
                <Field label='To'>
                    <DatePicker
                        selected={filters.endDate}
                        onChange={pickDate('endDate')}
                        selectsEnd
                        startDate={filters.startDate}
                        endDate={filters.endDate}
                        minDate={isNonAdmin ? getNonAdminDateBounds().minDate : filters.startDate}
                        maxDate={isNonAdmin ? getNonAdminDateBounds().maxDate : new Date()}
                        className="ux-input"
                        dateFormat="MMM d, yyyy"
                        isClearable={!isNonAdmin}
                        placeholderText="End date"
                    />
                </Field>
                <Field label='Location'>
                    <select value={filters.wrh} onChange={(e) => setFilter('wrh', e.target.value)}>
                        <option value="">All locations</option>
                        {filterOptions.locations.map((location) => <option key={location} value={location}>{location}</option>)}
                    </select>
                </Field>
                <div className='ux-field'>
                    <label htmlFor='trx-order-number'>Order number</label>
                    <SearchBox id='trx-order-number' label='Search order number' value={filters.orderNumber || ''} onChange={(e) => setFilter('orderNumber', e.target.value)} />
                </div>
            </div>
            {showFilters && (
                <div className='trx-filter-grid is-more'>
                    <Field label='Started or ended by'>
                        <select value={filters.sessionOperator} onChange={(e) => setFilter('sessionOperator', e.target.value)}>
                            <option value="">Anyone</option>
                            {peopleOptions(filterOptions.sessionOperators).map(({ id, label }) => <option key={id} value={id}>{label}</option>)}
                        </select>
                    </Field>
                    <Field label='Sales person'>
                        <select value={filters.employee_id} onChange={(e) => setFilter('employee_id', e.target.value)}>
                            <option value="">Everyone</option>
                            {peopleOptions(filterOptions.employeeIds).map(({ id, label }) => <option key={id} value={id}>{label}</option>)}
                        </select>
                    </Field>
                    <Field label='Placed by'>
                        <select value={filters.handlerId} onChange={(e) => setFilter('handlerId', e.target.value)}>
                            <option value="">Anyone</option>
                            {peopleOptions(filterOptions.handlers).map(({ id, label }) => <option key={id} value={id}>{label}</option>)}
                        </select>
                    </Field>
                    <Field label='Sales status'>
                        <select value={filters.status} onChange={(e) => setFilter('status', e.target.value)}>
                            <option value="">Any status</option>
                            <option value="pending">Pending</option>
                            <option value="completed">Completed</option>
                            <option value="cancelled">Cancelled</option>
                        </select>
                    </Field>
                    <Field label='Delivery status'>
                        <select value={filters.delivery} onChange={(e) => setFilter('delivery', e.target.value)}>
                            <option value="">Any status</option>
                            <option value="pending">Pending</option>
                            <option value="completed">Completed</option>
                            <option value="cancelled">Cancelled</option>
                        </select>
                    </Field>
                    <Field label='Item category'>
                        <select value={filters.category} onChange={(e) => setFilter('category', e.target.value)}>
                            <option value="">All categories</option>
                            {filterOptions.categories.map((category) => <option key={category} value={category}>{category}</option>)}
                        </select>
                    </Field>
                    <Field label='Delivered by'>
                        <select value={filters.lastDeliveredBy} onChange={(e) => setFilter('lastDeliveredBy', e.target.value)}>
                            <option value="">Anyone</option>
                            {peopleOptions(filterOptions.deliveryPersons).map(({ id, label }) => <option key={id} value={id}>{label}</option>)}
                        </select>
                    </Field>
                </div>
            )}
        </Card>
    );

    const renderOrder = (order) => {
        const open = Boolean(expandedSessions[`order-${order._id}`])
        return (
            <li key={order._id} className={`trx-order${open ? ' is-open' : ''}`} ref={(el) => { if (el) orderCardRefs.current[order._id] = el; }}>
                <button type='button' className='trx-order-head' aria-expanded={open} onClick={() => toggleOrderExpansion(`order-${order._id}`)}>
                    <span className='trx-order-id'>
                        <strong>{`#${order.orderNumber || order._id}`}</strong>
                        <small>{formatDate(order.createdAt)}</small>
                        {/* Placed or delivered after midnight on a session that runs
                            past it: counted for the business day, real times kept. */}
                        {(order.overnight || order.deliveredOvernight) && (
                            <small title={order.lastDeliveredAt ? `Delivered ${formatDate(order.lastDeliveredAt)}` : undefined}>
                                {`Counted for ${order.businessDate || order.deliveryBusinessDate} at 23:59`}
                                {order.deliveredOvernight && order.lastDeliveredAt ? `, delivered ${formatDate(order.lastDeliveredAt)}` : ''}
                            </small>
                        )}
                    </span>
                    {type === 'sales' ? <span className='trx-order-table'>{order.tableName || (order.tableId ? `${tableWord} ${order.tableId}` : 'Not named')}</span> : null}
                    <span className='trx-order-tags'>
                        {statusTag(order.status)}
                        {type === 'delivery' ? statusTag(order.delivery) : null}
                    </span>
                    <span className='trx-order-sum'><small>{`${order.items?.length || 0} items`}</small>{money(order.totalSales || 0, order.amountHidden)}</span>
                    <span className='trx-order-sum'><small>Paid</small>{money(order.totalPayment || 0, order.paymentHidden)}</span>
                    <IoChevronDown className='trx-chevron' aria-hidden='true' />
                </button>
                {open && (
                    <div className='trx-order-body'>
                        <dl className='trx-facts'>
                            <div><dt>Placed by</dt><dd>{personLabel(order.handlerId)}</dd></div>
                            <div className='trx-pay-fact'>
                                <dt>Paid with</dt>
                                <dd>
                                    {order.paymentHidden ? HIDDEN_AMOUNT : (() => {
                                        const payments = paymentsOf(order)
                                        if (!payments.length) return 'Not paid'
                                        return (
                                            <ul className='trx-pays'>
                                                {payments.map((pay) => (
                                                    <li key={pay.name}>
                                                        <span>{String(pay.name).toUpperCase()}{pay.receipt && pay.receipt !== pay.name ? <small>{`Receipt ${pay.receipt}`}</small> : null}</span>
                                                        <b>{formatCurrency(pay.amount)}</b>
                                                    </li>
                                                ))}
                                            </ul>
                                        )
                                    })()}
                                </dd>
                            </div>
                            <div><dt>Order status</dt><dd>{statusTag(order.status, 'Unpaid')}</dd></div>
                            <div><dt>Delivery</dt><dd>{statusTag(order.delivery)}</dd></div>
                            {(order.delivery === 'completed' || order.status === 'cancelled') && (
                                <div><dt>{order.delivery === 'completed' ? 'Delivered by' : 'Cancelled by'}</dt><dd>{personLabel(order.delivery === 'completed' ? order.lastDeliveredBy : order.cancelledBy)}</dd></div>
                            )}
                        </dl>
                        <div className='ux-table-room'>
                            <table className='ux-table trx-items'>
                                <thead>
                                    <tr><th>Item</th><th>Category</th><th className='is-number'>Quantity</th><th className='is-number'>Unit price</th><th className='is-number'>Amount</th><th>Delivery</th></tr>
                                </thead>
                                <tbody>
                                    {(order.items || []).map((item, index) => {
                                        const salesPrice = order.wrh === 'vip' ? Number(item.vipPrice || item.salesPrice) : Number(item.salesPrice)
                                        const quantity = item.deliveredQuantity || item.quantity
                                        return (
                                            <tr key={`${item.i_d}-${index}`}>
                                                <td>{item.name ? `${item.name} (${item.i_d})` : item.i_d}</td>
                                                <td>{item.category || '-'}</td>
                                                <td className='is-number'>{`${quantity} ${item.salesUom || 'unit'}`}</td>
                                                <td className='is-number'>{money(parseFloat(salesPrice) || 0, order.amountHidden)}</td>
                                                <td className='is-number'>{money(parseFloat(salesPrice * quantity) || 0, order.amountHidden)}</td>
                                                <td>{statusTag(item.delivery)}</td>
                                            </tr>
                                        )
                                    })}
                                </tbody>
                                <tfoot>
                                    <tr><td colSpan={4}>Subtotal</td><td className='is-number'>{money(order.totalSales || 0, order.amountHidden)}</td><td /></tr>
                                    {order.salesVat > 0 && <tr><td colSpan={4}>{`Tax (${order.salesVat || 0}%)`}</td><td className='is-number'>{formatCurrency(order.salesVat || 0)}</td><td /></tr>}
                                    <tr className='is-total'><td colSpan={4}>Total</td><td className='is-number'>{money(order.totalAmount || order.totalSales || 0, order.amountHidden)}</td><td /></tr>
                                </tfoot>
                            </table>
                        </div>
                    </div>
                )}
            </li>
        )
    }

    const renderSession = (session) => {
        const kept = session.orders.filter((order) => order.status !== 'cancelled')
        const sessionTotal = kept.reduce((sum, order) => sum + (parseFloat(order.totalSales) || 0), 0)
        const totalItems = kept.reduce((sum, order) => sum + ((order.items || []).length || 0), 0)
        const open = Boolean(expandedSessions[session.i_d])
        const live = !session.end
        const closingTotal = paymentMethods.reduce((sum, pay) => sum + Number(session[pay.name] || 0), 0)
        // Where staff are not charged, or this session put its shortage to an
        // account, the figure is what was short.
        const toAccounts = !staffDebt || session.shortageTo === 'accounts'
        const totalDebt = Number(session.debtDue || 0) + Number(session.shortfall || 0) + Number(session.pendingSales || 0) + Number(session.unAccountedSales || 0)
        const corrections = Array.isArray(session.corrections) ? session.corrections : []
        return (
            <article key={session.i_d} className={`trx-session ${live ? 'is-live' : 'is-ended'}${open ? ' is-open' : ''}`} ref={(el) => { if (el) sessionCardRefs.current[session.i_d] = el; }}>
                <button type='button' className='trx-session-head' aria-expanded={open} onClick={() => toggleSession(session.i_d)}>
                    <span className='trx-session-who'>
                        <span className='trx-session-title'>
                            <strong>{session.employee_id ? personLabel(session.employee_id) : `Session #${session.i_d}`}</strong>
                            <Tag tone={live ? 'good' : 'bad'}>{live ? 'Live' : 'Ended'}</Tag>
                            {corrections.length ? <Tag tone='warn'>{`Corrected ${corrections.length === 1 ? 'once' : `${corrections.length} times`}`}</Tag> : null}
                        </span>
                        <small>{`Session #${session.i_d}. ${session.wrh || 'No location'}. ${formatDate(session.start)} to ${session.end ? formatDate(session.end) : 'now'}`}</small>
                    </span>
                    <span className='trx-session-figures'>
                        <span><small>Orders</small>{session.orders?.length || 0}</span>
                        <span><small>Items</small>{totalItems}</span>
                        <span className='is-main'><small>Sales</small>{money(sessionTotal, session.salesHidden)}</span>
                    </span>
                    <IoChevronDown className='trx-chevron' aria-hidden='true' />
                </button>
                {open && (
                    <div className='trx-session-body'>
                        {session.salesHidden && <Notice tone='plain'>Sales figures show once this session is closed. Orders still to be paid or delivered keep their amount.</Notice>}
                        <dl className='trx-facts'>
                            <div><dt>Started by</dt><dd>{personLabel(session.startedBy)}</dd></div>
                            <div><dt>Ended by</dt><dd>{session.endedby ? personLabel(session.endedby) : 'Still open'}</dd></div>
                            <div><dt>Total sales</dt><dd>{money(sessionTotal, session.salesHidden)}</dd></div>
                        </dl>
                        {!session.salesHidden && (
                            <div className='trx-ledgers'>
                                <section>
                                    <h4>Closing record entered</h4>
                                    <dl className='trx-ledger'>
                                        {paymentMethods.map((pay) => <div key={pay.name}><dt>{pay.i_d}</dt><dd>{formatCurrency(session[pay.name] || 0)}</dd></div>)}
                                        <div><dt>Cash change</dt><dd>{formatCurrency(session.totalCashChange || 0)}</dd></div>
                                        <div className='is-total'><dt>Total</dt><dd>{formatCurrency(closingTotal)}</dd></div>
                                    </dl>
                                </section>
                                <section>
                                    <h4>{toAccounts ? 'Short or not paid' : 'Debts'}</h4>
                                    <dl className='trx-ledger'>
                                        <div><dt>{toAccounts ? 'Short' : 'Sales debt'}</dt><dd>{formatCurrency(Number(session.debtDue || 0) + Number(session.shortfall || 0))}</dd></div>
                                        {session.shortfallLines?.length ? <div><dt>Put to</dt><dd>{linesInWords(session.shortfallLines, shortageAccounts.accounts)}</dd></div> : null}
                                        {session.shortfallNote || session.shortfallNoteMissing ? <div><dt>Why it ended short</dt><dd>{session.shortfallNote || 'No note was given'}</dd></div> : null}
                                        <div><dt>Pending</dt><dd>{formatCurrency(session.pendingSales || 0)}</dd></div>
                                        <div><dt>Unaccounted</dt><dd>{formatCurrency(session.unAccountedSales || 0)}</dd></div>
                                        <div className={totalDebt > 0 ? 'is-total is-bad' : 'is-total'}><dt>{toAccounts ? 'Total' : 'Total debt'}</dt><dd>{formatCurrency(totalDebt)}</dd></div>
                                    </dl>
                                </section>
                            </div>
                        )}
                        {corrections.length ? (
                            <section className='trx-corrections'>
                                <h4>Corrections</h4>
                                <ul>
                                    {corrections.slice().reverse().map((fix, index) => (
                                        <li key={`${fix.at}-${index}`}>
                                            <strong>{`${formatDate(fix.at)}, by ${fix.by || 'not recorded'}`}</strong>
                                            <span>{Object.keys(fix.after || {}).map((key) => `${key}: ${Number(fix.before?.[key] || 0).toLocaleString()} to ${Number(fix.after[key] || 0).toLocaleString()}`).join('. ') || 'Counts saved again with no change in figures.'}</span>
                                        </li>
                                    ))}
                                </ul>
                            </section>
                        ) : null}
                        {companyRecord?.status === 'admin' && <CountHistory session={session} nameOf={namesFrom(employees)} />}
                        <section>
                            <h4>{`Orders (${session.orders.length})`}</h4>
                            {session.orders.length ? (
                                <Paged rows={session.orders} label='orders' size={20} show={orderShow[session.i_d]}>
                                    {(rows) => <ul className='trx-orders'>{rows.map(renderOrder)}</ul>}
                                </Paged>
                            ) : (
                                <Empty title='No orders'>{anyFilterOn ? <Button small onClick={clearFilters}>Clear filters</Button> : 'Nothing was sold in this session.'}</Empty>
                            )}
                        </section>
                    </div>
                )}
            </article>
        )
    }

    const renderSessionCards = () => {
        if (fetchState.loading && !processedData.length) return <Loading label='Loading the sessions for these dates' rows={3} />
        if (fetchState.failed && !processedData.length) {
            return <LoadFailed onRetry={() => setFetchState((prev) => ({ ...prev, tries: prev.tries + 1 }))}>The sessions for these dates did not load. Check the connection, then try again.</LoadFailed>
        }
        if (!processedData.length) {
            return (
                <Empty title={anyFilterOn ? 'No session matches these filters' : 'No sessions in these dates'}>
                    {anyFilterOn ? <Button small onClick={clearFilters}>Clear filters</Button> : (isNonAdmin ? 'Only the current business day can be shown to you.' : 'Pick earlier dates above.')}
                </Empty>
            )
        }
        return (
            <Paged rows={processedData} label='sessions' size={10} show={sessionShow} resetKey={JSON.stringify([filters.wrh, filters.orderNumber, ...MORE_FILTERS.map((key) => filters[key])])}>
                {(rows) => <div className='trx-sessions'>{rows.map(renderSession)}</div>}
            </Paged>
        )
    };
    // Calculate totals and sales breakdown
    const { totals, salesByLocation, salesByPayPoint, sessionDuplicates } = useMemo(() => {
        const result = {
            totals: {
                totalSessions: 0,
                totalOrders: 0,
                totalSales: 0,
                totalPayment: 0,
                totalItems: 0,
                totalOrderDuplicates: 0,
                totalSessionDuplicates: 0
            },
            salesByLocation: {},
            salesByPayPoint: {},
            sessionDuplicates: {},
        };

        processedData.forEach(session => {
            result.totals.totalSessions += 1;
            const sessionOrders = session.orders?.length || 0;
            result.totals.totalOrders += sessionOrders;

            const countedOrders = session.salesHidden ? [] : session.orders;
            const sessionSales = countedOrders.filter(order => order.status !== 'cancelled' && order.status !== 'pending')?.reduce((sum, order) => {
                const warehouse = order.wrh
                let splitPayment = {}
                if (order.salesPosts?.[Object.keys(order?.salesPosts || {})[0]] === 'multiple') {
                    const totalOrderSales = Number(order?.totalSales || 0)
                    let kct = 0
                    let bct = 0
                    order.items.forEach((item) => {
                        const totalItemPrice = (Number(item.quantity || 0) * (warehouse === 'vip' ? Number(item.vipPrice || item.salesPrice) : Number(item.salesPrice)))
                        if (wrhCategories[warehouse]?.includes(item.category)) {
                            bct += totalItemPrice
                        } else if (wrhCategories['kitchen']?.includes(item.category)) {
                            kct += totalItemPrice
                        }
                        splitPayment[warehouse] = totalOrderSales ? (Number(bct) / totalOrderSales) : 0
                        splitPayment['kitchen'] = totalOrderSales ? (Number(kct) / totalOrderSales) : 0
                    })
                }
                Object.keys(order?.salesPosts || {})?.forEach((payPoint) => {
                    result.salesByPayPoint[payPoint] = (result.salesByPayPoint[payPoint] || 0) + Number(order[payPoint] || 0);
                    const location = order.salesPosts[payPoint]
                    if (location === 'multiple') {
                        result.salesByLocation[warehouse] = (result.salesByLocation[warehouse] || 0) + (Number(splitPayment[warehouse] || 0) * Number(order[payPoint]));
                        result.salesByLocation['kitchen'] = (result.salesByLocation['kitchen'] || 0) + (Number(splitPayment['kitchen'] || 0) * Number(order[payPoint]));
                    } else {
                        result.salesByLocation[location] = (result.salesByLocation[location] || 0) + Number(order[payPoint] || 0);
                    }
                })
                return sum + (parseFloat(order.totalSales) || 0);
            }, 0) || 0;
            result.totals.totalSales += sessionSales;

            const sessionPayments = countedOrders.filter(order => order.status !== 'cancelled' && order.status !== 'pending')?.reduce((sum, order) => {
                return sum + (parseFloat(order.totalPayment) || 0)
            }, 0) || 0;
            result.totals.totalPayment += sessionPayments;

            result.totals.totalItems += session.orders.filter(order => order.status !== 'cancelled' && order.status !== 'pending')?.reduce((sum, order) => {
                return sum + ((order.items || []).reduce((itemSum, item) => {
                    return itemSum + (parseFloat(item.quantity) || 0);
                }, 0) || 0);
            }, 0) || 0;

            const { count: totalDuplicateOrders } = getDuplicates(session.orders, 'orderNumber')
            result.totals.totalOrderDuplicates += totalDuplicateOrders


            // Track sales by location
            // const location = session.wrh || 'Unknown';
            // result.salesByLocation[location] = (result.salesByLocation[location] || 0) + sessionSales;

            // Track sales by pay point (assuming pay_point is a property on the session)
        });
        const { duplicates: sessionDuplicates, count: totalDuplicateSessions } = getDuplicates(sessions, 'i_d')
        result.totals.totalSessionDuplicates = totalDuplicateSessions
        result.sessionDuplicates = sessionDuplicates

        return result;
    }, [processedData, sessions, wrhCategories]);

    // Get employee name by ID
    const getEmployeeName = (employeeId) => {
        if (!employeeId) return 'N/A';
        const employee = employees.find(e => e.i_d === employeeId);
        return employee ? `${employee.firstName || ''} ${employee.lastName || ''}`.trim() : 'Super Admin';
    };

    // Get table name by ID

    // Format currency
    const formatCurrency = (amount) => {
        return new Intl.NumberFormat('en-NG', {
            style: 'currency',
            currency: 'NGN',
            minimumFractionDigits: 2,
            maximumFractionDigits: 2
        }).format(amount || 0);
    };

    // Format date
    const formatDate = (dateString) => {
        if (!dateString) return 'N/A';
        const date = new Date(dateString);
        return format(date, 'MMM d, yyyy hh:mm a');
    };

    // Handle export to Excel or PDF
    const handleExport = (format) => {
        const data = {
            sessions: processedData,
            // Every method and amount, as on screen; orders never stored one paymentMethod.
            orders: processedData.flatMap(session => session.orders || []).map((order) => ({
                ...order,
                paymentMethod: paymentsOf(order).map((pay) => String(pay.name).toUpperCase() + " " + formatCurrency(pay.amount) + (pay.receipt && pay.receipt !== pay.name ? " (receipt " + pay.receipt + ")" : "")).join("; ") || "Not paid",
            })),
            totals: totals,
            hiddenSessions,
            type: type,
            dateRange: {
                start: filters.startDate,
                end: filters.endDate
            }
        };

        if (format === 'excel') {
            // Export to Excel logic
            console.log('Exporting to Excel:', data);
            // alert('Export to Excel functionality will be implemented here');
            exportToExcel(data, `${type}_report_${new Date().toISOString().split('T')[0]}`, { location: filters.wrh }, { name: centralCompany?.name || '', phone: centralCompany?.phone || '', email: centralCompany?.email || '' });
        } else {
            // Export to PDF logic
            console.log('Exporting to PDF:', data);
            // alert('Export to PDF functionality will be implemented here');
            exportToPDF(data, `${type}_report_${new Date().toISOString().split('T')[0]}`, type, centralCompany?.logoUrl || null, { location: filters.wrh });
        }
    };
    const breakdown = (entries, labelOf) => {
        const total = entries.reduce((sum, [, amount]) => sum + Number(amount || 0), 0)
        return entries.length ? (
            <div className='ux-table-room'>
                <table className='ux-table'>
                    <tbody>
                        {entries.map(([key, amount]) => <tr key={key}><td>{labelOf(key)}</td><td className='is-number'>{formatCurrency(amount)}</td></tr>)}
                    </tbody>
                    <tfoot><tr className='is-total'><td>Total</td><td className='is-number'>{formatCurrency(total)}</td></tr></tfoot>
                </table>
            </div>
        ) : <Empty title='No paid sales'>Paid orders in these dates show here.</Empty>
    }
    const difference = totals.totalPayment - totals.totalSales

    return (
        <SlideOver
            wide
            className='trx'
            title={`${type === 'sales' ? 'POS' : 'Delivery'} transaction report`}
            subtitle={`${filters.startDate ? format(filters.startDate, 'MMM d, yyyy') : 'Any date'} to ${filters.endDate ? format(filters.endDate, 'MMM d, yyyy') : 'any date'}${isNonAdmin ? '. Current business day only.' : ''}`}
            onClose={onClose}
            footer={backTo ? <Button onClick={backTo.onBack}><IoArrowBack /> Back to {backTo.label}</Button> : undefined}
        >
            {/* Kept outside the panel's own content: it opens as its own window. */}
            {showReceiptsModal && <PaymentReceiptsModal open={showReceiptsModal} onClose={() => setShowReceiptsModal(false)} paymentReceipts={paymentReceipts} />}
            <div className='trx-body'>
                <div className='trx-toolbar'>
                    <Button onClick={() => handleExport('excel')}><IoGridOutline /> Download Excel</Button>
                    <Button onClick={() => handleExport('pdf')}><IoDocumentTextOutline /> Download PDF</Button>
                    <Button onClick={() => setShowReceiptsModal(true)}><IoReceiptOutline /> View POS receipts</Button>
                </div>

                {renderFilterControls()}

                {hiddenSessions > 0 && <Notice tone='plain' title='Open sessions are left out of the totals'>{`The totals below leave out ${hiddenSessions} session${hiddenSessions === 1 ? '' : 's'} still open. They are added once closed.`}</Notice>}

                <div className='ux-stats trx-stats'>
                    <Stat label='Sessions' value={totals.totalSessions.toLocaleString()} note={`${totals.totalSessionDuplicates} duplicate${totals.totalSessionDuplicates === 1 ? '' : 's'}`} />
                    <Stat label='Orders' value={totals.totalOrders.toLocaleString()} note={`${totals.totalOrderDuplicates} duplicate${totals.totalOrderDuplicates === 1 ? '' : 's'}`} />
                    <Stat label='Total sales' value={formatCurrency(totals.totalSales)} note='Paid orders only' />
                    <Stat label='Total payments' value={formatCurrency(totals.totalPayment)} />
                    <Stat label='Payments less sales' value={formatCurrency(difference)} tone={difference < 0 ? 'bad' : ''} note={difference < 0 ? 'Less was paid than sold' : 'Nothing short'} />
                </div>

                {(totals.totalOrderDuplicates > 0 || totals.totalSessionDuplicates > 0) && (
                    <Notice
                        tone='warn'
                        title='Duplicates found'
                        action={(
                            <span className='trx-inline-actions'>
                                <Button small disabled={!totals.totalOrderDuplicates} onClick={() => {
                                    const { duplicates } = getDuplicates(orders, "orderNumber")
                                    deleteDuplicates(duplicates, 'order')
                                }}>Clean duplicate orders</Button>
                                <Button small disabled={!totals.totalSessionDuplicates} onClick={() => deleteDuplicates(sessionDuplicates, 'session')}>Clean duplicate sessions</Button>
                            </span>
                        )}
                    >
                        {`${totals.totalOrderDuplicates} order${totals.totalOrderDuplicates === 1 ? '' : 's'} and ${totals.totalSessionDuplicates} session${totals.totalSessionDuplicates === 1 ? '' : 's'} were saved twice. Cleaning keeps one copy of each and asks first.`}
                    </Notice>
                )}

                <div className='trx-split'>
                    <Card title='Sales by location' description='From payments made.'>
                        {breakdown(Object.entries(salesByLocation), (location) => location.toUpperCase())}
                    </Card>
                    <Card title='Sales by pay point' description='The account each payment went to.'>
                        {breakdown(Object.entries(salesByPayPoint), (payPoint) => (payPointAccounts[payPoint] ? `${payPoint.toUpperCase()} (${payPointAccounts[payPoint]})` : payPoint.toUpperCase()))}
                    </Card>
                </div>

                <Card
                    title='Sessions'
                    description={processedData.length ? `${processedData.length} session${processedData.length === 1 ? '' : 's'}. Open one to see its closing record${staffDebt ? ', debts' : ''} and orders.` : undefined}
                    actions={processedData.length ? (
                        <>
                            <Button small onClick={() => toggleAllSessions(true)}><IoExpandOutline /> Open all</Button>
                            <Button small onClick={() => toggleAllSessions(false)}><IoContractOutline /> Close all</Button>
                        </>
                    ) : null}
                >
                    {renderSessionCards()}
                </Card>
            </div>
        </SlideOver>
    );
};

export default TransactionReports;
