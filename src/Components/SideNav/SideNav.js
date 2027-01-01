import { useState, useEffect, useContext, useMemo, useRef } from 'react'
import ContextProvider from '../../Resources/ContextProvider'
import { useNavigate, useLocation } from 'react-router-dom'
import { BiSolidDashboard, BiMenu } from "react-icons/bi";
import { BsTable } from "react-icons/bs";
import { FaUsers, FaHotel, FaBoxes, FaHandshake, FaUserTie } from "react-icons/fa";
import { SiPayloadcms } from "react-icons/si";
import { MdInventory, MdClose, MdSubject, MdDeliveryDining, MdLogout, MdInsights, MdChevronLeft, MdChevronRight, MdPointOfSale, MdOutlineSpaceDashboard, MdPersonOutline, MdOutlineFactCheck, MdOutlineEventAvailable, MdOutlinePayments, MdOutlineAccountBalanceWallet, MdOutlineCalculate, MdOutlineListAlt, MdOutlineAdminPanelSettings, MdOutlineBadge, MdOutlineSchedule, MdOutlineReceiptLong, MdOutlineAccountBalance, MdOutlineDescription, MdOutlineHistory, MdOutlineSync, MdOutlineLink, MdOutlineBookmarks, MdOutlineSell, MdOutlineAssignmentReturn, MdOutlineHotel, MdOutlineSoupKitchen, MdOutlineMedication, MdOutlineLocalGasStation, MdOutlinePriceCheck, MdOutlineEventRepeat, MdOutlineLocalShipping, MdOutlineLabel, MdOutlineSavings, MdOutlineBuildCircle, MdOutlineWorkOutline, MdOutlineConstruction, MdOutlineVolunteerActivism, MdOutlineFireTruck, MdOutlineAgriculture, MdOutlinePrecisionManufacturing, MdOutlineSchool, MdOutlineLocalHospital } from "react-icons/md";
import { GiPayMoney, GiPlayerTime, GiBuyCard, GiExpense } from "react-icons/gi";
import { RiSettings2Fill } from "react-icons/ri";
import { TbReportMoney } from "react-icons/tb";
import { CgArrangeBack } from "react-icons/cg";
import OfflineSyncModal, { mayUseOfflineSync } from '../Offline Sync/OfflineSyncModal';
import { fitsIndustry } from '../Shared/industryFit';
import { loadPendingChanges } from '../../Resources/offlineDb';
import applogo from '../../Resources/assets/images/enterprisecompute.png'
import NotificationCentre, { NotificationBell } from '../Notifications/NotificationCentre'
import useNotifications from '../Notifications/useNotifications'
import { hrmTabsFor } from '../HRM/HRM'
import { createBcApi } from '../BusinessCentral/bcApi'
import { BC_TABS_EVENT, bcActiveTab, bcTabsFor, rememberedConnection } from '../BusinessCentral/bcTabs'
import { MdOutlineExplore } from 'react-icons/md'
import { useGuide } from '../Shared/Guide/GuideContext'
import { layoutOfCompany, orderNavGroups, wordFor } from '../Shared/industryLayout'
import '../Shared/ui/kit.css'
import './SideNav.css'

// Below this the menu is a drawer opened by the round button. Matches the
// breakpoint in SideNav.css.
const DRAWER = '(max-width: 1024px)'

// Each HRM page has its own entry, so the HRM page needs no row of tabs.
const HRM_ICONS = {
    dashboard: MdOutlineSpaceDashboard, me: MdPersonOutline, employees: MdOutlineBadge, approvals: MdOutlineFactCheck,
    attendance: MdOutlineSchedule, leave: MdOutlineEventAvailable, payroll: MdOutlinePayments, loans: MdOutlineAccountBalanceWallet,
    salary: MdOutlineCalculate, lists: MdOutlineListAlt, access: MdOutlineAdminPanelSettings,
}

// Business Central pages get their own entries the same way, under a heading
// of their own since several (Changes, Connection) mean little elsewhere.
const BC_ICONS = {
    dashboard: MdOutlineSpaceDashboard, transactions: MdOutlineReceiptLong, reports: MdInsights, bank: MdOutlineAccountBalance,
    einvoice: MdOutlineDescription, changes: MdOutlineHistory, accountability: MdOutlineFactCheck, data: MdOutlineSync,
    connection: MdOutlineLink, access: MdOutlineAdminPanelSettings,
}

// The order modules are listed in, by what they are for. A group with nothing
// the user may open is left out, heading included.
const NAV_GROUPS = [
    ['', ['dashboard']],
    ['Selling', ['pos', 'forecourt', 'kitchen', 'delivery', 'sales', 'front-office', 'accommodations', 'folios', 'price-lists', 'returns', 'controlled', 'recurring-billing', 'delivery-runs']],
    ['Projects and operations', ['projects', 'sites', 'manufacturing', 'farm', 'fleet', 'grants', 'school', 'clinic']],
    ['Stock and spending', ['inventory', 'purchase', 'landed-cost', 'expenses', 'assets', 'asset-care']],
    ['People', ['employees', 'departments', 'positions', 'attendance', 'payroll', 'hrm']],
    ['Accounts', ['journals', 'cost-lines', 'budgets', 'business-partners']],
    ['Business Central', ['business-central']],
    ['System', ['offline-sync', 'settings']],
]

const SideNav = () => {
    const {
        server, fetchServer, company, companyRecord, centralCompany,
        setAlertState, setAlert, approvals, setCurApproval, approvalWaitsForMe, settings,
        isFullyConnected, isBrowserOnline, enabledModules
    } = useContext(ContextProvider)
    // The desktop build's own server is always local (127.0.0.1), real
    // internet status doesn't affect whether it's reachable, so isBrowserOnline
    // (real navigator.onLine signal) is what's worth showing there, not
    // isFullyConnected (which also factors in a health-ping to the server,
    // a genuinely meaningful "are we actually connected" question only for
    // the web build, where the server really is remote).
    const isElectron = !!window.electronAPI?.isElectron
    const connectivitySignal = isElectron ? isBrowserOnline : isFullyConnected
    const [companyName, setCompanyName] = useState('....')
    const [curPath, setCurPath] = useState('')
    const [logStatus, setLogStatus] = useState('Log Out')
    const [salesApprovals, setSalesApprovals] = useState([])
    const [purchaseApprovals, setPurchaseApprovals] = useState([])
    const [attendanceApprovals, setAttendanceApprovals] = useState([])
    const [accommodationApprovals, setAccommodationApprovals] = useState([])
    const [expenseApprovals, setExpenseApprovals] = useState([])
    const [inventoryApprovals, setInventoryApprovals] = useState([])
    const [allApprovals, setAllApprovals] = useState([])
    // Green "approved" counterparts to the red pending badges above, only
    // ever visible to the person who raised the request (via handlerId,
    // set to companyRecord.emailid at request time, App.js's
    // executeApprovalAction, and preserved through the later approve/reject
    // update since that write is a partial $set) or an admin. Clears itself
    // automatically the moment the underlying Approvals doc is posted or
    // deleted, nothing here ever needs a manual dismiss, since `approvals`
    // (the shared context array these all filter from) simply won't contain
    // that entry anymore once it's gone.
    const [salesApproved, setSalesApproved] = useState([])
    const [purchaseApproved, setPurchaseApproved] = useState([])
    const [attendanceApproved, setAttendanceApproved] = useState([])
    const [accommodationApproved, setAccommodationApproved] = useState([])
    const [expenseApproved, setExpenseApproved] = useState([])
    const [inventoryApproved, setInventoryApproved] = useState([])
    const [allApproved, setAllApproved] = useState([])
    const [isCollapsed, setIsCollapsed] = useState(false);
    const [offlinePendingCount, setOfflinePendingCount] = useState(0);
    const [showOfflineModal, setShowOfflineModal] = useState(false);
    const notes = useNotifications()
    // Approvals are among the notifications, so the two are never added up.
    const waitingCount = notes.unread || allApprovals?.length || 0
    // Transfer orders, production, write-offs, counts and asset requests keep
    // their own records, outside the Approvals list above. The server counts
    // the ones this person can decide now, with the same rank rule as the
    // Approve button. Read again on every page change and every two minutes.
    const [newAwaiting, setNewAwaiting] = useState({ inventory: 0, assets: 0, credit: 0 })
    const awaitingTurn = useRef(0)
    const [notesOpen, setNotesOpen] = useState(false)
    const location = useLocation()
    const Navigate = useNavigate()
    const guide = useGuide()

    useEffect(() => {
        const curloc = location.pathname.slice(1,)
        setCurPath(curloc)
    }, [location])
    // The Business Central page changes its address itself, which the router
    // does not see, so its own address event is followed as well.
    const [bcUrlTick, setBcUrlTick] = useState(0)
    useEffect(() => {
        const bump = () => setBcUrlTick((tick) => tick + 1)
        window.addEventListener('bc:url', bump)
        return () => window.removeEventListener('bc:url', bump)
    }, [])
    const curTab = useMemo(() => new URLSearchParams(window.location.search).get('tab') || '', [location, bcUrlTick]) // eslint-disable-line react-hooks/exhaustive-deps

    // Which HRM pages this person holds, from the server (hrm/access/me), so
    // the sidebar lists the same pages HRM opens. Until it answers, or if it
    // cannot (outside the workplace network, say), one HRM entry stands in.
    const onHrm = (enabledModules || []).includes('hrm-employees')
    const [hrmMe, setHrmMe] = useState(null)
    useEffect(() => {
        if (!onHrm || !company || !fetchServer) { setHrmMe(null); return undefined }
        let live = true
        fetchServer('POST', {}, 'hrm/access/me', server).then((resp) => { if (live) setHrmMe(resp && !resp.err && resp.keys ? resp : null) }).catch(() => { if (live) setHrmMe(null) })
        return () => { live = false }
    }, [onHrm, company]) // eslint-disable-line react-hooks/exhaustive-deps
    const hrmPages = hrmTabsFor(hrmMe)

    // Which Business Central pages this person may open, from the same
    // answer the module reads. Until it answers, or with no connection yet,
    // one Business Central entry stands in. The page sends its list again
    // whenever it changes, such as after choosing another connection.
    // The same rule as hasModuleAccess below, which is declared later.
    const bcHeld = (companyRecord?.permissions || []).some((key) => key === 'all' || key === 'business-central')
    const onBc = (enabledModules || []).includes('business-central') && bcHeld
    const [bcPages, setBcPages] = useState([])
    useEffect(() => {
        if (!onBc || !company || !fetchServer) { setBcPages([]); return undefined }
        let live = true
        createBcApi(fetchServer, server, rememberedConnection()).getConnection()
            .then((info) => { if (live) setBcPages(bcTabsFor(info)) })
            .catch(() => { if (live) setBcPages([]) })
        const follow = (event) => { if (live) setBcPages(Array.isArray(event.detail) ? event.detail : []) }
        window.addEventListener(BC_TABS_EVENT, follow)
        return () => { live = false; window.removeEventListener(BC_TABS_EVENT, follow) }
    }, [onBc, company]) // eslint-disable-line react-hooks/exhaustive-deps
    const bcCurrent = curPath === 'business-central' ? bcActiveTab(bcPages, curTab || 'dashboard') : ''

    useEffect(() => {
        if (!company || !fetchServer) return undefined
        const count = async () => {
            const turn = awaitingTurn.current + 1
            awaitingTurn.current = turn
            const ask = (module, path) => (hasModuleAccess(module) ? fetchServer('POST', {}, path, server).catch(() => null) : Promise.resolve(null))
            const [inv, ast, credit] = await Promise.all([ask('inventory', 'inventory/awaiting'), ask('assets', 'assets/awaiting'), ask('business-partners', 'customer-credit/awaiting')])
            if (awaitingTurn.current !== turn) return
            setNewAwaiting({ inventory: Number(inv?.awaiting?.total) || 0, assets: Number(ast?.awaiting?.total) || 0, credit: Number(credit?.awaiting?.total) || 0 })
        }
        count()
        const timer = setInterval(count, 120000)
        return () => clearInterval(timer)
        // hasModuleAccess reads companyRecord, listed here.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [company, companyRecord, location.pathname])

    useEffect(() => {
        // Only what this person could approve now: on the workflow (or holding
        // the checkbox where there is none), not their own, and in rank order.
        const waiting = approvals.filter((appr) => approvalWaitsForMe ? approvalWaitsForMe(appr) : false)
        const of = (module) => waiting.filter((appr) => appr.module === module)
        setAllApprovals(waiting)
        setSalesApprovals(of('sales'))
        setPurchaseApprovals(of('purchase'))
        setAccommodationApprovals(of('accommodation'))
        setAttendanceApprovals(of('attendance'))
        setExpenseApprovals(of('expense'))
        setInventoryApprovals(of('inventory'))

        const isAdminViewer = companyRecord?.status === 'admin' || companyRecord?.permissions?.includes('all')
        const isMine = (appr) => appr.handlerId === companyRecord?.emailid
        const visibleToMe = (appr) => isAdminViewer || isMine(appr)
        setAllApproved(approvals.filter((appr) => appr.approved && visibleToMe(appr)))
        setSalesApproved(approvals.filter((appr) => appr.module === 'sales' && appr.approved && visibleToMe(appr)))
        setPurchaseApproved(approvals.filter((appr) => appr.module === 'purchase' && appr.approved && visibleToMe(appr)))
        setAccommodationApproved(approvals.filter((appr) => appr.module === 'accommodation' && appr.approved && visibleToMe(appr)))
        setAttendanceApproved(approvals.filter((appr) => appr.module === 'attendance' && appr.approved && visibleToMe(appr)))
        setExpenseApproved(approvals.filter((appr) => appr.module === 'expense' && appr.approved && visibleToMe(appr)))
        setInventoryApproved(approvals.filter((appr) => appr.module === 'inventory' && appr.approved && visibleToMe(appr)))
        // approvalWaitsForMe is rebuilt on every render; what it reads (the
        // profile and the approval rules in settings) is listed instead.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [approvals, companyRecord, settings])

    useEffect(() => {
        if (companyRecord) {
            setCompanyName(companyRecord.name)
        }
    }, [companyRecord])

    const hasPermission = (permission) => {
        return companyRecord?.permissions?.includes('all') || companyRecord?.permissions?.includes(permission)
    }

    // Tenant-level entitlement ceiling on top of the per-employee permission
    // check above, an employee can only be granted a module the tenant
    // itself has enabled. Only used for the top-level module nav gates below,
    // never for sub-permissions like approval badges (those aren't modules).
    const hasModuleAccess = (moduleKey) => {
        return (enabledModules || []).includes(moduleKey) && hasPermission(moduleKey)
    }

    // Offline Sync is only for people who can save on the device (POS and
    // delivery) and for full admins, so nobody else gets the entry, the
    // count, or the polling behind it.
    const offlineAllowed = mayUseOfflineSync(companyRecord, enabledModules)
        && fitsIndustry(centralCompany, enabledModules).part('config:offlineSyncLock')
    const refreshOfflinePendingCount = async () => {
        try {
            if (offlineAllowed && company && companyRecord?.emailid) {
                const list = await loadPendingChanges(company, companyRecord.emailid)
                setOfflinePendingCount((list || []).length)
            }
        } catch (e) {
            // ignore count errors
        }
    }

    useEffect(() => {
        if (!offlineAllowed) { setOfflinePendingCount(0); return undefined }
        refreshOfflinePendingCount()
        const id = setInterval(() => {
            refreshOfflinePendingCount()
        }, 30000);
        return () => clearInterval(id);
        // refreshOfflinePendingCount is remade on every render, so listing it would
        // rerun this each render. The listed values are the real triggers.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [company, companyRecord?.emailid, offlineAllowed])

    const handleNav = (e) => {
        setIsMenuOpen(false)
        const navTarget = e.target.closest('[data-nav]')
        const name = navTarget?.getAttribute('data-nav')
        if (name) {
            setCurApproval(null)
            // Leaving a page drops its message. This used to flash a "." for 1 ms,
            // which shows for 3 seconds now that toasts stay long enough to read.
            setAlertState(null)
            setAlert('')
            Navigate('/' + name)
            // The Business Central page follows its own address event, not the
            // router, so it is told when an entry changes its tab.
            if (name.startsWith('business-central')) window.dispatchEvent(new Event('bc:url'))
        }
    }

    const logout = async () => {
        setLogStatus('Ending Session')
        const clearLocalSession = () => {
            window.localStorage.removeItem('sess-recg-id')
            window.localStorage.removeItem('idt-curr-usr')
            window.localStorage.removeItem('sessn-id')
            window.localStorage.removeItem('curr-path')
            window.localStorage.removeItem('slvw')
            window.localStorage.removeItem('sldtl')
            window.localStorage.removeItem('sessn-cmp')
            window.localStorage.removeItem('pos-wrh')
            window.localStorage.removeItem('ps-vw')
            window.localStorage.removeItem('acc-vw')
            // Electron desktop build only: an explicit logout must fully
            // invalidate this database's ability to be silently resumed
            // later via Settings > Databases, otherwise the cached refresh
            // token would let someone switch straight back in without a
            // password, defeating the point of logging out. No-op on web
            // (electronAPI only exists inside the desktop shell).
            if (company) window.electronAPI?.clearTenantRefreshToken?.(company)
        }

        try {
            const resps = await fetchServer("POST", {
                record: companyRecord
            }, "closeSession", server)

            if (resps.err) {
                console.log(resps.mess)
                clearLocalSession()
                window.localStorage.setItem('lgt-mess', 'Logged out locally. The server session could not be closed.')
                Navigate('/login')
                return
            }

            clearLocalSession()
            window.localStorage.setItem('lgt-mess', 'Logged Out Successfully!')
            Navigate('/login')
        } catch (error) {
            console.warn('Logout failed remotely; clearing local session.', error)
            clearLocalSession()
            window.localStorage.setItem('lgt-mess', 'Logged out locally. The server session could not be closed.')
            Navigate('/login')
        }
    }

    // Toggle mobile menu
    const [isMenuOpen, setIsMenuOpen] = useState(false);

    const toggleMenu = () => {
        setIsMenuOpen(!isMenuOpen);
    };

    // Close menu when a nav item is clicked (for mobile)
    const handleNavClick = (e) => {
        handleNav(e);
    };

    // Close menu when clicking outside
    useEffect(() => {
        const handleClickOutside = (e) => {
            if (isMenuOpen && !e.target.closest('.sidenav') && !e.target.closest('.nav-open')) {
                setIsMenuOpen(false);
            }
        };

        const handleEscape = (e) => {
            if (isMenuOpen && e.key === 'Escape') setIsMenuOpen(false)
        };

        document.addEventListener('mousedown', handleClickOutside);
        document.addEventListener('keydown', handleEscape);
        return () => {
            document.removeEventListener('mousedown', handleClickOutside);
            document.removeEventListener('keydown', handleEscape);
        };
    }, [isMenuOpen]);

    const toggleCollapse = () => {
        setIsCollapsed(!isCollapsed);
        // Save state to localStorage
        localStorage.setItem('sidenavCollapsed', !isCollapsed);
    };

    // Load collapsed state from localStorage on component mount
    useEffect(() => {
        const savedState = localStorage.getItem('sidenavCollapsed');
        if (savedState !== null) {
            setIsCollapsed(savedState === 'true');
        }
    }, []);

    const [isDrawer, setIsDrawer] = useState(() => window.matchMedia(DRAWER).matches)
    useEffect(() => {
        const query = window.matchMedia(DRAWER)
        const update = () => setIsDrawer(query.matches)
        query.addEventListener('change', update)
        return () => query.removeEventListener('change', update)
    }, [])
    // A company logo that cannot be loaded gives way to the app's own.
    const [brokenLogo, setBrokenLogo] = useState(null)
    const logo = centralCompany?.logoUrl && centralCompany.logoUrl !== brokenLogo ? centralCompany.logoUrl : applogo

    // The drawer always shows names: icons alone save no room on a phone.
    const collapsed = isCollapsed && !isDrawer

    // A hint beside the icon when only icons are showing. Drawn outside the
    // list, which would cut it off because it scrolls.
    const [hint, setHint] = useState(null)
    const showHint = (e, text) => {
        if (!collapsed) return
        const box = e.currentTarget.getBoundingClientRect()
        setHint({ text, top: box.top + box.height / 2, left: box.right + 10 })
    }
    const hideHint = () => setHint(null)

    // On a short screen the open module can sit below the fold of the list, so it
    // is brought into view once for each page opened. The user record and module
    // list are replaced by every background refresh, so without the note of which
    // page was already shown, the list would jump back while it is being scrolled.
    const listRef = useRef(null)
    const shownPath = useRef(null)
    useEffect(() => {
        if (shownPath.current === curPath) return
        const list = listRef.current
        const current = list?.querySelector('[aria-current="page"]')
        // Not in the list yet while the user's modules are still loading.
        if (!current) return
        shownPath.current = curPath
        // Moves the list alone. scrollIntoView would also move the page behind it.
        const box = list.getBoundingClientRect()
        const item = current.getBoundingClientRect()
        if (item.top < box.top) list.scrollTop -= box.top - item.top + 8
        else if (item.bottom > box.bottom) list.scrollTop += item.bottom - box.bottom + 8
    }, [curPath, enabledModules, companyRecord])

    const navItems = [
        hasModuleAccess('dashboard') && { name: 'dashboard', label: 'Dashboard', meta: 'Overview', icon: BiSolidDashboard },
        (hasModuleAccess('journals') || hasModuleAccess('reports')) && {
            name: 'journals',
            label: 'Journals & COA',
            meta: 'Accounting',
            icon: BsTable
        },
        hasModuleAccess('employees') && { name: 'employees', label: 'Employees', meta: 'People', icon: FaUsers },
        hasModuleAccess('departments') && { name: 'departments', label: 'Departments', meta: 'Teams', icon: MdSubject },
        hasModuleAccess('positions') && { name: 'positions', label: 'Positions', meta: 'Roles', icon: CgArrangeBack },
        hasModuleAccess('attendance') && {
            name: 'attendance',
            label: 'Attendance',
            meta: 'Time sheets',
            icon: GiPlayerTime,
            badge: attendanceApprovals.length,
            approvedBadge: attendanceApproved.length
        },
        hasModuleAccess('payroll') && { name: 'payroll', label: 'Payroll', meta: 'Payouts', icon: SiPayloadcms },
        // Only on a workspace that switched to HRM. HRM permissions are its
        // own, held on the server, so everyone there sees the entry and the
        // page shows what they hold.
        onHrm && !hrmPages.length && { name: 'hrm', label: 'HRM', meta: 'People and pay', icon: FaUserTie },
        ...(onHrm ? hrmPages.map((page) => ({
            name: `hrm-${page.key}`, to: `hrm?tab=${page.key}`, label: page.key === 'me' ? 'My HR' : page.nav || page.label, meta: 'HRM',
            icon: HRM_ICONS[page.key] || FaUserTie, current: curPath === 'hrm' && curTab === page.key,
        })) : []),
        hasModuleAccess('inventory') && {
            name: 'inventory',
            label: 'Inventory',
            meta: 'Stock',
            icon: MdInventory,
            badge: inventoryApprovals.length + (newAwaiting.inventory || 0),
            approvedBadge: inventoryApproved.length
        },
        // Only the stock count, for someone who may reconcile but not use Inventory.
        !hasModuleAccess('inventory') && (enabledModules || []).includes('inventory') && hasPermission('reconcile_inventory') && {
            name: 'inventory',
            label: 'Reconcile stock',
            meta: 'Stock count',
            icon: MdInventory,
        },
        hasModuleAccess('assets') && { name: 'assets', label: 'Assets', meta: 'Fixed assets', icon: FaBoxes, badge: newAwaiting.assets || 0 },
        hasModuleAccess('sales') && {
            name: 'sales',
            label: 'Sales',
            meta: 'Revenue',
            icon: GiPayMoney,
            badge: salesApprovals.length,
            approvedBadge: salesApproved.length
        },
        hasModuleAccess('business-partners') && {
            name: 'business-partners',
            label: 'Customers & Vendors',
            meta: 'AR/AP ledgers',
            icon: FaHandshake,
            // Credit limit requests this person could decide now.
            badge: newAwaiting.credit || 0,
        },
        hasModuleAccess('pos') && { name: 'pos', label: 'POS', meta: 'Counter', icon: MdPointOfSale },
        hasModuleAccess('delivery') && fitsIndustry(centralCompany, enabledModules).part('page:delivery') && { name: 'delivery', label: 'Order Delivery', meta: 'Dispatch', icon: MdDeliveryDining },
        offlineAllowed && {
            name: 'offline-sync',
            label: 'Offline Sync',
            meta: 'Pending changes',
            icon: TbReportMoney,
            badge: offlinePendingCount,
            action: (e) => {
                e.stopPropagation();
                setIsMenuOpen(false)
                setShowOfflineModal(true)
            }
        },
        hasModuleAccess('accommodations') && {
            name: 'accommodations',
            label: 'Accommodation',
            meta: 'Hospitality',
            icon: FaHotel,
            badge: accommodationApprovals.length,
            approvedBadge: accommodationApproved.length
        },
        hasModuleAccess('forecourt') && {
            name: 'forecourt',
            label: 'Forecourt',
            meta: 'Meters, tanks and fleet',
            icon: MdOutlineLocalGasStation,
        },
        hasModuleAccess('landed-cost') && {
            name: 'landed-cost',
            label: 'Landed cost',
            meta: 'Freight, duty and vendor invoices',
            icon: MdOutlinePriceCheck,
        },
        hasModuleAccess('recurring-billing') && {
            name: 'recurring-billing',
            label: 'Recurring billing',
            meta: 'Schedules, statements and reminders',
            icon: MdOutlineEventRepeat,
        },
        hasModuleAccess('delivery-runs') && {
            name: 'delivery-runs',
            label: 'Delivery runs',
            meta: 'Drivers, stops and proof',
            icon: MdOutlineLocalShipping,
        },
        hasModuleAccess('cost-lines') && {
            name: 'cost-lines',
            label: 'Cost lines',
            meta: 'Projects, sites, funds and grants',
            icon: MdOutlineLabel,
        },
        // Read with Reports too, and by whoever approves them.
        (enabledModules || []).includes('budgets') && ['budgets', 'reports', 'manage_budgets', 'approve_budgets'].some(hasPermission) && {
            name: 'budgets',
            label: 'Budgets',
            meta: 'Planned, spent and on order',
            icon: MdOutlineSavings,
        },
        hasModuleAccess('asset-care') && {
            name: 'asset-care',
            label: 'Asset custody and maintenance',
            meta: 'Who has it, meters and services',
            icon: MdOutlineBuildCircle,
        },
        hasModuleAccess('projects') && {
            name: 'projects',
            label: 'Projects',
            meta: 'Tasks, hours and billing',
            icon: MdOutlineWorkOutline,
        },
        // Someone who only approves requisitions, or grant spending, gets in for that.
        (enabledModules || []).includes('sites') && ['sites', 'approve_requisition'].some(hasPermission) && {
            name: 'sites',
            label: 'Construction sites',
            meta: 'Materials, crew, plant and certificates',
            icon: MdOutlineConstruction,
        },
        (enabledModules || []).includes('grants') && ['grants', 'approve_grant_spend'].some(hasPermission) && {
            name: 'grants',
            label: 'Grants and distributions',
            meta: 'Donors, funds and beneficiaries',
            icon: MdOutlineVolunteerActivism,
        },
        hasModuleAccess('fleet') && {
            name: 'fleet',
            label: 'Fleet and haulage',
            meta: 'Vehicles, trips and fuel',
            icon: MdOutlineFireTruck,
        },
        hasModuleAccess('farm') && {
            name: 'farm',
            label: 'Farm',
            meta: 'Cycles, harvests and livestock',
            icon: MdOutlineAgriculture,
        },
        hasModuleAccess('manufacturing') && {
            name: 'manufacturing',
            label: 'Work orders',
            meta: 'Bills of materials and planning',
            icon: MdOutlinePrecisionManufacturing,
        },
        (enabledModules || []).includes('school') && ['school', 'approve_discounts'].some(hasPermission) && {
            name: 'school',
            label: 'School',
            meta: 'Students, fees, marks and report cards',
            icon: MdOutlineSchool,
        },
        hasModuleAccess('clinic') && {
            name: 'clinic',
            label: 'Clinic',
            meta: 'Patients, visits, pharmacy and claims',
            icon: MdOutlineLocalHospital,
        },
        hasModuleAccess('controlled') && {
            name: 'controlled',
            label: 'Controlled products',
            meta: 'Prescriptions and register',
            icon: MdOutlineMedication,
        },
        hasModuleAccess('kitchen') && {
            name: 'kitchen',
            label: 'Kitchen',
            meta: 'Display and recipes',
            icon: MdOutlineSoupKitchen,
        },
        hasModuleAccess('front-office') && {
            name: 'front-office',
            label: 'Front office',
            meta: 'Reservations and rooms',
            icon: MdOutlineHotel,
        },
        hasModuleAccess('folios') && {
            name: 'folios',
            label: 'Folios',
            meta: 'Open accounts',
            icon: MdOutlineBookmarks,
        },
        hasModuleAccess('price-lists') && {
            name: 'price-lists',
            label: 'Price lists',
            meta: 'Prices and promotions',
            icon: MdOutlineSell,
        },
        hasModuleAccess('returns') && {
            name: 'returns',
            label: 'Returns',
            meta: 'Refunds, loyalty and vouchers',
            icon: MdOutlineAssignmentReturn,
        },
        hasModuleAccess('purchase') && {
            name: 'purchase',
            label: 'Purchases',
            meta: 'Procurement',
            icon: GiBuyCard,
            badge: purchaseApprovals.length,
            approvedBadge: purchaseApproved.length
        },
        hasModuleAccess('expenses') && {
            name: 'expenses',
            label: 'Expenses',
            meta: 'Overheads',
            icon: GiExpense,
            badge: expenseApprovals.length,
            approvedBadge: expenseApproved.length
        },
        onBc && !bcPages.length && { name: 'business-central', label: 'Business Central', meta: 'ERP reports', icon: MdInsights },
        ...(onBc ? bcPages.map((page) => ({
            name: `bc-${page.key}`, to: `business-central?tab=${page.key}`, label: page.nav || page.label, meta: 'Business Central',
            icon: BC_ICONS[page.key] || MdInsights, current: bcCurrent === page.key,
        })) : []),
        hasModuleAccess('settings') && { name: 'settings', label: 'Settings', meta: 'Control room', icon: RiSettings2Fill }
    ].filter(Boolean)

    // badge (red, pending, needs your action) and approvedBadge (green,
    // approved, your request just cleared) are independent and can both be
    // non-zero on the same item at once (e.g. you're both an approver with
    // something pending AND a requester whose own request just got
    // approved), rendered as two separate small indicators, never merged
    // into one count.
    const renderNavItem = ({ name, to, current, label, meta, icon: Icon, badge, approvedBadge, action }) => {
        const displayBadge = Number(badge || 0)
        const displayApproved = Number(approvedBadge || 0)
        // Offline Sync counts changes waiting to be sent, the others count approvals.
        const badgeText = name === 'offline-sync' ? 'Waiting to sync' : 'Pending approval'
        return (
            <li key={name}>
                <button
                    type='button'
                    data-nav={to || name}
                    className='nav-item'
                    aria-current={(current ?? curPath === name) ? 'page' : undefined}
                    aria-label={collapsed ? label : undefined}
                    title={collapsed ? undefined : meta}
                    onClick={action}
                    onMouseEnter={(e) => showHint(e, label)}
                    onMouseLeave={hideHint}
                    onFocus={(e) => showHint(e, label)}
                    onBlur={hideHint}
                >
                    <Icon className='nav-icon' aria-hidden='true' />
                    {!collapsed && <span className='nav-label'>{label}</span>}
                    {(displayApproved > 0 || displayBadge > 0) && (
                        <span className='nav-counts'>
                            {displayApproved > 0 && <span className='nav-count is-approved' title='Approved, ready to post'>{displayApproved > 99 ? '99+' : displayApproved}</span>}
                            {displayBadge > 0 && <span className='nav-count' title={badgeText}>{displayBadge > 99 ? '99+' : displayBadge}</span>}
                        </span>
                    )}
                </button>
            </li>
        )
    }

    // A workspace with an industry lists that industry's modules first and
    // may call one by its own name; without one, NAV_GROUPS as it is.
    const layout = layoutOfCompany(centralCompany)
    const groups = orderNavGroups(NAV_GROUPS, layout?.nav)
        // 'hrm' stands for the single HRM entry or every HRM page, in HRM's own order.
        .map(([title, names]) => [title, names.flatMap((name) => (name === 'hrm' ? navItems.filter((item) => item.name === 'hrm' || item.name.startsWith('hrm-'))
            : name === 'business-central' ? navItems.filter((item) => item.name === 'business-central' || item.name.startsWith('bc-'))
                : [navItems.find((item) => item.name === name)])).filter(Boolean)])
        .filter(([, items]) => items.length)

    const connection = connectivitySignal ? 'Online' : 'Offline'
    const connectionHelp = isElectron
        ? (connectivitySignal ? 'Internet connection available' : "No internet connection. You're working locally and everything still works")
        : (connectivitySignal ? 'Connected to server' : 'No connection to server. Some actions require a live connection')

    return (
        <>
            <button
                type='button'
                className={`ux nav-open ${isMenuOpen ? 'is-open' : ''}`}
                onClick={toggleMenu}
                aria-label={isMenuOpen ? 'Close menu' : 'Open menu'}
                aria-expanded={isMenuOpen}
            >
                {isMenuOpen ? <MdClose /> : <BiMenu />}
                {!isMenuOpen && (allApproved?.length > 0 || allApprovals?.length > 0 || notes.unread > 0) && (
                    <span className='nav-counts'>
                        {allApproved?.length > 0 && <span className='nav-count is-approved' title='Approved, ready to post'>{allApproved.length > 99 ? '99+' : allApproved.length}</span>}
                        {waitingCount > 0 && <span className='nav-count' title={notes.unread > 0 ? 'New notifications' : 'Pending approval'}>{waitingCount > 99 ? '99+' : waitingCount}</span>}
                    </span>
                )}
            </button>

            <div className={`nav-overlay ${isMenuOpen ? 'is-open' : ''}`} onClick={() => setIsMenuOpen(false)}></div>
            <div className={`ux sidenav ${isMenuOpen ? 'open' : ''} ${collapsed ? 'collapsed' : ''}`}>
                <div className='nav-head'>
                    <button type='button' className='nav-brand' title='Go to the home page' onClick={() => { Navigate('/') }}>
                        <img src={logo} alt='' onError={() => setBrokenLogo(centralCompany?.logoUrl || '')} />
                        {!collapsed && (
                            <span className='nav-brand-text'>
                                <strong title={companyName}>{companyName}</strong>
                                <span>Operations Console</span>
                            </span>
                        )}
                    </button>
                    <NotificationBell
                        unread={notes.unread}
                        onClick={() => { hideHint(); setIsMenuOpen(false); setNotesOpen(true); if (Date.now() - notes.checkedAt > 60000) notes.refresh() }}
                    />
                    {!isDrawer && (
                        <button
                            type='button'
                            className='nav-collapse'
                            onClick={() => { hideHint(); toggleCollapse() }}
                            aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
                            title={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
                        >
                            {collapsed ? <MdChevronRight /> : <MdChevronLeft />}
                        </button>
                    )}
                </div>
                <nav className='nav-list' aria-label='Modules' ref={listRef} onClick={handleNavClick} onScroll={hideHint}>
                    {groups.map(([title, items]) => (
                        <div className='nav-group' key={title || 'top'}>
                            {title && !collapsed && <h2>{title}</h2>}
                            <ul>{items.map((item) => renderNavItem({ ...item, label: wordFor(layout, item.name, item.label) }))}</ul>
                        </div>
                    ))}
                </nav>
                <div className='nav-foot'>
                    {guide && (
                        <button
                            type='button'
                            className='nav-item nav-guide'
                            onClick={() => { hideHint(); setIsMenuOpen(false); guide.openHub() }}
                            aria-label={collapsed ? 'Guide' : undefined}
                            title={collapsed ? undefined : 'Tours of each screen, Epsilon AI (Tour and Guide) and the setup checklist'}
                            onMouseEnter={(e) => showHint(e, 'Guide')}
                            onMouseLeave={hideHint}
                            onFocus={(e) => showHint(e, 'Guide')}
                            onBlur={hideHint}
                        >
                            <MdOutlineExplore className='nav-icon' aria-hidden='true' />
                            {!collapsed && <span className='nav-label'>Guide and tours</span>}
                        </button>
                    )}
                    <button
                        type='button'
                        className='nav-item'
                        onClick={logout}
                        aria-label={collapsed ? logStatus : undefined}
                        title={collapsed ? undefined : 'End current session'}
                        onMouseEnter={(e) => showHint(e, logStatus)}
                        onMouseLeave={hideHint}
                        onFocus={(e) => showHint(e, logStatus)}
                        onBlur={hideHint}
                    >
                        <MdLogout className='nav-icon' aria-hidden='true' />
                        {!collapsed && <span className='nav-label'>{logStatus}</span>}
                    </button>
                    <span
                        className={`nav-connection ${connectivitySignal ? 'online' : 'offline'} ${isElectron ? 'is-desktop' : ''}`}
                        role='status'
                        aria-label={connection}
                        title={connectionHelp}
                    >
                        <span className='nav-dot' />
                        {!collapsed && connection}
                    </span>
                </div>
                {collapsed && hint && <div className='nav-hint' style={{ top: hint.top, left: hint.left }}>{hint.text}</div>}
            </div>
            {notesOpen ? (
                <NotificationCentre
                    {...notes}
                    onClose={() => setNotesOpen(false)}
                    // What a menu press does: the approval open on the last page
                    // must not follow to the next one.
                    onOpen={() => setCurApproval(null)}
                    onAction={(action) => { if (action === 'offline' && offlineAllowed) setShowOfflineModal(true) }}
                />
            ) : null}
            <OfflineSyncModal
                isOpen={showOfflineModal && offlineAllowed}
                onClose={() => {
                    setShowOfflineModal(false)
                    refreshOfflinePendingCount()
                }}
            />
        </>
    )
}

export default SideNav
