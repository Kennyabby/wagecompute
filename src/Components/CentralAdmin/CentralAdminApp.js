import { useEffect, useMemo, useRef, useState } from 'react'
import { ResponsiveContainer, AreaChart, Area, XAxis, YAxis, Tooltip, CartesianGrid } from 'recharts'
import MODULE_ICONS from '../../Resources/moduleIcons'
import { toggleModuleSelection, neededByNote, desktopModules, freeModulesFor } from '../../Resources/moduleSelection'
import BlogAdminPanel from './BlogAdminPanel'
import InvoicesAdminPanel from './InvoicesAdminPanel'
import AnalyticsPanel from './AnalyticsPanel'
import { AuthenticationPanel, BlockedIpsPanel } from './SecurityPanels'
import QRCode from 'qrcode'
import { passwordProblem } from '../../Resources/passwordRule'
import { ConfirmHost, confirmAction } from '../../Resources/confirmAction'
import HrmSwitchCard from '../Settings/HrmSwitchCard'
import IndustrySelect, { industryName } from '../Shared/IndustrySelect'
import { twoDp } from '../../Resources/twoDp'
import { HumanCheck, useHumanCheck } from '../Shared/HumanCheck/HumanCheck'
import { MdChevronLeft, MdChevronRight, MdClose, MdLogout, MdMenu, MdRefresh, MdVisibility, MdVisibilityOff, MdOutlineSpaceDashboard, MdOutlineApartment, MdOutlinePeopleAlt, MdOutlineWifiTethering, MdOutlineMonitorHeart, MdOutlineCreditCard, MdOutlineSmartToy, MdOutlineVpnKey, MdOutlineDesktopWindows, MdOutlineSupportAgent, MdOutlineArticle, MdOutlineInsights, MdOutlineLock, MdOutlineBlock, MdOutlineBuild, MdOutlineSettings } from 'react-icons/md'
import { Button, Card, Check, Dialog, Empty, Field, LoadFailed, Loading, Notice, Paged, Pager, SearchBox, SectionHead, SlideOver, Stat, TableRoom, Tabs, Tag } from '../Shared/ui/kit'
import '../Shared/ui/kit.css'
import '../SideNav/SideNav.css'
import './CentralAdminUx.css'
import applogo from '../../Resources/assets/images/enterprisecompute.png'

// Same single source of truth as the tenant app (App.js), REACT_APP_API_URL.
// Previously fell back to the hardcoded "https://api.epxcentral.com", a
// plausible-looking but not-yet-live domain, whenever the env var wasn't
// set for whatever hosting target serves admin.epxcentral.com/admin.localhost.
// That silently sent every request to a dead/parked address with no warning,
// which the browser and this file's own catch block both report identically
// to a real CORS block ("Network error or CORS failure"). Falling back to
// localhost instead (matching App.js exactly) turns the same misconfiguration
// into an obvious, diagnosable failure rather than a mysterious one.
const SERVER = process.env.REACT_APP_API_URL || "http://localhost:3001"
if (process.env.NODE_ENV === 'production' && SERVER.includes('localhost')) {
  console.error('CONFIGURATION ERROR: REACT_APP_API_URL is not set for this production build. Central Admin API calls will target localhost and fail.')
}
const ADMIN_TOKEN_KEY = 'central-admin-access-token'

const currencyFormatter = new Intl.NumberFormat('en-NG', {
  style: 'currency',
  currency: 'NGN',
  maximumFractionDigits: 2,
})


const dateFormatter = new Intl.DateTimeFormat('en-NG', {
  year: 'numeric',
  month: 'short',
  day: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
})

const formatMoney = (value) => currencyFormatter.format(Number(value || 0))
const formatDateTime = (value) => {
  if (!value) return '--'
  const d = new Date(isNaN(value) ? value : Number(value))
  return isNaN(d.getTime()) ? '--' : dateFormatter.format(d)
}
const formatStatus = (value) => String(value || 'unconfigured').replace(/_/g, ' ')

const getStoredAdminToken = () => window.localStorage.getItem(ADMIN_TOKEN_KEY) || ''
const storeAdminToken = (token = '') => {
  if (token) window.localStorage.setItem(ADMIN_TOKEN_KEY, token)
  }
const clearAdminToken = () => window.localStorage.removeItem(ADMIN_TOKEN_KEY)

// Set by CentralAdminApp: shows the code prompt and resolves with the code
// typed, or null when cancelled.
let askForCode = null

// How an Epsilon answer was produced, in the words the answer log uses.
const ANSWER_ROUTE_LABELS = { instant: 'Instant reply', free: 'Free model', paid: 'Paid model' }
const ANSWER_ROUTE_TONES = { instant: 'info', free: 'good', paid: 'warn' }

const requestAdmin = async (method, endpoint, body, isRetry = false) => {
  try {
    const token = getStoredAdminToken()
    const response = await fetch(`${SERVER}/${endpoint}`, {
      method,
      credentials: 'include',
      headers: {
        'Content-Type': 'application/json',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      ...(body ? { body: JSON.stringify(body) } : {}),
    })
    
    const payload = await response.json().catch(() => ({}))
    // Actions that move money or delete records need a fresh code from the
    // authenticator app (wageserver centralAdmin.js centralStepUp).
    if (response.status === 428 && payload.code === 'TOTP_REQUIRED' && askForCode) {
      const code = await askForCode(isRetry ? payload.mess : (payload.mess || 'Enter the code from your authenticator app.'))
      if (code) return requestAdmin(method, endpoint, { ...(body || {}), totpCode: code }, true)
      return { ok: false, status: 428, err: true, mess: 'Action cancelled: no code entered.' }
    }
    return {
      ok: response.ok,
      status: response.status,
      err: !response.ok,
      ...payload,
    }
  } catch (err) {
    console.error('Request Admin Error:', err)
    return {
      ok: false,
      status: 0,
      err: true,
      mess: 'Network error or CORS failure. Check console for details.',
    }
  }
}

// A subscription state as a coloured tag: good, waiting or stopped.
const STATUS_TONES = [[/active|paid|healthy|online|success/, 'good'], [/trial|pending|grace|processing/, 'info'], [/expir|suspend|cancel|fail|revok|block|error|overdue/, 'bad']]
const LOG_TONES = { info: 'info', warn: 'warn', error: 'bad', critical: 'bad' }
const StatusTag = ({ value }) => {
  const text = String(value || 'unconfigured').toLowerCase()
  const tone = (STATUS_TONES.find(([test]) => test.test(text)) || [null, ''])[1]
  return <Tag tone={tone}>{formatStatus(value)}</Tag>
}

// Every section, in the menu's order. The sidebar, the page title and what
// opening a section loads all read from here.
const SECTIONS = [
  { key: 'overview', label: 'Overview', icon: MdOutlineSpaceDashboard, title: 'Overview', description: 'Every workspace at a glance.' },
  { key: 'tenants', label: 'Tenants', icon: MdOutlineApartment, title: 'Tenants', description: 'Workspaces, their plans, modules and records.' },
  { key: 'sessions', label: 'User Sessions', icon: MdOutlinePeopleAlt, title: 'User sessions', description: 'Who is signed in, and recent sign-ins.' },
  { key: 'connectivity', label: 'Live Connectivity', icon: MdOutlineWifiTethering, title: 'Live connectivity', description: 'Devices connected right now.' },
  { key: 'health', label: 'System Health', icon: MdOutlineMonitorHeart, title: 'System health', description: 'Server, database and platform logs.' },
  { key: 'subscriptions', label: 'Subscriptions', icon: MdOutlineCreditCard, title: 'Subscriptions and billing', description: 'Plans, prices, invoices and payments.' },
  { key: 'epsilonUsage', label: 'Epsilon AI Usage', icon: MdOutlineSmartToy, title: 'Epsilon AI usage and billing', description: 'Tokens used and granted per workspace.' },
  { key: 'offlineLicenses', label: 'Offline Licenses', icon: MdOutlineVpnKey, title: 'Offline licenses', description: 'Desktop licenses and their modules.' },
  { key: 'desktopReleases', label: 'Desktop Releases', icon: MdOutlineDesktopWindows, title: 'Desktop app releases', description: 'Builds the desktop app updates to.' },
  { key: 'support', label: 'Help & Support', icon: MdOutlineSupportAgent, title: 'Help and support', description: 'Messages from visitors and workspaces.' },
  { key: 'blog', label: 'Blog', icon: MdOutlineArticle, title: 'Blog', description: 'Posts on the public site.' },
  { key: 'siteAnalytics', label: 'Site Analytics', icon: MdOutlineInsights, title: 'Public site analytics', description: 'Visits to the public site.' },
  { key: 'authentication', label: 'Authentication', icon: MdOutlineLock, title: 'Authentication', description: 'Sign-in rules and two-step devices.' },
  { key: 'blockedIps', label: 'Blocked IPs', icon: MdOutlineBlock, title: 'Blocked IPs', description: 'Addresses refused by the server.' },
  { key: 'maintenance', label: 'Maintenance', icon: MdOutlineBuild, title: 'Maintenance and migrations', description: 'One-off jobs across workspaces.' },
  { key: 'settings', label: 'Settings', icon: MdOutlineSettings, title: 'Admin settings', description: 'Admin accounts and platform settings.' },
]
const NAV_GROUPS = [
  ['', ['overview']],
  ['Workspaces', ['tenants', 'sessions', 'connectivity', 'health']],
  ['Billing', ['subscriptions', 'epsilonUsage', 'offlineLicenses']],
  ['Product', ['desktopReleases', 'support']],
  ['Public site', ['blog', 'siteAnalytics']],
  ['Security', ['authentication', 'blockedIps']],
  ['System', ['maintenance', 'settings']],
]

const CentralAdminApp = () => {
  const [adminUser, setAdminUser] = useState(null)
  const [isAuthChecking, setIsAuthChecking] = useState(true)
  const [activeTab, setActiveTab] = useState('overview')
  const [sessionsData, setSessionsData] = useState({ activeSessions: [], recentHistory: [] })
  const [sessionFilter, setSessionFilter] = useState({ database: '', emailid: '' })
  const [isSessionsLoading, setIsSessionsLoading] = useState(false)
  const [platformLogs, setPlatformLogs] = useState({ logs: [], total: 0 })
  const [logFilter, setLogFilter] = useState({ 
    level: '', 
    source: '', 
    tenant: '', 
    collection: '',
    userId: '',
    device: '',
    fromDate: '',
    toDate: '',
    search: '', 
    skip: 0 
  })
  const [healthSummary, setHealthSummary] = useState({ errorTrend: [], sourceBreakdown: [], topTenants: [] })
  const [isHealthLoading, setIsHealthLoading] = useState(false)
  const [snapshot, setSnapshot] = useState({
    generatedAt: 0,
    summary: {},
    tenants: [],
    recentPayments: [],
    recentOrders: [],
    recentActivities: [],
    adminUsers: [],
    plans: [],
    settings: { defaultFreeTrialDays: 14 },
  })
  const [loginForm, setLoginForm] = useState({
    username: '',
    password: '',
  })
  const human = useHumanCheck('admin-sign-in')
  const [showLoginPassword, setShowLoginPassword] = useState(false)
  // Two-step sign-in: after the password, a code from the authenticator app.
  // An admin without one sets it up here first (enrolment).
  const [loginStep, setLoginStep] = useState({ step: 'password', challenge: '', enrolment: null, qr: '' })
  const [loginCode, setLoginCode] = useState('')
  const [loginDeviceName, setLoginDeviceName] = useState('')
  const [codePrompt, setCodePrompt] = useState(null) // { message, resolve }
  const [codePromptValue, setCodePromptValue] = useState('')
  // Support resetting a workspace owner's two-step sign-in (lost phone).
  const [twoStepReset, setTwoStepReset] = useState({ database: '', emailid: '' })
  useEffect(() => {
    askForCode = (message) => new Promise((resolve) => {
      setCodePromptValue('')
      setCodePrompt({ message, resolve })
    })
    return () => { askForCode = null }
  }, [])
  const closeCodePrompt = (value) => {
    if (codePrompt) codePrompt.resolve(value)
    setCodePrompt(null)
    setCodePromptValue('')
  }
  const [migrationTenant, setMigrationTenant] = useState('')
  const [migrationRunAll, setMigrationRunAll] = useState(false)
  const [migrationDropOldIndexes, setMigrationDropOldIndexes] = useState(false)
  const [migrationRunning, setMigrationRunning] = useState(false)
  const [migrationOutcome, setMigrationOutcome] = useState(null)
  const [planForm, setPlanForm] = useState({
    key: '',
    name: '',
    description: '',
    amountNaira: 0,
    interval: 'monthly',
  })
  const [passwordForm, setPasswordForm] = useState({
    currentPassword: '',
    newPassword: '',
    confirmPassword: '',
  })
  const [manualForm, setManualForm] = useState({
    database: '',
    months: 1,
    amountNaira: 92000,
    paidAt: new Date().toISOString().slice(0, 10),
    note: '',
  })
  const [trialForm, setTrialForm] = useState({
    database: '',
    trialDays: 14,
    trialStartAt: new Date().toISOString().slice(0, 10),
    note: '',
  })
  
  useEffect(()=>{
      document.title = 'Central Admin | Enterprise Compute Central'
  },[])

  const [globalSettingsForm, setGlobalSettingsForm] = useState({
    defaultFreeTrialDays: 14,
    desktopOfflineIntervalDays: 15,
    epsilonEnabled: true,
    epsilonModel: 'claude-sonnet-5',
    epsilonFastModel: 'claude-haiku-4-5-20251001',
    epsilonFastModelEnabled: true,
    epsilonTokenPriceNaira: 5,
    epsilonRateLimitTokens: 50000,
    epsilonRateLimitWindowHours: 5,
    epsilonUsdToNgn: 1600,
    epsilonModelRatesUsd: {
      'claude-sonnet-5': {
        inputPerM: 3, outputPerM: 15, cacheWritePerM: 3.75, cacheReadPerM: 0.3,
      },
      'claude-haiku-4-5-20251001': {
        inputPerM: 1, outputPerM: 5, cacheWritePerM: 1.25, cacheReadPerM: 0.1,
      },
    },
  })
  const [offlineAccounts, setOfflineAccounts] = useState([])
  const [offlineModulePricing, setOfflineModulePricing] = useState([])
  // Tenant the bank transfer invoices list is narrowed to (InvoicesAdminPanel).
  const [invoiceTenant, setInvoiceTenant] = useState('')
  const [desktopReleases, setDesktopReleases] = useState([])
  const [deletingReleaseVersion, setDeletingReleaseVersion] = useState(null)
  const [deleteReleaseResults, setDeleteReleaseResults] = useState({})
  const [editingLicense, setEditingLicense] = useState(null) // { licenseId, modules, expiresAt, status }
  const [newOfflineLicenseForm, setNewOfflineLicenseForm] = useState(null)
  const [feedback, setFeedback] = useState({ type: '', message: '' })
  const [isBusy, setIsBusy] = useState(false)
  const [actionDatabase, setActionDatabase] = useState('')
  const [isReconcilingPending, setIsReconcilingPending] = useState(false)
  const [tenantFilter, setTenantFilter] = useState('')
  const [selectedTenant, setSelectedTenant] = useState('')
  const [tenantDetails, setTenantDetails] = useState(null)
  const [tenantDetailsLoading, setTenantDetailsLoading] = useState(false)
  const [draftModules, setDraftModules] = useState([])
  const [epsilonSeatsGrantDraft, setEpsilonSeatsGrantDraft] = useState(null)
  const [isGrantingEpsilonSeats, setIsGrantingEpsilonSeats] = useState(false)
  const [epsilonUsage, setEpsilonUsage] = useState(null)
  const [epsilonUsageLoading, setEpsilonUsageLoading] = useState(false)
  const [epsilonTokensGrantDraft, setEpsilonTokensGrantDraft] = useState(null)
  const [isGrantingEpsilonTokens, setIsGrantingEpsilonTokens] = useState(false)
  const [epsilonOverview, setEpsilonOverview] = useState(null)
  // Which model answered which question. People using Epsilon are never shown
  // the model, so this log is the only place it can be checked.
  const [answerLog, setAnswerLog] = useState({ status: 'idle', data: null })
  const [answerFilter, setAnswerFilter] = useState({ days: 30, route: '', model: '', search: '', page: 1, pageSize: 25 })
  const [openAnswer, setOpenAnswer] = useState(null)
  // Standalone tenant-picker form on the Epsilon AI Usage tab, grants seats
  // directly by database, without first drilling into the Tenants tab's
  // per-tenant detail view (where the same free-grant action already
  // existed, just hard to find). Deliberately separate state/handler from
  // handleGrantEpsilonSeats above, which is wired to that drill-down view's
  // own tenantDetails/epsilonSeatsGrantDraft state.
  const [epsilonSubForm, setEpsilonSubForm] = useState({ database: '', seats: 1 })
  const [isCreatingEpsilonSub, setIsCreatingEpsilonSub] = useState(false)
  // Direct per-employee grant, a tenant's own super admin cannot edit their
  // own profile from Settings > Team Access (that screen only edits other
  // employees), so a seat granted to them here from Central Admin had no
  // self-service way to actually reach them. This is the immediate fix.
  const [epsilonEmployeeGrantForm, setEpsilonEmployeeGrantForm] = useState({ database: '', emailid: '' })
  const [isGrantingEmployeeAccess, setIsGrantingEmployeeAccess] = useState(false)
  // Holds the emailid currently being reset (or '' when idle), a string,
  // not a boolean, so only that one row's button shows "Resetting..." when
  // several rows each have their own reset button (see the tenant profiles
  // table below).
  const [isResettingEmployeeRateLimit, setIsResettingEmployeeRateLimit] = useState('')
  // Which employee's Epsilon seat is currently being granted/revoked from
  // the tenant-detail table, an emailid string while in flight, '' when idle.
  const [isTogglingAiAccess, setIsTogglingAiAccess] = useState('')
  // The tenant detail drill-down used to stack ~9 unrelated sections
  // (billing, modules, Epsilon seats/tokens/usage, WC + tenant profile
  // tables, employees, activity) into one continuous two-column scroll with
  // no separation. Split into sub-tabs instead, the stats grid stays
  // always visible above them since it's a genuine at-a-glance summary.
  const [tenantDetailTab, setTenantDetailTab] = useState('billing')
  // Side panels opened from a table row. Display only.
  const [openSession, setOpenSession] = useState(null)
  const [openConnection, setOpenConnection] = useState('')
  const [openLog, setOpenLog] = useState(null)
  const [openSubscription, setOpenSubscription] = useState('')
  const [openPayment, setOpenPayment] = useState(null)
  const [openRelease, setOpenRelease] = useState('')
  const [openLicenseAccount, setOpenLicenseAccount] = useState('')
  // Admin Settings stacked 3 unrelated concerns (account security, pricing
  // plans, global config) in one continuous scroll, split into sub-tabs.
  const [settingsSubTab, setSettingsSubTab] = useState('security')
  // Controlled + explicit-save, replacing an earlier onBlur-triggered save.
  // OnBlur fired (and showed a "saved" notice) any time focus left the
  // field for any reason, including just clicking a Refresh button
  // elsewhere on the same tab, which looked like a spontaneous, unrequested
  // save to anyone using the page.
  const [epsilonSeatPriceDraft, setEpsilonSeatPriceDraft] = useState(0)
  const [isSavingSeatPrice, setIsSavingSeatPrice] = useState(false)
  // Deliberately NOT the shared isBusy flag, that's also toggled by
  // unrelated background loads on this same tab (loadOfflineModulePricing,
  // loadEpsilonOverview), which made this button flash "Saving..." any time
  // one of those fired, not just when this action itself was in flight.
  const [isSavingTokenPrice, setIsSavingTokenPrice] = useState(false)
  const [isSavingModules, setIsSavingModules] = useState(false)
  // The tenant's industry: suggestions and Settings sections only, never
  // modules or access (wageserver Billing/industryProfiles.js).
  const [industryDraft, setIndustryDraft] = useState('')
  const [isSavingIndustry, setIsSavingIndustry] = useState(false)
  const [isCleaningTestData, setIsCleaningTestData] = useState(false)
  const [enquiries, setEnquiries] = useState([])
  const [selectedEnquiry, setSelectedEnquiry] = useState(null)
  const [replyText, setReplyText] = useState('')
  const chatBottomRef = useRef(null)
  const [isSidebarOpen, setIsSidebarOpen] = useState(false)
  const [isSidebarCollapsed, setIsSidebarCollapsed] = useState(false)

  // Auto-scroll to latest message whenever replies update
  useEffect(() => {
    if (chatBottomRef.current) {
      chatBottomRef.current.scrollIntoView({ behavior: 'smooth' })
    }
  }, [selectedEnquiry?.replies?.length, selectedEnquiry?._id])

  const getUnreadCount = (enq) => {
    if (!enq) return 0;
    let count = 0;
    // If the enquiry itself is unread (main message)
    if (enq.read === false || enq.read === undefined) count++;
    // Add unread replies from visitor
    if (enq.replies) {
      count += enq.replies.filter(r => r.repliedBy === 'visitor' && !r.read).length;
    }
    return count;
  }

  const totalSupportUnread = enquiries.reduce((acc, enq) => acc + getUnreadCount(enq), 0);

  const setNotice = (type, message) => {
    setFeedback({ type, message });
    setTimeout(()=>{
      setFeedback({type: '', message: ''})
    },4000)
  }

  const loadEnquiries = async () => {
    try {
      const response = await requestAdmin('GET', 'central/support/enquiries')
      if (!response.err && response.ok) {
        setEnquiries(response.enquiries || [])
      }
    } catch (err) {
      console.error('Failed to load enquiries', err)
    }
  }

  const handleSendReply = async () => {
    if (!selectedEnquiry || !replyText.trim()) return
    setIsBusy(true)
    try {
      const response = await requestAdmin('POST', 'central/support/reply', {
        enquiryId: selectedEnquiry._id,
        replyMessage: replyText
      })
      if (!response.err) {
        setNotice('success', 'Reply sent successfully!')
        setReplyText('')
        refreshSelectedEnquiry()
        loadEnquiries() // Refresh list for status update
      } else {
        setNotice('error', response.error || 'Failed to send reply.')
      }
    } catch (err) {
      setNotice('error', 'Network error.')
    } finally {
      setIsBusy(false)
    }
  }

  const refreshSelectedEnquiry = async () => {
    if (!selectedEnquiry) return
    setIsBusy(true)
    try {
      const updated = await requestAdmin('GET', `central/support/enquiry/${selectedEnquiry._id}`)
      if (!updated.err && updated.ok) setSelectedEnquiry(updated.enquiry)
    } catch (err) {
      console.error('Refresh error', err)
    } finally {
      setIsBusy(false)
    }
  }

  // Opens a conversation in the side panel and marks it read on the server
  // when it has anything unread, so the sidebar count drops at once.
  const openEnquiry = async (enq) => {
    setSelectedEnquiry(enq);
    setNotice('info', `Viewing enquiry from ${enq.name}`);

    if (getUnreadCount(enq) > 0) {
      try {
        await requestAdmin('POST', 'central/support/mark-as-read', { enquiryId: enq._id });
        setEnquiries(prev => prev.map(item =>
          item._id === enq._id
            ? { ...item, read: true, replies: (item.replies || []).map(r => r.repliedBy === 'visitor' ? { ...r, read: true } : r) }
            : item
        ));
      } catch (err) {
        console.error('Failed to mark as read', err);
      }
    }
  }

  const loadSessions = async (db = '', email = '') => {
    setIsSessionsLoading(true)
    try {
      const response = await requestAdmin('POST', 'admin/tenant/user-sessions', { database: db, emailid: email })
      if (!response.err && response.ok) {
        setSessionsData({
          activeSessions: response.activeSessions || [],
          recentHistory: response.recentHistory || []
        })
      }
    } catch (err) {
      console.error('Failed to load sessions', err)
    } finally {
      setIsSessionsLoading(false)
    }
  }

  const fetchLogs = async (filter) => {
    try {
      const response = await requestAdmin('POST', 'admin/platform/logs', filter)
      if (!response.err && response.ok) {
        setPlatformLogs({ logs: response.logs, total: response.total })
      }
    } catch (err) {
      console.error('Log fetch error', err)
    }
  }

  const loadPlatformHealth = async () => {
    setIsHealthLoading(true)
    try {
      const [logsRes, healthRes] = await Promise.all([
        requestAdmin('POST', 'admin/platform/logs', logFilter),
        requestAdmin('GET', 'admin/platform/health-summary')
      ])
      if (!logsRes.err && logsRes.ok) setPlatformLogs({ logs: logsRes.logs, total: logsRes.total })
      if (!healthRes.err && healthRes.ok) setHealthSummary(healthRes)
    } catch (err) {
      console.error('Failed to load health data', err)
    } finally {
      setIsHealthLoading(false)
    }
  }

  const loadSnapshot = async () => {
    setIsBusy(true)
    try {
      loadEnquiries() // Also load enquiries
      const response = await requestAdmin('POST', 'admin/dashboard/snapshot', {})
      if (response.err || !response.ok) {
        if (response.status === 401 || response.status === 403) {
          clearAdminToken()
          setAdminUser(null)
        }
        throw new Error(response.mess || 'Unable to load central admin snapshot.')
      }
      setSnapshot({
        generatedAt: response.generatedAt || Date.now(),
        summary: response.summary || {},
        tenants: response.tenants || [],
        recentPayments: response.recentPayments || [],
        recentOrders: response.recentOrders || [],
        recentActivities: response.recentActivities || [],
        adminUsers: response.adminUsers || [],
        plans: response.plans || [],
        settings: response.settings || { defaultFreeTrialDays: 14 },
      })
      setGlobalSettingsForm({
        defaultFreeTrialDays: response.settings?.defaultFreeTrialDays || 14,
        desktopOfflineIntervalDays: response.settings?.desktopOfflineIntervalDays || 15,
        epsilonEnabled: response.settings?.epsilonEnabled !== false,
        epsilonModel: response.settings?.epsilonModel || 'claude-sonnet-5',
        epsilonFastModel: response.settings?.epsilonFastModel || 'claude-haiku-4-5-20251001',
        epsilonFastModelEnabled: response.settings?.epsilonFastModelEnabled !== false,
        epsilonTokenPriceNaira: response.settings?.epsilonTokenPriceNaira || 5,
        epsilonRateLimitTokens: response.settings?.epsilonRateLimitTokens || 50000,
        epsilonRateLimitWindowHours: response.settings?.epsilonRateLimitWindowHours || 5,
        epsilonUsdToNgn: response.settings?.epsilonUsdToNgn || 1600,
        epsilonModelRatesUsd: response.settings?.epsilonModelRatesUsd || {
          'claude-sonnet-5': {
            inputPerM: 3, outputPerM: 15, cacheWritePerM: 3.75, cacheReadPerM: 0.3,
          },
          'claude-haiku-4-5-20251001': {
            inputPerM: 1, outputPerM: 5, cacheWritePerM: 1.25, cacheReadPerM: 0.1,
          },
        },
      })
      setManualForm((current) => ({
        ...current,
        database: current.database || response.tenants?.[0]?.database || '',
      }))
      setTrialForm((current) => ({
        ...current,
        database: current.database || response.tenants?.[0]?.database || '',
      }))
    } catch (error) {
      setNotice('error', error.message || 'Unable to load central admin snapshot.')
    } finally {
      setIsBusy(false)
    }
  }

  // "Refresh Central Data" previously only called loadSnapshot, the core
  // tenants/payments/settings snapshot, leaving every section added since
  // (offline licenses, offline module pricing, desktop releases, live
  // sessions, platform health) stale until its own tab was clicked again.
  // This refreshes everything the whole app can show, in parallel, from one
  // button, regardless of which tab happens to be active, each loader
  // already sets only the state relevant to its own section, so calling
  // ones for tabs the admin isn't currently looking at is harmless.
  const refreshAllCentralAdminData = async () => {
    await Promise.all([
      loadSnapshot(),
      loadSessions(),
      loadPlatformHealth(),
      loadOfflineLicenses(),
      loadOfflineModulePricing(),
      loadDesktopReleases(),
    ])
  }

  const checkAuth = async () => {
    setIsAuthChecking(true)
    const response = await requestAdmin('POST', 'admin/auth/me', {})
    if (!response.err && response.ok && response.admin) {
      setAdminUser(response.admin)
      await loadSnapshot()
    } else {
      clearAdminToken()
      setAdminUser(null)
    }
    setIsAuthChecking(false)
  }

  useEffect(() => {
    checkAuth()
    // checkAuth is remade on every render, so listing it would rerun this each
    // render. The listed values are the real triggers.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  useEffect(() => {
    if (!adminUser) return

    let sse = null
    let closed = false
    const open = async () => {
      const resp = await requestAdmin('POST', 'admin/auth/stream-ticket', {})
      if (closed || !resp.ok || !resp.ticket) return
      sse = new EventSource(`${SERVER}/central/support/stream?ticket=${encodeURIComponent(resp.ticket)}`)
      sse.onmessage = onMessage
      sse.onerror = (err) => {
        console.error('SSE Connection Error', err)
        sse.close()
      }
    }

    const onMessage = (event) => {
      try {
        const data = JSON.parse(event.data)
        
        if (data.type === 'reply') {
          // Update selected enquiry if it's the one being viewed
          setSelectedEnquiry(prev => {
            if (prev && prev._id === data.enquiryId) {
              const updatedReplies = [...(prev.replies || []), data.reply]
              return { ...prev, replies: updatedReplies, status: 'replied' }
            }
            return prev
          })
          // Also update in list
          setEnquiries(prev => prev.map(enq => 
            enq._id === data.enquiryId ? { ...enq, status: 'replied' } : enq
          ))
        } else {
          // New enquiry
          setEnquiries(prev => [data, ...prev])
          setNotice('info', `New support enquiry from ${data.name}`)
        }
      } catch (err) {
        console.error('SSE Parse Error', err)
      }
    }

    open()
    return () => { closed = true; if (sse) sse.close() }
  }, [adminUser])

  // Keeps the Epsilon seat-price field showing the live value whenever
  // module pricing (re)loads, without fighting an admin who is mid-edit.
  // See epsilonSeatPriceDraft's own comment for why this replaced onBlur.
  useEffect(() => {
    const row = offlineModulePricing.find((m) => m.key === 'epsilon')
    if (row) setEpsilonSeatPriceDraft(row.priceNaira || 0)
  }, [offlineModulePricing])

  const handleLoginInput = (event) => {
    const { name, value } = event.target
    setLoginForm((current) => ({ ...current, [name]: value }))
  }

  const handleLogin = async (event) => {
    event.preventDefault()
    if (!human.ready) {
      setNotice('error', 'Please complete the human check first.')
      return
    }
    setIsBusy(true)
    setNotice('', '')
    const response = await requestAdmin('POST', 'admin/auth/login', human.withToken(loginForm))
    // A token works once, so every attempt gets a fresh check.
    human.reset()
    if (response.err || !response.ok) {
      setNotice('error', response.mess || 'Unable to log in to central admin.')
      setIsBusy(false)
      return
    }
    if (response.step === 'totp' || response.step === 'enroll') {
      let qr = ''
      if (response.enrolment?.otpauthUrl) {
        qr = await QRCode.toDataURL(response.enrolment.otpauthUrl, { margin: 1, width: 220 }).catch(() => '')
      }
      setLoginStep({ step: response.step, challenge: response.challenge, enrolment: response.enrolment || null, qr })
      setLoginCode('')
      setLoginForm((current) => ({ ...current, password: '' }))
      setIsBusy(false)
      return
    }
    await finishLogin(response)
  }

  const handleLoginCode = async (event) => {
    event.preventDefault()
    setIsBusy(true)
    setNotice('', '')
    const response = await requestAdmin('POST', 'admin/auth/totp', { challenge: loginStep.challenge, code: loginCode.trim(), authenticatorName: loginDeviceName.trim() })
    if (response.err || !response.ok) {
      setNotice('error', response.mess || 'That code was not accepted.')
      if (response.status === 401 && /too long|again/i.test(response.mess || '')) setLoginStep({ step: 'password', challenge: '', enrolment: null, qr: '' })
      setIsBusy(false)
      return
    }
    setLoginStep({ step: 'password', challenge: '', enrolment: null, qr: '' })
    setLoginCode('')
    await finishLogin(response)
  }

  const finishLogin = async (response) => {
    if (response.accessToken) {
      storeAdminToken(response.accessToken)
    }
    setAdminUser(response.admin || null)
    if (response.mustChangePassword) {
      setActiveTab('settings')
      setNotice('error', 'Password change required before continuing.')
    } else {
      setActiveTab('overview')
      setNotice('success', 'Central admin login successful.')
    }
    await loadSnapshot()
    setIsBusy(false)
  }

  const handleLogout = async () => {
    setIsBusy(true)
    await requestAdmin('POST', 'admin/auth/logout', {})
    clearAdminToken()
    setAdminUser(null)
    setSnapshot({
      generatedAt: 0,
      summary: {},
      tenants: [],
      recentPayments: [],
      recentOrders: [],
      recentActivities: [],
      adminUsers: [],
      plans: [],
    })
    setIsBusy(false)
  }

  const handlePasswordInput = (event) => {
    const { name, value } = event.target
    setPasswordForm((current) => ({ ...current, [name]: value }))
  }

  const handleChangePassword = async (event) => {
    event.preventDefault()
    if (!passwordForm.currentPassword || !passwordForm.newPassword) {
      setNotice('error', 'Current and new passwords are required.')
      return
    }
    const passwordIssue = passwordProblem(passwordForm.newPassword, { email: adminUser?.username, name: adminUser?.displayName })
    if (passwordIssue) {
      setNotice('error', passwordIssue)
      return
    }
    if (passwordForm.newPassword !== passwordForm.confirmPassword) {
      setNotice('error', 'New password confirmation does not match.')
      return
    }
    setIsBusy(true)
    const response = await requestAdmin('POST', 'admin/auth/change-password', {
      currentPassword: passwordForm.currentPassword,
      newPassword: passwordForm.newPassword,
    })
    if (response.err || !response.ok) {
      setNotice('error', response.mess || 'Unable to change admin password.')
      setIsBusy(false)
      return
    }
    setPasswordForm({ currentPassword: '', newPassword: '', confirmPassword: '' })
    setNotice('success', response.mess || 'Admin password changed successfully.')
    await checkAuth()
    setIsBusy(false)
  }

  const handleResetWorkspaceTwoStep = async (event) => {
    event.preventDefault()
    if (!twoStepReset.database || !twoStepReset.emailid.trim()) {
      setNotice('error', 'Choose the workspace and enter the email of the person to reset.')
      return
    }
    setIsBusy(true)
    const response = await requestAdmin('POST', 'admin/tenant/reset-two-step', { database: twoStepReset.database, emailid: twoStepReset.emailid.trim() })
    setNotice(response.err || !response.ok ? 'error' : 'success', response.mess || (response.ok ? 'Two-step sign-in reset.' : 'Could not reset two-step sign-in.'))
    if (response.ok) setTwoStepReset({ database: '', emailid: '' })
    setIsBusy(false)
  }

  const handleRunDocumentNumberingMigration = async () => {
    if (!migrationRunAll && !migrationTenant) {
      setNotice('error', 'Select a tenant, or check "Run for all tenants".')
      return
    }
    if (migrationDropOldIndexes && !await confirmAction(
      'Dropping old indexes is a one-way step. Only do this once you have confirmed the new app build (with clientTxnId/documentNo) is live for the affected tenant(s). Continue?'
    )) {
      return
    }
    setMigrationRunning(true)
    setMigrationOutcome(null)
    const response = await requestAdmin('POST', 'admin/maintenance/run-document-numbering-migration', {
      ...(migrationRunAll ? { all: true } : { database: migrationTenant }),
      dropOldIndexes: migrationDropOldIndexes,
    })
    setMigrationRunning(false)
    if (response.err || !response.ok) {
      setNotice('error', response.mess || 'Migration failed.')
      setMigrationOutcome({ ok: false, mess: response.mess, log: response.log || [] })
      return
    }
    setNotice('success', 'Migration completed.')
    setMigrationOutcome({ ok: true, results: response.results || [], log: response.log || [] })
  }

  const handleManualField = (event) => {
    const { name, value } = event.target
    setManualForm((current) => ({
      ...current,
      [name]: ['months', 'amountNaira'].includes(name) ? Number(value) : value,
    }))
  }

  const handleTrialField = (event) => {
    const { name, value } = event.target
    setTrialForm((current) => ({
      ...current,
      [name]: name === 'trialDays' ? Number(value) : value,
    }))
  }

  const handleManualMarkPaid = async (event) => {
    event.preventDefault()
    if (!manualForm.database) {
      setNotice('error', 'Select a tenant database first.')
      return
    }
    setActionDatabase(manualForm.database)
    const response = await requestAdmin('POST', 'billing/adminMarkCompanySubscriptionPaid', manualForm)
    if (response.err || !response.ok) {
      setNotice('error', response.mess || 'Unable to create or extend the tenant subscription.')
      setActionDatabase('')
      return
    }
    setNotice('success', 'Tenant subscription created/updated successfully.')
    await loadSnapshot()
    setActionDatabase('')
  }

  const handleTogglePause = async (database, manualPauseDB) => {
    setActionDatabase(database)
    const response = await requestAdmin('POST', 'billing/adminSetCompanyPause', { database, manualPauseDB })
    if (response.err || !response.ok) {
      setNotice('error', response.mess || 'Unable to update tenant suspension state.')
      setActionDatabase('')
      return
    }
    setNotice('success', manualPauseDB ? 'Tenant suspended successfully.' : 'Tenant restored successfully.')
    await loadSnapshot()
    setActionDatabase('')
  }

  const handleTrialAction = async (trialAction, databaseOverride = '') => {
    const database = databaseOverride || trialForm.database
    if (!database) {
      setNotice('error', 'Select a tenant database for the trial action first.')
      return
    }
    setActionDatabase(database)
    const response = await requestAdmin('POST', 'billing/adminManageCompanyTrial', {
      database,
      trialAction,
      trialDays: trialForm.trialDays,
      trialStartAt: trialForm.trialStartAt,
      note: trialForm.note,
    })
    if (response.err || !response.ok) {
      setNotice('error', response.mess || 'Unable to update tenant free trial state.')
      setActionDatabase('')
      return
    }
    const successLabel = trialAction === 'create'
      ? 'Free trial created successfully.'
      : (trialAction === 'extend'
        ? 'Free trial extended successfully.'
        : (trialAction === 'resume' ? 'Free trial resumed successfully.' : 'Free trial suspended successfully.'))
    setNotice('success', successLabel)
    await loadSnapshot()
    if (selectedTenant === database) {
      await loadTenantDetails(database)
    }
    setActionDatabase('')
  }

  const handleTenantBillingControl = async (database, action, authorizationCode = '') => {
    if (!database) {
      setNotice('error', 'Select a tenant database first.')
      return
    }
    setActionDatabase(database)
    const endpoint = action === 'remove-card'
      ? 'billing/adminRemoveCompanyCard'
      : 'billing/adminCancelCompanySubscription'
    const response = await requestAdmin('POST', endpoint, { database, authorizationCode })
    if (response.err || !response.ok) {
      setNotice('error', response.mess || 'Unable to update tenant Paystack subscription settings.')
      setActionDatabase('')
      return
    }
    setNotice('success', action === 'remove-card' ? 'Tenant card removal processed.' : 'Tenant auto-renewal cancelled.')
    await loadSnapshot()
    if (selectedTenant === database) {
      await loadTenantDetails(database)
    }
    setActionDatabase('')
  }

  const toggleDraftModule = (key) => {
    setDraftModules((prev) => toggleModuleSelection(tenantDetails?.moduleCatalog, prev, key))
  }

  // Shared by both offline-license admin forms (manual create + edit), a
  // checkbox picker with the same automatic-dependency-expansion behavior
  // as toggleDraftModule above, plus an always-visible, non-interactive list
  // of essential/free modules (auto-granted to every tenant regardless of
  // selection, see resolveEffectiveModules in moduleCatalog.js, so there's
  // nothing to check, just something worth showing so an admin isn't left
  // wondering why core modules aren't in the picker).
  const toggleOfflineFormModule = (currentModules, setModules, key) => {
    setModules(toggleModuleSelection(offlineModulePricing, currentModules, key))
  }

  const renderOfflineModulePicker = (selectedModules, setModules) => (
    <fieldset className='cax-group'>
      <legend>Modules</legend>
      <p className='ux-note cax-gap'>
        Essential (always included automatically, no selection needed): {desktopModules(offlineModulePricing).filter(m => m.tier === 'free').map(m => m.name).join(', ') || 'none'}
      </p>
      {/* Epsilon is never offered here, it's excluded from the Electron/
          offline build entirely (no Anthropic key, no per-seat billing
          concept there), so a desktop license could never actually use it
          even if selected. */}
      <div className='cax-modules'>
        {desktopModules(offlineModulePricing).filter(m => m.tier === 'standard' && m.key !== 'epsilon').map((m) => {
          const Icon = MODULE_ICONS[m.key]
          const needed = neededByNote(offlineModulePricing, selectedModules, m.key)
          return (
            <label key={m.key} className='cax-module'>
              <input
                type='checkbox'
                checked={selectedModules.includes(m.key)}
                disabled={!!needed}
                title={needed}
                onChange={() => toggleOfflineFormModule(selectedModules, setModules, m.key)}
              />
              {Icon ? <Icon className='cax-module-icon' aria-hidden='true' /> : null}
              <span>
                {m.name}
                <small className='ux-note'>₦{Number(m.offlineYearlyPriceNaira || 0).toLocaleString()}/yr</small>
                {needed ? <small className='ux-note'>{needed}</small> : null}
              </span>
            </label>
          )
        })}
      </div>
    </fieldset>
  )

  const handleSaveTenantIndustry = async () => {
    if (!selectedTenant) return
    setIsSavingIndustry(true)
    const response = await requestAdmin('POST', 'admin/tenant/industry', { database: selectedTenant, industry: industryDraft || 'general' })
    setIsSavingIndustry(false)
    if (response.err || !response.ok) {
      setNotice('error', response.mess || 'Unable to set the industry.')
      return
    }
    setNotice('success', `Industry set to ${industryName(industryDraft)}.`)
    await loadTenantDetails(selectedTenant)
  }

  const handleSaveTenantModules = async () => {
    if (!selectedTenant) return
    setIsSavingModules(true)
    const response = await requestAdmin('POST', 'billing/adminSetTenantModules', { database: selectedTenant, modules: draftModules })
    if (response.err || !response.ok) {
      setNotice('error', response.mess || 'Unable to update tenant modules.')
      setIsSavingModules(false)
      return
    }
    setNotice('success', 'Tenant modules updated.')
    await loadTenantDetails(selectedTenant)
    setIsSavingModules(false)
  }

  const handleGrantEpsilonSeats = async (database) => {
    if (!database) return
    const seats = epsilonSeatsGrantDraft !== null
      ? epsilonSeatsGrantDraft
      : Number(tenantDetails.companyProfile?.epsilonSeats || 0)
    setIsGrantingEpsilonSeats(true)
    const response = await requestAdmin('POST', 'admin/billing/grantEpsilonSeats', { database, seats })
    if (response.err || !response.ok) {
      setNotice('error', response.mess || 'Unable to update Epsilon seats.')
      setIsGrantingEpsilonSeats(false)
      return
    }
    setNotice('success', `Epsilon seats set to ${response.epsilonSeats}.`)
    setEpsilonSeatsGrantDraft(null)
    await loadTenantDetails(database)
    setIsGrantingEpsilonSeats(false)
  }

  const handleEpsilonSubField = (e) => {
    const { name, value } = e.target
    setEpsilonSubForm((prev) => ({ ...prev, [name]: value }))
  }

  // Same admin/billing/grantEpsilonSeats endpoint as handleGrantEpsilonSeats
  //, a free grant that bypasses Paystack entirely, exactly like the manual
  // "Create or extend tenant subscription" form does for the general
  // subscription. Setting seats to 0 here is how an admin revokes an
  // Epsilon subscription this same way, without a separate control.
  const handleCreateEpsilonSubscription = async (e) => {
    e.preventDefault()
    if (!epsilonSubForm.database) {
      setNotice('error', 'Select a tenant first.')
      return
    }
    const seats = Math.max(0, Math.floor(Number(epsilonSubForm.seats) || 0))
    setIsCreatingEpsilonSub(true)
    const response = await requestAdmin('POST', 'admin/billing/grantEpsilonSeats', { database: epsilonSubForm.database, seats })
    if (response.err || !response.ok) {
      setNotice('error', response.mess || 'Unable to create the Epsilon subscription for this tenant.')
      setIsCreatingEpsilonSub(false)
      return
    }
    setNotice('success', `Epsilon subscription set for ${epsilonSubForm.database}. ${response.epsilonSeats} seat(s) granted.`)
    // Keep the drill-down view in sync if the admin already has this same
    // tenant open there.
    if (epsilonSubForm.database === selectedTenant) {
      await loadTenantDetails(epsilonSubForm.database)
    }
    setIsCreatingEpsilonSub(false)
  }

  const handleEpsilonEmployeeGrantField = (e) => {
    const { name, value } = e.target
    setEpsilonEmployeeGrantForm((prev) => ({ ...prev, [name]: value }))
  }

  const handleGrantEmployeeEpsilonAccess = async (e) => {
    e.preventDefault()
    if (!epsilonEmployeeGrantForm.database || !epsilonEmployeeGrantForm.emailid) {
      setNotice('error', 'Select a tenant and enter the employee email.')
      return
    }
    setIsGrantingEmployeeAccess(true)
    const response = await requestAdmin('POST', 'admin/billing/epsilon/grant-employee-access', {
      database: epsilonEmployeeGrantForm.database,
      emailid: epsilonEmployeeGrantForm.emailid.trim(),
    })
    if (response.err || !response.ok) {
      setNotice('error', response.mess || 'Unable to grant Epsilon access to this employee.')
      setIsGrantingEmployeeAccess(false)
      return
    }
    setNotice('success', `Epsilon access granted to ${response.emailid}. They may need to log out and back in for it to appear.`)
    setIsGrantingEmployeeAccess(false)
  }

  // Deliberately platform-operator-only (see epsilonBilling.js's route
  // comment), a workspace's own admin can't self-serve an early rate-limit
  // reset, since that would defeat the point of the limit. Takes explicit
  // database/emailid so it works both from the standalone form below AND
  // from a per-row button next to every actual AI-seat holder in the
  // tenant detail view (Profile.aiAccess), not just whichever email
  // happens to be typed into the form, so the action is genuinely
  // available for every seated user, not only the one the operator already
  // knows to look for.
  const handleResetEmployeeRateLimit = async (database, emailid) => {
    if (!database || !emailid) {
      setNotice('error', 'Select a tenant and enter the employee email.')
      return
    }
    setIsResettingEmployeeRateLimit(emailid)
    const response = await requestAdmin('POST', 'admin/billing/epsilon/reset-rate-limit', { database, emailid })
    if (response.err || !response.ok) {
      setNotice('error', response.mess || 'Unable to reset this employee\'s rate limit.')
      setIsResettingEmployeeRateLimit('')
      return
    }
    setNotice('success', response.mess || 'Rate limit reset.')
    setIsResettingEmployeeRateLimit('')
  }

  // Operator-level grant/revoke of one employee's Epsilon seat, straight
  // from the tenant-detail table, the platform side of the same toggle a
  // tenant's own admin already has in their Settings > Team Access screen
  // (Profile.aiAccess). Deliberately does NOT check the tenant's purchased
  // seat count/usedSeats here: this is a support/override action (same
  // spirit as Reset Rate Limit above, which a tenant can't self-serve
  // either), not the normal per-tenant seat-purchase flow, an operator
  // granting access is an intentional exception, not something that should
  // be silently blocked by a seat count a tenant admin would also be bound
  // by. Reuses the existing /admin/billing/epsilon/grant-employee-access
  // route (billing.js), already supported true/false, it just had no
  // general-purpose UI in Central Admin before this.
  const handleToggleEmployeeAiAccess = async (database, emailid, nextAiAccess) => {
    if (!database || !emailid) {
      setNotice('error', 'Select a tenant and enter the employee email.')
      return
    }
    setIsTogglingAiAccess(emailid)
    const response = await requestAdmin('POST', 'admin/billing/epsilon/grant-employee-access', { database, emailid, aiAccess: nextAiAccess })
    if (response.err || !response.ok) {
      setNotice('error', response.mess || `Unable to ${nextAiAccess ? 'grant' : 'revoke'} Epsilon access for this employee.`)
      setIsTogglingAiAccess('')
      return
    }
    setNotice('success', `Epsilon access ${nextAiAccess ? 'granted to' : 'revoked from'} ${emailid}.`)
    // Refetch the whole tenant-detail view (same pattern the tenant-facing
    // Settings screen uses after its own aiAccess toggle) rather than
    // patching tenantDetails.tenantProfiles locally, keeps this in sync
    // with whatever else loadTenantDetails already bundles for this tenant.
    await loadTenantDetails(database)
    setIsTogglingAiAccess('')
  }

  const handleSaveEpsilonSeatPrice = async () => {
    setIsSavingSeatPrice(true)
    await handleUpdateModulePricing(
      'epsilon',
      Number(epsilonSeatPriceDraft) || 0,
      offlineModulePricing.find((m) => m.key === 'epsilon')?.offlineYearlyPriceNaira
    )
    setIsSavingSeatPrice(false)
  }

  const handleVerifyPendingPayments = async () => {
    setIsReconcilingPending(true)
    setNotice('', '')
    const response = await requestAdmin('POST', 'billing/adminVerifyPendingPayments', {})
    if (response.err || !response.ok) {
      setNotice('error', response.mess || 'Unable to reconcile pending Paystack payments.')
      setIsReconcilingPending(false)
      return
    }
    const paidCount = Array.isArray(response.results)
      ? response.results.filter((entry) => entry?.result?.ok || entry?.result?.status === 'paid').length
      : 0
    setNotice('success', `Pending Paystack reconciliation complete. Checked ${response.checked || 0} order(s); recovered ${paidCount} paid transaction(s).`)
    await loadSnapshot()
    setIsReconcilingPending(false)
  }

  const handleCleanupTestData = async () => {
    if (!await confirmAction("Are you sure you want to delete ALL test-mode subscription orders and payments? This action will affect both central and tenant databases and cannot be undone.")) return;
    
    setIsCleaningTestData(true)
    setNotice('', '')
    try {
      const response = await requestAdmin('POST', 'admin/billing/cleanup-test-data', {})
      if (response.err || !response.ok) {
        throw new Error(response.mess || 'Unable to cleanup test data.')
      }
      setNotice('success', response.mess || 'Test data cleanup successful.')
      await loadSnapshot()
    } catch (error) {
      setNotice('error', error.message || 'Cleanup failed.')
    } finally {
      setIsCleaningTestData(false)
    }
  }

  const handleDeleteTransaction = async (reference, database) => {
    if (!await confirmAction(`Delete test transaction ${reference}?`)) return;
    setIsBusy(true);
    try {
      const response = await requestAdmin('POST', 'admin/billing/delete-single-transaction', { reference, database });
      if (response.err || !response.ok) throw new Error(response.mess || 'Deletion failed.');
      setNotice('success', 'Transaction removed.');
      await loadSnapshot();
      // Lets the side panel close only when the record is really gone.
      return true;
    } catch (error) {
      setNotice('error', error.message);
    } finally {
      setIsBusy(false);
    }
  }

  const handleUpdatePlan = async (e) => {
    if (e) e.preventDefault();
    if (!planForm.key) return;
    setIsBusy(true);
    try {
      const response = await requestAdmin('POST', 'admin/billing/update-plan', { plan: planForm });
      if (response.err || !response.ok) throw new Error(response.mess || 'Failed to update plan.');
      setNotice('success', response.mess);
      await loadSnapshot();
    } catch (error) {
      setNotice('error', error.message);
    } finally {
      setIsBusy(false);
    }
  }

  const handleCreatePlan = async (e) => {
    if (e) e.preventDefault();
    if (!planForm.key) return;
    setIsBusy(true);
    try {
      const response = await requestAdmin('POST', 'admin/billing/create-plan', { plan: planForm });
      if (response.err || !response.ok) throw new Error(response.mess || 'Failed to create plan.');
      setNotice('success', response.mess);
      setPlanForm({ key: '', name: '', description: '', amountNaira: 0, interval: 'monthly' });
      await loadSnapshot();
    } catch (error) {
      setNotice('error', error.message);
    } finally {
      setIsBusy(false);
    }
  }

  const handleDeletePlan = async (key) => {
    if (!await confirmAction(`Are you sure you want to delete the plan "${key}"?`)) return;
    setIsBusy(true);
    try {
      const response = await requestAdmin('POST', 'admin/billing/delete-plan', { key });
      if (response.err || !response.ok) throw new Error(response.mess || 'Failed to delete plan.');
      setNotice('success', response.mess);
      await loadSnapshot();
    } catch (error) {
      setNotice('error', error.message);
    } finally {
      setIsBusy(false);
    }
  }

  const handleUpdateGlobalSettings = async (e) => {
    if (e) e.preventDefault();
    setIsBusy(true);
    try {
      const response = await requestAdmin('POST', 'admin/settings/update-global', globalSettingsForm);
      if (response.err || !response.ok) throw new Error(response.mess || 'Failed to update settings.');
      setNotice('success', response.mess);
      await loadSnapshot();
    } catch (error) {
      setNotice('error', error.message);
    } finally {
      setIsBusy(false);
    }
  }

  const editPlan = (plan) => {
    setPlanForm({ ...plan });
  }

  // ================================================================
  // Offline licenses, full visibility + direct edit, per requirement.
  // ================================================================
  const loadOfflineLicenses = async () => {
    setIsBusy(true)
    try {
      const response = await requestAdmin('GET', 'admin/offline-licenses/list')
      if (response.err || !response.ok) throw new Error(response.mess || 'Failed to load offline licenses.')
      setOfflineAccounts(response.accounts || [])
    } catch (error) {
      setNotice('error', error.message)
    } finally {
      setIsBusy(false)
    }
  }

  const loadDesktopReleases = async () => {
    setIsBusy(true)
    try {
      const response = await requestAdmin('GET', 'admin/desktop-releases/list')
      if (response.err || !response.ok) throw new Error(response.mess || 'Failed to load desktop releases.')
      setDesktopReleases(response.releases || [])
    } catch (error) {
      setNotice('error', error.message)
    } finally {
      setIsBusy(false)
    }
  }

  const handleDeleteDesktopRelease = async (version) => {
    if (!await confirmAction(
      `Permanently delete desktop release v${version}? This removes its installer and blockmap from Google Drive and its record from the database. This cannot be undone.` +
      (desktopReleases[0]?.version === version ? '\n\nThis is the CURRENT version. Deleting it means the next most recent release becomes what desktop installs auto-update to.' : '')
    )) return;

    setDeletingReleaseVersion(version);
    setDeleteReleaseResults((prev) => ({ ...prev, [version]: null }));
    try {
      const response = await requestAdmin('POST', `admin/desktop-releases/${encodeURIComponent(version)}/delete`);
      setDeleteReleaseResults((prev) => ({ ...prev, [version]: response }));
      if (response.err && !response.results) throw new Error(response.mess || 'Failed to delete release.');
      if (response.ok) {
        setNotice('success', response.mess || 'Release deleted.');
        await loadDesktopReleases();
      } else {
        setNotice('error', response.mess || 'Some files could not be deleted. See the details below.');
      }
    } catch (error) {
      setDeleteReleaseResults((prev) => ({ ...prev, [version]: { ok: false, mess: error.message, results: [] } }));
      setNotice('error', error.message);
    } finally {
      setDeletingReleaseVersion(null);
    }
  }

  // Per-file success/failure with reasons for the most recent delete attempt
  // on this version, stays visible until the next attempt or a page
  // navigation, rather than the 4-second auto-clearing toast, since a
  // partial failure needs the admin to actually read which file failed and
  // why before retrying.
  const renderReleaseDeleteResult = (version) => {
    const result = deleteReleaseResults[version];
    if (!result) return null;
    return (
      <ul className='cax-list cax-release-result'>
        {(result.results || []).map((r) => (
          <li key={r.name}><Tag tone={r.success ? 'good' : 'bad'}>{r.success ? 'Deleted' : 'Failed'}</Tag> {r.name}: {r.reason}</li>
        ))}
        {!result.ok && <li><Notice tone='warn'>{result.mess}</Notice></li>}
      </ul>
    );
  }

  const renderReleaseFiles = (release) => (
    <TableRoom>
      <table className='ux-table'>
        <thead><tr><th>File</th><th className='is-number'>Size</th><th className='is-end'>Download</th></tr></thead>
        <tbody>
          {(release.files || []).map((f) => (
            <tr key={f.name}>
              <td data-label='File'>{f.name}</td>
              <td data-label='Size' className='is-number'>{(f.size / 1024 / 1024).toFixed(1)} MB</td>
              <td data-label='Download' className='is-end'><a href={f.downloadLink} target='_blank' rel='noreferrer'>Download</a></td>
            </tr>
          ))}
          {!(release.files || []).length ? <tr><td colSpan='3'>No files on this release.</td></tr> : null}
        </tbody>
      </table>
    </TableRoom>
  )

  const loadOfflineModulePricing = async () => {
    setIsBusy(true)
    try {
      const response = await requestAdmin('GET', 'admin/billing/module-pricing/list')
      if (response.err || !response.ok) throw new Error(response.mess || 'Failed to load module pricing.')
      setOfflineModulePricing(response.pricing || [])
    } catch (error) {
      setNotice('error', error.message)
    } finally {
      setIsBusy(false)
    }
  }

  const handleUpdateModulePricing = async (key, priceNaira, offlineYearlyPriceNaira) => {
    setIsBusy(true)
    try {
      const response = await requestAdmin('POST', 'admin/billing/update-module-pricing', { key, priceNaira, offlineYearlyPriceNaira })
      if (response.err || !response.ok) throw new Error(response.mess || 'Failed to update module pricing.')
      setNotice('success', response.mess)
      await loadOfflineModulePricing()
    } catch (error) {
      setNotice('error', error.message)
    } finally {
      setIsBusy(false)
    }
  }

  // Module prices: the online monthly price each module adds to a tenant's
  // subscription (Paystack and bank transfer invoices), and the offline
  // yearly price. Shown in Settings > Pricing only.
  // Only the free core modules are left out, since they are never charged.
  // Everything that shows on the website or on invoices is set in Settings.
  // The working tabs (Subscriptions, Offline Licenses, Epsilon AI Usage) only
  // point there, so each value has one place to change it.
  const openSettings = (subTab) => {
    setActiveTab('settings')
    setSettingsSubTab(subTab)
    if (subTab === 'pricing') loadOfflineModulePricing()
  }
  const renderSettingsPointer = (text, subTab) => (
    <Notice tone='plain' action={<Button small onClick={() => openSettings(subTab)}>Open in Settings</Button>}>{text}</Notice>
  )

  // What every tenant pays for Epsilon. Both figures feed the pricing page and
  // the in-app purchase flow directly.
  const renderEpsilonPricing = () => (
    <Card title='Epsilon pricing' description='What every tenant pays for Epsilon. Both figures feed the pricing page and the in-app purchase flow directly.'>
      <div className='cax-filters'>
        <Field label='Price per seat, per month (₦)'>
          <input type='number' min='0' value={twoDp(epsilonSeatPriceDraft)} onChange={(e) => setEpsilonSeatPriceDraft(e.target.value)} />
        </Field>
        <Field label='Token price (₦ per 1,000 tokens)'>
          <input type='number' min='0' value={twoDp(globalSettingsForm.epsilonTokenPriceNaira)} onChange={(e) => setGlobalSettingsForm({ ...globalSettingsForm, epsilonTokenPriceNaira: Number(e.target.value) })} />
        </Field>
      </div>
      <div className='cax-form-actions'>
        <Button variant='primary' onClick={handleSaveEpsilonSeatPrice} disabled={isSavingSeatPrice}>
          {isSavingSeatPrice ? 'Saving...' : 'Save seat price'}
        </Button>
        <Button
          variant='primary'
          onClick={async () => {
            setIsSavingTokenPrice(true)
            await handleUpdateGlobalSettings()
            setIsSavingTokenPrice(false)
          }}
          disabled={isSavingTokenPrice}
        >
          {isSavingTokenPrice ? 'Saving...' : 'Save token price'}
        </Button>
      </div>
    </Card>
  )

  const renderModulePricing = () => {
    const rows = offlineModulePricing.filter((m) => m.tier === 'standard')
    return (
      <Card title='Module pricing' description='Each module has its own price. Change a figure and click away to save it. A new price applies to checkouts and invoices from then on, and to each tenant at their next renewal.' flush>
        {!rows.length ? (isBusy ? <Loading label='Loading module prices' rows={5} /> : <LoadFailed onRetry={loadOfflineModulePricing}>Module prices could not be loaded.</LoadFailed>) : (
          <TableRoom>
            <table className='ux-table cax-price-table'>
              <thead><tr><th>Module</th><th className='is-number'>Online, monthly (₦)</th><th className='is-number'>Offline, yearly (₦)</th></tr></thead>
              <tbody>
                {rows.map((m) => (
                  <tr key={m.key}>
                    <td data-label='Module'>
                      {m.name}{m.key === 'epsilon' ? ' (per seat, monthly)' : ''}
                      {!m.priceNaira && m.key !== 'epsilon' ? <> <Tag tone='warn'>No price set</Tag></> : null}
                    </td>
                    <td data-label='Online, monthly (₦)' className='is-number'>
                      <input className='ux-input' type='number' min='0' aria-label={`${m.name} ${m.key === 'epsilon' ? 'price per seat, monthly' : 'online monthly price'}`} defaultValue={m.priceNaira}
                        onBlur={(e) => { const v = Number(e.target.value); if (v !== Number(m.priceNaira)) handleUpdateModulePricing(m.key, v, m.offlineYearlyPriceNaira) }} />
                    </td>
                    <td data-label='Offline, yearly (₦)' className='is-number'>
                      {/* HRM runs on the hosted platform only, so it has no desktop price. */}
                      {m.key !== 'epsilon' && m.variant !== 'advanced' ? (
                        <input className='ux-input' type='number' min='0' aria-label={`${m.name} offline yearly price`} defaultValue={m.offlineYearlyPriceNaira}
                          onBlur={(e) => { const v = Number(e.target.value); if (v !== Number(m.offlineYearlyPriceNaira)) handleUpdateModulePricing(m.key, m.priceNaira, v) }} />
                      ) : <span className='ux-note'>Not sold offline</span>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </TableRoom>
        )}
      </Card>
    )
  }

  const handleUpdateOfflineLicense = async (e) => {
    if (e) e.preventDefault()
    if (!editingLicense?.licenseId) return
    setIsBusy(true)
    try {
      const response = await requestAdmin('POST', 'admin/offline-licenses/update', editingLicense)
      if (response.err || !response.ok) throw new Error(response.mess || 'Failed to update license.')
      setNotice('success', response.mess)
      setEditingLicense(null)
      await loadOfflineLicenses()
    } catch (error) {
      setNotice('error', error.message)
    } finally {
      setIsBusy(false)
    }
  }

  const handleCreateOfflineLicense = async (e) => {
    if (e) e.preventDefault()
    if (!newOfflineLicenseForm) return
    setIsBusy(true)
    try {
      const response = await requestAdmin('POST', 'admin/offline-licenses/create', newOfflineLicenseForm)
      if (response.err || !response.ok) throw new Error(response.mess || 'Failed to create license.')
      setNotice('success', response.mess)
      setNewOfflineLicenseForm(null)
      await loadOfflineLicenses()
    } catch (error) {
      setNotice('error', error.message)
    } finally {
      setIsBusy(false)
    }
  }

  const filteredTenants = useMemo(() => {
    const token = tenantFilter.trim().toLowerCase()
    if (!token) return snapshot.tenants
    return (snapshot.tenants || []).filter((tenant) => (
      String(tenant.companyName || '').toLowerCase().includes(token) ||
      String(tenant.database || '').toLowerCase().includes(token) ||
      String(tenant.subdomain || '').toLowerCase().includes(token)
    ))
  }, [snapshot.tenants, tenantFilter])

  const tenantConnectionGroups = useMemo(() => {
    const groups = (sessionsData.activeSessions || []).reduce((acc, session) => {
      const db = session.tenant || session.db || 'unknown';
      if (!acc[db]) acc[db] = [];
      acc[db].push(session);
      return acc;
    }, {});
    return Object.entries(groups);
  }, [sessionsData.activeSessions]);

  const overviewMetrics = useMemo(() => ([
    { label: 'Tracked Tenants', value: snapshot.summary.totalTenants || 0, note: 'All registered workspaces the central admin can inspect.' },
    { label: 'Active Subscriptions', value: snapshot.summary.activeTenants || 0, note: 'Currently active and available to use.' },
    { label: 'Trial Workspaces', value: snapshot.summary.trialTenants || 0, note: 'Tenants currently operating on the free-trial window.' },
    { label: 'Workspace Users', value: snapshot.summary.totalUsers || 0, note: 'All user records connected across the tenant estate.' },
    { label: 'Employees on Record', value: snapshot.summary.totalEmployees || 0, note: 'Live employee footprints across tenant databases.' },
    { label: 'Live Active Sessions', value: snapshot.summary.totalActiveSessions || 0, note: 'Users currently logged into the platform estate.' },
    { 
      label: 'Platform Health', 
      value: snapshot.summary.health?.toUpperCase() || 'HEALTHY', 
      note: `Detected ${snapshot.summary.totalErrors24h || 0} issues in last 24h.`,
      status: snapshot.summary.health 
    },
  ]), [snapshot.summary])

  const loadTenantDetails = async (database) => {
    if (!database) return
    setSelectedTenant(database)
    setManualForm((current) => ({ ...current, database }))
    setTrialForm((current) => ({ ...current, database }))
    setTenantDetailsLoading(true)
    try {
      const response = await requestAdmin('POST', 'admin/tenant/details', { database })
      if (response.err || !response.ok) {
        throw new Error(response.mess || 'Unable to load tenant details.')
      }
      setTenantDetails(response)
      const allKeys = (response.moduleCatalog || []).map((m) => m.key)
      setDraftModules(Array.isArray(response.enabledModules) ? response.enabledModules : allKeys)
      setIndustryDraft(response.industry && response.industry !== 'general' ? response.industry : '')
    } catch (error) {
      setNotice('error', error.message || 'Unable to load tenant details.')
    } finally {
      setTenantDetailsLoading(false)
    }
    loadEpsilonTenantUsage(database)
  }

  const loadEpsilonTenantUsage = async (database) => {
    if (!database) return
    setEpsilonUsageLoading(true)
    try {
      const response = await requestAdmin('GET', `billing/epsilon/tenant-usage?database=${encodeURIComponent(database)}`)
      if (response.err || !response.ok) throw new Error(response.mess || 'Unable to load Epsilon usage.')
      setEpsilonUsage(response)
    } catch (error) {
      setEpsilonUsage(null)
      setNotice('error', error.message || 'Unable to load Epsilon usage.')
    } finally {
      setEpsilonUsageLoading(false)
    }
  }

  const handleGrantEpsilonTokens = async (database) => {
    if (!database) return
    const tokens = epsilonTokensGrantDraft !== null
      ? epsilonTokensGrantDraft
      : Number(epsilonUsage?.epsilonTokenBalance || 0)
    setIsGrantingEpsilonTokens(true)
    const response = await requestAdmin('POST', 'admin/billing/epsilon/grant-tokens', { database, tokens })
    if (response.err || !response.ok) {
      setNotice('error', response.mess || 'Unable to update Epsilon token balance.')
      setIsGrantingEpsilonTokens(false)
      return
    }
    setNotice('success', `Epsilon token balance set to ${response.epsilonTokenBalance.toLocaleString()}.`)
    setEpsilonTokensGrantDraft(null)
    await loadEpsilonTenantUsage(database)
    setIsGrantingEpsilonTokens(false)
  }

  const loadAnswerLog = async (filter = answerFilter) => {
    setAnswerLog((prev) => ({ ...prev, status: 'loading' }))
    const params = new URLSearchParams()
    Object.entries(filter).forEach(([key, value]) => { if (value !== '' && value != null) params.set(key, String(value)) })
    try {
      const response = await requestAdmin('GET', `billing/epsilon/answers?${params.toString()}`)
      if (response.err || !response.ok) { setAnswerLog((prev) => ({ ...prev, status: 'failed' })); return }
      setAnswerLog({ status: 'ready', data: response })
    } catch (error) {
      setAnswerLog((prev) => ({ ...prev, status: 'failed' }))
    }
  }

  const changeAnswerFilter = (changes) => {
    // Any change other than the page itself starts again from page 1, so a
    // narrower filter never lands on a page that no longer exists.
    const next = { ...answerFilter, ...changes, page: changes.page || 1 }
    setAnswerFilter(next)
    loadAnswerLog(next)
  }

  const loadEpsilonOverview = async () => {
    try {
      const response = await requestAdmin('GET', 'billing/epsilon/overview')
      if (response.err || !response.ok) return
      setEpsilonOverview(response)
    } catch (error) {
      // Non-fatal, the overview cards just stay empty; the rest of the
      // dashboard doesn't depend on this.
    }
  }

  // The sign-in follows option B of the redesign models (design-options,
  // Sign in): the form on white beside a cream panel, which a phone hides.
  const signAside = (
    <aside className='cax-sign-aside' aria-hidden='true'>
      {/* What the console covers, so a wide screen does not show a tall
          empty panel above the statement. */}
      <ul className='cax-sign-points'>
        <li><MdOutlineApartment /><span><strong>Workspaces</strong>Tenants, modules, users, sessions and system health.</span></li>
        <li><MdOutlineCreditCard /><span><strong>Billing</strong>Subscriptions, bank transfer invoices, Epsilon seats and offline licenses.</span></li>
        <li><MdOutlineDesktopWindows /><span><strong>Product</strong>Desktop releases, visitor support, the blog and site analytics.</span></li>
        <li><MdOutlineLock /><span><strong>Security</strong>Two-step sign-in for every admin, from approved networks only.</span></li>
      </ul>
      <div className='cax-sign-statement'>
        <b>Every workspace, subscription and release in one place.</b>
        <p>Changes made here apply across the platform, and each one is logged.</p>
      </div>
    </aside>
  )
  const signLogo = <span className='cax-logo'><img src={applogo} alt='' />Enterprise Compute</span>

  if (isAuthChecking) {
    return (
      <div className='ux cax-sign'>
        <div className='cax-sign-form' aria-busy='true'>
          {signLogo}
          <div>
            <h1>Central Admin</h1>
            <p className='cax-muted'>Checking your sign-in.</p>
          </div>
          <Loading label='Checking your sign-in' rows={2} />
        </div>
        {signAside}
      </div>
    )
  }

  if (!adminUser) {
    const resetLogin = () => { setLoginStep({ step: 'password', challenge: '', enrolment: null, qr: '' }); setLoginCode('') }
    const enrolling = loginStep.step === 'enroll'
    const message = feedback.message ? (
      <Notice tone={feedback.type === 'success' ? '' : 'warn'}><span role={feedback.type === 'success' ? 'status' : 'alert'}>{feedback.message}</span></Notice>
    ) : null
    return (
      <div className='ux cax-sign'>
        {loginStep.step !== 'password' ? (
          <form className='cax-sign-form' onSubmit={handleLoginCode}>
            {signLogo}
            <div>
              <h1>{enrolling ? 'Set up two-step sign-in' : 'Enter your code'}</h1>
              <p className='cax-muted'>{enrolling
                ? 'Two-step sign-in is required for Central Admin. Scan this with an authenticator app (Google Authenticator, Microsoft Authenticator, 1Password), then enter the 6-digit code it shows.'
                : 'Enter the 6-digit code from your authenticator app.'}</p>
            </div>
            {message}
            {enrolling ? (
              <div className='cax-enrol'>
                {loginStep.qr ? <img className='cax-enrol-qr' src={loginStep.qr} alt='Authenticator set-up code' /> : null}
                <p className='ux-note'>Or enter this key by hand: <code className='cax-code'>{(loginStep.enrolment?.secret || '').replace(/(.{4})/g, '$1 ').trim()}</code></p>
              </div>
            ) : null}
            {enrolling ? (
              <Field label='Name the phone you scanned it with'>
                <input name='deviceName' maxLength={60} value={loginDeviceName} placeholder='For example: Work iPhone' onChange={(e) => setLoginDeviceName(e.target.value)} />
              </Field>
            ) : null}
            <Field label='Code'>
              <input name='code' className='cax-otp' inputMode='numeric' autoComplete='one-time-code' maxLength={6} value={loginCode} onChange={(e) => setLoginCode(e.target.value.replace(/\D/g, ''))} autoFocus />
            </Field>
            <Button type='submit' variant='primary' className='cax-sign-submit' disabled={isBusy || loginCode.length !== 6 || (enrolling && !loginDeviceName.trim())}>{isBusy ? 'Checking...' : (enrolling ? 'Turn on two-step sign-in' : 'Verify code')}</Button>
            <div className='cax-sign-links'><button type='button' className='cax-link' onClick={resetLogin}>Start again</button></div>
          </form>
        ) : (
          <form className='cax-sign-form' onSubmit={handleLogin}>
            {signLogo}
            <div>
              <h1>Sign in</h1>
              <p className='cax-muted'>Central Admin. Use your admin username and password.</p>
            </div>
            {message}
            <Field label='Admin username'>
              <input name='username' autoComplete='username' value={loginForm.username} onChange={handleLoginInput} />
            </Field>
            <div className='ux-field'>
              <label htmlFor='cax-password'>Password</label>
              <div className='cax-pass'>
                <input id='cax-password' className='ux-input' name='password' autoComplete='current-password' type={showLoginPassword ? 'text' : 'password'} value={loginForm.password} onChange={handleLoginInput} />
                <Button variant='quiet' iconOnly className='cax-pass-toggle' aria-label={showLoginPassword ? 'Hide the password' : 'Show the password'} aria-pressed={showLoginPassword} onClick={() => setShowLoginPassword((prev) => !prev)}>
                  {showLoginPassword ? <MdVisibilityOff /> : <MdVisibility />}
                </Button>
              </div>
            </div>
            <HumanCheck check={human} />
            <Button type='submit' variant='primary' className='cax-sign-submit' disabled={isBusy || !human.ready}>{isBusy ? 'Signing in...' : 'Sign in to Central Admin'}</Button>
          </form>
        )}
        {signAside}
      </div>
    )
  }

  const section = SECTIONS.find((entry) => entry.key === activeTab) || SECTIONS[SECTIONS.length - 1]
  // What opening each section loads, as the old menu did.
  const openSection = (key) => {
    setActiveTab(key)
    setIsSidebarOpen(false)
    if (key === 'support') loadEnquiries()
    if (key === 'sessions' || key === 'connectivity') loadSessions()
    if (key === 'health') loadPlatformHealth()
    if (key === 'epsilonUsage') { loadEpsilonOverview(); loadAnswerLog(); loadOfflineModulePricing() }
    if (key === 'offlineLicenses') { loadOfflineLicenses(); loadOfflineModulePricing() }
    if (key === 'subscriptions' || key === 'settings') loadOfflineModulePricing()
    if (key === 'desktopReleases') loadDesktopReleases()
  }
  const navGroups = NAV_GROUPS.map(([title, keys]) => [title, keys.map((key) => SECTIONS.find((entry) => entry.key === key)).filter(Boolean)])

  return (
    <div className='cax-shell'>
      {codePrompt ? (
        <Dialog
          title='Confirm this action'
          onClose={() => closeCodePrompt(null)}
          onSubmit={() => { if (codePromptValue.length === 6) closeCodePrompt(codePromptValue) }}
          footer={(
            <>
              <Button onClick={() => closeCodePrompt(null)}>Cancel</Button>
              <Button type='submit' variant='primary' disabled={codePromptValue.length !== 6}>Confirm</Button>
            </>
          )}
        >
          <p className='cax-lead'>{codePrompt.message}</p>
          <Field label='Authenticator code'>
            <input className='cax-otp' inputMode='numeric' autoComplete='one-time-code' maxLength={6} value={codePromptValue} onChange={(e) => setCodePromptValue(e.target.value.replace(/\D/g, ''))} autoFocus />
          </Field>
        </Dialog>
      ) : null}

      <button
        type='button'
        className={`ux nav-open ${isSidebarOpen ? 'is-open' : ''}`}
        onClick={() => setIsSidebarOpen(!isSidebarOpen)}
        aria-label={isSidebarOpen ? 'Close menu' : 'Open menu'}
        aria-expanded={isSidebarOpen}
      >
        {isSidebarOpen ? <MdClose /> : <MdMenu />}
        {!isSidebarOpen && totalSupportUnread > 0 ? <span className='nav-counts'><span className='nav-count' title='Unread support messages'>{totalSupportUnread > 99 ? '99+' : totalSupportUnread}</span></span> : null}
      </button>
      <div className={`nav-overlay ${isSidebarOpen ? 'is-open' : ''}`} onClick={() => setIsSidebarOpen(false)} />

      <div className={`ux sidenav cax-nav ${isSidebarOpen ? 'open' : ''} ${isSidebarCollapsed ? 'collapsed' : ''}`}>
        <div className='nav-head'>
          <div className='nav-brand cax-brand'>
            <img src={applogo} alt='' />
            {!isSidebarCollapsed && (
              <span className='nav-brand-text'>
                <strong>Central Admin</strong>
                <span title={adminUser.mustChangePassword ? 'Password change recommended' : 'Access verified'}>{adminUser.displayName || adminUser.username}{adminUser.mustChangePassword ? ', change password' : ''}</span>
              </span>
            )}
          </div>
          <button
            type='button'
            className='nav-collapse cax-collapse'
            onClick={() => setIsSidebarCollapsed(!isSidebarCollapsed)}
            aria-label={isSidebarCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            title={isSidebarCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
          >
            {isSidebarCollapsed ? <MdChevronRight /> : <MdChevronLeft />}
          </button>
        </div>
        <nav className='nav-list' aria-label='Central Admin sections'>
          {navGroups.map(([title, items]) => (
            <div className='nav-group' key={title || 'top'}>
              {title && !isSidebarCollapsed ? <h2>{title}</h2> : null}
              <ul>
                {items.map(({ key, label, icon: Icon }) => (
                  <li key={key}>
                    <button
                      type='button'
                      className='nav-item'
                      aria-current={activeTab === key ? 'page' : undefined}
                      aria-label={isSidebarCollapsed ? label : undefined}
                      title={isSidebarCollapsed ? label : undefined}
                      onClick={() => openSection(key)}
                    >
                      <Icon className='nav-icon' aria-hidden='true' />
                      {!isSidebarCollapsed ? <span className='nav-label'>{label}</span> : null}
                      {key === 'support' && totalSupportUnread > 0 ? <span className='nav-counts'><span className='nav-count' title='Unread support messages'>{totalSupportUnread > 99 ? '99+' : totalSupportUnread}</span></span> : null}
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </nav>
        <div className='nav-foot cax-foot'>
          <button type='button' className='nav-item' onClick={refreshAllCentralAdminData} disabled={isBusy} aria-label={isSidebarCollapsed ? 'Refresh everything' : undefined} title={isSidebarCollapsed ? 'Refresh everything' : 'Load every section again'}>
            <MdRefresh className='nav-icon' aria-hidden='true' />
            {!isSidebarCollapsed ? <span className='nav-label'>{isBusy ? 'Refreshing...' : 'Refresh everything'}</span> : null}
          </button>
          <button type='button' className='nav-item' onClick={handleLogout} aria-label={isSidebarCollapsed ? 'Log out' : undefined} title={isSidebarCollapsed ? 'Log out' : undefined}>
            <MdLogout className='nav-icon' aria-hidden='true' />
            {!isSidebarCollapsed ? <span className='nav-label'>Log out</span> : null}
          </button>
        </div>
      </div>

      <main className='ux cax-main'>
        <SectionHead
          title={section.title}
          description={`${section.description} Figures from ${formatDateTime(snapshot.generatedAt || Date.now())}.`}
          actions={(
            <div className='cax-head-tools'>
              <div className='cax-chips' aria-label='Workspaces at a glance'>
                <span className='cax-chip'><strong>{snapshot.summary.totalTenants || 0}</strong> tenants</span>
                <span className='cax-chip is-warn'><strong>{snapshot.summary.expiringSoon || 0}</strong> expiring</span>
                <span className='cax-chip is-bad'><strong>{snapshot.summary.suspendedTenants || 0}</strong> suspended</span>
              </div>
              <SearchBox label='Search company or database' value={tenantFilter} onChange={(event) => setTenantFilter(event.target.value)} />
            </div>
          )}
        />

        {feedback.message ? (
          <div className='cax-gap'>
            <Notice tone={feedback.type === 'success' ? '' : 'warn'}><span role={feedback.type === 'success' ? 'status' : 'alert'}>{feedback.message}</span></Notice>
          </div>
        ) : null}

        {activeTab === 'overview' && (
          !snapshot.generatedAt ? (
            <Card><LoadFailed onRetry={loadSnapshot}>The platform figures could not be loaded.</LoadFailed></Card>
          ) : (
            <div className='cax-stack'>
              <div className='cax-stats'>
                {overviewMetrics.map((metric) => (
                  <Stat
                    key={metric.label}
                    label={metric.label}
                    value={metric.label === 'Platform Health' ? formatStatus(String(metric.value).toLowerCase()) : metric.value}
                    tone={metric.label === 'Platform Health' ? (String(metric.status || 'healthy').toLowerCase() === 'healthy' ? 'good' : 'bad') : ''}
                    note={metric.note}
                  />
                ))}
                <Stat label='Attention queue' value={(snapshot.summary.expiringSoon || 0) + (snapshot.summary.suspendedTenants || 0)} tone={(snapshot.summary.expiringSoon || 0) + (snapshot.summary.suspendedTenants || 0) ? 'bad' : ''} note='Expiring and suspended tenants that may need an admin.' />
                <Stat label='Admin accounts' value={snapshot.adminUsers.length} note='Central admin identities with platform oversight.' />
              </div>

              <div className='cax-two'>
                <Card title='Recent tenant activity' description='The eight most recently active workspaces.' actions={<Button small onClick={() => openSection('tenants')}>Open Tenants</Button>} flush>
                  {filteredTenants.length ? (
                    <TableRoom>
                      <table className='ux-table'>
                        <thead><tr><th>Tenant</th><th>Database</th><th>Last activity</th><th className='is-number'>Users</th></tr></thead>
                        <tbody>
                          {filteredTenants.slice(0, 8).map((tenant) => (
                            <tr key={tenant.database}>
                              <td data-label='Tenant'><button type='button' className='ux-row-button' onClick={() => { openSection('tenants'); loadTenantDetails(tenant.database) }}>{tenant.companyName}</button></td>
                              <td data-label='Database'>{tenant.database}</td>
                              <td data-label='Last activity'>{formatDateTime(tenant.lastActivityAt)}</td>
                              <td data-label='Users' className='is-number'>{tenant.usersCount || 0}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </TableRoom>
                  ) : <Empty title='No tenants yet'>Workspaces show here as they are discovered.</Empty>}
                </Card>

                <Card title='Central admin activity' description='What admins did here most recently.' flush>
                  {snapshot.recentActivities.length ? (
                    <Paged rows={snapshot.recentActivities} label='admin actions' size={8}>{(page) => (
                      <table className='ux-table'>
                        <thead><tr><th>When</th><th>Actor</th><th>Action</th><th>Target</th></tr></thead>
                        <tbody>
                          {page.map((entry, index) => (
                            <tr key={`${entry.createdAt}-${index}`}>
                              <td data-label='When'>{formatDateTime(entry.createdAt)}</td>
                              <td data-label='Actor'>{entry.actor || '--'}</td>
                              <td data-label='Action'>{entry.action || '--'}</td>
                              <td data-label='Target'>{entry.target || '--'}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    )}</Paged>
                  ) : <Empty title='Nothing yet'>No admin activity recorded yet.</Empty>}
                </Card>
              </div>
            </div>
          )
        )}

        {activeTab === 'tenants' && (
          <>
            <Card title='All tenants' description='Usage, users, profiles and database size. Open a tenant to manage its billing, modules, Epsilon and users.' flush>
              {!snapshot.generatedAt ? <LoadFailed onRetry={loadSnapshot}>The tenant list could not be loaded.</LoadFailed>
                : !filteredTenants.length ? <Empty title={tenantFilter ? 'No tenant matches the search' : 'No tenants yet'}>{tenantFilter ? 'Try another company or database name.' : 'The list fills as tenant records are discovered.'}</Empty>
                  : (
                    <Paged rows={filteredTenants} label='tenants' size={20} sizes={[50, 100]} resetKey={tenantFilter} keepAs='ca-tenants'>{(page) => (
                      <table className='ux-table'>
                        <thead>
                          <tr>
                            <th>Tenant</th><th>Database</th><th>Subdomain</th><th>Subscription</th>
                            <th className='is-number'>Users</th><th className='is-number'>Profiles</th><th className='is-number'>Employees</th>
                            <th className='is-number'>Data size</th><th>Last activity</th>
                          </tr>
                        </thead>
                        <tbody>
                          {page.map((tenant) => (
                            <tr key={tenant.database} className={selectedTenant === tenant.database ? 'is-selected' : ''}>
                              <td data-label='Tenant'><button type='button' className='ux-row-button' onClick={() => loadTenantDetails(tenant.database)}>{tenant.companyName}</button></td>
                              <td data-label='Database'>{tenant.database}</td>
                              <td data-label='Subdomain'>{tenant.subdomain || '--'}</td>
                              <td data-label='Subscription'><StatusTag value={tenant.subscription?.statusLabel} /></td>
                              <td data-label='Users' className='is-number'>{tenant.usersCount || 0}</td>
                              <td data-label='Profiles' className='is-number'>{tenant.profilesCount || 0}</td>
                              <td data-label='Employees' className='is-number'>{tenant.employeesCount || 0}</td>
                              <td data-label='Data size' className='is-number'>{tenant.dataSizeMb || 0} MB</td>
                              <td data-label='Last activity'>{formatDateTime(tenant.lastActivityAt)}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    )}</Paged>
                  )}
            </Card>

            {(selectedTenant || tenantDetailsLoading) && (
              <SlideOver
                wide
                className='cax-overlay'
                title={tenantDetails?.companyProfile?.name || selectedTenant || 'Tenant'}
                subtitle={tenantDetails?.companyProfile?.db || selectedTenant}
                onClose={() => setSelectedTenant('')}
              >
                {tenantDetailsLoading ? <Loading label='Loading tenant details' rows={6} />
                  : !tenantDetails ? <LoadFailed onRetry={() => loadTenantDetails(selectedTenant)}>The tenant details could not be loaded.</LoadFailed>
                    : (
                      <div className='cax-stack'>
                        <dl className='cax-facts'>
                          <div><dt>Database</dt><dd>{tenantDetails.companyProfile?.db || '--'}</dd></div>
                          <div><dt>Subdomain</dt><dd>{tenantDetails.companyProfile?.subdomain || '--'}</dd></div>
                          <div><dt>Subscription</dt><dd><StatusTag value={tenantDetails.subscriptionStatus?.statusLabel} /></dd></div>
                          <div><dt>Expires</dt><dd>{formatDateTime(tenantDetails.subscriptionStatus?.expiresAt)}</dd></div>
                          <div><dt>Trial status</dt><dd>{formatStatus(tenantDetails.subscriptionStatus?.trialSuspended ? 'trial_suspended' : (tenantDetails.subscriptionStatus?.trialActive ? 'trial_active' : tenantDetails.subscriptionStatus?.trialExpired ? 'trial_expired' : 'not_on_trial'))}</dd></div>
                          <div><dt>Trial expiry</dt><dd>{formatDateTime(tenantDetails.subscriptionStatus?.trialExpiresAt)}</dd></div>
                          <div><dt>Access channel</dt><dd>{tenantDetails.offlineLicenseInfo ? `Offline (${tenantDetails.offlineLicenseInfo.isPrimary ? 'primary' : 'branch'})` : 'Online'}</dd></div>
                          {tenantDetails.offlineLicenseInfo && (
                            <>
                              <div><dt>Offline license key</dt><dd>{tenantDetails.offlineLicenseInfo.licenseKey || '--'}</dd></div>
                              <div><dt>Offline license status</dt><dd>{formatStatus(tenantDetails.offlineLicenseInfo.licenseStatus)}</dd></div>
                              <div><dt>Offline license expires</dt><dd>{formatDateTime(tenantDetails.offlineLicenseInfo.expiresAt)}</dd></div>
                            </>
                          )}
                        </dl>
                        <div>
                          <Button small onClick={() => { setInvoiceTenant(tenantDetails.companyProfile?.db || selectedTenant); setSelectedTenant(''); openSection('subscriptions') }}>
                            Bank transfer invoices for this tenant
                          </Button>
                        </div>

                        <Tabs
                          label='Tenant sections'
                          items={[
                            { key: 'billing', label: 'Billing' },
                            { key: 'modules', label: 'Modules' },
                            { key: 'epsilon', label: 'Epsilon AI' },
                            { key: 'users', label: 'Users' },
                            { key: 'activity', label: 'Activity' },
                          ]}
                          value={tenantDetailTab}
                          onChange={setTenantDetailTab}
                        />

                        {tenantDetailTab === 'billing' && (
                          <Card
                            title='Paystack card subscription'
                            description={tenantDetails.subscriptionStatus?.subscriptionAutoRenew ? 'Auto-renewal is on for this tenant.' : 'Auto-renewal is not on for this tenant.'}
                            footer={(
                              <>
                                <Button variant='danger' onClick={() => handleTenantBillingControl(selectedTenant, 'cancel-subscription')} disabled={actionDatabase === selectedTenant}>
                                  {actionDatabase === selectedTenant ? 'Updating...' : 'Cancel auto-renewal'}
                                </Button>
                                <Button variant='danger' onClick={() => handleTenantBillingControl(selectedTenant, 'remove-card', tenantDetails.subscriptionCards?.[0]?.authorizationCode || '')} disabled={actionDatabase === selectedTenant || !tenantDetails.subscriptionCards?.length}>
                                  {actionDatabase === selectedTenant ? 'Updating...' : 'Remove linked card'}
                                </Button>
                              </>
                            )}
                          />
                        )}

                        {tenantDetailTab === 'modules' && (
                          <>
                            <Card
                              title='Industry'
                              description={`Now: ${industryName(tenantDetails.industry === 'general' ? '' : tenantDetails.industry)}. Decides which modules are suggested and which Settings sections show. It does not change modules or access.`}
                              footer={<Button variant='primary' onClick={handleSaveTenantIndustry} disabled={isSavingIndustry || industryDraft === (tenantDetails.industry === 'general' ? '' : tenantDetails.industry || '')}>{isSavingIndustry ? 'Saving...' : 'Save industry'}</Button>}
                            >
                              <IndustrySelect value={industryDraft} onChange={setIndustryDraft} label='Industry' />
                            </Card>
                            <Card
                              title='Enabled modules'
                              description="Only ticked modules are open to this tenant's admin and employees. Modules others depend on are ticked by themselves."
                              footer={<Button variant='primary' onClick={handleSaveTenantModules} disabled={isSavingModules}>{isSavingModules ? 'Saving...' : 'Save modules'}</Button>}
                            >
                              <div className='cax-modules'>
                                {/* Epsilon is deliberately excluded here, unlike every
                                    other module, its real entitlement isn't
                                    enabledModules membership at all, but a dedicated
                                    seat count (see the Epsilon AI tab). Ticking it
                                    in this generic grid would add 'epsilon' to
                                    enabledModules with zero seats behind it, which
                                    is a misleading, broken state. */}
                                {(tenantDetails.moduleCatalog || []).filter((app) => app.key !== 'epsilon' && (app.tier !== 'free' || freeModulesFor(tenantDetails.moduleCatalog, tenantDetails.hrFamily === 'advanced' ? ['hrm'] : []).some((m) => m.key === app.key))).map((app) => {
                                  const Icon = MODULE_ICONS[app.key]
                                  const needed = app.tier === 'free' ? '' : neededByNote(tenantDetails.moduleCatalog, draftModules, app.key)
                                  return (
                                    <label key={app.key} className={`cax-module ${app.tier === 'free' ? 'is-locked' : ''}`}>
                                      <input
                                        type='checkbox'
                                        checked={app.tier === 'free' || draftModules.includes(app.key)}
                                        disabled={app.tier === 'free' || !!needed}
                                        title={needed}
                                        onChange={() => toggleDraftModule(app.key)}
                                      />
                                      {Icon ? <Icon className='cax-module-icon' aria-hidden='true' /> : null}
                                      <span>
                                        {app.name}{app.tier === 'free' ? ' (always on)' : ''}
                                        {needed ? <small className='ux-note'>{needed}</small> : null}
                                      </span>
                                    </label>
                                  )
                                })}
                              </div>
                            </Card>
                            {/* The same switch as the workspace's own Settings, Billing.
                                The server asks for a fresh authenticator code too. */}
                            {tenantDetails.hrFamily !== 'advanced' ? (
                              <HrmSwitchCard
                                key={selectedTenant}
                                database={selectedTenant}
                                fetchServer={(method, body, endpoint) => requestAdmin(method, endpoint, body)}
                                say={(text) => setNotice('success', text)}
                                onMoved={() => loadTenantDetails(selectedTenant)}
                              />
                            ) : null}
                          </>
                        )}

                        {tenantDetailTab === 'epsilon' && (
                          <>
                            <Card
                              title='Epsilon AI seats (free grant)'
                              description={`Sets the seat count directly, with no payment. A tenant admin can also buy seats in Settings, Billing. Now: ${Number(tenantDetails.companyProfile?.epsilonSeats || 0)} seat(s).`}
                              footer={<Button variant='primary' onClick={() => handleGrantEpsilonSeats(selectedTenant)} disabled={isGrantingEpsilonSeats}>{isGrantingEpsilonSeats ? 'Saving...' : 'Set Epsilon seats'}</Button>}
                            >
                              <Field label='Seats'>
                                <input type='number' min='0' className='cax-narrow' defaultValue={Number(tenantDetails.companyProfile?.epsilonSeats || 0)} key={selectedTenant} onBlur={(e) => setEpsilonSeatsGrantDraft(Math.max(0, Math.floor(Number(e.target.value) || 0)))} />
                              </Field>
                            </Card>
                            <Card
                              title='Epsilon AI token balance (free grant)'
                              description={`Sets the token balance directly, with no payment and apart from seats. Buying seats also funds the wallet at the Naira per 1000 tokens rate in Settings. Now: ${(epsilonUsage?.epsilonTokenBalance ?? 0).toLocaleString()} token(s).`}
                              footer={<Button variant='primary' onClick={() => handleGrantEpsilonTokens(selectedTenant)} disabled={isGrantingEpsilonTokens}>{isGrantingEpsilonTokens ? 'Saving...' : 'Set token balance'}</Button>}
                            >
                              <Field label='Tokens'>
                                <input type='number' min='0' className='cax-narrow' defaultValue={epsilonUsage?.epsilonTokenBalance ?? 0} key={`${selectedTenant}-tokens`} onBlur={(e) => setEpsilonTokensGrantDraft(Math.max(0, Math.floor(Number(e.target.value) || 0)))} />
                              </Field>
                            </Card>
                            <Card
                              title='Epsilon AI usage for this tenant'
                              description={`Bought in all: ${(epsilonUsage?.epsilonTokensPurchasedTotal ?? 0).toLocaleString()} tokens. Used: ${(epsilonUsage?.epsilonTokensConsumedTotal ?? 0).toLocaleString()} tokens.`}
                              actions={<Button small onClick={() => loadEpsilonTenantUsage(selectedTenant)} disabled={epsilonUsageLoading}><MdRefresh aria-hidden='true' /> {epsilonUsageLoading ? 'Loading...' : 'Refresh'}</Button>}
                            >
                              {epsilonUsageLoading && !epsilonUsage ? <Loading label='Loading usage' rows={3} /> : (
                                <div className='cax-stack'>
                                  {epsilonUsage?.dailySeries?.length ? (
                                    <div className='cax-chart'>
                                      <ResponsiveContainer>
                                        <AreaChart data={epsilonUsage.dailySeries}>
                                          <CartesianGrid strokeDasharray='3 3' stroke='#e2e8e4' />
                                          <XAxis dataKey='date' tick={{ fontSize: 11 }} />
                                          <YAxis tick={{ fontSize: 11 }} />
                                          <Tooltip formatter={(value, name) => [value.toLocaleString(), name === 'totalTokens' ? 'Tokens' : 'Naira']} />
                                          <Area type='monotone' dataKey='totalTokens' stroke='#2b6a4b' fill='#2b6a4b' fillOpacity={0.25} />
                                        </AreaChart>
                                      </ResponsiveContainer>
                                    </div>
                                  ) : <Empty>No daily usage in the last 30 days.</Empty>}
                                  {epsilonUsage?.perUser?.length ? (
                                    <Paged rows={epsilonUsage.perUser} label='employees' size={10}>{(page) => (
                                      <table className='ux-table'>
                                        <thead><tr><th>Employee</th><th className='is-number'>Messages</th><th className='is-number'>Tokens</th><th className='is-number'>About (Naira)</th><th>Last used</th></tr></thead>
                                        <tbody>
                                          {page.map((row) => (
                                            <tr key={row.userEmail}>
                                              <td data-label='Employee'>{row.userEmail}</td>
                                              <td data-label='Messages' className='is-number'>{row.messageCount}</td>
                                              <td data-label='Tokens' className='is-number'>{row.totalTokens.toLocaleString()}</td>
                                              <td data-label='About (Naira)' className='is-number'>₦{row.totalNaira.toLocaleString()}</td>
                                              <td data-label='Last used'>{formatDateTime(row.lastUsedAt)}</td>
                                            </tr>
                                          ))}
                                        </tbody>
                                      </table>
                                    )}</Paged>
                                  ) : <Empty>No Epsilon usage recorded for this tenant yet.</Empty>}
                                </div>
                              )}
                            </Card>
                          </>
                        )}

                        {tenantDetailTab === 'users' && (() => {
                          // Worked out from what is already loaded, no extra
                          // fetch, and used by both the summary line and each
                          // Grant button, so they can never disagree.
                          const epsilonSeatsTotal = Number(tenantDetails.companyProfile?.epsilonSeats || 0)
                          const epsilonSeatsUsed = (tenantDetails.tenantProfiles || []).filter((p) => p.aiAccess === true).length
                          const epsilonSeatsFull = epsilonSeatsTotal <= 0 || epsilonSeatsUsed >= epsilonSeatsTotal
                          return (
                            <>
                              <Card title='Employees' flush>
                                {tenantDetails.employees?.length ? (
                                  <Paged rows={tenantDetails.employees} label='employees' size={10}>{(page) => (
                                    <table className='ux-table'>
                                      <thead><tr><th>Employee ID</th><th>Name</th><th>Dismissed</th></tr></thead>
                                      <tbody>
                                        {page.map((employee, index) => (
                                          <tr key={`${employee.i_d}-${index}`}>
                                            <td data-label='Employee ID'>{employee.i_d}</td>
                                            <td data-label='Name'>{`${employee.firstName || ''} ${employee.lastName || ''}`.trim() || '--'}</td>
                                            <td data-label='Dismissed'>{employee.dismissalDate ? <Tag tone='bad'>Yes</Tag> : 'No'}</td>
                                          </tr>
                                        ))}
                                      </tbody>
                                    </table>
                                  )}</Paged>
                                ) : <Empty>No employee records found.</Empty>}
                              </Card>

                              <Card
                                title='Tenant profiles'
                                description={`Epsilon seats: ${epsilonSeatsUsed} of ${epsilonSeatsTotal} in use${epsilonSeatsFull ? (epsilonSeatsTotal > 0 ? '. All seats are in use, so revoke one before granting another.' : '. This tenant has not bought or been granted any Epsilon seats yet.') : '.'}`}
                                flush
                              >
                                {tenantDetails.tenantProfiles?.length ? (
                                  <Paged rows={tenantDetails.tenantProfiles} label='profiles' size={10}>{(page) => (
                                    <table className='ux-table'>
                                      <thead><tr><th>Profile</th><th>Status</th><th>Permissions</th><th className='is-end'>Epsilon AI</th></tr></thead>
                                      <tbody>
                                        {page.map((profile, index) => (
                                          <tr key={`${profile.emailid}-${index}`}>
                                            <td data-label='Profile'>{profile.emailid}</td>
                                            <td data-label='Status'>{profile.status || profile.access || '--'}</td>
                                            <td data-label='Permissions'>{Array.isArray(profile.permissions) ? profile.permissions.slice(0, 4).join(', ') : '--'}</td>
                                            <td data-label='Epsilon AI' className='is-end'>
                                              <div className='cax-row-actions'>
                                                <Button
                                                  small
                                                  onClick={() => handleToggleEmployeeAiAccess(selectedTenant, profile.emailid, !profile.aiAccess)}
                                                  disabled={isTogglingAiAccess === profile.emailid || (!profile.aiAccess && epsilonSeatsFull)}
                                                  title={profile.aiAccess ? 'Revoke this employee\'s Epsilon seat' : epsilonSeatsFull ? 'No spare seats. Revoke one from another employee first, or purchase more.' : 'Grant this employee an Epsilon seat'}
                                                >
                                                  {isTogglingAiAccess === profile.emailid ? (profile.aiAccess ? 'Revoking...' : 'Granting...') : (profile.aiAccess ? 'Revoke seat' : 'Grant seat')}
                                                </Button>
                                                {profile.aiAccess && (
                                                  <Button small onClick={() => handleResetEmployeeRateLimit(selectedTenant, profile.emailid)} disabled={isResettingEmployeeRateLimit === profile.emailid}>
                                                    {isResettingEmployeeRateLimit === profile.emailid ? 'Resetting...' : 'Reset rate limit'}
                                                  </Button>
                                                )}
                                              </div>
                                            </td>
                                          </tr>
                                        ))}
                                      </tbody>
                                    </table>
                                  )}</Paged>
                                ) : <Empty>No tenant profile records found.</Empty>}
                              </Card>

                              <Card title='Central users' description='Sign-ins kept in the central database for this tenant.' flush>
                                {tenantDetails.wcProfiles?.length ? (
                                  <Paged rows={tenantDetails.wcProfiles} label='central users' size={10}>{(page) => (
                                    <table className='ux-table'>
                                      <thead><tr><th>Email</th><th>Name</th><th>Tenant database</th></tr></thead>
                                      <tbody>
                                        {page.map((profile, index) => (
                                          <tr key={`${profile.emailid}-${index}`}>
                                            <td data-label='Email'>{profile.emailid}</td>
                                            <td data-label='Name'>{profile.name || '--'}</td>
                                            <td data-label='Tenant database'>{profile.db || '--'}</td>
                                          </tr>
                                        ))}
                                      </tbody>
                                    </table>
                                  )}</Paged>
                                ) : <Empty>No central profile records found.</Empty>}
                              </Card>
                            </>
                          )
                        })()}

                        {tenantDetailTab === 'activity' && (
                          <div className='cax-three'>
                            {[
                              ['Recent sales', tenantDetails.recentSales, (entry) => `${entry.customerName || 'Sale'}`, (entry) => entry.postingDate, 'No recent sales.'],
                              ['Recent orders', tenantDetails.recentOrders, (entry) => `${entry.orderNumber || 'Order'}`, (entry) => entry.createdAt, 'No recent orders.'],
                              ['Recent expenses', tenantDetails.recentExpenses, (entry) => `${entry.category || 'Expense'}`, (entry) => entry.postingDate, 'No recent expenses.'],
                            ].map(([title, list, name, at, none]) => (
                              <Card key={title} title={title}>
                                {(list || []).length ? (
                                  <ul className='cax-list'>
                                    {list.map((entry, index) => <li key={`${title}-${index}`}><span>{name(entry)}</span><span className='ux-note'>{formatDateTime(at(entry))}</span></li>)}
                                  </ul>
                                ) : <Empty>{none}</Empty>}
                              </Card>
                            ))}
                          </div>
                        )}
                      </div>
                    )}
              </SlideOver>
            )}
          </>
        )}

        {activeTab === 'subscriptions' && (
          <div className='cax-stack'>
            <div className='cax-two'>
              <Card title='Create or extend a subscription' description='Records a paid subscription for a tenant, for example after a bank transfer.'>
                <form onSubmit={handleManualMarkPaid}>
                  <div className='cax-filters'>
                    <Field label='Tenant' wide>
                      <select name='database' value={manualForm.database} onChange={handleManualField}>
                        <option value=''>Select tenant</option>
                        {snapshot.tenants.map((tenant) => (
                          <option key={tenant.database} value={tenant.database}>{tenant.companyName} ({tenant.database})</option>
                        ))}
                      </select>
                    </Field>
                    <Field label='Months'>
                      <input type='number' min='1' name='months' value={twoDp(manualForm.months)} onChange={handleManualField} />
                    </Field>
                    <Field label='Amount (NGN)'>
                      <input type='number' min='0' name='amountNaira' value={twoDp(manualForm.amountNaira)} onChange={handleManualField} />
                    </Field>
                    <Field label='Paid date'>
                      <input type='date' name='paidAt' value={manualForm.paidAt} onChange={handleManualField} />
                    </Field>
                    <Field label='Note' wide>
                      <input type='text' name='note' value={manualForm.note} onChange={handleManualField} />
                    </Field>
                  </div>
                  <div className='cax-form-actions'>
                    <Button variant='primary' type='submit' disabled={actionDatabase === manualForm.database}>
                      {actionDatabase === manualForm.database ? 'Processing...' : 'Apply subscription'}
                    </Button>
                  </div>
                </form>
              </Card>

              <Card title='Free trial' description='Start, extend, suspend or resume a trial. Subscription orders and payment history stay as they are.'>
                <div className='cax-filters'>
                  <Field label='Tenant' wide>
                    <select name='database' value={trialForm.database} onChange={handleTrialField}>
                      <option value=''>Select tenant</option>
                      {snapshot.tenants.map((tenant) => (
                        <option key={tenant.database} value={tenant.database}>{tenant.companyName} ({tenant.database})</option>
                      ))}
                    </select>
                  </Field>
                  <Field label='Trial days'>
                    <input type='number' min='1' name='trialDays' value={twoDp(trialForm.trialDays)} onChange={handleTrialField} />
                  </Field>
                  <Field label='Trial start date'>
                    <input type='date' name='trialStartAt' value={trialForm.trialStartAt} onChange={handleTrialField} />
                  </Field>
                  <Field label='Admin note' wide>
                    <input type='text' name='note' value={trialForm.note} onChange={handleTrialField} />
                  </Field>
                </div>
                <div className='cax-form-actions'>
                  <Button variant='primary' onClick={() => handleTrialAction('create')} disabled={actionDatabase === trialForm.database}>
                    {actionDatabase === trialForm.database ? 'Updating...' : 'Start trial'}
                  </Button>
                  <Button onClick={() => handleTrialAction('extend')} disabled={actionDatabase === trialForm.database}>
                    {actionDatabase === trialForm.database ? 'Updating...' : 'Extend trial'}
                  </Button>
                  <Button onClick={() => handleTrialAction('resume')} disabled={actionDatabase === trialForm.database}>
                    {actionDatabase === trialForm.database ? 'Updating...' : 'Resume trial'}
                  </Button>
                  <Button variant='danger' onClick={() => handleTrialAction('suspend')} disabled={actionDatabase === trialForm.database}>
                    {actionDatabase === trialForm.database ? 'Updating...' : 'Suspend trial'}
                  </Button>
                </div>
              </Card>
            </div>

            <Card
              title='Tenant subscriptions'
              description='Open a tenant to suspend or restore it, or to add trial days.'
              flush
              actions={(
                <>
                  <Button small onClick={handleVerifyPendingPayments} disabled={isReconcilingPending}>
                    {isReconcilingPending ? 'Checking Paystack...' : 'Verify pending Paystack orders'}
                  </Button>
                  <Button small variant='danger' onClick={handleCleanupTestData} disabled={isCleaningTestData || !snapshot.summary.testDataCount}>
                    {isCleaningTestData ? 'Cleaning...' : `Purge test data (${snapshot.summary.testDataCount || 0})`}
                  </Button>
                </>
              )}
            >
              {!snapshot.generatedAt ? <LoadFailed onRetry={loadSnapshot}>Subscriptions could not be loaded.</LoadFailed>
                : !filteredTenants.length ? <Empty title='No subscriptions'>No tenant subscription records have been discovered yet.</Empty>
                  : (
                    <Paged rows={filteredTenants} label='tenants' size={20} sizes={[50, 100]} resetKey={tenantFilter} keepAs='ca-subscriptions'>{(page) => (
                      <table className='ux-table'>
                        <thead><tr><th>Tenant</th><th>Status</th><th>Trial ends</th><th>Expires</th><th className='is-number'>Amount</th><th>Suspended</th></tr></thead>
                        <tbody>
                          {page.map((tenant) => (
                            <tr key={tenant.database} className={openSubscription === tenant.database ? 'is-selected' : ''}>
                              <td data-label='Tenant'><button type='button' className='ux-row-button' onClick={() => setOpenSubscription(tenant.database)}>{tenant.companyName}</button></td>
                              <td data-label='Status'><StatusTag value={tenant.subscription?.statusLabel} /></td>
                              <td data-label='Trial ends'>{formatDateTime(tenant.subscription?.trialExpiresAt)}</td>
                              <td data-label='Expires'>{formatDateTime(tenant.subscription?.expiresAt)}</td>
                              <td data-label='Amount' className='is-number'>{formatMoney(tenant.subscription?.amountNaira || 0)}</td>
                              <td data-label='Suspended'>{tenant.manualPauseDB ? <Tag tone='bad'>Suspended</Tag> : 'No'}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    )}</Paged>
                  )}
            </Card>

            <div className='cax-two'>
              <Card title='Recent subscription payments' description='Open a payment for its reference. Test payments can be deleted there.' flush>
                {snapshot.recentPayments.length ? (
                  <Paged rows={snapshot.recentPayments} label='payments' size={10} sizes={[20, 50]}>{(page) => (
                    <table className='ux-table'>
                      <thead><tr><th>Tenant</th><th>Invoice</th><th>Paid</th><th className='is-number'>Amount</th></tr></thead>
                      <tbody>
                        {page.map((payment, index) => (
                          <tr key={`${payment.reference}-${index}`}>
                            <td data-label='Tenant'>
                              <button type='button' className='ux-row-button' onClick={() => setOpenPayment({ ...payment, kind: 'payment' })}>{payment.companyName || payment.database}</button>
                              {payment.licenseAccountId ? <> <Tag tone='info'>Offline</Tag></> : null}
                              {payment.isTest ? <> <Tag tone='bad'>Test</Tag></> : null}
                            </td>
                            <td data-label='Invoice'>{payment.invoiceNumber || '--'}</td>
                            <td data-label='Paid'>{formatDateTime(payment.paidAt || payment.createdAt)}</td>
                            <td data-label='Amount' className='is-number'>{formatMoney(payment.amountNaira)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  )}</Paged>
                ) : <Empty title='No payments'>No subscription payments recorded yet.</Empty>}
              </Card>

              <Card title='Recent subscription orders' description='Open an order for its reference. Test orders can be deleted there.' flush>
                {snapshot.recentOrders.length ? (
                  <Paged rows={snapshot.recentOrders} label='orders' size={10} sizes={[20, 50]}>{(page) => (
                    <table className='ux-table'>
                      <thead><tr><th>Tenant</th><th>Order</th><th>Status</th><th>Created</th></tr></thead>
                      <tbody>
                        {page.map((order, index) => (
                          <tr key={`${order.reference}-${index}`}>
                            <td data-label='Tenant'>
                              <button type='button' className='ux-row-button' onClick={() => setOpenPayment({ ...order, kind: 'order' })}>{order.companyName || order.database}</button>
                              {order.isTest ? <> <Tag tone='bad'>Test</Tag></> : null}
                            </td>
                            <td data-label='Order'>{order.orderNumber || '--'}</td>
                            <td data-label='Status'><StatusTag value={order.status} /></td>
                            <td data-label='Created'>{formatDateTime(order.createdAt)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  )}</Paged>
                ) : <Empty title='No orders'>No subscription orders recorded yet.</Empty>}
              </Card>
            </div>

            <InvoicesAdminPanel
              requestAdmin={requestAdmin}
              setNotice={setNotice}
              tenants={snapshot.tenants}
              database={invoiceTenant}
              onDatabaseChange={setInvoiceTenant}
              onPaid={loadSnapshot}
              section='invoices'
              onOpenCompany={() => openSettings('company')}
            />

            {renderSettingsPointer('Module prices, used by the pricing page, renewals, Paystack and invoices, are set in Settings > Pricing.', 'pricing')}

            {(() => {
              const tenant = snapshot.tenants.find((t) => t.database === openSubscription)
              if (!tenant) return null
              const busy = actionDatabase === tenant.database
              return (
                <SlideOver
                  className='cax-overlay'
                  title={tenant.companyName}
                  subtitle={tenant.database}
                  onClose={() => setOpenSubscription('')}
                  footer={(
                    <>
                      <Button variant={tenant.manualPauseDB ? 'primary' : 'danger'} onClick={() => handleTogglePause(tenant.database, !tenant.manualPauseDB)} disabled={busy}>
                        {busy ? 'Updating...' : (tenant.manualPauseDB ? 'Restore tenant' : 'Suspend tenant')}
                      </Button>
                      <Button onClick={() => handleTrialAction('extend', tenant.database)} disabled={busy}>
                        {busy ? 'Updating...' : `Add ${trialForm.trialDays || 0} trial days`}
                      </Button>
                      <Button onClick={() => handleTrialAction('resume', tenant.database)} disabled={busy}>
                        {busy ? 'Updating...' : 'Resume trial'}
                      </Button>
                    </>
                  )}
                >
                  <div className='cax-stack'>
                    <dl className='cax-facts'>
                      <div><dt>Status</dt><dd><StatusTag value={tenant.subscription?.statusLabel} /></dd></div>
                      <div><dt>Suspended</dt><dd>{tenant.manualPauseDB ? 'Yes' : 'No'}</dd></div>
                      <div><dt>Trial ends</dt><dd>{formatDateTime(tenant.subscription?.trialExpiresAt)}</dd></div>
                      <div><dt>Expires</dt><dd>{formatDateTime(tenant.subscription?.expiresAt)}</dd></div>
                      <div><dt>Amount</dt><dd>{formatMoney(tenant.subscription?.amountNaira || 0)}</dd></div>
                      <div><dt>Subdomain</dt><dd>{tenant.subdomain || '--'}</dd></div>
                    </dl>
                    <Notice tone='plain'>Add trial days uses the number of days in the Free trial card ({trialForm.trialDays || 0}). Change it there first if you need a different figure.</Notice>
                  </div>
                </SlideOver>
              )
            })()}

            {openPayment ? (
              <SlideOver
                className='cax-overlay'
                title={openPayment.companyName || openPayment.database}
                subtitle={openPayment.kind === 'payment' ? 'Subscription payment' : 'Subscription order'}
                onClose={() => setOpenPayment(null)}
                footer={openPayment.isTest ? (
                  <Button variant='danger' disabled={isBusy} onClick={async () => { if (await handleDeleteTransaction(openPayment.reference, openPayment.database)) setOpenPayment(null) }}>
                    Delete test {openPayment.kind}
                  </Button>
                ) : null}
              >
                <dl className='cax-facts'>
                  <div><dt>Database</dt><dd>{openPayment.database || '--'}</dd></div>
                  <div><dt>Reference</dt><dd>{openPayment.reference || '--'}</dd></div>
                  {openPayment.kind === 'payment' ? (
                    <>
                      <div><dt>Invoice</dt><dd>{openPayment.invoiceNumber || '--'}</dd></div>
                      <div><dt>Paid</dt><dd>{formatDateTime(openPayment.paidAt || openPayment.createdAt)}</dd></div>
                      <div><dt>Amount</dt><dd>{formatMoney(openPayment.amountNaira)}</dd></div>
                      <div><dt>Channel</dt><dd>{openPayment.licenseAccountId ? 'Offline license' : 'Online'}</dd></div>
                    </>
                  ) : (
                    <>
                      <div><dt>Order</dt><dd>{openPayment.orderNumber || '--'}</dd></div>
                      <div><dt>Status</dt><dd><StatusTag value={openPayment.status} /></dd></div>
                      <div><dt>Created</dt><dd>{formatDateTime(openPayment.createdAt)}</dd></div>
                    </>
                  )}
                  <div><dt>Test record</dt><dd>{openPayment.isTest ? 'Yes' : 'No'}</dd></div>
                </dl>
              </SlideOver>
            ) : null}
          </div>
        )}

        {activeTab === 'blog' && (
          <BlogAdminPanel requestAdmin={requestAdmin} setNotice={setNotice} />
        )}

        {activeTab === 'siteAnalytics' && (
          <AnalyticsPanel requestAdmin={requestAdmin} setNotice={setNotice} />
        )}
        {activeTab === 'authentication' && (
          <AuthenticationPanel requestAdmin={requestAdmin} setNotice={setNotice} />
        )}
        {activeTab === 'blockedIps' && (
          <BlockedIpsPanel requestAdmin={requestAdmin} setNotice={setNotice} />
        )}

        {activeTab === 'maintenance' && (
          <div className='cax-stack'>
            <Card
              title='Document numbering migration (phase 2)'
              description='Backfills a real, sequential documentNo and a clientTxnId idempotency key onto every existing record, and builds the unique index that stops duplicate postings. Records already migrated are left untouched, so it is safe to run again against live data before the matching app update is published. Each run catches up anything created since the last one.'
            >
              <p className='ux-note cax-gap'>
                Collections covered: Sales, Purchase, Expenses, Approvals, Departments, Positions, Accommodations, Rentals, Attendance, POSSessions, SessionManagers and InventoryTransactions.
              </p>
              <div className='cax-stack'>
                <Check label='Run for all tenants' checked={migrationRunAll} onChange={(e) => setMigrationRunAll(e.target.checked)} />
                {!migrationRunAll && (
                  <div className='cax-filters'>
                    <Field label='Tenant'>
                      <select value={migrationTenant} onChange={(e) => setMigrationTenant(e.target.value)}>
                        <option value=''>Select a tenant</option>
                        {snapshot.tenants.map((t) => (
                          <option key={t.database} value={t.database}>{t.companyName}</option>
                        ))}
                      </select>
                    </Field>
                  </div>
                )}
                <Notice tone='warn'>
                  <Check
                    label='Also drop old indexes'
                    note='One way. Only tick this after the new app build is confirmed live.'
                    checked={migrationDropOldIndexes}
                    onChange={(e) => setMigrationDropOldIndexes(e.target.checked)}
                  />
                </Notice>
              </div>
              <div className='cax-form-actions'>
                <Button variant='primary' disabled={migrationRunning} onClick={handleRunDocumentNumberingMigration}>
                  {migrationRunning ? 'Running...' : 'Run migration'}
                </Button>
              </div>
            </Card>

            {migrationRunning && !migrationOutcome ? <Card><Loading label='Running the migration' rows={4} /></Card> : null}

            {migrationOutcome && !migrationOutcome.ok ? (
              <Notice tone='warn' title='The migration stopped with an error'>{migrationOutcome.mess}</Notice>
            ) : null}

            {migrationOutcome && migrationOutcome.ok ? (
              <Paged rows={migrationOutcome.results} label='tenants' size={5} sizes={[10, 20]}>{(page) => (
                <div className='cax-stack'>
                  {page.map((tenantResult) => (
                    <Card key={tenantResult.database} title={tenantResult.database} description='Migration results' flush>
                      <TableRoom>
                        <table className='ux-table'>
                          <thead>
                            <tr><th>Collection</th><th className='is-number'>Docs</th><th className='is-number'>clientTxnId backfilled</th><th className='is-number'>documentNo backfilled</th><th className='is-number'>Counter</th><th>Old index dropped</th></tr>
                          </thead>
                          <tbody>
                            {tenantResult.results.map((r, idx) => (
                              <tr key={`${r.collection}-${idx}`}>
                                <td data-label='Collection'>{r.collection}</td>
                                <td data-label='Docs' className='is-number'>{r.docs ?? '-'}</td>
                                <td data-label='clientTxnId backfilled' className='is-number'>{r.backfilledTxnId ?? '-'}</td>
                                <td data-label='documentNo backfilled' className='is-number'>{r.backfilledDocNo ?? '-'}</td>
                                <td data-label='Counter' className='is-number'>{r.counterAdvancedTo ?? '-'}</td>
                                <td data-label='Old index dropped'>{r.droppedOldIndex ? <Tag tone='good'>Yes</Tag> : <Tag>No</Tag>}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </TableRoom>
                    </Card>
                  ))}
                </div>
              )}</Paged>
            ) : null}

            {migrationOutcome ? (
              <Card title='Raw log'>
                <details>
                  <summary>Show the full log</summary>
                  <pre className='cax-pre'>{(migrationOutcome.log || []).join('\n')}</pre>
                </details>
              </Card>
            ) : null}
          </div>
        )}

        {activeTab === 'desktopReleases' && (
          <div className='cax-stack'>
            <Card title='Current version' description='The build the desktop app downloads.'>
              {!desktopReleases.length ? <Empty title='No desktop release published yet'>Run "npm run release" from the Electron wrapper project.</Empty> : null}
              {desktopReleases[0] && (
                <div className='cax-stack'>
                  <dl className='cax-facts'>
                    <div><dt>Version</dt><dd>v{desktopReleases[0].version}</dd></div>
                    <div><dt>Published</dt><dd>{formatDateTime(desktopReleases[0].publishedAt)}</dd></div>
                    <div><dt>Published by</dt><dd>{desktopReleases[0].publishedBy || '--'}</dd></div>
                    <div><dt>Download method</dt><dd>{desktopReleases[0].downloadMethod || 'direct'}</dd></div>
                  </dl>
                  {desktopReleases[0].downloadMethod === 'proxy' ? <Notice tone='plain'>Drive public links didn&apos;t work for this release, so it is routed through wageserver instead.</Notice> : null}
                  {renderReleaseFiles(desktopReleases[0])}
                  <div>
                    <Button small variant='danger' disabled={deletingReleaseVersion === desktopReleases[0].version} onClick={() => handleDeleteDesktopRelease(desktopReleases[0].version)}>
                      {deletingReleaseVersion === desktopReleases[0].version ? 'Deleting...' : 'Delete this release'}
                    </Button>
                    {renderReleaseDeleteResult(desktopReleases[0].version)}
                  </div>
                </div>
              )}
            </Card>

            <Card title='Release history' description='Open a release for its files.' flush>
              {desktopReleases.length <= 1 ? <Empty title='No earlier releases yet' /> : (
                <Paged rows={desktopReleases.slice(1)} label='releases' size={10} sizes={[20, 50]}>{(page) => (
                  <table className='ux-table'>
                    <thead><tr><th>Version</th><th>Published</th><th>Published by</th><th>Download method</th><th className='is-number'>Files</th></tr></thead>
                    <tbody>
                      {page.map((release) => (
                        <tr key={release.version} className={openRelease === release.version ? 'is-selected' : ''}>
                          <td data-label='Version'><button type='button' className='ux-row-button' onClick={() => setOpenRelease(release.version)}>v{release.version}</button></td>
                          <td data-label='Published'>{formatDateTime(release.publishedAt)}</td>
                          <td data-label='Published by'>{release.publishedBy || 'unknown'}</td>
                          <td data-label='Download method'>{release.downloadMethod || 'direct'}</td>
                          <td data-label='Files' className='is-number'>{(release.files || []).length}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}</Paged>
              )}
            </Card>

            {(() => {
              const release = desktopReleases.slice(1).find((r) => r.version === openRelease)
              if (!release) return null
              return (
                <SlideOver
                  className='cax-overlay'
                  title={`v${release.version}`}
                  subtitle={`Published ${formatDateTime(release.publishedAt)}`}
                  onClose={() => setOpenRelease('')}
                  footer={(
                    <Button variant='danger' disabled={deletingReleaseVersion === release.version} onClick={() => handleDeleteDesktopRelease(release.version)}>
                      {deletingReleaseVersion === release.version ? 'Deleting...' : 'Delete this release'}
                    </Button>
                  )}
                >
                  <div className='cax-stack'>
                    <dl className='cax-facts'>
                      <div><dt>Published by</dt><dd>{release.publishedBy || 'unknown'}</dd></div>
                      <div><dt>Download method</dt><dd>{release.downloadMethod || 'direct'}</dd></div>
                    </dl>
                    {renderReleaseFiles(release)}
                    {renderReleaseDeleteResult(release.version)}
                  </div>
                </SlideOver>
              )
            })()}
          </div>
        )}

        {activeTab === 'offlineLicenses' && (
          <div className='cax-stack'>
            <Card
              title='Offline license accounts'
              description='Open an account to see and edit its licenses.'
              flush
              actions={<Button variant='primary' small onClick={() => setNewOfflineLicenseForm({ email: '', password: '', fullName: '', companyName: '', primarySubdomain: '', modules: [] })}>Create license manually</Button>}
            >
              {!offlineAccounts.length ? <Empty title='No offline license accounts yet'>Accounts appear here when a desktop license is bought or created.</Empty> : (
                <Paged rows={offlineAccounts} label='accounts' size={20} sizes={[50]} keepAs='ca-offline-accounts'>{(page) => (
                  <table className='ux-table'>
                    <thead><tr><th>Company</th><th>Email</th><th>Primary subdomain</th><th>Account status</th><th className='is-number'>Licenses</th><th>Next expiry</th></tr></thead>
                    <tbody>
                      {page.map((account) => {
                        const expiries = (account.licenses || []).map((l) => Number(l.expiresAt)).filter(Boolean)
                        return (
                          <tr key={account.accountId} className={openLicenseAccount === account.accountId ? 'is-selected' : ''}>
                            <td data-label='Company'><button type='button' className='ux-row-button' onClick={() => setOpenLicenseAccount(account.accountId)}>{account.companyName}</button></td>
                            <td data-label='Email'>{account.email}</td>
                            <td data-label='Primary subdomain'>{account.primarySubdomain}</td>
                            <td data-label='Account status'><StatusTag value={account.status} /></td>
                            <td data-label='Licenses' className='is-number'>{(account.licenses || []).length}</td>
                            <td data-label='Next expiry'>{expiries.length ? new Date(Math.min(...expiries)).toLocaleDateString() : '--'}</td>
                          </tr>
                        )
                      })}
                    </tbody>
                  </table>
                )}</Paged>
              )}
            </Card>

            {renderSettingsPointer('Module prices, including the offline yearly prices, are set in Settings > Pricing.', 'pricing')}

            {(() => {
              // The edit form takes the panel's place while it is open, so
              // only one panel shows at a time. Closing it brings the account back.
              if (editingLicense) return null
              const account = offlineAccounts.find((a) => a.accountId === openLicenseAccount)
              if (!account) return null
              return (
                <SlideOver wide className='cax-overlay' title={account.companyName} subtitle={account.email} onClose={() => setOpenLicenseAccount('')}>
                  <div className='cax-stack'>
                    <dl className='cax-facts'>
                      <div><dt>Primary subdomain</dt><dd>{account.primarySubdomain}</dd></div>
                      <div><dt>Account status</dt><dd><StatusTag value={account.status} /></dd></div>
                    </dl>
                    {!(account.licenses || []).length ? <Empty title='No licenses on this account' /> : null}
                    {(account.licenses || []).map((license) => (
                      <Card
                        key={license.licenseId}
                        title={license.licenseKey}
                        actions={<Button small onClick={() => setEditingLicense({ licenseId: license.licenseId, modules: license.modules || [], expiresAt: license.expiresAt, status: license.status })}>Edit license</Button>}
                      >
                        <dl className='cax-facts'>
                          <div><dt>Status</dt><dd><StatusTag value={license.status} /></dd></div>
                          <div><dt>Expires</dt><dd>{new Date(license.expiresAt).toLocaleDateString()} ({Math.ceil((license.expiresAt - Date.now()) / (24 * 60 * 60 * 1000))} day(s) remaining)</dd></div>
                          <div className='is-wide'><dt>Modules</dt><dd>{(license.modules || []).join(', ') || 'none'}</dd></div>
                          <div className='is-wide'><dt>Branches</dt><dd>{(license.branches || []).map(b => b.subdomain).join(', ') || 'none'}</dd></div>
                        </dl>
                      </Card>
                    ))}
                  </div>
                </SlideOver>
              )
            })()}

            {editingLicense && (
              <SlideOver
                wide
                className='cax-overlay'
                title='Edit license'
                subtitle={editingLicense.licenseId}
                onClose={() => setEditingLicense(null)}
              >
                <form onSubmit={handleUpdateOfflineLicense} className='cax-stack'>
                  {renderOfflineModulePicker(editingLicense.modules || [], (mods) => setEditingLicense({ ...editingLicense, modules: mods }))}
                  <div className='cax-filters'>
                    <Field label='Expires at'>
                      <input type='date' value={new Date(editingLicense.expiresAt).toISOString().slice(0, 10)}
                        onChange={(e) => setEditingLicense({ ...editingLicense, expiresAt: new Date(e.target.value).getTime() })} />
                    </Field>
                    <Field label='Status'>
                      <select value={editingLicense.status} onChange={(e) => setEditingLicense({ ...editingLicense, status: e.target.value })}>
                        <option value='active'>active</option>
                        <option value='expired'>expired</option>
                        <option value='terminated'>terminated</option>
                      </select>
                    </Field>
                  </div>
                  <div className='cax-form-actions'>
                    <Button variant='primary' type='submit' disabled={isBusy}>Save license</Button>
                    <Button onClick={() => setEditingLicense(null)}>Cancel</Button>
                  </div>
                </form>
              </SlideOver>
            )}

            {newOfflineLicenseForm && (
              <SlideOver wide className='cax-overlay' title='Create offline license' subtitle='For a buyer who paid outside the website' onClose={() => setNewOfflineLicenseForm(null)}>
                <form onSubmit={handleCreateOfflineLicense} className='cax-stack'>
                  <div className='cax-filters'>
                    <Field label='Email'><input type='email' value={newOfflineLicenseForm.email} onChange={(e) => setNewOfflineLicenseForm({ ...newOfflineLicenseForm, email: e.target.value })} required /></Field>
                    <Field label='Password'><input type='text' value={newOfflineLicenseForm.password} onChange={(e) => setNewOfflineLicenseForm({ ...newOfflineLicenseForm, password: e.target.value })} required /></Field>
                    <Field label='Full name'><input type='text' value={newOfflineLicenseForm.fullName} onChange={(e) => setNewOfflineLicenseForm({ ...newOfflineLicenseForm, fullName: e.target.value })} required /></Field>
                    <Field label='Company name'><input type='text' value={newOfflineLicenseForm.companyName} onChange={(e) => setNewOfflineLicenseForm({ ...newOfflineLicenseForm, companyName: e.target.value })} required /></Field>
                    <Field label='Primary subdomain'><input type='text' value={newOfflineLicenseForm.primarySubdomain} onChange={(e) => setNewOfflineLicenseForm({ ...newOfflineLicenseForm, primarySubdomain: e.target.value })} required /></Field>
                  </div>
                  {renderOfflineModulePicker(newOfflineLicenseForm.modules, (mods) => setNewOfflineLicenseForm({ ...newOfflineLicenseForm, modules: mods }))}
                  <div className='cax-form-actions'>
                    <Button variant='primary' type='submit' disabled={isBusy}>Create license</Button>
                    <Button onClick={() => setNewOfflineLicenseForm(null)}>Cancel</Button>
                  </div>
                </form>
              </SlideOver>
            )}
          </div>
        )}

        {activeTab === 'settings' && (
          <div className='cax-stack'>
            <Tabs
              label='Settings sections'
              items={[
                { key: 'security', label: 'Security' },
                { key: 'plans', label: 'Plans' },
                { key: 'global', label: 'Global settings' },
                { key: 'pricing', label: 'Pricing' },
                { key: 'company', label: 'Company and bank details' },
              ]}
              value={settingsSubTab}
              onChange={(key) => (key === 'pricing' ? openSettings('pricing') : setSettingsSubTab(key))}
            />

            {settingsSubTab === 'pricing' && (
              <>
                {renderModulePricing()}
                {renderEpsilonPricing()}
              </>
            )}

            {settingsSubTab === 'company' && (
              <InvoicesAdminPanel requestAdmin={requestAdmin} setNotice={setNotice} section='company' />
            )}

            {settingsSubTab === 'security' && (
              <>
                <div className='cax-two'>
                  <Card title='Change your password' description='For the central admin account you are signed in with.'>
                    <form onSubmit={handleChangePassword}>
                      <div className='cax-filters'>
                        <Field label='Current password'>
                          <input type='password' name='currentPassword' autoComplete='current-password' value={passwordForm.currentPassword} onChange={handlePasswordInput} />
                        </Field>
                        <Field label='New password'>
                          <input type='password' name='newPassword' autoComplete='new-password' value={passwordForm.newPassword} onChange={handlePasswordInput} />
                        </Field>
                        <Field label='Confirm new password'>
                          <input type='password' name='confirmPassword' autoComplete='new-password' value={passwordForm.confirmPassword} onChange={handlePasswordInput} />
                        </Field>
                      </div>
                      <div className='cax-form-actions'>
                        <Button variant='primary' type='submit' disabled={isBusy}>{isBusy ? 'Updating...' : 'Change password'}</Button>
                      </div>
                    </form>
                  </Card>

                  <Card title='Reset a workspace two-step sign-in' description='For an owner or admin who lost their phone, once you have confirmed who they are. They set up a new authenticator at their next sign-in, and their open sessions end.'>
                    <form onSubmit={handleResetWorkspaceTwoStep}>
                      <div className='cax-filters'>
                        <Field label='Workspace'>
                          <select value={twoStepReset.database} onChange={(e) => setTwoStepReset((c) => ({ ...c, database: e.target.value }))}>
                            <option value=''>Choose a workspace</option>
                            {(snapshot.tenants || []).map((t) => <option key={t.database} value={t.database}>{t.companyName || t.database}</option>)}
                          </select>
                        </Field>
                        <Field label='Their sign-in email'>
                          <input type='email' value={twoStepReset.emailid} onChange={(e) => setTwoStepReset((c) => ({ ...c, emailid: e.target.value }))} />
                        </Field>
                      </div>
                      <div className='cax-form-actions'>
                        <Button variant='danger' type='submit' disabled={isBusy}>{isBusy ? 'Resetting...' : 'Reset two-step sign-in'}</Button>
                      </div>
                    </form>
                  </Card>
                </div>

                <Card title='Admin accounts' description='Everyone who can sign in to Central Admin.' flush>
                  {snapshot.adminUsers.length ? (
                    <Paged rows={snapshot.adminUsers} label='admins' size={10} sizes={[20]}>{(page) => (
                      <table className='ux-table'>
                        <thead><tr><th>Username</th><th>Must change password</th><th>Last sign-in</th></tr></thead>
                        <tbody>
                          {page.map((user) => (
                            <tr key={user.username}>
                              <td data-label='Username'>{user.username}</td>
                              <td data-label='Must change password'>{user.mustChangePassword ? <Tag tone='warn'>Yes</Tag> : 'No'}</td>
                              <td data-label='Last sign-in'>{formatDateTime(user.lastLoginAt)}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    )}</Paged>
                  ) : <Empty title='No central admin accounts found' />}
                </Card>
              </>
            )}

            {settingsSubTab === 'plans' && (
              <Card
                title='Pricing plans'
                description='Changes reach the pricing page and every new tenant checkout as soon as they are saved. Open a plan to edit it.'
                flush
                actions={!planForm.key ? (
                  <Button variant='primary' small onClick={() => setPlanForm({ key: 'new-plan-' + Date.now(), name: 'New Plan', description: '', amountNaira: 0, interval: 'monthly' })}>
                    Add pricing plan
                  </Button>
                ) : null}
              >
                {(snapshot.plans || []).length === 0 ? <Empty title='No pricing plans found'>Plans are seeded when the server starts.</Empty> : (
                  <Paged rows={snapshot.plans} label='plans' size={10} sizes={[20]}>{(page) => (
                    <table className='ux-table'>
                      <thead><tr><th>Plan</th><th>Description</th><th className='is-number'>Price</th><th>Interval</th><th className='is-number'>Features</th></tr></thead>
                      <tbody>
                        {page.map((plan) => (
                          <tr key={plan.key} className={planForm.key === plan.key ? 'is-selected' : ''}>
                            <td data-label='Plan'><button type='button' className='ux-row-button' onClick={() => editPlan(plan)}>{plan.name}</button></td>
                            <td data-label='Description'>{plan.description || '--'}</td>
                            <td data-label='Price' className='is-number'>{formatMoney(plan.amountNaira)}</td>
                            <td data-label='Interval'>per {plan.interval}</td>
                            <td data-label='Features' className='is-number'>{(plan.features || []).length}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  )}</Paged>
                )}
              </Card>
            )}

            {settingsSubTab === 'plans' && planForm.key ? (() => {
              const existing = (snapshot.plans || []).find((p) => p.key === planForm.key)
              const closePlan = () => setPlanForm({ key: '', name: '', description: '', amountNaira: 0, interval: 'monthly' })
              return (
                <SlideOver className='cax-overlay' title={existing ? `Edit ${existing.name}` : 'New pricing plan'} subtitle='Saved changes reach new checkouts and the pricing page at once.' onClose={closePlan}>
                  <form onSubmit={existing ? handleUpdatePlan : handleCreatePlan} className='cax-stack'>
                    <div className='cax-filters'>
                      <Field label='Plan name' wide>
                        <input type='text' value={planForm.name} onChange={(e) => setPlanForm({ ...planForm, name: e.target.value })} required />
                      </Field>
                      <Field label='Price (NGN)'>
                        <input type='number' min='0' value={twoDp(planForm.amountNaira)} onChange={(e) => setPlanForm({ ...planForm, amountNaira: Number(e.target.value) })} required />
                      </Field>
                      <Field label='Billing interval'>
                        <select value={planForm.interval} onChange={(e) => setPlanForm({ ...planForm, interval: e.target.value })}>
                          <option value='monthly'>Monthly</option>
                          <option value='yearly'>Yearly</option>
                        </select>
                      </Field>
                      <Field label='Short description' wide>
                        <input type='text' value={planForm.description} onChange={(e) => setPlanForm({ ...planForm, description: e.target.value })} />
                      </Field>
                    </div>
                    {existing && (existing.features || []).length ? (
                      <fieldset className='cax-group'>
                        <legend>Features listed on the pricing page</legend>
                        <ul className='cax-features'>
                          {existing.features.map((f) => <li key={f}>{f}</li>)}
                        </ul>
                      </fieldset>
                    ) : null}
                    <div className='cax-form-actions'>
                      <Button variant='primary' type='submit' disabled={isBusy}>{isBusy ? 'Saving...' : 'Save plan'}</Button>
                      <Button onClick={closePlan}>Cancel</Button>
                      {existing && existing.key !== 'standard-monthly' ? (
                        <Button variant='danger' onClick={() => handleDeletePlan(existing.key)}>Delete plan</Button>
                      ) : null}
                    </div>
                  </form>
                </SlideOver>
              )
            })() : null}

            {settingsSubTab === 'global' && (
              <Card title='Global platform settings' description='Apply to every workspace.'>
                <form onSubmit={handleUpdateGlobalSettings}>
                  <div className='cax-filters'>
                    <Field label='Default free trial days'>
                      <input type='number' min='1' value={twoDp(globalSettingsForm.defaultFreeTrialDays)} onChange={(e) => setGlobalSettingsForm({ ...globalSettingsForm, defaultFreeTrialDays: Number(e.target.value) })} required />
                    </Field>
                    <Field label='Offline desktop must connect within (days)'>
                      <input type='number' min='1' value={twoDp(globalSettingsForm.desktopOfflineIntervalDays)} onChange={(e) => setGlobalSettingsForm({ ...globalSettingsForm, desktopOfflineIntervalDays: Number(e.target.value) })} required />
                    </Field>
                    <Field label='Epsilon (AI assistant)'>
                      <select value={globalSettingsForm.epsilonEnabled ? 'enabled' : 'disabled'} onChange={(e) => setGlobalSettingsForm({ ...globalSettingsForm, epsilonEnabled: e.target.value === 'enabled' })}>
                        <option value='enabled'>Enabled</option>
                        <option value='disabled'>Disabled</option>
                      </select>
                    </Field>
                    <Field label='Epsilon model' hint="Must support thinking type 'adaptive', which epsilon.js always requests. An older model fails every request.">
                      <input
                        type='text'
                        value={globalSettingsForm.epsilonModel}
                        onChange={(e) => setGlobalSettingsForm({ ...globalSettingsForm, epsilonModel: e.target.value })}
                        placeholder='claude-sonnet-5'
                      />
                    </Field>
                    {/* The Epsilon token price is under Settings > Pricing,
                        next to the per-seat price. Editing it here too would
                        give one value two places to change it. */}
                    <Field label='Epsilon rate limit (tokens per window)'>
                      <input type='number' min='0' value={twoDp(globalSettingsForm.epsilonRateLimitTokens)} onChange={(e) => setGlobalSettingsForm({ ...globalSettingsForm, epsilonRateLimitTokens: Number(e.target.value) })} />
                    </Field>
                    <Field label='Epsilon rate limit window (hours)'>
                      <input type='number' min='1' value={twoDp(globalSettingsForm.epsilonRateLimitWindowHours)} onChange={(e) => setGlobalSettingsForm({ ...globalSettingsForm, epsilonRateLimitWindowHours: Number(e.target.value) })} />
                    </Field>
                  </div>
                  <div className='cax-form-actions'>
                    <Button variant='primary' type='submit' disabled={isBusy}>{isBusy ? 'Saving...' : 'Save settings'}</Button>
                  </div>
                </form>
              </Card>
            )}
          </div>
        )}

        {activeTab === 'sessions' && (
          <div className='cax-stack'>
            <Card>
              <div className='cax-filters'>
                <Field label='Tenant'>
                  <select
                    value={sessionFilter.database}
                    onChange={(e) => {
                      const db = e.target.value
                      setSessionFilter((prev) => ({ ...prev, database: db }))
                      loadSessions(db, sessionFilter.emailid)
                    }}
                  >
                    <option value=''>All tenants</option>
                    {snapshot.tenants.map((t) => <option key={t.database} value={t.database}>{t.companyName}</option>)}
                  </select>
                </Field>
                <Field label='User ID' hint='Applied when you leave the box.'>
                  <input
                    type='text'
                    placeholder='Email address'
                    value={sessionFilter.emailid}
                    onChange={(e) => setSessionFilter((prev) => ({ ...prev, emailid: e.target.value }))}
                    onBlur={() => loadSessions(sessionFilter.database, sessionFilter.emailid)}
                  />
                </Field>
              </div>
            </Card>

            <Card title={`Signed in now (${sessionsData.activeSessions.length})`} description='Open a session for its address and full device details.' flush>
              {isSessionsLoading ? <Loading label='Loading sessions' rows={4} />
                : sessionsData.activeSessions.length ? (
                  <Paged rows={sessionsData.activeSessions} label='sessions' size={20} sizes={[50]} resetKey={`${sessionFilter.database}|${sessionFilter.emailid}`}>{(page) => (
                    <table className='ux-table'>
                      <thead><tr><th>User</th><th>User ID</th><th>Tenant</th><th>Signed in</th><th>Last activity</th><th>Address</th></tr></thead>
                      <tbody>
                        {page.map((s) => (
                          <tr key={s._id}>
                            <td data-label='User'><button type='button' className='ux-row-button' onClick={() => setOpenSession({ ...s, kind: 'active' })}>{s.userName || s.userId}</button></td>
                            <td data-label='User ID'>{s.userId}</td>
                            <td data-label='Tenant'>{s.tenant || s.db}</td>
                            <td data-label='Signed in'>{formatDateTime(s.loginAt)}</td>
                            <td data-label='Last activity'>{formatDateTime(s.lastActivityAt)}</td>
                            <td data-label='Address'>{s.ip || '--'}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  )}</Paged>
                ) : <Empty title='Nobody is signed in'>No active sessions match the filters.</Empty>}
            </Card>

            <Card title={`Recent sessions (${sessionsData.recentHistory.length})`} description='Sessions that have ended.' flush>
              {isSessionsLoading ? <Loading label='Loading history' rows={4} />
                : sessionsData.recentHistory.length ? (
                  <Paged rows={sessionsData.recentHistory} label='past sessions' size={20} sizes={[50]} resetKey={`${sessionFilter.database}|${sessionFilter.emailid}`}>{(page) => (
                    <table className='ux-table'>
                      <thead><tr><th>User</th><th>User ID</th><th>Tenant</th><th className='is-number'>Length</th><th>Signed out</th></tr></thead>
                      <tbody>
                        {page.map((s) => (
                          <tr key={s._id}>
                            <td data-label='User'><button type='button' className='ux-row-button' onClick={() => setOpenSession({ ...s, kind: 'history' })}>{s.userName || s.userId}</button></td>
                            <td data-label='User ID'>{s.userId}</td>
                            <td data-label='Tenant'>{s.tenant || s.db}</td>
                            <td data-label='Length' className='is-number'>{Math.round(((s.logoutAt - s.loginAt) / 60000))} min</td>
                            <td data-label='Signed out'>{formatDateTime(s.logoutAt)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  )}</Paged>
                ) : <Empty title='No history'>No recent session history.</Empty>}
            </Card>

            {openSession ? (
              <SlideOver className='cax-overlay' title={openSession.userName || openSession.userId} subtitle={openSession.kind === 'active' ? 'Signed in now' : 'Ended session'} onClose={() => setOpenSession(null)}>
                <dl className='cax-facts'>
                  <div><dt>User ID</dt><dd>{openSession.userId || '--'}</dd></div>
                  <div><dt>Tenant</dt><dd>{openSession.tenant || openSession.db || '--'}</dd></div>
                  <div><dt>Database</dt><dd>{openSession.db || '--'}</dd></div>
                  <div><dt>Signed in</dt><dd>{formatDateTime(openSession.loginAt)}</dd></div>
                  {openSession.kind === 'active'
                    ? <div><dt>Last activity</dt><dd>{formatDateTime(openSession.lastActivityAt)}</dd></div>
                    : (
                      <>
                        <div><dt>Signed out</dt><dd>{formatDateTime(openSession.logoutAt)}</dd></div>
                        <div><dt>Length</dt><dd>{Math.round(((openSession.logoutAt - openSession.loginAt) / 60000))} min</dd></div>
                      </>
                    )}
                  <div><dt>Address</dt><dd>{openSession.ip || '--'}</dd></div>
                  <div className='is-wide'><dt>Device</dt><dd>{openSession.userAgent || '--'}</dd></div>
                </dl>
              </SlideOver>
            ) : null}
          </div>
        )}

        {activeTab === 'health' && (
          <div className='cax-stack'>
            <div className='cax-stats'>
              <Stat label='System integrity' value={formatStatus(String(snapshot.summary.health || 'healthy').toLowerCase())} tone={String(snapshot.summary.health || 'healthy').toLowerCase() === 'healthy' ? 'good' : 'bad'} note='Overall platform state.' />
              <Stat label='Anomalies' value={snapshot.summary.totalErrors24h || 0} tone={snapshot.summary.totalErrors24h ? 'bad' : ''} note='Critical events in the last 24 hours.' />
              <Stat label='Log sources' value={healthSummary.sourceBreakdown?.length || 0} note='Parts of the platform that reported.' />
              <Stat label='Active connections' value={sessionsData.activeSessions?.length || 0} note='People online across all tenants.' />
            </div>

            <div className='cax-three'>
              <Card title='Anomalies by source'>
                {healthSummary.sourceBreakdown?.length ? (
                  <ul className='cax-bars'>
                    {healthSummary.sourceBreakdown.map((item) => (
                      <li key={item._id}>
                        <span>{item._id || 'unknown'}</span>
                        <span className='cax-bar' aria-hidden='true'><i style={{ width: `${Math.min(100, (item.count / Math.max(1, ...healthSummary.sourceBreakdown.map((entry) => entry.count || 0))) * 100)}%` }} /></span>
                        <strong>{item.count}</strong>
                      </li>
                    ))}
                  </ul>
                ) : <Empty>No anomalies reported.</Empty>}
              </Card>
              <Card title='Tenants affected'>
                {healthSummary.topTenants?.length ? (
                  <ul className='cax-list'>
                    {healthSummary.topTenants.map((item) => <li key={item._id}><span>{item._id || 'Platform'}</span><Tag tone='bad'>{item.count} alerts</Tag></li>)}
                  </ul>
                ) : <Empty>No tenant has alerts.</Empty>}
              </Card>
              <Card title='Live monitors'>
                <ul className='cax-list'>
                  <li><span>Database engine</span><Tag tone='good'>Online</Tag></li>
                  <li><span>SSE broadcast</span><Tag tone='good'>Healthy</Tag></li>
                  <li><span>Mail transport</span><Tag tone='good'>Ready</Tag></li>
                </ul>
              </Card>
            </div>

            <div>
              <Card
                title='Platform logs'
                description='Diagnostic events from every part of the platform. Open one to read all of it.'
                actions={<Button small onClick={loadPlatformHealth} disabled={isHealthLoading}><MdRefresh aria-hidden='true' /> {isHealthLoading ? 'Refreshing...' : 'Refresh'}</Button>}
                flush
              >
                <div className='cax-filters cax-filters-in-card'>
                  <Field label='Severity'>
                    <select value={logFilter.level} onChange={(e) => { const newFilter = { ...logFilter, level: e.target.value, skip: 0 }; setLogFilter(newFilter); fetchLogs(newFilter) }}>
                      <option value=''>All severities</option>
                      <option value='info'>Info</option>
                      <option value='warn'>Warning</option>
                      <option value='error'>Error</option>
                      <option value='critical'>Critical</option>
                    </select>
                  </Field>
                  <Field label='Source'>
                    <select value={logFilter.source} onChange={(e) => { const newFilter = { ...logFilter, source: e.target.value, skip: 0 }; setLogFilter(newFilter); fetchLogs(newFilter) }}>
                      <option value=''>All sources</option>
                      <option value='mongo'>Database (Mongo)</option>
                      <option value='auth'>Authentication</option>
                      <option value='sse'>Real-time (SSE)</option>
                      <option value='api'>API engine</option>
                      <option value='accounting'>Accounting</option>
                      <option value='poller'>Poller service</option>
                    </select>
                  </Field>
                  <Field label='Tenant'>
                    <select value={logFilter.tenant} onChange={(e) => { const newFilter = { ...logFilter, tenant: e.target.value, skip: 0 }; setLogFilter(newFilter); fetchLogs(newFilter) }}>
                      <option value=''>All tenants</option>
                      {snapshot.tenants.map((t) => <option key={t.database} value={t.database}>{t.companyName}</option>)}
                    </select>
                  </Field>
                  {logFilter.tenant && (
                    <Field label='Collection'>
                      <input type='text' placeholder='Collection name' value={logFilter.collection} onChange={(e) => setLogFilter({ ...logFilter, collection: e.target.value })} onBlur={() => fetchLogs({ ...logFilter, skip: 0 })} />
                    </Field>
                  )}
                  <Field label='From'>
                    <input type='date' value={logFilter.fromDate} onChange={(e) => { const newFilter = { ...logFilter, fromDate: e.target.value, skip: 0 }; setLogFilter(newFilter); fetchLogs(newFilter) }} />
                  </Field>
                  <Field label='To'>
                    <input type='date' value={logFilter.toDate} onChange={(e) => { const newFilter = { ...logFilter, toDate: e.target.value, skip: 0 }; setLogFilter(newFilter); fetchLogs(newFilter) }} />
                  </Field>
                  {logFilter.tenant && (
                    <Field label='User ID'>
                      <input type='text' placeholder='User ID' value={logFilter.userId} onChange={(e) => setLogFilter({ ...logFilter, userId: e.target.value })} onBlur={() => fetchLogs({ ...logFilter, skip: 0 })} />
                    </Field>
                  )}
                  <Field label='Device or browser'>
                    <input type='text' placeholder='For example Chrome' value={logFilter.device} onChange={(e) => setLogFilter({ ...logFilter, device: e.target.value })} onBlur={() => fetchLogs({ ...logFilter, skip: 0 })} />
                  </Field>
                  <Field label='Search' hint='Press Enter to search.' wide>
                    <input type='text' placeholder='Messages, address, device, user' value={logFilter.search} onChange={(e) => setLogFilter({ ...logFilter, search: e.target.value })} onKeyDown={(e) => { if (e.key === 'Enter') fetchLogs({ ...logFilter, skip: 0 }) }} />
                  </Field>
                </div>

                {isHealthLoading ? <Loading label='Loading logs' rows={6} />
                  : platformLogs?.logs?.length ? (
                    <>
                      <div className='cax-logs-room'><TableRoom>
                        <table className='ux-table cax-logs'>
                          <thead><tr><th>When</th><th>Level</th><th>Source</th><th>Tenant</th><th>Collection</th><th>User</th><th>Address</th><th>Message</th></tr></thead>
                          <tbody>
                            {platformLogs.logs.map((log) => (
                              <tr key={log._id}>
                                <td data-label='When'><button type='button' className='ux-row-button' onClick={() => setOpenLog(log)}>{formatDateTime(log.timestamp)}</button></td>
                                <td data-label='Level'><Tag tone={LOG_TONES[log.level] || ''}>{log.level}</Tag></td>
                                <td data-label='Source'>{log.source || 'system'}</td>
                                <td data-label='Tenant'>{log.tenant || 'global'}</td>
                                <td data-label='Collection'>{log.collection ? <code className='cax-code'>{log.collection}</code> : '-'}</td>
                                <td data-label='User'>{log.userId || '-'}</td>
                                <td data-label='Address'>{log.env?.ip || '-'}</td>
                                <td data-label='Message' className='cax-log-message'>{log.message}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </TableRoom></div>
                      <Pager
                        label='events'
                        page={Math.floor(logFilter.skip / 100) + 1}
                        pages={Math.max(1, Math.ceil((platformLogs.total || 0) / 100))}
                        from={logFilter.skip + 1}
                        to={Math.min(logFilter.skip + 100, platformLogs.total)}
                        total={platformLogs.total}
                        size={100}
                        sizes={[100]}
                        onPage={(next) => { const newFilter = { ...logFilter, skip: Math.max(0, (next - 1) * 100) }; setLogFilter(newFilter); fetchLogs(newFilter) }}
                        onSize={() => {}}
                      />
                    </>
                  ) : <Empty title='No logs'>No diagnostic logs match the filters.</Empty>}
              </Card>

            </div>

            {openLog ? (
              <SlideOver className='cax-overlay' title={`${formatStatus(openLog.level)} from ${openLog.source || 'system'}`} subtitle={formatDateTime(openLog.timestamp)} onClose={() => setOpenLog(null)}>
                <div className='cax-stack'>
                  <dl className='cax-facts'>
                    <div><dt>Level</dt><dd><Tag tone={LOG_TONES[openLog.level] || ''}>{openLog.level}</Tag></dd></div>
                    <div><dt>Source</dt><dd>{openLog.source || 'system'}</dd></div>
                    <div><dt>Tenant</dt><dd>{openLog.tenant || 'global'}</dd></div>
                    <div><dt>Collection</dt><dd>{openLog.collection || '-'}</dd></div>
                    <div><dt>User</dt><dd>{openLog.userId || '-'}</dd></div>
                    <div><dt>Address</dt><dd>{openLog.env?.ip || '-'}</dd></div>
                    <div className='is-wide'><dt>Device</dt><dd>{openLog.env?.userAgent || '-'}</dd></div>
                  </dl>
                  <Card title='Message'><p className='cax-pre'>{openLog.message}</p></Card>
                  {openLog.metadata || openLog.stack ? <Card title='More detail'><pre className='cax-json'>{openLog.stack || JSON.stringify(openLog.metadata, null, 2)}</pre></Card> : null}
                </div>
              </SlideOver>
            ) : null}
          </div>
        )}

        {activeTab === 'epsilonUsage' && (
          <div className='cax-stack'>
            <div className='cax-stats'>
              <Stat label='Tokens today' value={(epsilonOverview?.today?.totalTokens || 0).toLocaleString()} note={`About ₦${(epsilonOverview?.today?.totalNaira || 0).toLocaleString()} across every workspace`} />
              <Stat label='Tokens this month' value={(epsilonOverview?.month?.totalTokens || 0).toLocaleString()} note={`About ₦${(epsilonOverview?.month?.totalNaira || 0).toLocaleString()} across every workspace`} />
              <Stat
                label='Real margin this month'
                value={`₦${(epsilonOverview?.month?.marginNaira || 0).toLocaleString()}`}
                tone={(epsilonOverview?.month?.marginNaira || 0) < 0 ? 'bad' : ''}
                note={`₦${(epsilonOverview?.month?.totalNaira || 0).toLocaleString()} charged, less the real Anthropic cost of $${(epsilonOverview?.month?.totalUsd || 0).toLocaleString()} (about ₦${(epsilonOverview?.month?.totalNgnEquivalent || 0).toLocaleString()} at ₦${epsilonOverview?.usdToNgn || '-'}/$).${(epsilonOverview?.month?.costCoveredTokens || 0) < (epsilonOverview?.month?.totalTokens || 0) ? ' Some tokens predate cost tracking and are left out, so this is a floor and not the exact figure.' : ''}`}
              />
              <Stat label='Active tenants (30 days)' value={epsilonOverview?.topTenants?.length || 0} note='Workspaces that have sent Epsilon at least one message' />
              <Stat label='Active users (30 days)' value={epsilonOverview?.topUsers?.length || 0} note='Employees that have sent Epsilon at least one message' />
            </div>

            {renderSettingsPointer('The Epsilon seat price and token price are set in Settings > Pricing.', 'pricing')}

            <div className='cax-two'>
              <Card title='Top tenants (last 30 days)' description='Open a tenant for the per-user breakdown and chart.' flush actions={<Button small onClick={loadEpsilonOverview}><MdRefresh aria-hidden='true' /> Refresh usage</Button>}>
                {epsilonOverview?.topTenants?.length ? (
                  <Paged rows={epsilonOverview.topTenants} label='tenants' size={10} sizes={[20, 50]}>{(page) => (
                    <table className='ux-table'>
                      <thead><tr><th>Tenant</th><th className='is-number'>Tokens</th><th className='is-number'>About (₦)</th></tr></thead>
                      <tbody>
                        {page.map((row) => (
                          <tr key={row.database}>
                            <td data-label='Tenant'><button type='button' className='ux-row-button' onClick={() => { setActiveTab('tenants'); loadTenantDetails(row.database); }}>{row.companyName}</button></td>
                            <td data-label='Tokens' className='is-number'>{row.totalTokens.toLocaleString()}</td>
                            <td data-label='About (₦)' className='is-number'>₦{row.totalNaira.toLocaleString()}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  )}</Paged>
                ) : <Empty title='No usage yet'>No Epsilon usage recorded in the last 30 days.</Empty>}
              </Card>

              <Card title='Top users (last 30 days)' flush>
                {epsilonOverview?.topUsers?.length ? (
                  <Paged rows={epsilonOverview.topUsers} label='users' size={10} sizes={[20, 50]}>{(page) => (
                    <table className='ux-table'>
                      <thead><tr><th>User</th><th>Tenant</th><th className='is-number'>Tokens</th></tr></thead>
                      <tbody>
                        {page.map((row) => (
                          <tr key={`${row.database}:${row.userEmail}`}>
                            <td data-label='User'>{row.userEmail}</td>
                            <td data-label='Tenant'>{row.companyName}</td>
                            <td data-label='Tokens' className='is-number'>{row.totalTokens.toLocaleString()}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  )}</Paged>
                ) : <Empty title='No user activity yet' />}
              </Card>
            </div>

            <Card
              title={`Models used (last ${answerFilter.days} days)`}
              description='Every answer Epsilon gave, by the model behind it. Instant answers come from the built-in replies and use no model. People asking only ever see Epsilon.'
              flush
              actions={<Button small onClick={() => loadAnswerLog()} disabled={answerLog.status === 'loading'}><MdRefresh aria-hidden='true' /> Refresh answers</Button>}
            >
              {answerLog.status === 'failed' && !answerLog.data ? (
                <LoadFailed onRetry={() => loadAnswerLog()}>The answer log could not be loaded.</LoadFailed>
              ) : !answerLog.data ? (
                <Loading label='Loading models used' rows={3} />
              ) : answerLog.data.byModel?.length ? (
                <TableRoom>
                  <table className='ux-table'>
                    <thead><tr><th>Model</th><th>Answered by</th><th className='is-number'>Answers</th><th className='is-number'>Tokens</th><th className='is-number'>Charged (₦)</th></tr></thead>
                    <tbody>
                      {answerLog.data.byModel.map((row) => (
                        <tr key={`${row.route}:${row.model}`}>
                          <td data-label='Model'>{row.model ? <code className='cax-code'>{row.model}</code> : 'No model'}</td>
                          <td data-label='Answered by'><Tag tone={ANSWER_ROUTE_TONES[row.route] || ''}>{ANSWER_ROUTE_LABELS[row.route] || row.route}</Tag></td>
                          <td data-label='Answers' className='is-number'>{row.answers.toLocaleString()}</td>
                          <td data-label='Tokens' className='is-number'>{(row.totalTokens || 0).toLocaleString()}</td>
                          <td data-label='Charged (₦)' className='is-number'>₦{(row.totalNaira || 0).toLocaleString()}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </TableRoom>
              ) : <Empty title='No answers yet'>Epsilon has not answered anything in this period.</Empty>}
            </Card>

            <Card title='Questions answered' description='Open a row for the full question, the start of the reply and the tools it used.' flush>
              <div className='cax-filters cax-filters-in-card'>
                <SearchBox label='Search question, user or workspace' value={answerFilter.search} onChange={(event) => setAnswerFilter({ ...answerFilter, search: event.target.value })} onKeyDown={(event) => { if (event.key === 'Enter') changeAnswerFilter({ search: answerFilter.search }) }} />
                <Field label='Period'>
                  <select value={answerFilter.days} onChange={(event) => changeAnswerFilter({ days: Number(event.target.value) })}>
                    {[1, 7, 30, 90, 365].map((d) => <option key={d} value={d}>{d === 1 ? 'Last 24 hours' : `Last ${d} days`}</option>)}
                  </select>
                </Field>
                <Field label='Answered by'>
                  <select value={answerFilter.route} onChange={(event) => changeAnswerFilter({ route: event.target.value })}>
                    <option value=''>Any</option>
                    {Object.entries(ANSWER_ROUTE_LABELS).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
                  </select>
                </Field>
                <Field label='Model'>
                  <select value={answerFilter.model} onChange={(event) => changeAnswerFilter({ model: event.target.value })}>
                    <option value=''>Any</option>
                    {[...new Set((answerLog.data?.byModel || []).map((row) => row.model).filter(Boolean))].map((m) => <option key={m} value={m}>{m}</option>)}
                  </select>
                </Field>
                <Button small onClick={() => changeAnswerFilter({ search: answerFilter.search })}>Search answers</Button>
              </div>
              {answerLog.status === 'failed' && !answerLog.data ? (
                <LoadFailed onRetry={() => loadAnswerLog()}>The answer log could not be loaded.</LoadFailed>
              ) : !answerLog.data || (answerLog.status === 'loading' && !answerLog.data.rows?.length) ? (
                <Loading label='Loading questions' rows={5} />
              ) : answerLog.data.rows?.length ? (
                <>
                  <TableRoom>
                    <table className='ux-table'>
                      <thead><tr><th>When</th><th>Workspace</th><th>User</th><th>Question</th><th>Answered by</th><th>Model</th><th className='is-number'>Tokens</th></tr></thead>
                      <tbody>
                        {answerLog.data.rows.map((row) => (
                          <tr key={row.requestId || `${row.database}:${row.createdAt}`}>
                            <td data-label='When'><button type='button' className='ux-row-button' onClick={() => setOpenAnswer(row)}>{formatDateTime(row.createdAt)}</button></td>
                            <td data-label='Workspace'>{row.companyName} ({row.database})</td>
                            <td data-label='User'>{row.userEmail || '-'}</td>
                            <td data-label='Question' className='cax-log-message'>{row.question}</td>
                            <td data-label='Answered by'><Tag tone={ANSWER_ROUTE_TONES[row.route] || ''}>{ANSWER_ROUTE_LABELS[row.route] || row.route}</Tag></td>
                            <td data-label='Model'>{row.models?.length ? row.models.join(', ') : 'No model'}</td>
                            <td data-label='Tokens' className='is-number'>{(row.totalTokens || 0).toLocaleString()}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </TableRoom>
                  <Pager
                    label='answers'
                    page={answerLog.data.page}
                    pages={Math.max(1, Math.ceil(answerLog.data.total / answerLog.data.pageSize))}
                    from={(answerLog.data.page - 1) * answerLog.data.pageSize + 1}
                    to={Math.min(answerLog.data.page * answerLog.data.pageSize, answerLog.data.total)}
                    total={answerLog.data.total}
                    size={answerFilter.pageSize}
                    sizes={[25, 50, 100]}
                    busy={answerLog.status === 'loading'}
                    onPage={(next) => changeAnswerFilter({ page: next })}
                    onSize={(size) => changeAnswerFilter({ pageSize: size })}
                  />
                </>
              ) : <Empty title='No matching answers'>Nothing matches these filters. Widen the period or clear the search.</Empty>}
            </Card>

            {openAnswer ? (
              <SlideOver className='cax-overlay' title={`Answer for ${openAnswer.userEmail || 'a user'}`} subtitle={formatDateTime(openAnswer.createdAt)} onClose={() => setOpenAnswer(null)}>
                <div className='cax-stack'>
                  <dl className='cax-facts'>
                    <div><dt>Workspace</dt><dd>{openAnswer.companyName} ({openAnswer.database})</dd></div>
                    <div><dt>Answered by</dt><dd><Tag tone={ANSWER_ROUTE_TONES[openAnswer.route] || ''}>{ANSWER_ROUTE_LABELS[openAnswer.route] || openAnswer.route}</Tag></dd></div>
                    <div><dt>Model</dt><dd>{openAnswer.models?.length ? openAnswer.models.join(', ') : 'No model'}</dd></div>
                    <div><dt>Provider</dt><dd>{openAnswer.provider || '-'}</dd></div>
                    <div><dt>Tokens</dt><dd>{(openAnswer.totalTokens || 0).toLocaleString()}</dd></div>
                    <div><dt>Charged</dt><dd>₦{(openAnswer.naira || 0).toLocaleString()}</dd></div>
                    <div className='is-wide'><dt>Tools used</dt><dd>{openAnswer.tools?.length ? openAnswer.tools.join(', ') : 'None'}</dd></div>
                  </dl>
                  <Card title='Question'><p className='cax-pre'>{openAnswer.question}</p></Card>
                  <Card title='Start of the reply'><p className='cax-pre'>{openAnswer.answer || '-'}</p></Card>
                </div>
              </SlideOver>
            ) : null}

            <div className='cax-two'>
              <Card title='Create an Epsilon subscription' description='A free grant that skips Paystack, the same as the manual subscription and offline license forms. Set seats to 0 to revoke.'>
                <form onSubmit={handleCreateEpsilonSubscription}>
                  <div className='cax-filters'>
                    <Field label='Tenant' wide>
                      <select name='database' value={epsilonSubForm.database} onChange={handleEpsilonSubField}>
                        <option value=''>Select tenant</option>
                        {snapshot.tenants.map((tenant) => (
                          <option key={tenant.database} value={tenant.database}>{tenant.companyName} ({tenant.database})</option>
                        ))}
                      </select>
                    </Field>
                    <Field label='Seats'>
                      <input type='number' min='0' name='seats' value={twoDp(epsilonSubForm.seats)} onChange={handleEpsilonSubField} />
                    </Field>
                  </div>
                  <div className='cax-form-actions'>
                    <Button variant='primary' type='submit' disabled={isCreatingEpsilonSub}>
                      {isCreatingEpsilonSub ? 'Processing...' : 'Create Epsilon subscription'}
                    </Button>
                  </div>
                </form>
              </Card>

              <Card
                title='Give an employee Epsilon access'
                description="Skips Team Access. Use it when a tenant's own super admin needs a seat now: they cannot edit their own profile from Settings, so a seat granted above cannot reach them. The rate limit reset uses the same tenant and email. Only platform operators can do this, since a workspace admin resetting their own limit would defeat the point of having one."
              >
                <form onSubmit={handleGrantEmployeeEpsilonAccess}>
                  <div className='cax-filters'>
                    <Field label='Tenant'>
                      <select name='database' value={epsilonEmployeeGrantForm.database} onChange={handleEpsilonEmployeeGrantField}>
                        <option value=''>Select tenant</option>
                        {snapshot.tenants.map((tenant) => (
                          <option key={tenant.database} value={tenant.database}>{tenant.companyName} ({tenant.database})</option>
                        ))}
                      </select>
                    </Field>
                    <Field label='Employee email'>
                      <input type='email' name='emailid' value={epsilonEmployeeGrantForm.emailid} onChange={handleEpsilonEmployeeGrantField} placeholder='admin@company.com' />
                    </Field>
                  </div>
                  <div className='cax-form-actions'>
                    <Button variant='primary' type='submit' disabled={isGrantingEmployeeAccess}>
                      {isGrantingEmployeeAccess ? 'Granting...' : 'Give Epsilon access'}
                    </Button>
                    <Button
                      onClick={() => handleResetEmployeeRateLimit(epsilonEmployeeGrantForm.database, epsilonEmployeeGrantForm.emailid.trim())}
                      disabled={!!isResettingEmployeeRateLimit}
                    >
                      {isResettingEmployeeRateLimit ? 'Resetting...' : 'Reset their rate limit now'}
                    </Button>
                  </div>
                </form>
              </Card>
            </div>

            <Card
              title='Real cost and margin tracking'
              description="What Epsilon really costs from Anthropic, against the token price charged. The gap is the real margin shown above. Anthropic's rates and the exchange rate drift and are not fetched automatically, so keep these current yourself."
            >
              <div className='cax-stack'>
                <div className='cax-filters'>
                  <Field label='Exchange rate (₦ per $1)'>
                    <input
                      type='number'
                      min='0'
                      value={twoDp(globalSettingsForm.epsilonUsdToNgn)}
                      onChange={(e) => setGlobalSettingsForm({ ...globalSettingsForm, epsilonUsdToNgn: Number(e.target.value) })}
                    />
                  </Field>
                  <Field label='Fast model' hint='Tried first. Moves up only when a tool call is needed.'>
                    <input
                      type='text'
                      value={globalSettingsForm.epsilonFastModel}
                      onChange={(e) => setGlobalSettingsForm({ ...globalSettingsForm, epsilonFastModel: e.target.value })}
                      placeholder='claude-haiku-4-5-20251001'
                    />
                  </Field>
                  <Field label='Fast model routing'>
                    <select
                      value={globalSettingsForm.epsilonFastModelEnabled ? 'enabled' : 'disabled'}
                      onChange={(e) => setGlobalSettingsForm({ ...globalSettingsForm, epsilonFastModelEnabled: e.target.value === 'enabled' })}
                    >
                      <option value='enabled'>Enabled</option>
                      <option value='disabled'>Disabled (Sonnet only)</option>
                    </select>
                  </Field>
                </div>
                {Object.entries(globalSettingsForm.epsilonModelRatesUsd || {}).map(([modelId, rates]) => (
                  <fieldset className='cax-group' key={modelId}>
                    <legend>{modelId} <span className='ux-note'>USD per 1,000,000 tokens</span></legend>
                    <div className='cax-filters'>
                      {['inputPerM', 'outputPerM', 'cacheWritePerM', 'cacheReadPerM'].map((field) => (
                        <Field key={field} label={field.replace('PerM', '')}>
                          <input
                            type='number'
                            min='0'
                            step='0.01'
                            value={twoDp(rates[field])}
                            onChange={(e) => setGlobalSettingsForm({
                              ...globalSettingsForm,
                              epsilonModelRatesUsd: {
                                ...globalSettingsForm.epsilonModelRatesUsd,
                                [modelId]: { ...rates, [field]: Number(e.target.value) },
                              },
                            })}
                          />
                        </Field>
                      ))}
                    </div>
                  </fieldset>
                ))}
              </div>
              <div className='cax-form-actions'>
                <Button variant='primary' onClick={handleUpdateGlobalSettings} disabled={isBusy}>
                  {isBusy ? 'Saving...' : 'Save cost tracking'}
                </Button>
              </div>
            </Card>
          </div>
        )}

        {activeTab === 'connectivity' && (
          <div className='cax-stack'>
            <Card
              title='Connected tenants'
              description='Workspaces with people signed in right now. Open one to see who.'
              actions={<Button small onClick={loadSessions} disabled={isSessionsLoading}><MdRefresh aria-hidden='true' /> {isSessionsLoading ? 'Checking...' : 'Refresh'}</Button>}
              flush
            >
              {isSessionsLoading && !sessionsData.activeSessions.length ? <Loading label='Checking connections' rows={4} />
                : sessionsData.activeSessions.length === 0 ? <Empty title='Nobody is connected'>No active connections right now.</Empty>
                  : (
                    <Paged rows={tenantConnectionGroups} label='tenants' size={20}>{(page) => (
                      <table className='ux-table'>
                        <thead><tr><th>Tenant</th><th>Database</th><th className='is-number'>Signed in</th><th>Latest activity</th></tr></thead>
                        <tbody>
                          {page.map(([db, users]) => {
                            const tenantInfo = snapshot.tenants.find((t) => t.database === db)
                            const latest = users.reduce((most, u) => Math.max(most, Number(new Date(u.lastActivityAt || 0)) || 0), 0)
                            return (
                              <tr key={db}>
                                <td data-label='Tenant'><button type='button' className='ux-row-button' onClick={() => setOpenConnection(db)}>{tenantInfo?.companyName || db}</button></td>
                                <td data-label='Database'>{db}</td>
                                <td data-label='Signed in' className='is-number'><Tag tone='good'>{users.length} active</Tag></td>
                                <td data-label='Latest activity'>{formatDateTime(latest)}</td>
                              </tr>
                            )
                          })}
                        </tbody>
                      </table>
                    )}</Paged>
                  )}
            </Card>

            {openConnection ? (() => {
              const group = tenantConnectionGroups.find(([db]) => db === openConnection)
              const users = group ? group[1] : []
              const tenantInfo = snapshot.tenants.find((t) => t.database === openConnection)
              return (
                <SlideOver className='cax-overlay' wide title={tenantInfo?.companyName || openConnection} subtitle={`${openConnection}, ${users.length} signed in`} onClose={() => setOpenConnection('')}>
                  {users.length ? (
                    <Paged rows={users} label='people' size={20}>{(page) => (
                      <table className='ux-table'>
                        <thead><tr><th>Person</th><th>User ID</th><th>Address</th><th>Last activity</th></tr></thead>
                        <tbody>
                          {page.map((u) => (
                            <tr key={u._id}>
                              <td data-label='Person'>{u.userName || '--'}</td>
                              <td data-label='User ID'>{u.userId}</td>
                              <td data-label='Address'>{u.ip || '--'}</td>
                              <td data-label='Last activity'>{formatDateTime(u.lastActivityAt)}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    )}</Paged>
                  ) : <Empty>Nobody from this tenant is signed in now.</Empty>}
                </SlideOver>
              )
            })() : null}
          </div>
        )}

        {activeTab === 'support' && (
          <div className='cax-stack'>
            <Card
              title='Visitor enquiries'
              description="Open an enquiry to read the conversation and reply. Replies are logged and sent to the visitor's email address at once."
              flush
              actions={<Button small onClick={loadEnquiries} disabled={isBusy}><MdRefresh aria-hidden='true' /> {isBusy ? 'Refreshing...' : 'Refresh enquiries'}</Button>}
            >
              {enquiries.length ? (
                <Paged rows={enquiries} label='enquiries' size={20} sizes={[50]} keepAs='ca-enquiries'>{(page) => (
                  <table className='ux-table'>
                    <thead><tr><th>From</th><th>Email</th><th>Subject</th><th>Status</th><th className='is-number'>Unread</th><th>Received</th></tr></thead>
                    <tbody>
                      {page.map((enq) => {
                        const unread = getUnreadCount(enq)
                        return (
                          <tr key={enq._id} className={`${selectedEnquiry?._id === enq._id ? 'is-selected' : ''} ${unread ? 'cax-unread' : ''}`}>
                            <td data-label='From'><button type='button' className='ux-row-button' onClick={() => openEnquiry(enq)}>{enq.name}</button></td>
                            <td data-label='Email'>{enq.email}</td>
                            <td data-label='Subject'>{enq.subject}</td>
                            <td data-label='Status'><StatusTag value={enq.status} /></td>
                            <td data-label='Unread' className='is-number'>{unread ? <Tag tone='warn'>{unread}</Tag> : '0'}</td>
                            <td data-label='Received'>{formatDateTime(enq.createdAt)}</td>
                          </tr>
                        )
                      })}
                    </tbody>
                  </table>
                )}</Paged>
              ) : <Empty title='No enquiries found'>Messages sent from the website contact form show here.</Empty>}
            </Card>

            {selectedEnquiry ? (
              <SlideOver
                wide
                className='cax-overlay cax-chat-panel'
                title={selectedEnquiry.subject}
                subtitle={`From ${selectedEnquiry.name} (${selectedEnquiry.email})`}
                onClose={() => setSelectedEnquiry(null)}
                footer={(
                  <form
                    className='cax-reply'
                    onSubmit={(e) => { e.preventDefault(); handleSendReply() }}
                  >
                    <Field label='Reply' hint='The visitor receives this by email.'>
                      <textarea rows={3} placeholder='Type your reply here' value={replyText} onChange={(e) => setReplyText(e.target.value)} />
                    </Field>
                    <div className='cax-form-actions'>
                      <Button variant='primary' type='submit' disabled={isBusy || !replyText.trim()}>{isBusy ? 'Sending...' : 'Send reply'}</Button>
                      <Button onClick={refreshSelectedEnquiry} disabled={isBusy}><MdRefresh aria-hidden='true' /> Refresh conversation</Button>
                    </div>
                  </form>
                )}
              >
                <div className='cax-stack'>
                  <dl className='cax-facts'>
                    <div><dt>Received</dt><dd>{formatDateTime(selectedEnquiry.createdAt)}</dd></div>
                    <div><dt>Status</dt><dd><StatusTag value={selectedEnquiry.status} /></dd></div>
                    {selectedEnquiry.tenant ? <div><dt>Source tenant</dt><dd>{selectedEnquiry.tenant}</dd></div> : null}
                    {selectedEnquiry.visitorUserEmail && selectedEnquiry.visitorUserEmail !== selectedEnquiry.email
                      ? <div><dt>Visitor account email</dt><dd>{selectedEnquiry.visitorUserEmail}</dd></div> : null}
                  </dl>

                  <div className='cax-chat'>
                    <div className='cax-msg is-visitor'>
                      <p>{selectedEnquiry.message}</p>
                      <span>{formatDateTime(selectedEnquiry.createdAt)} · {selectedEnquiry.name}</span>
                    </div>
                    {selectedEnquiry.replies?.map((reply, idx) => {
                      const isVisitorReply = reply.repliedBy === 'visitor' || reply.source === 'email-reply'
                      return (
                        <div key={idx} className={`cax-msg ${isVisitorReply ? 'is-visitor' : 'is-admin'}`}>
                          <p>{reply.message}</p>
                          <span>
                            {formatDateTime(reply.repliedAt)}
                            {' · '}
                            {isVisitorReply
                              ? `${reply.fromName || reply.from || selectedEnquiry.name} (via email)`
                              : `Admin${reply.repliedBy ? `: ${reply.repliedBy}` : ''}`}
                          </span>
                        </div>
                      )
                    })}
                    <div ref={chatBottomRef} />
                  </div>
                </div>
              </SlideOver>
            ) : null}
          </div>
        )}
      </main>
    </div>
  )
}

// Every screen here asks its questions through the same dialog.
const CentralAdminRoot = () => (
  <>
    <CentralAdminApp />
    <ConfirmHost />
  </>
)

export default CentralAdminRoot
