import { useEffect, useState, useContext, useRef } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import ContextProvider from '../../Resources/ContextProvider'
import { fitsIndustry } from '../Shared/industryFit'
import { settingsNote, setupOf } from '../Shared/industryWords'
import { leadWith } from '../Shared/industryLayout'
import IndustrySetup from './IndustrySetup'
import { IoBriefcase, IoBusiness, IoCalculator, IoCard, IoCart, IoCheckmarkDone, IoCube, IoInformationCircle, IoWallet, IoLink, IoOptions, IoPeople, IoPersonRemove, IoPricetags, IoReceipt, IoRefresh, IoServer, IoShieldCheckmark, IoTime, IoTrash } from 'react-icons/io5'
import { Button, Card, ConfirmPassword, Dialog, Empty, Field, Notice, Paged, SectionHead, Tabs, Toast } from '../Shared/ui/kit'
import AccountingLinks from './AccountingLinks'
import ApprovalRules from './ApprovalRules'
import { MODULE_NAMES, describeApprovalChanges } from '../../Resources/approvalWorkflow'
import StockControlSettings from './StockControlSettings'
import ReceiptSettings from './ReceiptSettings'
import CustomerCreditSettings from './CustomerCreditSettings'
import StaffDebtSettings from './StaffDebtSettings'
import VatSettings from './VatSettings'
import PurchaseSettings from './PurchaseSettings'
import { useStaffDebt } from '../Shared/staffDebt'
import BillingSettingsPanel from './BillingSettingsPanel'
import ChangeHistory from './ChangeHistory'
import CompanyProfile from './CompanyProfile'
import DesktopLicensePanel from './DesktopLicensePanel'
import EpsilonBillingCard from './EpsilonBillingCard'
import GeneralConfig from './GeneralConfig'
import { ProfilePanel, TeamList } from './TeamAccess'
import TwoStepSettings from './TwoStepSettings'
import { uploadCompanyFile } from '../../Resources/ClientServerAPIConn/API/fileCrudApi'
import heic2any from 'heic2any'
import { MODULE_PAGES, openablePages } from '../Shared/modulePages'
import LicenseExpired from '../LandingPage/LicenseExpired'
import { passwordProblem } from '../../Resources/passwordRule'
import { soldFrom, withSwitches } from '../../Resources/locations'
import { usePrefill } from '../Shared/Guide/prefill'
// After the kit, whose styles it adjusts.
import './Settings.css'

const isAdminProfile = (profile) => profile?.status === 'admin' || profile?.access === 'admin'
const sameEmail = (a, b) => String(a || '').trim().toLowerCase() === String(b || '').trim().toLowerCase()

// Mirrors the server default in wageserver/UserModule/SettingsModule/settings.js
// so the UI doesn't flash a "disabled" state before the real doc loads.
const DEFAULT_POS_RECONCILIATION_CONFIG = {
    name: 'posReconciliation',
    desc: 'POS Reconciliation',
    enabled: true,
    locations: ['bar1', 'vip', 'kitchen'],
}

// How long backlog access lasts before it ends by itself, unless the
// workspace sets otherwise. Mirrors wageserver UserModule/Users/backlogAccess.js.
const DEFAULT_BACKLOG_HOURS = 24

const DEFAULT_APPROVAL_CONFIG = {
    name: 'approvalConfig',
    desc: 'Approval Configuration',
    modules: {
        sales: { finalLevel: 1, type: 'rank', approverIds: { 'emailid': { rank: 1, sections: ['all'] }} },
        accommodation: { finalLevel: 1, type: 'rank', approverIds: { 'emailid': { rank: 1, sections: ['all'] }} },
        purchase: { finalLevel: 1, type: 'rank', approverIds: { 'emailid': { rank: 1, sections: ['all'] }} },
        expense: { finalLevel: 1, type: 'rank', approverIds: { 'emailid': { rank: 1, sections: ['all'] }} },
        attendance: { finalLevel: 0, type: 'rank', approverIds: { 'emailid': { rank: 0, sections: ['all'] }} },
        inventory: { finalLevel: 1, type: 'rank', approverIds: { 'emailid': { rank: 1, sections: ['all'] }} },
    },
}

// The Settings sections a workspace keeps while its subscription is expired:
// the account itself, not the business configuration.
const PAUSED_VIEWS = ['employees', 'billing', 'company', 'about']

const Settings = () => {
    const { storePath, company, companyRecord,
        settings, getSettings, server, fetchServer,
        setChangingSettings, colSettings, DBProfiles, setDBProfiles, fetchDBProfiles,
        profiles, centralCompany,
        employees, getEmployees, dashList, fetchProfiles,
        chartOfAccounts, getChartOfAccounts, enabledModules,
        setAlert, setAlertState, setAlertTimeout, subscriptionState
    } = useContext(ContextProvider)
    // After expiry only the account sections open (PAUSED_VIEWS); the server
    // refuses the routes behind the others (wageserver InitializeApp.js).
    const workspacePaused = !!subscriptionState?.isSuspended

    const Navigate = useNavigate()
    // Electron desktop build only, the installed app's own version, shown
    // in the About panel so the user always has a straightforward way to
    // see what they're running (e.g. before reporting an issue).
    const [appVersion, setAppVersion] = useState('')
    useEffect(() => {
        window.electronAPI?.getAppVersion?.().then((v) => setAppVersion(v || '')).catch(() => {})
    }, [])

    // Epsilon AI seat entitlement, a paid, per-seat add-on tracked
    // separately from enabledModules (see the Epsilon plan/moduleCatalog.js);
    // fetched here purely to render "X of Y seats used" and to disable the
    // per-employee toggle below once every purchased/granted seat is spoken
    // for. Never fetched on the Electron build, epsilonBilling's routes
    // aren't even registered on that backend.
    const [epsilonSeatInfo, setEpsilonSeatInfo] = useState({ epsilonSeats: 0, usedSeats: 0, priceNaira: 0 })
    // Session-scoped cache (survives a page refresh within the same tab,
    // unlike a plain JS variable), same useCache opt-in pattern as the
    // App.js context fetches: default false means every existing call site
    // (right after granting/revoking an employee's AI access) keeps getting
    // genuinely fresh seat counts, never a stale cached number.
    const fetchEpsilonSeatInfo = async (cmp_val, useCache = false) => {
        if (window.electronAPI?.isElectron) return
        const cacheKey = `settings-epsilon-seat-info-${cmp_val}`
        if (useCache) {
            try {
                const raw = window.sessionStorage.getItem(cacheKey)
                if (raw) {
                    const { data, ts } = JSON.parse(raw)
                    if (Date.now() - ts < 5 * 60 * 1000) {
                        setEpsilonSeatInfo(data)
                        return
                    }
                }
            } catch (e) {
                // sessionStorage is a best-effort cache, fall through to a live fetch
            }
        }
        const resp = await fetchServer('GET', {}, 'billing/epsilon/seat-info', server)
        if (resp && !resp.err && resp.ok) {
            const data = {
                epsilonSeats: Number(resp.epsilonSeats || 0),
                usedSeats: Number(resp.usedSeats || 0),
                priceNaira: Number(resp.priceNaira || 0),
            }
            setEpsilonSeatInfo(data)
            try {
                window.sessionStorage.setItem(cacheKey, JSON.stringify({ data, ts: Date.now() }))
            } catch (e) {
                // best-effort, quota exceeded or private-mode storage block
            }
        }
    }

    const [colname, setColname] = useState('')
    const [writeStatus, setWriteStatus] = useState('Add')
    const [editCol, setEditCol] = useState(null)
    const [saveStatus, setSaveStatus] = useState('')
    // Setting someone's password, making someone an admin or resetting their
    // two-step sign-in needs your own password, checked on the server. It
    // answers 428 until it has it; this prompt asks and the call is resent.
    const [ownPasswordPrompt, setOwnPasswordPrompt] = useState(null) // { message, resolve }
    const [ownPasswordValue, setOwnPasswordValue] = useState('')
    const askOwnPassword = (message) => new Promise((resolve) => {
        setOwnPasswordValue('')
        setOwnPasswordPrompt({ message, resolve })
    })
    const closeOwnPasswordPrompt = (value) => {
        if (ownPasswordPrompt) ownPasswordPrompt.resolve(value)
        setOwnPasswordPrompt(null)
        setOwnPasswordValue('')
    }
    const callWithOwnPassword = async (body, endpoint) => {
        let resp = await fetchServer('POST', body, endpoint, server)
        for (let tries = 0; tries < 3 && resp?.status === 428 && resp?.code === 'STEP_UP_REQUIRED'; tries += 1) {
            const actorPassword = await askOwnPassword(resp.mess)
            if (!actorPassword) return { err: true, mess: 'Not saved: your password is needed to confirm.' }
            resp = await fetchServer('POST', { ...body, actorPassword }, endpoint, server)
        }
        return resp
    }
    const resetTwoStepFor = async (emailid) => {
        setSaveStatus('Resetting two-step sign-in...')
        const resp = await callWithOwnPassword({ emailid }, 'resetUserTwoStep')
        setSaveStatus(resp.err ? (resp.mess || 'Could not reset two-step sign-in.') : 'Two-step sign-in reset. They set it up again at their next sign-in.')
        if (!resp.err) fetchDBProfiles(company, companyRecord, false)
        setTimeout(() => setSaveStatus(''), 5000)
    }
    const [currentView, setCurrentView] = useState('employees')
    // The Approval Rules card to scroll to when Team Access links there.
    const [approvalFocus, setApprovalFocus] = useState(null) // { module, who, at } from Team Access
    const [companyProfile, setCompanyProfile] = useState(null)
    const [uoms, setUoms] = useState([])
    const [categories, setCategories] = useState([])
    const [wrhs, setWrhs] = useState([])
    const [paymentMethods, setPaymentMethods] = useState([])
    const [posSettings, setPosSettings] = useState([])
    const [settingGroups, setSettingGroups] = useState([])
    const [selectedCategories, setSelectedCategories] = useState([])
    const [selectedPaymentMethods, setSelectedPaymentMethods] = useState([])
    const [selectedEmployee, setSelectedEmployee] = useState(null)
    const [currentSetting, setCurrentSetting] = useState(null)
    const [billingTab, setBillingTab] = useState('billing')
    // Bumped by the Refresh button, used as BillingSettingsPanel/
    // EpsilonBillingCard's `key`, so React remounts whichever is active and
    // its own internal fetch effect runs fresh, without touching either
    // child component's own fetch logic.
    const [billingRefreshKey, setBillingRefreshKey] = useState(0)
    const [approvalConfig, setApprovalConfig] = useState(DEFAULT_APPROVAL_CONFIG)
    const [posReconciliationConfig, setPosReconciliationConfig] = useState(DEFAULT_POS_RECONCILIATION_CONFIG)
    const [backlogHours, setBacklogHours] = useState(DEFAULT_BACKLOG_HOURS)
    const [backlogHoursDraft, setBacklogHoursDraft] = useState(String(DEFAULT_BACKLOG_HOURS))
    const [propState, setPropState] = useState('new')
    const [curPropSet, setCurPropSet] = useState(null)
    // The slide-over panel that is open, 'login' or 'item', and the form as
    // it was when opened, to tell whether anything on it has changed.
    const [panel, setPanel] = useState(null)
    const [opened, setOpened] = useState('')
    const [discarding, setDiscarding] = useState(false)
    // Team Access: search and order the logins.
    const [teamQuery, setTeamQuery] = useState('')
    const [teamSort, setTeamSort] = useState('name-asc')
    // Active means the login can sign in. Opens on active, so blocked and
    // dismissed logins stay out of the way unless asked for.
    const [teamStatus, setTeamStatus] = useState('active')
    // What the server took off Approval Rules after a change to someone's
    // access, shown until read (wageserver Approvals/approverPrune.js).
    const [approvalReport, setApprovalReport] = useState(null)
    const reportApprovalChanges = (list) => {
        const lines = (list || []).flatMap(({ who, changes }) => describeApprovalChanges(changes, who))
        if (lines.length) setApprovalReport(lines)
    }
    const [currentProfiles, setCurrentProfiles] = useState([])
    const [deleteCount, setDeleteCount] = useState(0)
    const [accountingMappings, setAccountingMappings] = useState(null)
    const [isAccountingLoading, setIsAccountingLoading] = useState(false)
    const [isAccountingSaving, setIsAccountingSaving] = useState(false)

    const defaultWarehouse = {
        name: '',
        purchase: false,
        productCategories: [],
        paymentMethods: []
    }
    const defaultUom = {
        code: '',
        name: '',
        base: '',
        multiple: '',
        type: ''
    }
    const defaultCategories = {
        name: '',
        code: '',
        type: ''
    }
    const defaultPaymentMethods = {
        i_d: '',
        name: '',
        type: '',
        account: '',
        // Which modules this payment method is available for, replaces the
        // old isSalesAccount/isExpenseAccount booleans with a real per-module
        // assignment so, e.g., a bank account used only for rent collection
        // doesn't also show up as a Product Sales checkout option.
        modules: [],
        // Whether Purchase/Expenses/Vendor payments from this account are
        // allowed to go through even if the account's GL balance can't
        // cover them. Defaults to true (unrestricted) to match today's
        // actual behavior, no balance check exists until an admin
        // explicitly turns this off for a specific account. Journal
        // postings never consult this field at all.
        allowOverdraft: true,
    }
    const PAYMENT_METHOD_MODULES = [
        { value: 'productSales', label: 'Product Sales' },
        { value: 'accommodationSales', label: 'Accommodation Sales' },
        { value: 'rentalSales', label: 'Rental Sales' },
        { value: 'purchase', label: 'Purchase' },
        { value: 'expense', label: 'Expense' },
    ]
    const defaultPosSettings = {
        name: '',
        type: '',
        size: '',
        capacity: '',
        active: false,
        useMarkUp: false,
        sessHour: '',
        printPaymentReceipt: false,
        printKitchenReceipt: false,
        printBarReceipt: false,
        printCustomerOrder: false,
        automateOrderDelivery: false,
        automateKitchenDelivery: false,
    }
    const [loginDetails, setLoginDetails] = useState({
        email: '',
        password: '',
        permissions: [],
        enableLogin: false,
        enableDebtRecovery: false,
        aiAccess: false,
        accessLevel: 'user',
        defaultModule: ''
    })

    const [sessionPeriods, setSessionPeriods] = useState([])
    const postingAccounts = (chartOfAccounts || [])
        .flatMap((section) => (section?.accounts || []).map((account) => ({ ...account, sectionName: account.sectionName || section.name })))
        .filter((account) => {
            const headerType = String(account?.['header-type'] || '').toLowerCase()
            return !['header', 'sub-header'].includes(headerType)
        })
        .sort((first, second) => Number(first?.['g/l code'] || 0) - Number(second?.['g/l code'] || 0))
    // Only modules this tenant actually has enabled can be granted to an
    // employee, an admin can't hand out access to something the workspace
    // itself hasn't purchased.
    const modulePermissions = dashList.filter((moduleKey) => (enabledModules || dashList).includes(moduleKey))
    const [salesPostsPermissions, setSalesPostsPermissions] = useState([])
    const [deliveryPostsPermissions, setDeliveryPostsPermissions] = useState([])
    const [posAdminPermissions, setPosAdminPermissions] = useState([])
    const editDeletePermissions = [
        'edit_employees', 'enable_employee_debt_recovery', 'edit_product_details',
        'add_expense_category', 'edit_pos_order', 'cancel_pos_order', 'cancel_paid_orders', 'remove_pos_items', 'override_pos_receipts',
        'edit_payment_receipts', 'cancel_delivery_order', 'override_accomodation',
        'view_all_accommodation', 'allow_group_payment'
    ]
    const postingPermissions = [
        'allowBacklogs', 'allow_sales_posts', 'allow_add_sales_products',
        'allow_recovery_posts', 'allow_rental_posts', 'allow_accommodation_posts',
        'allow_purchase_posts', 'allow_expense_posts', 'allow_payment_posts',
        'allow_transfer_posts', 'allow_production_posts', 'allow_asset_posts', 'allow_depreciation_posts', 'postAttendance', 'postPayroll'
    ]
    const approvalPermissions = [
        'approve_postsales', 'approve_postaddSalesProduct', 'approve_postrentals',
        'approve_postrecovery', 'approve_postaccommodation', 'approve_postpurchase',
        'approve_postexpense', 'approve_postpayment',
        'approve_postattendance', 'approve_postpayroll', 'approve_posttransfer',
        'approve_postproduction', 'approve_postdamage', 'approve_postadjustment',
        'approve_postasset', 'approve_postdisposal', 'approve_postdepreciation', 'approve_postcredit', 'configure_approvals'
    ]
    const importExportPermissions = [
        'imports', 'export_inventory_report', 'export_sales_report',
        'export_pos_report', 'export_purchase_report', 'print_purchase_doc', 'export_expense_report',
        'adjustments', 'export_attendance_report', 'export_payroll_report'
    ]

    const stockTransferPermissions = [
        'internal_transfer'
    ]
    useEffect(() => {
        storePath('settings')
        document.title = 'Settings | Enterprise Compute Central'
    }, [storePath])

    useEffect(() => {
        if (settings.length) {
            const groups = settings.filter((setting) => {
                if (setting.name) {
                    switch (setting.name) {
                        case 'uom':
                            setting.desc = 'Product UOM'
                            setting.prop = 'mearsures'
                            return setting.desc
                        case 'product_categories':
                            setting.desc = 'Product Categories'
                            setting.prop = 'categories'
                            return setting.desc
                        case 'warehouses':
                            setting.desc = 'Warehouses'
                            setting.prop = 'warehouses'
                            // Only pick Warehouses as the default landing
                            // section on first load (currentSetting still
                            // null), this whole block re-runs every time
                            // `settings` refreshes (i.e. after every save),
                            // and without this guard it was jumping back to
                            // Warehouses after saving anywhere else.
                            if (!currentSetting) {
                                setCurPropSet(defaultWarehouse)
                                setCurrentSetting(setting)
                            }
                            return setting.desc
                        case 'paymentMethods':
                            setting.desc = 'Payment Methods'
                            setting.prop = 'paymentMethods'
                            return setting.desc
                        case 'posSettings':
                            setting.desc = 'POS Settings'
                            setting.prop = 'posSettings'
                            return setting.desc
                        case 'backlogAccess':
                            // A single number, with its own sidebar entry below.
                            return false
                        case 'posReconciliation':
                            // Rendered as a static sidebar entry below instead
                            // (it's a singleton config, not a list), so it's
                            // excluded here to avoid a duplicate entry once
                            // this doc exists in `settings`.
                            return false
                        case 'approvalConfig':
                            // Already has its own dedicated "Approval Rules"
                            // top-level tab (see currentView === 'approvals')
                            //, excluded here for the same reason
                            // posReconciliation is: avoid a duplicate entry.
                            return false
                        case 'remediationFlags':
                            // Internal engineering feature flags for a phased
                            // backend rollout (see remediationFlags.js).
                            // Never meant to be shown to any tenant, online
                            // or offline. Its own "(internal, do not
                            // remove)" description is a note to developers
                            // not to delete the underlying flag mechanism,
                            // not a hint that it belongs in this list.
                            return false
                        default:
                            return setting.desc
                    }
                }
                return false
            })
            setSettingGroups(groups)

            // Whatever section is currently open needs to point at the
            // freshly-reloaded object (not the one from before the save),
            // otherwise the list on screen (currentSetting[currentSetting.prop])
            // keeps showing pre-save data until you navigate away and back.
            // Only for the normal list-based sections (the switch above
            // tagged them with a `.prop`), posReconciliation and other
            // one-off sidebar entries build their own currentSetting object
            // and aren't part of this array-backed list.
            setCurrentSetting((prev) => {
                if (!prev) return prev
                const fresh = settings.find((s) => s.name === prev.name)
                return (fresh && fresh.prop) ? fresh : prev
            })

            const uomSetFilt = settings.filter((setting) => {
                return setting.name === 'uom'
            })
            delete uomSetFilt[0]?._id
            setUoms(uomSetFilt[0]?.name ? [...uomSetFilt[0].mearsures] : [])

            const catSetFilt = settings.filter(setting => setting.name === 'product_categories');
            delete catSetFilt[0]?._id;
            setCategories(catSetFilt[0]?.name ? [...catSetFilt[0].categories] : []);

            const wrhSetFilt = settings.filter((setting) => {
                return setting.name === 'warehouses'
            })
            delete wrhSetFilt[0]?._id
            setWrhs(wrhSetFilt[0]?.name ? [...wrhSetFilt[0].warehouses] : [])

            const paySetFilt = settings.filter((setting) => {
                return setting.name === 'paymentMethods'
            })
            delete paySetFilt[0]?._id
            setPaymentMethods(paySetFilt[0]?.name ? [...paySetFilt[0].paymentMethods] : [])

            const posSetFilt = settings.filter((setting) => {
                return setting.name === 'posSettings'
            })
            delete posSetFilt[0]?._id
            setPosSettings(posSetFilt[0]?.name ? [...posSetFilt[0].posSettings] : [])

            const approvalSet = settings.find((setting) => setting.name === 'approvalConfig')
            if (approvalSet?.modules) {
                setApprovalConfig({ ...DEFAULT_APPROVAL_CONFIG, ...approvalSet, modules: { ...DEFAULT_APPROVAL_CONFIG.modules, ...approvalSet.modules } })
            }

            const posReconSet = settings.find((setting) => setting.name === 'posReconciliation')
            if (posReconSet) {
                setPosReconciliationConfig({ ...DEFAULT_POS_RECONCILIATION_CONFIG, ...posReconSet })
            }

            const backlogSet = settings.find((setting) => setting.name === 'backlogAccess')
            const savedHours = Number(backlogSet?.hours) > 0 ? Number(backlogSet.hours) : DEFAULT_BACKLOG_HOURS
            setBacklogHours(savedHours)
            setBacklogHoursDraft(String(savedHours))
        }
        // Reads the saved settings into the form when they change. Listing
        // currentSetting would reset the drafts each time the user opens another
        // setting.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [settings])

    useEffect(() => {
        // keep local editable company profile in sync
        // For the Company Profile view we prefer the central WCDatabase.CompanyProfiles document
        if (currentView === 'company') return
        setCompanyProfile(centralCompany ? ({ ...centralCompany }) : null)
    }, [centralCompany, currentView])

    // The company form waits for the stored profile. It used to open on the few
    // public fields already in memory, which looked like an empty profile.
    const [companyLoad, setCompanyLoad] = useState('loading')
    const [companyTry, setCompanyTry] = useState(0)
    // Pictures just picked, shown from this device: { logo: { src, note, busy } }.
    // Kept out of companyProfile, because Save Company Profile writes all of that
    // back and an address on this device means nothing to anyone else.
    const [companyPictures, setCompanyPictures] = useState({})

    // When the Company view is active, load the central CompanyProfile from the server (authenticated)
    useEffect(() => {
        if (currentView !== 'company') return undefined
        let cancelled = false
        const loadCentralProfile = async () => {
            setCompanyLoad('loading')
            const resp = await fetchServer('POST', {}, 'getCompanyProfile', server).catch(() => null)
            if (cancelled) return
            if (!resp?.record) { setCompanyLoad('failed'); return }
            setCompanyProfile({ ...resp.record })
            setCompanyPictures({})
            setCompanyLoad('ready')
        }
        loadCentralProfile()
        return () => { cancelled = true }
        // fetchServer is remade as the app's data changes, and loading again then
        // would throw away what is being typed.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [currentView, company, server, companyTry])

    const handleCompanyFieldChange = (e) => {
        const { name, value } = e.target
        setCompanyProfile((prev) => ({ ...prev, [name]: value }))
    }

    const getDriveThumbnailUrl = (imgId) => imgId ? `https://drive.google.com/thumbnail?id=${imgId}&sz=w1000` : ''
    
    const handleCompanyFileChange = async (e, kind) => {
        const file = e.target.files?.[0]
        if (!file) return
        let uploadBlob = file
        if (file.type === 'image/heic' || (file.name || '').toLowerCase().endsWith('.heic')) {
            try {
                setAlertState('info')
                setAlert('Converting HEIC photo to JPEG...')
                setAlertTimeout(100000) // long timeout for conversion
                uploadBlob = await heic2any({
                    blob: file,
                    toType: 'image/jpeg',
                    quality: 0.9,
                })
                uploadBlob = new File(
                    [uploadBlob],
                    `${(file.name || `${kind}-photo`).replace(/\.heic$/i, '')}.jpg`,
                    { type: 'image/jpeg' }
                )
            } catch (err) {
                setAlertState('error')
                setAlert(`Image conversion failed: ${err}`)
                setAlertTimeout(3000)
                return
            }
        }
        // Shown from this device straight away, and left up after the upload: a new
        // file's own address can take a while before it serves the picture.
        const src = URL.createObjectURL(uploadBlob)
        const showPicture = (note, busy = false) => setCompanyPictures((prev) => ({ ...prev, [kind]: { src, note, busy } }))
        // Back to the picture that is actually stored.
        const dropPicture = () => setCompanyPictures((prev) => ({ ...prev, [kind]: undefined }))
        let saved = true
        showPicture('Uploading...', true)
        setAlertState('info')
        setAlert(`Uploading ${kind === 'signature' ? 'signature' : 'logo'}...`)
        setAlertTimeout(100000) // long timeout for upload
        try {
            const folderPath = `${company}/Company Assets/${kind === 'signature' ? 'Signatures' : 'Logos'}`
            const res = await uploadCompanyFile(uploadBlob, folderPath, Date.now(), company, 'CompanyProfiles', server)
            if (res?.mess || res?.err) {
                const err = new Error(res.mess || 'Upload failed')
                err.code = res.code
                console.log(err)    
                throw err
            }
            const fileId = res?.imgId || res?.fileId || res?.id || res?.imageId || res?.data?.id || res?.data?.imgId || ''
            const fileUrl = getDriveThumbnailUrl(fileId) || res?.downloadLink || res?.viewLink || res?.webViewLink || res?.webContentLink || res?.data?.downloadLink || res?.data?.viewLink || ''
            // Persist both the file id and a public URL in the CompanyProfile shape
            if (fileId){
                if (kind === 'logo') {
                    setCompanyProfile((prev) => ({ ...prev, logo: fileId, logoUrl: fileUrl }))
                    // persist immediately so prints and other clients see it
                    setAlertState('info')
                    setAlert('Logo uploaded. Saving to Company Profile...')
                    setAlertTimeout(100000)
                    try {
                        const respSave = await fetchServer('POST', { prop: [{ db: company }, { logo: fileId, logoUrl: fileUrl }] }, 'updateDBProfileDoc', server)
                        if (respSave?.err || !respSave?.updated) {
                            console.warn('Failed to persist logo to CompanyProfiles', respSave)
                            saved = false
                            setAlertState('error')
                            setAlert('Logo uploaded but failed to save to Company Profile. Please Save Company Profile manually.')
                            setAlertTimeout(6000)
                        }
                    } catch (e) {
                        console.warn('Persist logo error', e)
                        saved = false
                        setAlertState('error')
                        setAlert('Logo uploaded but failed to save to Company Profile. Please Save Company Profile manually.')
                        setAlertTimeout(6000)
                    }
                } else if (kind === 'signature') {
                    setCompanyProfile((prev) => ({ ...prev, signature: fileId, signatureUrl: fileUrl }))
                    setAlertState('info')
                    setAlert('Signature uploaded. Saving to Company Profile...')
                    setAlertTimeout(100000)
                    try {
                        const respSave = await fetchServer('POST', { prop: [{ db: company }, { signature: fileId, signatureUrl: fileUrl }] }, 'updateDBProfileDoc', server)
                        if (respSave?.err || !respSave?.updated) {
                            console.warn('Failed to persist signature to CompanyProfiles', respSave)
                            saved = false
                            setAlertState('error')
                            setAlert('Signature uploaded but failed to save to Company Profile. Please Save Company Profile manually.')
                            setAlertTimeout(6000)
                        }
                    } catch (e) {
                        console.warn('Persist signature error', e)
                        saved = false
                        setAlertState('error')
                        setAlert('Signature uploaded but failed to save to Company Profile. Please Save Company Profile manually.')
                        setAlertTimeout(6000)
                    }
                } else {
                    setAlertState('info')
                    setAlert('Setting Company Profile image to default')
                    setAlertTimeout(4000)
                    setCompanyProfile((prev) => ({ ...prev, [`${kind}FileId`]: fileId, [`${kind}Url`]: fileUrl }))
                }
                showPicture(saved ? 'Uploaded and saved' : 'Uploaded, not saved yet. Press Save Company Profile.')
                // The refusal above stays on screen instead of being covered by this.
                if (saved) {
                    setAlertState('success')
                    setAlert(`${kind === 'signature' ? 'Signature' : 'Logo'} uploaded`)
                    setAlertTimeout(2000)
                }
            }else{
                dropPicture()
                setAlertState('error')
                setAlert('Upload succeeded but failed to retrieve file ID')
                setAlertTimeout(4000)
            }
        } catch (err) {
            dropPicture()
            setAlertState('error')
            setAlert(err.message || 'Upload failed')
            setAlertTimeout(4000)
        }
    }

    const saveCompanyProfile = async () => {
        if (!companyProfile) return
        setSaveStatus('Saving Company Profile...')
        try {
            const payload = { ...companyProfile }
            delete payload._id
            const resp = await fetchServer('POST', { prop: [{ db: company }, payload] }, 'updateDBProfileDoc', server)
            if (resp.err) throw new Error(resp.mess || 'Save failed')
            fetchProfiles(company)
            setCompanyPictures((prev) => Object.fromEntries(Object.entries(prev).map(([kind, picture]) => [kind, picture && { ...picture, note: '' }])))
            setSaveStatus('Company Profile Saved')
            setTimeout(() => setSaveStatus(''), 2000)
        } catch (err) {
            setSaveStatus('')
            setAlertState('error')
            setAlert(err.message || 'Failed to save company profile')
            setAlertTimeout(4000)
        }
    }

    useEffect(() => {
        let salesPostsPerms = []
        let deliveryPostsPerms = []
        let overridePerms = []
        if (wrhs.length) {
            // Past sales locations keep their keys, so access to their records
            // can still be given or taken away after sales there stop.
            wrhs.forEach((wrh) => {
                if (soldFrom(wrh)) {
                    salesPostsPerms.push(`pos_${wrh.name}`)
                    deliveryPostsPerms.push(`delivery_${wrh.name}`)
                    overridePerms.push(`override_${wrh.name}`)
                }
            })
        }
        setSalesPostsPermissions(salesPostsPerms)
        setDeliveryPostsPermissions(deliveryPostsPerms)
        setPosAdminPermissions([
            'access_pos_sessions', 'access_pos_deliveries', 'make_pos_agent', 'make_delivery_agent', 'reconcile_inventory',
            'edit_ended_sessions', 'place_multiple_deliveries', 'manage_session_manager', 'end_admin_sessions', 'see_open_session_sales', ...overridePerms])
    }, [wrhs])

    // useCache=true (mount + the periodic timer's leading edge is fine to
    // skip re-fetching everything the settings page pulls in, employees,
    // profiles, chart of accounts, none of which change every few seconds)
    // lets each fetch skip its live call entirely when data already cached
    // within the last few minutes is fresh enough, instead of the page
    // always blocking on 5 full live fetches on every mount/refresh no
    // matter which section (e.g. Billing) the user actually landed on.
    // Force refreshes (the Refresh button, and the periodic timer below)
    // pass useCache=false to guarantee genuinely live data.
    const refreshSettingsData = (cmp_val, useCache) => {
        if (!cmp_val) return
        getSettings(cmp_val, companyRecord, useCache)
        getEmployees(cmp_val, companyRecord, useCache)
        fetchProfiles(cmp_val, companyRecord, useCache)
        fetchDBProfiles(cmp_val, companyRecord, useCache)
        fetchEpsilonSeatInfo(cmp_val, useCache)
        getChartOfAccounts(cmp_val, companyRecord, useCache)
    }

    useEffect(() => {
        const periods = []
        for (let i = 0; i < 24; i++) {
            const hour = `${i}`
            periods.push(hour)
        }
        setSessionPeriods(periods)

        const cmp_val = window.localStorage.getItem('sessn-cmp')
        refreshSettingsData(cmp_val, true)

        // Periodic real-time-ish refresh while the Settings page stays open
        //, genuinely live (bypasses the cache), not just re-checking it.
        const intervalId = setInterval(() => {
            refreshSettingsData(window.localStorage.getItem('sessn-cmp'), false)
        }, 5 * 60 * 1000)
        return () => clearInterval(intervalId)
        // refreshSettingsData is remade on every render, so listing it would rerun
        // this each render. The listed values are the real triggers.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [])

    useEffect(() => {
        const params = new URLSearchParams(window.location.search)
        // wantsEpsilonSeats is set by Signup.js right before redirecting a
        // brand-new admin to /login, when they opted in to Epsilon during
        // registration, signupNewCompany never grants seats for free, so
        // this just lands them straight on the purchase card to finish that
        // request with real payment. One-shot: cleared immediately so it
        // doesn't keep reopening Billing on every later Settings visit.
        const wantedEpsilonAtSignup = window.localStorage.getItem('wantsEpsilonSeats') === '1'
        if (wantedEpsilonAtSignup) window.localStorage.removeItem('wantsEpsilonSeats')
        if (params.get('paystack') === 'settings' || params.get('view') === 'billing' || wantedEpsilonAtSignup) {
            setCurrentView('billing')
        } else if (params.get('view') === 'accounting') {
            setCurrentView('accounting')
        } else if (params.get('view') === 'team') {
            setCurrentView('employees')
        }
    }, [])

    // The guide's setup checklist links straight to a section or one list
    // (?view=general&list=warehouses), also while Settings is already open,
    // so this follows the address rather than running once on opening.
    const location = useLocation()
    const handledSearch = useRef('')
    useEffect(() => {
        const params = new URLSearchParams(location.search)
        const view = params.get('view')
        const wanted = params.get('list')
        if (!['general', 'accounting', 'credit', 'staffdebt', 'vat', 'purchases'].includes(view) || handledSearch.current === location.search) return
        if (wanted && !settingGroups.length) return
        handledSearch.current = location.search
        setCurrentView(view)
        const setting = wanted ? settingGroups.find((group) => group.name === wanted) : null
        if (setting) handleSettingSelect(setting)
        // handleSettingSelect is remade on every render; the address and the lists arriving are the triggers.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [location.search, settingGroups])

    useEffect(() => {
        setCurrentProfiles(profiles.map((profile) => {
            return profile.emailid
        }))
    }, [profiles])

    // The profile open for editing follows a change made elsewhere to its
    // access (a dismissal clearing permissions, sign-in and debt recovery,
    // or another admin's save), instead of showing what it had when opened
    // until the page is reloaded.
    useEffect(() => {
        if (!selectedEmployee?.emailid) return
        const latest = profiles.find((profile) => String(profile.emailid).trim().toLowerCase() === String(selectedEmployee.emailid).trim().toLowerCase())
        if (!latest) return
        const fields = ['permissions', 'enableLogin', 'enableDebtRecovery', 'aiAccess', 'status', 'access']
        const changed = fields.some((field) => JSON.stringify(latest[field] ?? null) !== JSON.stringify(selectedEmployee[field] ?? null))
        if (changed) setOpened(loginFingerprint(handleProfileSelect(latest)))
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [profiles])

    useEffect(() => {
        if (currentView === 'accounting' && company && chartOfAccounts?.length) {
            loadAccountingMappings()
        }
        // loadAccountingMappings is remade on every render, so listing it would
        // rerun this each render. The listed values are the real triggers.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [currentView, company, chartOfAccounts?.length])

    const loadAccountingMappings = async () => {
        if (!company) return
        setIsAccountingLoading(true)
        try {
            const resp = await fetchServer("POST", {}, "getAccountingMappings", server)
            if (resp.err || !resp.ok) {
                throw new Error(resp.mess || 'Failed to load accounting links')
            }
            setAccountingMappings(resp.mappings || null)
        } catch (error) {
            setAlertState('error')
            setAlert(error.message || 'Failed to load accounting links')
            setAlertTimeout(3000)
        } finally {
            setIsAccountingLoading(false)
        }
    }

    const updateAccountingField = (moduleName, field, value) => {
        setAccountingMappings((prev) => ({
            ...prev,
            modules: {
                ...(prev?.modules || {}),
                [moduleName]: {
                    ...(prev?.modules?.[moduleName] || {}),
                    [field]: value
                }
            }
        }))
    }

    const updateAccountingListField = (moduleName, listField, index, field, value) => {
        setAccountingMappings((prev) => {
            const list = [...(prev?.modules?.[moduleName]?.[listField] || [])]
            list[index] = {
                ...list[index],
                [field]: value
            }
            return {
                ...prev,
                modules: {
                    ...(prev?.modules || {}),
                    [moduleName]: {
                        ...(prev?.modules?.[moduleName] || {}),
                        [listField]: list
                    }
                }
            }
        })
    }

    const saveAccountingMappings = async () => {
        if (!accountingMappings) return
        setIsAccountingSaving(true)
        setSaveStatus('Saving Accounting Links...')
        try {
            const resp = await fetchServer("POST", {
                mappings: accountingMappings
            }, "updateAccountingMappings", server)
            if (resp.err || !resp.ok) {
                throw new Error(resp.mess || 'Failed to save accounting links')
            }
            setAccountingMappings(resp.mappings || accountingMappings)
            setSaveStatus('Accounting Links Saved')
            setTimeout(() => setSaveStatus(''), 2500)
        } catch (error) {
            setSaveStatus('')
            setAlertState('error')
            setAlert(error.message || 'Failed to save accounting links')
            setAlertTimeout(3000)
        } finally {
            setIsAccountingSaving(false)
        }
    }

    // `status` and `access` have been used inconsistently for "is this
    // profile a tenant admin" across the app (seed.js sets both on the
    // founding admin, but other admin-creation paths only set one), check
    // both everywhere, matching the pattern already established just below
    // for Approval Rules, rather than each gate picking a different single
    // field and silently hiding the tab for admins missing that one field.
    const isTenantAdmin = companyRecord?.access === 'admin' || companyRecord?.status === 'admin' || companyRecord?.permissions?.includes('all')
    const canConfigureApprovals = isTenantAdmin || companyRecord?.permissions?.includes('configure_approvals')

    useEffect(() => {
        if (workspacePaused && !PAUSED_VIEWS.includes(currentView)) setCurrentView('company')
    }, [workspacePaused, currentView])

    // Team Access list: each login with the name shown for it, narrowed by the
    // search (name or ID) and put in the order chosen. IDs compare as numbers
    // where they hold numbers, so EMP10 comes after EMP9.
    const teamRows = (() => {
        const query = teamQuery.trim().toLowerCase()
        const rows = (profiles || []).map((profile) => {
            const employee = (employees || []).find((e) => e.i_d === profile.emailid)
            const isSuperAdmin = profile.status === 'admin' || profile.access === 'admin'
            const name = employee ? `${employee.firstName || ''} ${employee.lastName || ''}`.trim() : (profile.access === 'admin' ? 'Super Admin' : profile.emailid)
            return { profile, employee, isSuperAdmin, name: String(name || ''), id: String(profile.emailid || '') }
        }).filter((row) => !query || row.name.toLowerCase().includes(query) || row.id.toLowerCase().includes(query))
            .filter((row) => teamStatus === 'all' || (teamStatus === 'active') === !!row.profile.enableLogin)
        const [key, direction] = teamSort.split('-')
        const sign = direction === 'desc' ? -1 : 1
        return rows.sort((a, b) => sign * a[key].localeCompare(b[key], undefined, { numeric: true, sensitivity: 'base' }))
    })()

    // Saves one module's workflow from its panel on Approval Rules. The rest
    // of the document goes back as it was saved, so a change in one panel
    // never carries along anything half-edited elsewhere. Returns the reason
    // when it was not saved, for the panel to show.
    const saveApprovalModule = async (moduleName, moduleConfig) => {
        if (!canConfigureApprovals) return 'Only admins, or users with configure_approvals, can change approval workflows.'
        const next = { ...approvalConfig, modules: { ...(approvalConfig.modules || {}), [moduleName]: moduleConfig } }
        setSaveStatus('Saving the approval workflow...')
        try {
            const payload = {
                ...next,
                name: 'approvalConfig',
                desc: 'Approval Configuration',
                updatedAt: Date.now(),
            }
            delete payload._id
            
            const resp = await fetchServer("POST", {
                prop: [{ name: 'approvalConfig' }, payload]
            }, "updateSettings", server)
            if (resp.err || resp.updated === false) {
                throw new Error(resp.mess || 'Failed to save approval configuration')
            }
            setApprovalConfig(payload)
            getSettings(company, companyRecord)
            setSaveStatus('')
            setAlertState('success')
            setAlert(`${MODULE_NAMES[moduleName] || moduleName} approval workflow saved.`)
            setAlertTimeout(3000)
            return ''
        } catch (error) {
            setSaveStatus('')
            return error.message || 'The workflow could not be saved. Check the connection and try again.'
        }
    }

    const canConfigurePosReconciliation = companyRecord?.access === 'admin' || companyRecord?.status === 'admin' || companyRecord?.permissions?.includes('all')

    const togglePosReconciliationLocation = (locationName) => {
        setPosReconciliationConfig((prev) => {
            const locations = prev.locations || []
            return {
                ...prev,
                locations: locations.includes(locationName)
                    ? locations.filter((name) => name !== locationName)
                    : [...locations, locationName]
            }
        })
    }

    const saveBacklogHours = async () => {
        if (!canConfigurePosReconciliation) {
            setAlertState('error')
            setAlert('Backlog access settings are restricted to admins.')
            setAlertTimeout(3000)
            return
        }
        const hours = Number(backlogHoursDraft)
        if (!(hours > 0) || hours > 720) {
            setAlertState('error')
            setAlert('Enter how many hours backlog access lasts, from 1 to 720.')
            setAlertTimeout(4000)
            return
        }
        setSaveStatus('Saving Backlog Access...')
        const resp = await fetchServer("POST", { prop: [{ name: 'backlogAccess' }, { name: 'backlogAccess', hours }] }, "updateSettings", server)
        if (resp.err || resp.updated === false) {
            setSaveStatus('')
            setAlertState('error')
            setAlert(resp.mess || 'Failed to save backlog access hours')
            setAlertTimeout(4000)
            return
        }
        setBacklogHours(hours)
        getSettings(company, companyRecord)
        setSaveStatus('Backlog Access Saved')
        setTimeout(() => setSaveStatus(''), 2500)
    }

    const savePosReconciliationConfig = async () => {
        if (!canConfigurePosReconciliation) {
            setAlertState('error')
            setAlert('POS Reconciliation configuration is restricted to admins.')
            setAlertTimeout(3000)
            return
        }
        setSaveStatus('Saving POS Reconciliation Configuration...')
        try {
            const payload = {
                ...posReconciliationConfig,
                name: 'posReconciliation',
                desc: 'POS Reconciliation',
                updatedAt: Date.now(),
            }
            delete payload._id
            const resp = await fetchServer("POST", {
                prop: [{ name: 'posReconciliation' }, payload]
            }, "updateSettings", server)
            if (resp.err || resp.updated === false) {
                throw new Error(resp.mess || 'Failed to save POS Reconciliation configuration')
            }
            setPosReconciliationConfig(payload)
            getSettings(company, companyRecord)
            setSaveStatus('POS Reconciliation Configuration Saved')
            setTimeout(() => setSaveStatus(''), 2500)
        } catch (error) {
            setSaveStatus('')
            setAlertState('error')
            setAlert(error.message || 'Failed to save POS Reconciliation configuration')
            setAlertTimeout(4000)
        }
    }

    // Puts a blank record in the form, and returns it for the unsaved-changes
    // check.
    const resetToDefault = (setting) => {
        setPropState('new')
        setSelectedCategories([])
        setSelectedPaymentMethods([])
        let blank = null
        switch (setting.name) {
            case 'warehouses':
                blank = defaultWarehouse
                break
            case 'uom':
                blank = { ...defaultUom }
                break
            case 'product_categories':
                blank = defaultCategories
                break
            case 'paymentMethods':
                blank = defaultPaymentMethods
                break
            case 'posSettings': {
                // POS modes are fixed (Shop, Restaurant) and cannot be created,
                // so the form opens on the active mode. It used to open on a
                // blank default that Save ignored, so a change made there (mark-up,
                // say) looked saved and was lost.
                const mode = posSettings.find((pos) => pos.active) || posSettings[0]
                if (mode) setPropState('view')
                blank = mode ? { ...mode } : defaultPosSettings
                break
            }
            default:
                break
        }
        setCurPropSet(blank)
        return blank
    }
    const handleSettingSelect = (setting) => {
        resetToDefault(setting)
        if (currentSetting?.name !== setting.name) {
            setCurrentSetting(setting)
        }
    }
    const handlePropSetChange = (e) => {
        const { name, type, value, checked } = e.target
        setCurPropSet((curPropSet) => {
            return { ...curPropSet, [name]: type === 'checkbox' ? checked : value }
        })
    }
    const toggleCurPropSetModule = (moduleValue) => {
        setCurPropSet((prev) => {
            const mods = prev.modules || []
            return {
                ...prev,
                modules: mods.includes(moduleValue) ? mods.filter((m) => m !== moduleValue) : [...mods, moduleValue]
            }
        })
    }

    const saveSettings = async () => {
        setSaveStatus('Saving...')
        switch (currentSetting.name) {
            case 'warehouses':
                if (propState === 'new') {
                    const newWarehouse = withSwitches({
                        ...curPropSet,
                        productCategories: selectedCategories,
                        paymentMethods: selectedPaymentMethods
                    })
                    // Only one warehouse can be the Primary Purchase Location.
                    // Making this one primary demotes any other that held it.
                    // The switches are filled in before the demotion so the old
                    // primary keeps working as it did, rather than becoming a
                    // sales location because its purchase flag went false.
                    const existingWarehouses = newWarehouse.purchase
                        ? wrhs.map(withSwitches).map((wrh) => (wrh.purchase ? { ...wrh, purchase: false } : wrh))
                        : wrhs.map(withSwitches)
                    const resps = await fetchServer("POST", {
                        prop: [{ name: 'warehouses' }, {
                            ...currentSetting,
                            warehouses: [...existingWarehouses, newWarehouse]
                        }]
                    }, "updateSettings", server)
                    if (resps.err || resps.updated === false) {
                        console.log(resps.mess)
                        setSaveStatus(resps.mess ? `Not saved: ${resps.mess}` : 'Error Saving Settings')
                        setTimeout(() => {
                            setSaveStatus('')
                        }, 3000)
                    } else {
                        setSaveStatus('Saved')
                        closePanel()
                        getSettings(company, companyRecord)
                        setTimeout(() => {
                            setSaveStatus('')
                        }, 3000)
                    }
                } else {
                    // Only one warehouse can be the Primary Purchase Location.
                    // Making this one primary demotes any other that held it.
                    const updatedWarehouses = wrhs.map(withSwitches).map((wrh) => {
                        if (wrh.name === curPropSet.name) {
                            return withSwitches({
                                ...curPropSet,
                                productCategories: selectedCategories,
                                paymentMethods: selectedPaymentMethods
                            })
                        }
                        if (curPropSet.purchase && wrh.purchase) {
                            return { ...wrh, purchase: false }
                        }
                        return wrh
                    })
                    const resps = await fetchServer("POST", {
                        prop: [{ name: 'warehouses' }, { ...currentSetting, warehouses: updatedWarehouses }]
                    }, "updateSettings", server)
                    if (resps.err || resps.updated === false) {
                        console.log(resps.mess)
                        setSaveStatus(resps.mess ? `Not saved: ${resps.mess}` : 'Error Saving Settings')
                        setTimeout(() => {
                            setSaveStatus('')
                        }, 3000)
                    } else {
                        closePanel()
                        getSettings(company, companyRecord)
                        setSaveStatus('Saved')
                        setTimeout(() => {
                            setSaveStatus('')
                        }, 3000)
                    }
                }
                break
            case 'uom':
                if (propState === 'new') {
                    const resps = await fetchServer("POST", {
                        prop: [{ name: 'uom' }, { ...currentSetting, mearsures: [...uoms, curPropSet] }]
                    }, "updateSettings", server)
                    if (resps.err || resps.updated === false) {
                        console.log(resps.mess)
                        setSaveStatus(resps.mess ? `Not saved: ${resps.mess}` : 'Error Saving Settings')
                        setTimeout(() => {
                            setSaveStatus('')
                        }, 3000)
                    } else {
                        closePanel()
                        getSettings(company, companyRecord)
                        setSaveStatus('Saved')
                        setTimeout(() => {
                            setSaveStatus('')
                        }, 3000)
                    }
                } else {
                    const updatedUoms = uoms.map((uom) => {
                        if (uom.code === curPropSet.code) {
                            return curPropSet
                        }
                        return uom
                    })
                    const resps = await fetchServer("POST", {
                        prop: [{ name: 'uom' }, { ...currentSetting, mearsures: updatedUoms }]
                    }, "updateSettings", server)
                    if (resps.err || resps.updated === false) {
                        console.log(resps.mess)
                        setSaveStatus(resps.mess ? `Not saved: ${resps.mess}` : 'Error Saving Settings')
                        setTimeout(() => {
                            setSaveStatus('')
                        }, 3000)
                    } else {
                        closePanel()
                        getSettings(company, companyRecord)
                        setSaveStatus('Saved')
                        setTimeout(() => {
                            setSaveStatus('')
                        }, 3000)
                    }
                }
                break
            case 'product_categories':
                if (propState === 'new') {
                    const resps = await fetchServer("POST", {
                        prop: [{ name: 'product_categories' }, { ...currentSetting, categories: [...categories, curPropSet] }]
                    }, "updateSettings", server)
                    if (resps.err || resps.updated === false) {
                        console.log(resps.mess)
                        setSaveStatus(resps.mess ? `Not saved: ${resps.mess}` : 'Error Saving Settings')
                        setTimeout(() => {
                            setSaveStatus('')
                        }, 3000)
                    } else {
                        closePanel()
                        getSettings(company, companyRecord)
                        setSaveStatus('Saved')
                        setTimeout(() => {
                            setSaveStatus('')
                        }, 3000)
                    }
                } else {
                    const updatedCategories = categories.map((category) => {
                        if (category.code === curPropSet.code) {
                            return curPropSet
                        }
                        return category
                    })
                    const resps = await fetchServer("POST", {
                        prop: [{ name: 'product_categories' }, { ...currentSetting, categories: updatedCategories }]
                    }, "updateSettings", server)
                    if (resps.err || resps.updated === false) {
                        console.log(resps.mess)
                        setSaveStatus(resps.mess ? `Not saved: ${resps.mess}` : 'Error Saving Settings')
                        setTimeout(() => {
                            setSaveStatus('')
                        }, 3000)
                    } else {
                        closePanel()
                        getSettings(company, companyRecord)
                        setSaveStatus('Saved')
                        setTimeout(() => {
                            setSaveStatus('')
                        }, 3000)
                    }
                }
                break
            case 'paymentMethods':
                if (propState === 'new') {
                    const resps = await fetchServer("POST", {
                        prop: [{ name: 'paymentMethods' }, { ...currentSetting, paymentMethods: [...paymentMethods, curPropSet] }]
                    }, "updateSettings", server)
                    if (resps.err || resps.updated === false) {
                        console.log(resps.mess)
                        setSaveStatus(resps.mess ? `Not saved: ${resps.mess}` : 'Error Saving Settings')
                        setTimeout(() => {
                            setSaveStatus('')
                        }, 3000)
                    } else {
                        closePanel()
                        getSettings(company, companyRecord)
                        setSaveStatus('Saved')
                        setTimeout(() => {
                            setSaveStatus('')
                        }, 3000)
                    }
                } else {
                    // Every module that records a payment (Orders, POS/Delivery
                    // session totals, GL posting, reports) stores it keyed by
                    // this method's `name` string at the time the payment was
                    // made, there's no stable id on those historical records.
                    // Renaming the method here would silently orphan all of
                    // that prior data (it'd stop showing up anywhere, and stop
                    // posting to the right GL account) unless the old name is
                    // preserved as an alias so lookups can still find it.
                    const updatedPaymentMethods = paymentMethods.map((method) => {
                        if (method.i_d === curPropSet.i_d) {
                            const previousName = method.name
                            const nameChanged = previousName && previousName !== curPropSet.name
                            const aliases = Array.isArray(method.aliases) ? [...method.aliases] : []
                            if (nameChanged && !aliases.includes(previousName)) {
                                aliases.push(previousName)
                            }
                            return { ...curPropSet, aliases }
                        }
                        return method
                    })
                    const resps = await fetchServer("POST", {
                        prop: [{ name: 'paymentMethods' }, { ...currentSetting, paymentMethods: updatedPaymentMethods }]
                    }, "updateSettings", server)
                    if (resps.err || resps.updated === false) {
                        console.log(resps.mess)
                        setSaveStatus(resps.mess ? `Not saved: ${resps.mess}` : 'Error Saving Settings')
                        setTimeout(() => {
                            setSaveStatus('')
                        }, 3000)
                    } else {
                        closePanel()
                        getSettings(company, companyRecord)
                        setSaveStatus('Saved')
                        setTimeout(() => {
                            setSaveStatus('')
                        }, 3000)
                    }
                }
                break
            case "posSettings":
                if (propState === 'view') {
                    // Only one POS mode (Shop or Restaurant) can be active at
                    // once, activating this one deactivates any other.
                    const updatedPosSetting = posSettings.map((pos) => {
                        if (pos.name === curPropSet.name) {
                            return curPropSet
                        }
                        if (curPropSet.active && pos.active) {
                            return { ...pos, active: false }
                        }
                        return pos
                    })
                    const resps = await fetchServer("POST", {
                        prop: [{ name: 'posSettings' }, { ...currentSetting, posSettings: updatedPosSetting }]
                    }, "updateSettings", server)
                    // updated:false means nothing was written, which used to
                    // show "Saved" all the same.
                    if (resps.err || resps.updated === false) {
                        console.log(resps.mess)
                        setSaveStatus(resps.mess ? `Not saved: ${resps.mess}` : 'Error Saving Settings')
                        setTimeout(() => {
                            setSaveStatus('')
                        }, 3000)
                    } else {
                        closePanel()
                        getSettings(company, companyRecord)
                        setSaveStatus('Saved')
                        setTimeout(() => {
                            setSaveStatus('')
                        }, 3000)
                    }
                } else {
                    // Nothing is sent without a mode picked; this used to leave
                    // "Saving..." on screen with nothing saved.
                    setSaveStatus('Open a POS mode in the list first, then save.')
                    setTimeout(() => setSaveStatus(''), 4000)
                }
                break
            default:
                setTimeout(() => setSaveStatus(''), 1000)
                break
        }
    }


    const deleteSettingsProp = async () => {
        setSaveStatus('Removing...')
        switch (currentSetting.name) {
            case 'warehouses':
                const filteredWarehouses = wrhs.filter((wrh) => wrh.name !== curPropSet.name)
                const resps = await fetchServer("POST", {
                    prop: [{ name: 'warehouses' }, { ...currentSetting, warehouses: filteredWarehouses }]
                }, "updateSettings", server)
                if (resps.err || resps.updated === false) {
                    console.log(resps.mess)
                    setSaveStatus(resps.mess ? `Not deleted: ${resps.mess}` : 'Error Deleting Settings')
                    setTimeout(() => {
                        setSaveStatus('')
                    }, 3000)
                } else {
                    closePanel()
                    getSettings(company, companyRecord)
                    setSaveStatus('Deleted')
                    setTimeout(() => {
                        setSaveStatus('')
                    }, 3000)
                }
                break
            case 'uom':
                const filteredUoms = uoms.filter((uom) => uom.code !== curPropSet.code)
                const resps1 = await fetchServer("POST", {
                    prop: [{ name: 'uom' }, { ...currentSetting, mearsures: filteredUoms }]
                }, "updateSettings", server)
                if (resps1.err || resps1.updated === false) {
                    console.log(resps1.mess)
                    setSaveStatus(resps1.mess ? `Not deleted: ${resps1.mess}` : 'Error Deleting Settings')
                    setTimeout(() => {
                        setSaveStatus('')
                    }, 3000)
                } else {
                    closePanel()
                    getSettings(company, companyRecord)
                    setSaveStatus('Deleted')
                    setTimeout(() => {
                        setSaveStatus('')
                    }, 3000)
                }
                break
            case 'product_categories':
                const filteredCategories = categories.filter((category) => category.code !== curPropSet.code)
                const resps2 = await fetchServer("POST", {
                    prop: [{ name: 'product_categories' }, { ...currentSetting, categories: filteredCategories }]
                }, "updateSettings", server)
                if (resps2.err || resps2.updated === false) {
                    console.log(resps2.mess)
                    setSaveStatus(resps2.mess ? `Not deleted: ${resps2.mess}` : 'Error Deleting Settings')
                    setTimeout(() => {
                        setSaveStatus('')
                    }, 3000)
                } else {
                    closePanel()
                    getSettings(company, companyRecord)
                    setSaveStatus('Deleted')
                    setTimeout(() => {
                        setSaveStatus('')
                    }, 3000)
                }
                break
            case 'paymentMethods':
                const filteredPaymentMethods = paymentMethods.filter((method) => method.i_d !== curPropSet.i_d)
                const resps3 = await fetchServer("POST", {
                    prop: [{ name: 'paymentMethods' }, { ...currentSetting, paymentMethods: filteredPaymentMethods }]
                }, "updateSettings", server)
                if (resps3.err || resps3.updated === false) {
                    console.log(resps3.mess)
                    setSaveStatus(resps3.mess ? `Not deleted: ${resps3.mess}` : 'Error Deleting Settings')
                    setTimeout(() => {
                        setSaveStatus('')
                    }, 3000)
                } else {
                    closePanel()
                    getSettings(company, companyRecord)
                    setSaveStatus('Deleted')
                    setTimeout(() => {
                        setSaveStatus('')
                    }, 3000)
                }
                break
            case 'posSettings':
                setAlertState('error')
                setAlert("Can't Delete POS Settings, You can always pick one, activate it and post changes by using the Save Button.")
                setAlertTimeout(3000)
                break
            default:
                break
        }
    }

    // The owner is the admin who signed the workspace up. The server enforces
    // the same rule; this only greys out a choice it would refuse.
    const isOwnerProfile = (profile) => !!centralCompany?.email && sameEmail(profile?.emailid, centralCompany.email)
    // The owner, and admins the owner gave manage_two_step (granting it is
    // the owner's alone). The server decides; this only shows the page.
    const isWorkspaceOwner = isOwnerProfile(companyRecord)
    const canManageTwoStep = !window.electronAPI?.isElectron && (isWorkspaceOwner || (isTenantAdmin && (companyRecord?.permissions || []).includes('manage_two_step')))
    // Pages the user being edited could open, following the ticks below as
    // they change, so the first page offered is never one they are refused.
    const landingChoices = openablePages({ permissions: loginDetails.permissions, admin: loginDetails.accessLevel === 'admin' }, enabledModules)

    const handleProfileSelect = (profile) => {
        setDeleteCount(0)
        setSelectedEmployee(profile)
        const details = {
            email: profile.emailid || '',
            password: '',
            permissions: profile.permissions || [],
            enableLogin: profile.enableLogin || false,
            enableDebtRecovery: profile.enableDebtRecovery || false,
            aiAccess: profile.aiAccess || false,
            accessLevel: isAdminProfile(profile) ? 'admin' : 'user',
            defaultModule: profile.defaultModule || '',
            // Blank uses the workspace's length (Settings, General Config, Backlog Access).
            backlogAccessHours: profile.backlogAccessHours ? String(profile.backlogAccessHours) : ''
        }
        setLoginDetails(details)
        return details
    }

    const handleLoginDetailsChange = (e) => {
        const { name, value, type, checked } = e.target
        setLoginDetails({
            ...loginDetails,
            [name]: type === 'checkbox' ? checked : value
        })
    }

    const handlePermissionsChange = (e) => {
        const { value, checked } = e.target
        setLoginDetails(prevState => {
            // An admin saved with 'all' shows every box ticked. Unticking one
            // spells the list out, so the admin keeps everything else.
            const start = prevState.permissions.includes('all')
                ? [...new Set([...permissionGroups.flatMap((group) => group.keys), ...prevState.permissions.filter((p) => p !== 'all')])]
                : prevState.permissions
            const permissions = checked
                ? [...start, value]
                : start.filter(permission => permission !== value)
            return { ...prevState, permissions }
        })
    }

    const saveLoginDetails = async () => {
        setAlert('')
        if (selectedEmployee) {
            setSaveStatus('Saving...')
            delete selectedEmployee._id
            delete selectedEmployee.sessionId
            // Access level and password each have their own route with its own
            // checks, so they are left out of this write. Sending the stale
            // status back here would also undo an access change just made.
            const { status: _status, access: _access, password: _password, ...unchanged } = selectedEmployee
            const updatedProfile = {
                ...unchanged,
                permissions: loginDetails.permissions,
                enableLogin: loginDetails.enableLogin,
                enableDebtRecovery: loginDetails.enableDebtRecovery,
                aiAccess: loginDetails.aiAccess,
                defaultModule: loginDetails.defaultModule || '',
                // The server works out when the grant ends; only its length is sent.
                backlogAccessHours: Number(loginDetails.backlogAccessHours) > 0 ? Number(loginDetails.backlogAccessHours) : null
            }
            const fail = (mess) => {
                console.log(mess)
                setSaveStatus(mess)
                setTimeout(() => {
                    setSaveStatus('')
                }, 3000)
            }
            const resps = await fetchServer("POST", {
                database: company,
                collection: "Profile",
                prop: [{ emailid: selectedEmployee.emailid }, updatedProfile]
            }, "updateOneDoc", server)
            if (resps.err) {
                fail(resps.mess)
            } else {
                if (loginDetails.password) {
                    const rule = passwordProblem(loginDetails.password, { email: selectedEmployee.emailid, name: selectedEmployee.name })
                    if (rule) {
                        fail(rule)
                        return
                    }
                    const passResp = await callWithOwnPassword({
                        emailid: selectedEmployee.emailid,
                        password: loginDetails.password
                    }, "setUserPassword")
                    if (passResp.err) {
                        fail(passResp.mess)
                        return
                    }
                }
                const wasLevel = isAdminProfile(selectedEmployee) ? 'admin' : 'user'
                if (loginDetails.accessLevel && loginDetails.accessLevel !== wasLevel) {
                    const accessResp = await callWithOwnPassword({
                        emailid: selectedEmployee.emailid,
                        level: loginDetails.accessLevel
                    }, "setUserAccess")
                    if (accessResp.err) {
                        reportApprovalChanges(resps.approvalChanges)
                        fail(accessResp.mess)
                        return
                    }
                    setSelectedEmployee((current) => { if (!current) return current; const { access, ...rest } = current; return { ...rest, status: loginDetails.accessLevel } })
                    reportApprovalChanges([...(resps.approvalChanges || []), ...(accessResp.approvalChanges || [])])
                } else {
                    reportApprovalChanges(resps.approvalChanges)
                }
                setLoginDetails((current) => ({ ...current, password: '' }))
                setOpened(loginFingerprint({ ...loginDetails, password: '' }))
                setSaveStatus('Saved')
                setTimeout(() => {
                    setSaveStatus('')
                }, 3000)
                fetchProfiles(company)
                fetchEpsilonSeatInfo(company)
            }
        } else {
            if (loginDetails.email && loginDetails.password && (loginDetails.permissions.length || loginDetails.accessLevel === 'admin')) {
                setSaveStatus('Saving...')
                const companyRecordClone = structuredClone({ companyRecord })
                const defaultCompanyRecord = companyRecordClone.companyRecord
                delete defaultCompanyRecord._id
                const newProfile = {
                    ...defaultCompanyRecord,
                    emailid: loginDetails.email,
                    permissions: loginDetails.permissions,
                    enableLogin: loginDetails.enableLogin,
                    enableDebtRecovery: loginDetails.enableDebtRecovery,
                    // Explicitly overridden, not inherited from the spread above.
                    // DefaultCompanyRecord is a clone of the ADMIN's own profile,
                    // which could itself have aiAccess:true; without this override
                    // a brand-new employee would silently inherit an Epsilon seat
                    // instead of the admin explicitly granting one via this toggle.
                    aiAccess: loginDetails.aiAccess,
                    sessionId: '',
                    backlogAccessHours: Number(loginDetails.backlogAccessHours) > 0 ? Number(loginDetails.backlogAccessHours) : null,
                    // The level is kept in status. Only the owner made at signup has access as well.
                    status: loginDetails.accessLevel === 'admin' ? 'admin' : 'user',
                    defaultModule: loginDetails.defaultModule || ''
                }
                // The admin's record may carry a default page of its own, or a
                // password field, and the owner's carries access; none of them belongs to the new login.
                delete newProfile.password
                delete newProfile.access
                // postUserDetails now creates BOTH the per-company Profile
                // (permissions, this newProfile payload) AND the cross-tenant
                // login-routing record (WCDatabase/Profiles) in one server-side
                // call, a separate /createDoc call for WCDatabase/Profiles used
                // to follow this one, but the generic gateway's collection
                // allowlist deliberately rejects that cross-tenant target
                // (403 "not permitted... use the dedicated route"), so that
                // second call could never actually succeed.
                // The password used to be left out of this request entirely,
                // so every new login was created without one.
                const rule = passwordProblem(loginDetails.password, { email: loginDetails.email })
                if (rule) {
                    setSaveStatus(rule)
                    setTimeout(() => setSaveStatus(''), 4000)
                    return
                }
                const resps = await callWithOwnPassword({
                    database: company,
                    collection: "Profile",
                    update: newProfile,
                    password: loginDetails.password,
                    accessLevel: loginDetails.accessLevel
                }, "postUserDetails")
                if (resps.err) {
                    console.log(resps.mess)
                    setSaveStatus(resps.mess)
                    setTimeout(() => {
                        setSaveStatus('')
                    }, 3000)
                } else {
                    setSaveStatus('Profile Created')
                    fetchProfiles(company)
                    fetchEpsilonSeatInfo(company)
                    if (resps.dbProfile) {
                        setDBProfiles((DBProfiles) => {
                            return [...DBProfiles, resps.dbProfile]
                        })
                    }
                    setOpened(loginFingerprint(handleProfileSelect(newProfile)))
                    setTimeout(() => {
                        setSaveStatus('')
                    }, 3000)
                }
            } else {
                setAlertState('error')
                setAlert('Select Employee, Create New Password and Select at least 1 Permission!')
                setAlertTimeout(5000)
            }
        }
        setTimeout(() => setSaveStatus(''), 5000)
    }


    const deleteProfile = async () => {
        setAlert('')
        setSaveStatus('Delete again to confirm deletion!')
        if (deleteCount === selectedEmployee.emailid) {
            setSaveStatus('Deleting...')
            if (selectedEmployee) {
                // One dedicated server-side call that deletes the per-company
                // Profile AND (only once no duplicate Profile remains for this
                // emailid) the cross-tenant login record, a second /removeDoc
                // call for WCDatabase/Profiles used to follow this one, but the
                // generic gateway's collection allowlist deliberately rejects
                // that cross-tenant target, so it could never actually succeed
                // and the delete never completed.
                const resps = await fetchServer("POST", {
                    emailid: selectedEmployee.emailid
                }, "deleteUserDetails", server)
                if (resps.err) {
                    console.log(resps.mess)
                    setSaveStatus(resps.mess)
                    setTimeout(() => {
                        setSaveStatus('')
                    }, 3000)
                } else {
                    setSaveStatus(resps.remainingDuplicates > 0
                        ? `Duplicate removed (${resps.remainingDuplicates} still remaining).`
                        : 'Profile Deleted')
                    setTimeout(() => {
                        setSaveStatus('')
                    }, 3000)
                    fetchProfiles(company)
                    closePanel()
                    reportApprovalChanges(resps.approvalChanges)
                    setLoginDetails({
                        email: '',
                        password: '',
                        permissions: [],
                        enableLogin: false,
                        enableDebtRecovery: false,
                        aiAccess: false,
                        accessLevel: 'user',
                        defaultModule: ''
                    })
                }
            }
        } else {
            setDeleteCount(selectedEmployee.emailid)
            setTimeout(() => {
                setSaveStatus('')
            }, 2000)
            setTimeout(() => {
                setDeleteCount(0)
            }, 12000)
        }
    }

    const addProfile = () => {
        setSelectedEmployee(null)
        const details = {
            email: '',
            password: '',
            permissions: [],
            enableLogin: false,
            enableDebtRecovery: false,
            aiAccess: false,
            accessLevel: 'user',
            defaultModule: ''
        }
        setLoginDetails(details)
        return details
    }

    const addColumn = async () => {
        if (colname && !colSettings.import_columns?.includes(colname)) {
            let postingCols = []
            if (writeStatus === 'Edit') {
                const filtcols = colSettings.import_columns?.filter((col) => col !== editCol)
                postingCols = [...filtcols, colname]
            } else {
                const columns = colSettings.import_columns ? [...colSettings.import_columns] : []
                postingCols = [...columns, colname]
            }

            if (colSettings.name) {
                const resps = await fetchServer("POST", {
                    database: company,
                    collection: "Settings",
                    prop: [{ name: 'import_columns' }, { ...colSettings, import_columns: [...postingCols] }]
                }, "updateOneDoc", server)

                if (resps.err) {
                    console.log(resps.mess)
                    setSaveStatus('Error Adding Column')
                    setTimeout(() => {
                        setSaveStatus('')
                    }, 3000)
                } else {
                    setWriteStatus('Add')
                    getSettings(company, companyRecord)
                    setSaveStatus('Saved')
                    setTimeout(() => {
                        setSaveStatus('')
                    }, 3000)
                }
            } else {
                const resps = await fetchServer("POST", {
                    database: company,
                    collection: "Settings",
                    update: { ...colSettings, name: 'import_columns', import_columns: [...postingCols] }
                }, "createDoc", server)
                if (resps.err) {
                    console.log(resps.mess)
                    setSaveStatus('Error Adding Column')
                    setTimeout(() => {
                        setSaveStatus('')
                    }, 3000)
                } else {
                    getSettings(company, companyRecord)
                    setSaveStatus('Saved')
                    setTimeout(() => {
                        setSaveStatus('')
                    }, 3000)
                }
            }
        }
        setColname('')
    }

    const delColumn = async (colid) => {
        setSaveStatus('Saving...')
        setChangingSettings(true)
        const filtcols = colSettings.import_columns.filter((col, index) => index !== colid)
        const resps = await fetchServer("POST", {
            database: company,
            collection: "Settings",
            prop: [{ name: 'import_columns' }, { ...colSettings, import_columns: [...filtcols] }]
        }, "updateOneDoc", server)
        if (resps.err) {
            console.log(resps.mess)
            setSaveStatus(resps.mess)
            setChangingSettings(false)
        } else {
            setSaveStatus('Saved')
            getSettings(company, companyRecord)
            setColname('')
            setWriteStatus('Add')
            setChangingSettings(false)
        }
    }

    const updatePaymentMethodLink = (index, value) => {
        setAccountingMappings((prev) => {
            const list = [...(prev?.modules?.paymentMethods || [])]
            list[index] = { ...list[index], accountCode: value }
            return { ...prev, modules: { ...(prev?.modules || {}), paymentMethods: list } }
        })
    }

    // The permissions a login can hold, by heading. A heading with nothing
    // under it is left out.
    const permissionGroups = [
        { title: 'Module Access', keys: modulePermissions },
        { title: 'Sales Channels', keys: salesPostsPermissions },
        { title: 'Delivery Control', keys: deliveryPostsPermissions },
        { title: 'Operational Posting', keys: postingPermissions },
        { title: 'Approval Authority', keys: approvalPermissions },
        { title: 'Customers and Vendors', keys: (enabledModules || []).includes('business-partners') ? ['post_credit_notes'] : [] },
        { title: 'Purchase', keys: (enabledModules || []).includes('purchase') ? ['receive_goods', 'invoice_purchases', 'receive_and_invoice'] : [] },
        { title: 'Assets', keys: (enabledModules || []).includes('assets') ? ['order_assets', 'receive_assets', 'invoice_assets', 'receive_and_invoice_assets'] : [] },
        { title: 'Accounting', keys: (enabledModules || []).some((name) => ['journals', 'reports'].includes(name)) ? ['file_vat_returns'] : [] },
        // Only where the workspace has Folios. Charge to folio may be given
        // to a cashier without the Folios page itself.
        { title: 'Folios', keys: (enabledModules || []).includes('folios') ? ['open_folio', 'charge_folio', 'settle_folio', 'transfer_folio', 'approve_correctfolio'] : [] },
        // Only where the workspace has Price lists. Override prices is for
        // cashiers and sales staff, who need no access to the Price lists page.
        { title: 'Price lists', keys: (enabledModules || []).includes('price-lists') ? ['manage_price_lists', 'manage_promotions', 'override_price', 'approve_pricing'] : [] },
        { title: 'Returns', keys: (enabledModules || []).includes('returns') ? ['process_return', 'approve_refund', 'issue_voucher', 'manage_loyalty'] : [] },
        { title: 'Front office', keys: (enabledModules || []).includes('front-office') ? ['manage_reservations', 'check_in_out', 'run_night_audit', 'manage_housekeeping', 'override_rate', 'approve_rateoverride'] : [] },
        // Wastage uses Inventory's Adjustments permission and damage approvals.
        { title: 'Forecourt', keys: (enabledModules || []).includes('forecourt') ? ['manage_forecourt', 'record_meters', 'record_dips', 'approve_wetstock'] : [] },
        { title: 'Landed cost', keys: (enabledModules || []).includes('landed-cost') ? ['post_landed_cost', 'match_vendor_invoice', 'approve_bill_mismatch'] : [] },
        { title: 'Recurring billing', keys: (enabledModules || []).includes('recurring-billing') ? ['manage_billing_schedules', 'run_billing'] : [] },
        // Drivers get Drive and nothing else: they see only their own runs.
        { title: 'Delivery runs', keys: (enabledModules || []).includes('delivery-runs') ? ['plan_runs', 'drive_runs', 'close_runs'] : [] },
        { title: 'Cost lines', keys: (enabledModules || []).includes('cost-lines') ? ['manage_cost_lines'] : [] },
        { title: 'Budgets', keys: (enabledModules || []).includes('budgets') ? ['manage_budgets', 'approve_budgets'] : [] },
        { title: 'Asset custody and maintenance', keys: (enabledModules || []).includes('asset-care') ? ['assign_assets', 'manage_maintenance'] : [] },
        // People see only the projects and sites they are on, unless they hold See every project.
        { title: 'Projects and timesheets', keys: (enabledModules || []).includes('projects') ? ['manage_projects', 'log_time', 'approve_time', 'bill_projects', 'see_all_projects'] : [] },
        { title: 'Construction sites', keys: (enabledModules || []).includes('sites') ? ['manage_sites', 'request_materials', 'record_site', 'approve_requisition'] : [] },
        { title: 'Grants and distributions', keys: (enabledModules || []).includes('grants') ? ['manage_grants', 'run_distributions', 'approve_grant_spend'] : [] },
        { title: 'Fleet and haulage', keys: (enabledModules || []).includes('fleet') ? ['manage_fleet', 'run_trips', 'log_fuel', 'bill_trips'] : [] },
        { title: 'Farm', keys: (enabledModules || []).includes('farm') ? ['manage_farm', 'record_farm'] : [] },
        { title: 'Work orders and material planning', keys: (enabledModules || []).includes('manufacturing') ? ['manage_boms', 'run_work_orders', 'pass_quality', 'plan_materials'] : [] },
        { title: 'School', keys: (enabledModules || []).includes('school') ? ['manage_students', 'manage_fees', 'record_grades', 'approve_discounts'] : [] },
        // Clinical ones open health records, and every opening is logged.
        { title: 'Clinic', keys: (enabledModules || []).includes('clinic') ? ['register_patients', 'clinical_notes', 'prescribe', 'dispense', 'lab_results', 'admit_discharge', 'manage_claims', 'manage_clinic'] : [] },
        // Sell controlled products is for till staff, who need no access to the page.
        { title: 'Controlled products', keys: (enabledModules || []).includes('controlled') ? ['sell_controlled', 'manage_controlled'] : [] },
        { title: 'Kitchen', keys: (enabledModules || []).includes('kitchen') ? ['kitchen_display', 'manage_recipes'] : [] },
        { title: 'System Security', keys: editDeletePermissions },
        { title: 'POS Management', keys: posAdminPermissions },
        { title: 'Inventory Logistics', keys: stockTransferPermissions },
        { title: 'Data Handling', keys: importExportPermissions },
    ]
    // What the form shows. Permissions for modules outside the industry are
    // left out, unless this login holds one: it must stay there to be taken
    // away. permissionGroups itself stays whole, because unticking a box on an
    // admin spells out everything from it.
    const fit = fitsIndustry(centralCompany, enabledModules)
    const staffDebt = useStaffDebt()
    // Debt recovery cannot be used while staff are not charged, whoever holds it.
    const usable = (keys) => (staffDebt.on ? keys : keys.filter((key) => !/recovery/i.test(key)))
    // Rooms and rented space, only where the industry has them or this payment
    // method is already set for them.
    const onlyFor = { accommodationSales: 'link:accommodations', rentalSales: 'link:rentals' }
    const paymentModulesShown = PAYMENT_METHOD_MODULES.filter(({ value }) => !onlyFor[value] || fit.part(onlyFor[value]) || (curPropSet?.modules || []).includes(value))
    const mixedGroups = ['Operational Posting', 'Approval Authority', 'System Security', 'Data Handling', 'POS Management', 'Inventory Logistics']
    const groupNeeds = { 'Sales Channels': 'dash:pos', 'Delivery Control': 'dash:delivery', 'POS Management': 'dash:pos' }
    const held = (key) => (loginDetails.permissions || []).includes(key)
    // The industry's own modules lead, straight after which pages may be opened.
    const groupModules = { Folios: 'folios', 'Price lists': 'price-lists', Returns: 'returns', 'Front office': 'front-office', Forecourt: 'forecourt', 'Landed cost': 'landed-cost', 'Recurring billing': 'recurring-billing', 'Delivery runs': 'delivery-runs', 'Cost lines': 'cost-lines', Budgets: 'budgets', 'Asset custody and maintenance': 'asset-care', 'Projects and timesheets': 'projects', 'Construction sites': 'sites', 'Grants and distributions': 'grants', 'Fleet and haulage': 'fleet', Farm: 'farm', 'Work orders and material planning': 'manufacturing', School: 'school', Clinic: 'clinic', 'Controlled products': 'controlled', Kitchen: 'kitchen' }
    const nav = centralCompany?.industryGuide?.layout?.nav || []
    const ownGroups = nav.map((key) => Object.keys(groupModules).find((title) => groupModules[title] === key)).filter(Boolean)
    const inOrder = () => leadWith(permissionGroups.map((group) => group.title), ['Module Access', ...ownGroups]).map((title) => permissionGroups.find((group) => group.title === title))
    const shownPermissions = !fit.chosen ? permissionGroups.map((group) => ({ ...group, keys: usable(group.keys) })) : inOrder().map((group) => ({
        ...group,
        keys: usable(group.keys).filter((key) => held(key) || (fit.part(groupNeeds[group.title]) && (!mixedGroups.includes(group.title) || fit.permission(key)))),
    }))
    const salesPoints = wrhs.filter(soldFrom).map((wrh) => wrh.name)

    // The two slide-over panels. Closing one with changes not saved asks
    // first; the record as it was opened is what the form is compared with.
    const loginFingerprint = (details) => JSON.stringify({ ...details, permissions: [...(details.permissions || [])].sort() })
    const itemFingerprint = (item, chosenCategories, chosenMethods) => JSON.stringify([item, chosenCategories, chosenMethods])
    const closePanel = () => {
        setPanel(null)
        setDiscarding(false)
        setSelectedEmployee(null)
        setDeleteCount(0)
    }
    const requestClose = () => {
        const now = panel === 'login' ? loginFingerprint(loginDetails) : itemFingerprint(curPropSet, selectedCategories, selectedPaymentMethods)
        if (now === opened) closePanel()
        else setDiscarding(true)
    }
    const openLogin = (profile) => {
        const details = handleProfileSelect(profile)
        setOpened(loginFingerprint(details))
        setPanel('login')
    }
    // Other modules (Business Central Access) link to one person's profile
    // here, so whoever was sent can give them what is missing straight away.
    const wantedPerson = useRef(new URLSearchParams(window.location.search).get('person'))
    useEffect(() => {
        const wanted = String(wantedPerson.current || '').trim().toLowerCase()
        if (!wanted || !profiles?.length) return
        wantedPerson.current = null
        const found = profiles.find((profile) => String(profile.emailid || '').trim().toLowerCase() === wanted)
        if (found) openLogin(found)
        // openLogin is remade on every render; the profiles arriving is the trigger.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [profiles])
    const openNewLogin = () => {
        setOpened(loginFingerprint(addProfile()))
        setPanel('login')
    }
    const openItem = (propSet) => {
        const isWarehouse = currentSetting.name === 'warehouses'
        const chosenCategories = isWarehouse ? (propSet.productCategories || []) : []
        const chosenMethods = isWarehouse ? (propSet.paymentMethods || []) : []
        setSelectedCategories(chosenCategories)
        setSelectedPaymentMethods(chosenMethods)
        setPropState('view')
        setCurPropSet(propSet)
        setOpened(itemFingerprint(propSet, chosenCategories, chosenMethods))
        setPanel('item')
    }
    const openNewItem = () => {
        setOpened(itemFingerprint(resetToDefault(currentSetting), [], []))
        setPanel('item')
    }

    // A setup helper draft (Shared/Guide/prefill.js) opens here as a new,
    // unsaved item, and the person saves it with the form's own button. Only
    // values the form offers are kept: a type the list does not have is left
    // blank for the person to choose. A draft whose name or code is already in
    // the list opens the existing item instead, because saving finds records
    // by that field and a "new" one would overwrite it.
    usePrefill(['warehouses', 'paymentMethods', 'uom', 'product_categories'], ({ kind, item }) => {
        const setting = settingGroups.find((group) => group.name === kind)
        if (!setting || workspacePaused || !item) return
        if (panel) {
            const now = panel === 'login' ? loginFingerprint(loginDetails) : itemFingerprint(curPropSet, selectedCategories, selectedPaymentMethods)
            if (now !== opened) {
                setAlertState('info')
                setAlert('Save or close the form you have open, then press Open in form again.')
                setAlertTimeout(5000)
                return
            }
        }
        setCurrentView('general')
        setCurrentSetting(setting)
        const same = (a, b) => String(a || '').trim().toLowerCase() === String(b || '').trim().toLowerCase()
        const identity = { warehouses: ['name', item.name], paymentMethods: ['i_d', item.code], uom: ['code', item.code], product_categories: ['code', item.code] }[kind]
        const existing = (setting[setting.prop] || []).find((row) => same(row?.[identity[0]], identity[1]))
        if (existing) {
            const isWarehouse = kind === 'warehouses'
            setSelectedCategories(isWarehouse ? (existing.productCategories || []) : [])
            setSelectedPaymentMethods(isWarehouse ? (existing.paymentMethods || []) : [])
            setPropState('view')
            setCurPropSet(existing)
            setOpened(itemFingerprint(existing, isWarehouse ? (existing.productCategories || []) : [], isWarehouse ? (existing.paymentMethods || []) : []))
            setPanel('item')
            setAlertState('info')
            setAlert(`"${identity[1]}" is already in the list, so it is shown as saved.`)
            setAlertTimeout(5000)
            return
        }
        const blank = resetToDefault(setting)
        const pick = (value, options) => (options || []).find((option) => same(option, value)) || ''
        let filled = blank
        if (kind === 'warehouses') filled = { ...blank, name: item.name, salesLocation: !!item.sales, purchaseLocation: !!item.purchases }
        if (kind === 'paymentMethods') filled = { ...blank, i_d: item.code, name: item.name, type: pick(item.type, setting.types) }
        if (kind === 'uom') filled = { ...blank, code: item.code, name: item.name, type: pick(item.type, setting.types), base: pick(item.base, setting.bases), multiple: item.multiple ?? '' }
        if (kind === 'product_categories') filled = { ...blank, code: item.code, name: item.name, type: pick(item.type, setting.types) }
        setCurPropSet(filled)
        // Compared with the blank form, so closing without saving asks first.
        setOpened(itemFingerprint(blank, [], []))
        setPanel('item')
    }, settingGroups.length > 0)

    const desktop = !!window.electronAPI?.isElectron
    const hiddenSections = centralCompany?.industryGuide?.hiddenSections || []
    const industryName = (centralCompany?.industryGuide?.profiles || []).find((profile) => profile.key === centralCompany?.industryGuide?.industry)?.name || 'Industry'
    const navigation = [
        ['People and access', [
            ['employees', 'Team Access', IoPeople, true],
            ['approvals', 'Approval Rules', IoCheckmarkDone, canConfigureApprovals && !workspacePaused],
            ['twostep', 'Two-step sign-in', IoShieldCheckmark, canManageTwoStep],
            ['history', 'Change history', IoTime, isTenantAdmin && !desktop],
        ]],
        ['Business set-up', [
            ['industry', `${industryName} set-up`, IoBriefcase, setupOf(centralCompany, enabledModules || []).length > 0 && !workspacePaused],
            ['general', 'General Config', IoOptions, !workspacePaused],
            ['accounting', 'Accounting Links', IoLink, !workspacePaused],
            ['vat', 'VAT', IoCalculator, isTenantAdmin && !workspacePaused],
            ['purchases', 'Purchases', IoCart, isTenantAdmin && !workspacePaused && ['purchase', 'assets'].some((name) => (enabledModules || []).includes(name))],
            ['payroll', 'Payroll Labels', IoPricetags, !workspacePaused],
            ['stock', 'Stock control', IoCube, isTenantAdmin && !workspacePaused],
            ['receipts', 'Receipts', IoReceipt, isTenantAdmin && !workspacePaused],
            ['credit', 'Customer credit', IoWallet, isTenantAdmin && !workspacePaused],
            ['staffdebt', 'Staff debt', IoPersonRemove, isTenantAdmin && !workspacePaused && fit.part('staffDebt')],
        ]],
        ['Workspace', [
            ['company', 'Company Profile', IoBusiness, isTenantAdmin],
            ['billing', desktop ? 'License' : 'Billing & Plan', IoCard, isTenantAdmin],
            ['databases', 'Databases', IoServer, desktop && isTenantAdmin && !workspacePaused],
            ['about', 'About', IoInformationCircle, true],
        ]],
    // A section the workspace's industry has no use for, worked out by the
    // server (Billing/industryProfiles.js). Empty for a workspace without an
    // industry, so it sees every section as before.
    ].map(([title, views]) => [title, views.filter(([key, , , shown]) => shown && !hiddenSections.includes(key))]).filter(([, views]) => views.length)

    const note = settingsNote(centralCompany, currentView, currentSetting?.name, staffDebt.on)

    const renderView = () => {
        switch (currentView) {
            case 'employees':
                return (
                    <TeamList
                        rows={teamRows}
                        total={(profiles || []).length}
                        query={teamQuery}
                        onQuery={setTeamQuery}
                        sort={teamSort}
                        onSort={setTeamSort}
                        status={teamStatus}
                        onStatus={setTeamStatus}
                        pages={MODULE_PAGES}
                        onOpen={openLogin}
                        onAdd={openNewLogin}
                        selectedId={panel === 'login' ? selectedEmployee?.emailid : ''}
                    />
                )
            case 'billing':
                return desktop ? <DesktopLicensePanel /> : (
                    // Two unrelated bills with their own figures, so one shows at a time.
                    <>
                        <SectionHead
                            title='Billing & Plan'
                            description='Your plan, payments and invoices, and the Epsilon AI add-on.'
                            actions={(
                                <Button
                                    onClick={() => {
                                        refreshSettingsData(window.localStorage.getItem('sessn-cmp'), false)
                                        setBillingRefreshKey((prev) => prev + 1)
                                    }}
                                >
                                    <IoRefresh /> Refresh billing data
                                </Button>
                            )}
                        />
                        <Tabs
                            label='Billing sections'
                            items={[{ key: 'billing', label: 'Plan & Billing' }, { key: 'epsilon', label: 'Epsilon AI' }]}
                            value={billingTab}
                            onChange={setBillingTab}
                        />
                        {/* Both stay mounted and only one is shown, so switching between
                            them does not load either again. The key above remounts both,
                            which is how Refresh gets fresh figures. */}
                        <div hidden={billingTab !== 'billing'}>
                            <BillingSettingsPanel key={billingRefreshKey} />
                        </div>
                        <div hidden={billingTab !== 'epsilon'}>
                            <EpsilonBillingCard key={billingRefreshKey} />
                        </div>
                    </>
                )
            case 'accounting':
                return (
                    <AccountingLinks
                        mappings={accountingMappings}
                        accounts={postingAccounts}
                        loading={isAccountingLoading}
                        saving={isAccountingSaving}
                        onRefresh={loadAccountingMappings}
                        onSave={saveAccountingMappings}
                        onField={updateAccountingField}
                        onListField={updateAccountingListField}
                        onPaymentMethod={updatePaymentMethodLink}
                    />
                )
            case 'approvals':
                return (
                    <ApprovalRules
                        config={approvalConfig}
                        centralCompany={centralCompany}
                        enabledModules={enabledModules}
                        canEdit={canConfigureApprovals}
                        onSaveModule={saveApprovalModule}
                        profiles={profiles}
                        employees={employees}
                        focus={approvalFocus}
                        onOpenTeam={() => setCurrentView('employees')}
                    />
                )
            case 'industry':
                return <IndustrySetup name={industryName} />
            case 'stock':
                return <StockControlSettings isAdmin={isTenantAdmin} />
            case 'receipts':
                return <ReceiptSettings isAdmin={isTenantAdmin} />
            case 'credit':
                return <CustomerCreditSettings isAdmin={isTenantAdmin} />
            case 'purchases':
                return <PurchaseSettings isAdmin={isTenantAdmin} modules={enabledModules || []} />
            case 'vat':
                return <VatSettings isAdmin={isTenantAdmin} />
            case 'staffdebt':
                return <StaffDebtSettings isAdmin={isTenantAdmin} onOpenLinks={() => setCurrentView('accounting')} />
            case 'payroll':
                return (
                    <>
                        <SectionHead title='Payroll Labels' description='The column names used when payroll figures are imported.' />
                        <Card title='Column Management'>
                            <form className='settings-add-label' onSubmit={(e) => { e.preventDefault(); addColumn() }}>
                                <Field label={writeStatus === 'Edit' ? `New name for ${editCol}` : 'New Column Name'}>
                                    <input name='colname' type='text' placeholder='Enter label name...' value={colname} onChange={(e) => setColname(e.target.value)} />
                                </Field>
                                <Button variant='primary' type='submit'>{writeStatus === 'Edit' ? 'Update' : 'Add Column'}</Button>
                                {writeStatus === 'Edit' && <Button onClick={() => { setEditCol(null); setColname(''); setWriteStatus('Add') }}>Cancel</Button>}
                            </form>
                        </Card>
                        <Card flush>
                            {colSettings.import_columns?.length ? (
                                <Paged rows={colSettings.import_columns} label='payroll labels' followNew>{(shown, start) => <ul className='settings-labels'>
                                    {shown.map((col, at) => (
                                        <li key={start + at}>
                                            <span>{col}</span>
                                            <Button variant='quiet' small onClick={() => { setWriteStatus('Edit'); setColname(col); setEditCol(col) }}>Rename</Button>
                                            <Button variant='quiet' small iconOnly aria-label={`Delete ${col}`} title='Delete' onClick={() => delColumn(start + at)}><IoTrash /></Button>
                                        </li>
                                    ))}
                                </ul>}</Paged>
                            ) : <Empty>No payroll columns yet.</Empty>}
                        </Card>
                    </>
                )
            case 'general':
                return (
                    <GeneralConfig
                        groups={settingGroups}
                        centralCompany={centralCompany}
                        enabledModules={enabledModules}
                        setting={currentSetting}
                        onSetting={handleSettingSelect}
                        panelOpen={panel === 'item'}
                        item={curPropSet}
                        isNew={propState === 'new'}
                        setItem={setCurPropSet}
                        onItem={handlePropSetChange}
                        onItemModule={toggleCurPropSetModule}
                        onNew={openNewItem}
                        onOpen={openItem}
                        onClose={requestClose}
                        onSave={saveSettings}
                        onDelete={deleteSettingsProp}
                        canDelete={companyRecord?.access === 'admin'}
                        warehouses={wrhs}
                        categories={categories}
                        paymentMethods={paymentMethods}
                        posModes={posSettings}
                        accounts={postingAccounts}
                        sessionPeriods={sessionPeriods}
                        paymentModules={paymentModulesShown}
                        chosenCategories={selectedCategories}
                        setChosenCategories={setSelectedCategories}
                        chosenMethods={selectedPaymentMethods}
                        setChosenMethods={setSelectedPaymentMethods}
                        canConfigure={canConfigurePosReconciliation}
                        backlogHours={backlogHours}
                        backlogDraft={backlogHoursDraft}
                        setBacklogDraft={setBacklogHoursDraft}
                        onSaveBacklog={saveBacklogHours}
                        reconciliation={posReconciliationConfig}
                        setReconciliation={setPosReconciliationConfig}
                        onReconciliationLocation={togglePosReconciliationLocation}
                        onSaveReconciliation={savePosReconciliationConfig}
                    />
                )
            case 'company':
                return (
                    <CompanyProfile
                        profile={companyProfile}
                        loadState={companyLoad}
                        onRetry={() => setCompanyTry((n) => n + 1)}
                        pictures={companyPictures}
                        onField={handleCompanyFieldChange}
                        onFile={handleCompanyFileChange}
                        onSave={saveCompanyProfile}
                        onAddresses={(reportAddresses) => setCompanyProfile((prev) => ({ ...prev, reportAddresses }))}
                    />
                )
            case 'twostep':
                return <TwoStepSettings fetchServer={fetchServer} server={server} />
            case 'history':
                return <ChangeHistory fetchServer={fetchServer} server={server} />
            case 'about':
                return (
                    <>
                        <SectionHead title='About' description='Enterprise Compute, and the terms it is provided under.' />
                        <Card>
                            {desktop && <dl className='settings-facts settings-gap-below'><div className='settings-fact'><dt>App Version</dt><dd>{appVersion || 'Loading...'}</dd></div></dl>}
                            <div className='ux-actions'>
                                <Button onClick={() => Navigate('/privacy')}>Privacy Policy</Button>
                                <Button onClick={() => Navigate('/terms')}>Terms of Service</Button>
                            </div>
                        </Card>
                    </>
                )
            case 'databases':
                return (
                    <>
                        <SectionHead title='Databases' description={<>You're currently in <strong>{companyProfile?.name || company}</strong>.</>} />
                        <Card footer={<Button variant='primary' onClick={() => Navigate('/?desktopSwitch=1')}>Switch or Create Database</Button>}>
                            <div className='settings-prose'>
                                <p>
                                    This install can hold more than one local database (e.g. a
                                    separate company, or a branch under the same license).
                                </p>
                                <p>
                                    Switching requires the master password set up for this
                                    installation. Databases you don't explicitly log out of, and
                                    whose session hasn't expired, resume instantly without logging
                                    in again. Switching here never logs out any other database.
                                </p>
                            </div>
                        </Card>
                    </>
                )
            default:
                return null
        }
    }

    // Billing and team changes are for an admin; anyone else on an expired
    // workspace sees the expired screen.
    if (workspacePaused && !isTenantAdmin) return <LicenseExpired />

    return (
        <div className='ux settings-page'>
            <nav className='settings-menu' aria-label='Settings sections'>
                <h1 className='ux-title'>Settings</h1>
                {navigation.map(([title, views]) => (
                    <div className='settings-menu-group' key={title}>
                        <h2>{title}</h2>
                        {views.map(([key, label, Icon]) => (
                            <button key={key} type='button' data-view={key} aria-current={currentView === key ? 'page' : undefined} onClick={() => setCurrentView(key)}>
                                <Icon aria-hidden='true' /> {label}
                            </button>
                        ))}
                    </div>
                ))}
                <select className='ux-input settings-menu-select' aria-label='Settings section' value={currentView} onChange={(e) => setCurrentView(e.target.value)}>
                    {navigation.map(([title, views]) => (
                        <optgroup key={title} label={title}>
                            {views.map(([key, label]) => <option key={key} value={key}>{label}</option>)}
                        </optgroup>
                    ))}
                </select>
            </nav>

            <main className='settings-main'>
                {workspacePaused && (
                    <div className='settings-gap-below' role='status'>
                        <Notice tone='warn' title='Subscription expired' action={<Button variant='primary' onClick={() => Navigate('/renew')}>Renew Subscription</Button>}>
                            Only the company profile, team access and billing can be changed until the subscription is renewed.
                        </Notice>
                    </div>
                )}
                {note ? <p className='settings-industry-note'><IoBriefcase aria-hidden='true' /> {note}</p> : null}
                {renderView()}
            </main>

            {panel === 'login' && currentView === 'employees' && (
                <ProfilePanel
                    key={selectedEmployee?.emailid || 'new'}
                    person={selectedEmployee}
                    employees={employees}
                    currentProfiles={currentProfiles}
                    details={loginDetails}
                    onField={handleLoginDetailsChange}
                    onPermission={handlePermissionsChange}
                    landingChoices={landingChoices}
                    groups={shownPermissions}
                    locations={salesPoints}
                    backlogHours={backlogHours}
                    seats={epsilonSeatInfo}
                    desktop={desktop}
                    isOwner={isOwnerProfile(selectedEmployee)}
                    isSelf={!!selectedEmployee && sameEmail(selectedEmployee.emailid, companyRecord?.emailid)}
                    isAdmin={isAdminProfile(selectedEmployee)}
                    viewerIsOwner={isWorkspaceOwner}
                    canGiveTwoStep={isWorkspaceOwner && !desktop && !(selectedEmployee && isOwnerProfile(selectedEmployee))}
                    twoStepOn={!!(DBProfiles || []).find((p) => sameEmail(p.emailid, selectedEmployee?.emailid))?.twoStepEnabled}
                    onResetTwoStep={() => resetTwoStepFor(selectedEmployee.emailid)}
                    confirmingDelete={!!selectedEmployee && deleteCount === selectedEmployee.emailid}
                    onSave={saveLoginDetails}
                    onDelete={deleteProfile}
                    onClose={requestClose}
                    approvalConfig={approvalConfig}
                    onOpenApprovals={canConfigureApprovals ? (moduleKey, who) => { closePanel(); setApprovalFocus({ module: moduleKey, who, at: Date.now() }); setCurrentView('approvals') } : null}
                />
            )}

            {approvalReport && (
                <Dialog
                    title='Approval Rules were updated'
                    onClose={() => setApprovalReport(null)}
                    onSubmit={() => setApprovalReport(null)}
                    footer={<Button variant='primary' type='submit'>OK</Button>}
                >
                    {approvalReport.map((line) => <p key={line}>{line}</p>)}
                    <p className='ux-note'>Requests already approved by them keep those approvals. Change the workflows any time in Settings, Approval Rules.</p>
                </Dialog>
            )}

            {discarding && (
                <Dialog
                    title='Close without saving?'
                    onClose={() => setDiscarding(false)}
                    onSubmit={closePanel}
                    footer={<><Button onClick={() => setDiscarding(false)}>Keep editing</Button><Button variant='danger' type='submit'>Discard changes</Button></>}
                >
                    <p>The changes made on this panel have not been saved.</p>
                </Dialog>
            )}

            {ownPasswordPrompt && (
                <ConfirmPassword
                    message={ownPasswordPrompt.message}
                    value={ownPasswordValue}
                    onChange={setOwnPasswordValue}
                    onCancel={() => closeOwnPasswordPrompt(null)}
                    onConfirm={closeOwnPasswordPrompt}
                />
            )}
            <Toast message={saveStatus} />
        </div>
    )
}

export default Settings


/**
* Paste one or more documents here
*/
// {
//     "_id": {
//       "$oid": "67f85d4d68ace6c4be01a91f"
//     },
//     "g/l code": 50001,
//     "begin-code": 50001,
//     "name": "Expenses",
//     "end-code": 60000,
//     "header-type": "header",
//     "accounts":[
//       {
//         "header-code": 50001,
//         "g/l code": 50002,
//         "begin-code": 50002,
//         "name":"IT Expenses",
//         "end-code": 51000,
//         "header-type": "sub-header"
//       },
//       {
//         "header-code": 50001,
//         "g/l code": 51001,
//         "begin-code": 51001,
//         "name":"Admin Expenses",
//         "end-code": 52000,
//         "header-type": "sub-header"
//       },
//       {
//         "header-code": 50001,
//         "g/l code": 52001,
//         "begin-code": 52001,
//         "name":"Maintenance Expenses",
//         "end-code": 53000,
//         "header-type": "sub-header"
//       },
//       {
//         "header-code": 50001,
//         "g/l code": 53001,
//         "begin-code": 53001,
//         "name":"Hotel&Travels Expenses",
//         "end-code": 54000,
//         "header-type": "sub-header"
//       },
//       {
//         "header-code": 50001,
//         "g/l code": 54001,
//         "begin-code": 54001,
//         "name":"Salary and Wages",
//         "end-code": 55000,
//         "header-type": "sub-header"
//       },
//       {
//         "header-code": 50001,
//         "g/l code": 55001,
//         "begin-code": 55001,
//         "name":"Other Expenses",
//         "end-code": 56000,
//         "header-type": "sub-header"
//       },
//         {
//         "header-code": 50001,
//         "sub-header-code": 50002,
//         "g/l code": 50020,
//         "name": "MTN Subscription",
//         "type": ""
//       },
//           {
//         "header-code": 50001,
//         "sub-header-code": 50002,
//         "g/l code": 50030,
//         "name": "Computer Maintenance",
//         "type": ""
//       },
//       {
//         "header-code": 50001,
//         "sub-header-code": 51001,
//         "g/l code": 51020,
//         "name": "Diesel & Lubricant",
//         "type": ""
//       },
//       {
//         "header-code": 50001,
//         "sub-header-code": 51001,
//         "g/l code": 51030,
//         "name": "Printing and Stationery",
//         "type": ""
//       },
//           {
//         "header-code": 50001,
//         "sub-header-code": 51001,
//         "g/l code": 51040,
//         "name": "NEPA",
//         "type": ""
//       },
//           {
//         "header-code": 50001,
//         "sub-header-code": 51001,
//         "g/l code": 51050,
//         "name": "DSTV Subscription",
//         "type": ""
//       },
//           {
//         "header-code": 50001,
//         "sub-header-code": 51001,
//         "g/l code": 51060,
//         "name": "Telephone Subscription",
//         "type": ""
//       },
//           {
//         "header-code": 50001,
//         "sub-header-code": 51001,
//         "g/l code": 51070,
//         "name": "Fitting & Lighting",
//         "type": ""
//       },
//           {
//         "header-code": 50001,
//         "sub-header-code": 51001,
//         "g/l code": 51080,
//         "name": "Sewage Evacuation",
//         "type": ""
//       },
//           {
//         "header-code": 50001,
//         "sub-header-code": 51001,
//         "g/l code": 51090,
//         "name": "Sanitation & Waste",
//         "type": ""
//       },
//           {
//         "header-code": 50001,
//         "sub-header-code": 51001,
//         "g/l code": 51100,
//         "name": "Cooking gas",
//         "type": ""
//       },
//           {
//         "header-code": 50001,
//         "sub-header-code": 51001,
//         "g/l code": 51110,
//         "name": "Staff Uniform",
//         "type": ""
//       },
//       {
//         "header-code": 50001,
//         "sub-header-code": 51001,
//         "g/l code": 51120,
//         "name": "First Aid",
//         "type": ""
//       },
//       {
//         "header-code": 50001,
//         "sub-header-code": 52001,
//         "g/l code": 52020,
//         "name": "Electrical Repairs",
//         "type": ""
//       },
//       {
//         "header-code": 50001,
//         "sub-header-code": 52001,
//         "g/l code": 52030,
//         "name": "Plumbing Repairs",
//         "type": ""
//       },
//       {
//         "header-code": 50001,
//         "sub-header-code": 52001,
//         "g/l code": 52040,
//         "name": "Generator Repairs",
//         "type": ""
//       },
//       {
//         "header-code": 50001,
//         "sub-header-code": 52001,
//         "g/l code": 52050,
//         "name": "Refrigerator Repairs",
//         "type": ""
//       },
//       {
//         "header-code": 50001,
//         "sub-header-code": 52001,
//         "g/l code": 52060,
//         "name": "General Maintenance",
//         "type": ""
//       },
//       {
//         "header-code": 50001,
//         "sub-header-code": 52001,
//         "g/l code": 52070,
//         "name": "Furniture Maintenance",
//         "type": ""
//       },
//       {
//         "header-code": 50001,
//         "sub-header-code": 52001,
//         "g/l code": 52080,
//         "name": "Building Maintenance",
//         "type": ""
//       },
//       {
//         "header-code": 50001,
//         "sub-header-code": 52001,
//         "g/l code": 52090,
//         "name": "CCTV Maintenance",
//         "type": ""
//       },
//           {
//         "header-code": 50001,
//         "sub-header-code": 52001,
//         "g/l code": 52100,
//         "name": "Musical Expenses",
//         "type": ""
//       },
//           {
//         "header-code": 50001,
//         "sub-header-code": 53001,
//         "g/l code": 53020,
//         "name": "Transport",
//         "type": ""
//       },
//       {
//         "header-code": 50001,
//         "sub-header-code": 54001,
//         "g/l code": 54020,
//         "name": "Staff Salary",
//         "type": ""
//       },
//       {
//         "header-code": 50001,
//         "sub-header-code": 54001,
//         "g/l code": 54030,
//         "name": "Security Salary",
//         "type": ""
//       },
//       {
//         "header-code": 50001,
//         "sub-header-code": 54001,
//         "g/l code": 54040,
//         "name": "Staff Welfare",
//         "type": ""
//       },
//       {
//         "header-code": 50001,
//         "sub-header-code": 54001,
//         "g/l code": 54050,
//         "name": "Adhoc Staff",
//         "type": ""
//       },
//       {
//         "header-code": 50001,
//         "sub-header-code": 54001,
//         "g/l code": 54060,
//         "name": "Salary & Wages",
//         "type": ""
//       },
//       {
//         "header-code": 50001,
//         "sub-header-code": 54001,
//         "g/l code": 54070,
//         "name": "Medical",
//         "type": ""
//       },
//       {
//         "header-code": 50001,
//         "sub-header-code": 54001,
//         "g/l code": 54080,
//         "name": "Hiring",
//         "type": ""
//       },
//       {
//         "header-code": 50001,
//         "sub-header-code": 54001,
//         "g/l code": 54090,
//         "name": "Laundry Services",
//         "type": ""
//       },
//       {
//         "header-code": 50001,
//         "sub-header-code": 55001,
//         "g/l code": 55020,
//         "name": "Other Expenses",
//         "type": ""
//       },
//       {
//         "header-code": 50001,
//         "sub-header-code": 55001,
//         "g/l code": 55030,
//         "name": "Entertainment",
//         "type": ""
//       },
//       {
//         "header-code": 50001,
//         "sub-header-code": 55001,
//         "g/l code": 55040,
//         "name": "Donation",
//         "type": ""
//       },
//       {
//         "header-code": 50001,
//         "sub-header-code": 55001,
//         "g/l code": 55050,
//         "name": "Director Remuneration",
//         "type": ""
//       },
//       {
//         "header-code": 50001,
//         "sub-header-code": 55001,
//         "g/l code": 55060,
//         "name": "PR",
//         "type": ""
//       }
//       ]
//   }
