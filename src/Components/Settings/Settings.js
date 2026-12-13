import './Settings.css'
import { useEffect, useState, useContext } from 'react'
import { useNavigate } from 'react-router-dom'
import ContextProvider from '../../Resources/ContextProvider'
import ReportAddresses from './ReportAddresses'
import SignInDevices from './SignInDevices'
import ChangeHistory from './ChangeHistory'
import TwoStepSettings from './TwoStepSettings'
import { motion, AnimatePresence } from 'framer-motion'
import { IoSettings, IoPerson, IoCard, IoOptions, IoAdd, IoTrash, IoSave, IoEye, IoEyeOff, IoInformationCircle, IoServer, IoRefresh, IoTime, IoShieldCheckmark } from 'react-icons/io5'
import BillingSettingsPanel from './BillingSettingsPanel'
import EpsilonBillingCard from './EpsilonBillingCard'
import DesktopLicensePanel from './DesktopLicensePanel'
import { uploadCompanyFile } from '../../Resources/ClientServerAPIConn/API/fileCrudApi'
import heic2any from 'heic2any'
import { openablePages } from '../Shared/modulePages'
import LicenseExpired from '../LandingPage/LicenseExpired'
import { passwordProblem, PASSWORD_HINT } from '../../Resources/passwordRule'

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

// Modules whose approved postings the server can post on its own once the
// final approver approves (wageserver/UserModule/Approvals/autoPost.js), and
// what they are called in the switch's explanation.
// Every kind of request the server can post on approval
// (wageserver/UserModule/Approvals/autoPost.js), worded for the switch.
const AUTO_POST_MODULES = {
    expense: 'expenses',
    purchase: 'purchases (recorded awaiting receipt, as when posted by hand)',
    accommodation: 'accommodation payments',
    sales: 'sales days, debt recoveries, rentals and products added to a posted sales day',
    inventory: 'internal transfers',
    attendance: 'monthly attendance',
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
    const [showPass, setShowPass] = useState(false)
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
    // Team Access: search and order the logins, and search the permissions.
    const [teamQuery, setTeamQuery] = useState('')
    const [teamSort, setTeamSort] = useState('name-asc')
    const [permissionQuery, setPermissionQuery] = useState('')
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
        .flatMap((section) => section?.accounts || [])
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
        'allow_transfer_posts', 'allow_asset_posts', 'allow_depreciation_posts', 'postAttendance', 'postPayroll'
    ]
    const approvalPermissions = [
        'approve_postsales', 'approve_postaddSalesProduct', 'approve_postrentals',
        'approve_postrecovery', 'approve_postaccommodation', 'approve_postpurchase',
        'approve_postexpense', 'approve_postpayment',
        'approve_postattendance', 'approve_postpayroll', 'approve_posttransfer', 'configure_approvals'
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

    // When the Company view is active, load the central CompanyProfile from the server (authenticated)
    useEffect(() => {
        const loadCentralProfile = async () => {
            try {
                const resp = await fetchServer('POST', {}, 'getCompanyProfile', server)
                if (!resp || resp.err) return
                if (resp.record) setCompanyProfile({ ...resp.record })
            } catch (e) {
                // ignore; fallback to companyRecord
            }
        }

        if (currentView === 'company') {
            loadCentralProfile()
        }
    }, [currentView, company, fetchServer, server])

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
        // show immediate local preview like employee photo flow
        try {
            const previewUrl = URL.createObjectURL(uploadBlob)
            if (kind === 'logo') setCompanyProfile((prev) => ({ ...prev, logoUrl: previewUrl }))
                else if (kind === 'signature') setCompanyProfile((prev) => ({ ...prev, signatureUrl: previewUrl }))
        } catch (err) {
        // ignore preview failures
        }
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
                            setAlertState('error')
                            setAlert('Logo uploaded but failed to save to Company Profile. Please Save Company Profile manually.')
                            setAlertTimeout(6000)
                        }
                    } catch (e) {
                        console.warn('Persist logo error', e)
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
                            setAlertState('error')
                            setAlert('Signature uploaded but failed to save to Company Profile. Please Save Company Profile manually.')
                            setAlertTimeout(6000)
                        }
                    } catch (e) {
                        console.warn('Persist signature error', e)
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
                setAlertState('success')
                setAlert(`${kind === 'signature' ? 'Signature' : 'Logo'} uploaded`)
                setAlertTimeout(2000)
            }else{
                setAlertState('error')
                setAlert('Upload succeeded but failed to retrieve file ID')
                setAlertTimeout(4000)
            }
        } catch (err) {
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
            wrhs.forEach((wrh) => {
                if (!wrh.purchase) {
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
        }
    }, [])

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
        if (changed) handleProfileSelect(latest)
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
            const name = employee ? `${employee.firstName || ''} ${employee.lastName || ''}`.trim() : (isSuperAdmin ? 'Super Admin' : profile.emailid)
            return { profile, employee, isSuperAdmin, name: String(name || ''), id: String(profile.emailid || '') }
        }).filter((row) => !query || row.name.toLowerCase().includes(query) || row.id.toLowerCase().includes(query))
        const [key, direction] = teamSort.split('-')
        const sign = direction === 'desc' ? -1 : 1
        return rows.sort((a, b) => sign * a[key].localeCompare(b[key], undefined, { numeric: true, sensitivity: 'base' }))
    })()

    // Permission search: a group shows only the permissions that match, and a
    // group with none is left out. It filters the view only; ticked
    // permissions that are hidden stay ticked.
    const permissionMatches = (permission) => !permissionQuery.trim() || String(permission).toLowerCase().includes(permissionQuery.trim().toLowerCase())

    const saveApprovalConfig = async () => {
        if (!canConfigureApprovals) {
            setAlertState('error')
            setAlert('Approval configuration is restricted to admins.')
            setAlertTimeout(3000)
            return
        }
        setSaveStatus('Saving Approval Configuration...')
        try {
            const payload = {
                ...approvalConfig,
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
            setSaveStatus('Approval Configuration Saved')
            setTimeout(() => setSaveStatus(''), 2500)
        } catch (error) {
            setSaveStatus('')
            setAlertState('error')
            setAlert(error.message || 'Failed to save approval configuration')
            setAlertTimeout(4000)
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

    const updateApprovalModule = (moduleName, field, value) => {
        setApprovalConfig((prev) => ({
            ...prev,
            modules: {
                ...(prev.modules || {}),
                [moduleName]: {
                    ...((prev.modules || {})[moduleName] || {}),
                    [field]: field === 'finalLevel' ? Number(value || 0) : value,
                }
            }
        }))
    }

    const updateApprovalApprover = (moduleName, approverId, field, value) => {
        setApprovalConfig((prev) => {
            const moduleConfig = (prev.modules || {})[moduleName] || {}
            const approvers = moduleConfig.approverIds || {}
            const current = approvers[approverId] || { rank: 0, sections: ['all'] }
            return {
                ...prev,
                modules: {
                    ...(prev.modules || {}),
                    [moduleName]: {
                        ...moduleConfig,
                        approverIds: {
                            ...approvers,
                            [approverId]: {
                                ...current,
                                [field]: field === 'rank' ? Number(value || 0) : String(value || '').split(',').map((item) => item.trim()).filter(Boolean)
                            }
                        }
                    }
                }
            }
        })
    }

    // window.prompt used to be used here, Electron's renderer doesn't
    // reliably support it (confirmed: it just silently does nothing there,
    // whereas it shows a real native OS dialog on the web build), so this
    // needs to work identically on both without relying on any native
    // browser dialog at all. A real in-app modal, rendered once below.
    const [approverModal, setApproverModal] = useState(null) // { moduleName, value } | null
    const addApprovalApprover = (moduleName) => {
        setApproverModal({ moduleName, value: '' })
    }
    const confirmAddApprover = () => {
        const approverId = (approverModal?.value || '').trim()
        if (!approverId) { setApproverModal(null); return }
        updateApprovalApprover(approverModal.moduleName, approverId, 'sections', 'all')
        setApproverModal(null)
    }

    const removeApprovalApprover = (moduleName, approverId) => {
        setApprovalConfig((prev) => {
            const moduleConfig = (prev.modules || {})[moduleName] || {}
            const approvers = { ...(moduleConfig.approverIds || {}) }
            delete approvers[approverId]
            return {
                ...prev,
                modules: {
                    ...(prev.modules || {}),
                    [moduleName]: { ...moduleConfig, approverIds: approvers }
                }
            }
        })
    }

    const resetToDefault = (setting) => {
        setPropState('new')
        setSelectedCategories([])
        setSelectedPaymentMethods([])
        setCurPropSet(null)
        switch (setting.name) {
            case 'warehouses':
                setCurPropSet(defaultWarehouse)
                break
            case 'uom':
                setCurPropSet({ ...defaultUom })
                break
            case 'product_categories':
                setCurPropSet(defaultCategories)
                break
            case 'paymentMethods':
                setCurPropSet(defaultPaymentMethods)
                break
            case 'posSettings': {
                // POS modes are fixed (Shop, Restaurant) and cannot be created,
                // so the form opens on the active mode. It used to open on a
                // blank default that Save ignored, so a change made there (mark-up,
                // say) looked saved and was lost.
                const mode = posSettings.find((pos) => pos.active) || posSettings[0]
                if (mode) {
                    setPropState('view')
                    setCurPropSet({ ...mode })
                } else {
                    setCurPropSet(defaultPosSettings)
                }
                break
            }
            default:
                break
        }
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
                    const newWarehouse = {
                        ...curPropSet,
                        productCategories: selectedCategories,
                        paymentMethods: selectedPaymentMethods
                    }
                    // Only one warehouse can be the Primary Purchase Location.
                    // Making this one primary demotes any other that held it.
                    const existingWarehouses = newWarehouse.purchase
                        ? wrhs.map((wrh) => (wrh.purchase ? { ...wrh, purchase: false } : wrh))
                        : wrhs
                    const resps = await fetchServer("POST", {
                        prop: [{ name: 'warehouses' }, {
                            ...currentSetting,
                            warehouses: [...existingWarehouses, newWarehouse]
                        }]
                    }, "updateSettings", server)
                    if (resps.err) {
                        console.log(resps.mess)
                        setSaveStatus('Error Saving Settings')
                        setTimeout(() => {
                            setSaveStatus('')
                        }, 3000)
                    } else {
                        setSaveStatus('Saved')
                        getSettings(company, companyRecord)
                        setTimeout(() => {
                            setSaveStatus('')
                        }, 3000)
                    }
                } else {
                    // Only one warehouse can be the Primary Purchase Location.
                    // Making this one primary demotes any other that held it.
                    const updatedWarehouses = wrhs.map((wrh) => {
                        if (wrh.name === curPropSet.name) {
                            return {
                                ...curPropSet,
                                productCategories: selectedCategories,
                                paymentMethods: selectedPaymentMethods
                            }
                        }
                        if (curPropSet.purchase && wrh.purchase) {
                            return { ...wrh, purchase: false }
                        }
                        return wrh
                    })
                    const resps = await fetchServer("POST", {
                        prop: [{ name: 'warehouses' }, { ...currentSetting, warehouses: updatedWarehouses }]
                    }, "updateSettings", server)
                    if (resps.err) {
                        console.log(resps.mess)
                        setSaveStatus('Error Saving Settings')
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
                break
            case 'uom':
                if (propState === 'new') {
                    const resps = await fetchServer("POST", {
                        prop: [{ name: 'uom' }, { ...currentSetting, mearsures: [...uoms, curPropSet] }]
                    }, "updateSettings", server)
                    if (resps.err) {
                        console.log(resps.mess)
                        setSaveStatus('Error Saving Settings')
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
                    if (resps.err) {
                        console.log(resps.mess)
                        setSaveStatus('Error Saving Settings')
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
                break
            case 'product_categories':
                if (propState === 'new') {
                    const resps = await fetchServer("POST", {
                        prop: [{ name: 'product_categories' }, { ...currentSetting, categories: [...categories, curPropSet] }]
                    }, "updateSettings", server)
                    if (resps.err) {
                        console.log(resps.mess)
                        setSaveStatus('Error Saving Settings')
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
                    if (resps.err) {
                        console.log(resps.mess)
                        setSaveStatus('Error Saving Settings')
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
                break
            case 'paymentMethods':
                if (propState === 'new') {
                    const resps = await fetchServer("POST", {
                        prop: [{ name: 'paymentMethods' }, { ...currentSetting, paymentMethods: [...paymentMethods, curPropSet] }]
                    }, "updateSettings", server)
                    if (resps.err) {
                        console.log(resps.mess)
                        setSaveStatus('Error Saving Settings')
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
                    if (resps.err) {
                        console.log(resps.mess)
                        setSaveStatus('Error Saving Settings')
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
                        getSettings(company, companyRecord)
                        setSaveStatus('Saved')
                        setTimeout(() => {
                            setSaveStatus('')
                        }, 3000)
                    }
                } else {
                    // Nothing is sent without a mode picked; this used to leave
                    // "Saving..." on screen with nothing saved.
                    setSaveStatus('Pick Shop or Restaurant on the left first, then save.')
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
                if (resps.err) {
                    console.log(resps.mess)
                    setSaveStatus('Error Deleting Settings')
                    setTimeout(() => {
                        setSaveStatus('')
                    }, 3000)
                } else {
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
                if (resps1.err) {
                    console.log(resps1.mess)
                    setSaveStatus('Error Deleting Settings')
                    setTimeout(() => {
                        setSaveStatus('')
                    }, 3000)
                } else {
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
                if (resps2.err) {
                    console.log(resps2.mess)
                    setSaveStatus('Error Deleting Settings')
                    setTimeout(() => {
                        setSaveStatus('')
                    }, 3000)
                } else {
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
                if (resps3.err) {
                    console.log(resps3.mess)
                    setSaveStatus('Error Deleting Settings')
                    setTimeout(() => {
                        setSaveStatus('')
                    }, 3000)
                } else {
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
        setShowPass(false)
        setDeleteCount(0)
        setSelectedEmployee(profile)
        setLoginDetails({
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
        })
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
            const permissions = checked
                ? [...prevState.permissions, value]
                : prevState.permissions.filter(permission => permission !== value)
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
                        fail(accessResp.mess)
                        return
                    }
                    setSelectedEmployee((current) => current && ({ ...current, status: loginDetails.accessLevel, access: loginDetails.accessLevel }))
                }
                setLoginDetails((current) => ({ ...current, password: '' }))
                setSaveStatus('Saved')
                setTimeout(() => {
                    setSaveStatus('')
                }, 3000)
                fetchProfiles(company)
                fetchEpsilonSeatInfo(company)
            }
        } else {
            if (loginDetails.email && loginDetails.password && loginDetails.permissions.length) {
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
                    status: loginDetails.accessLevel === 'admin' ? 'admin' : 'user',
                    access: loginDetails.accessLevel === 'admin' ? 'admin' : 'user',
                    defaultModule: loginDetails.defaultModule || ''
                }
                // The admin's record may carry a default page of its own, or a
                // password field; neither belongs to the new login.
                delete newProfile.password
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
                    handleProfileSelect(newProfile)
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
                    setSelectedEmployee(null)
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

    const delColumn = async (e) => {
        setSaveStatus('Saving...')
        setChangingSettings(true)
        const colid = Number(e.target.getAttribute('name'))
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

    const renderAccountingSelect = (label, value, onChange) => (
        <div className='inpcov settings-accounting-field'>
            <div>{label}</div>
            <select className='forminp' value={value || ''} onChange={(e) => onChange(e.target.value)}>
                <option value=''>Select G/L account</option>
                {postingAccounts.map((account) => (
                    <option key={account['g/l code']} value={account['g/l code']}>
                        {`${account['g/l code']} - ${account.name}`}
                    </option>
                ))}
            </select>
        </div>
    )

    const renderAccountingList = (title, rows = [], field, onChange) => (
        <div className='settings-accounting-card'>
            <div className='settings-accounting-card-header'>
                <h3>{title}</h3>
                <span>{rows.length} item{rows.length === 1 ? '' : 's'}</span>
            </div>
            <div className='settings-accounting-table'>
                {rows.map((row, index) => (
                    <div className='settings-accounting-row' key={`${title}-${row.key}-${index}`}>
                        <div className='settings-accounting-row-label'>{row.label || row.key}</div>
                        <select className='forminp' value={row[field] || ''} onChange={(e) => onChange(index, e.target.value)}>
                            <option value=''>Select G/L account</option>
                            {postingAccounts.map((account) => (
                                <option key={account['g/l code']} value={account['g/l code']}>
                                    {`${account['g/l code']} - ${account.name}`}
                                </option>
                            ))}
                        </select>
                    </div>
                ))}
            </div>
        </div>
    )

    const renderAccountingView = (variants) => {
        const modules = accountingMappings?.modules || {}

        return (
            <motion.div
                className='accounting-settings'
                initial="initial" animate="animate" exit="exit" variants={variants}
                transition={{ duration: 0.4 }}
            >
                <div className='general-details settings-accounting-layout'>
                    <div className='form-card settings-accounting-shell'>
                        <div className='settings-accounting-hero'>
                            <div>
                                <div className='formtitle'><IoSettings /> Operational G/L Linking</div>
                                <p className='settings-accounting-copy'>
                                    Link each operational area to the G/L accounts it should affect. These links stay separate from the payment-method account number field and are preserved during COA re-initialization unless you change them.
                                </p>
                                <div className='settings-accounting-help'>
                                    <strong>How this works:</strong>
                                    <span>Operational modules post source documents only. The backend accounting engine reads those source documents, combines them with manual journals and closings, then produces COA balances, Trial Balance, Balance Sheet, Profit & Loss, and ledger drill-downs.</span>
                                </div>
                            </div>
                            <div className='settings-accounting-actions'>
                                <button className='savebtn' onClick={loadAccountingMappings} disabled={isAccountingLoading}>
                                    {isAccountingLoading ? 'Refreshing...' : 'Refresh Links'}
                                </button>
                                <button className='savebtn' onClick={saveAccountingMappings} disabled={isAccountingSaving || isAccountingLoading}>
                                    <IoSave /> {isAccountingSaving ? 'Saving...' : 'Save Links'}
                                </button>
                            </div>
                        </div>

                        {isAccountingLoading && !accountingMappings ? (
                            <div className='settings-accounting-empty'>Loading accounting links...</div>
                        ) : (
                            <div className='settings-accounting-grid'>
                                <div className='settings-accounting-card'>
                                    <div className='settings-accounting-card-header'>
                                        <h3>Orders</h3>
                                        <span>Default order posting</span>
                                    </div>
                                    <div className='settings-accounting-fields'>
                                        {renderAccountingSelect('Revenue Account', modules.orders?.revenueAccount, (value) => updateAccountingField('orders', 'revenueAccount', value))}
                                        {renderAccountingSelect('Receivable Account', modules.orders?.receivableAccount, (value) => updateAccountingField('orders', 'receivableAccount', value))}
                                    </div>
                                </div>

                                <div className='settings-accounting-card'>
                                    <div className='settings-accounting-card-header'>
                                        <h3>Inventory and Costing</h3>
                                        <span>Stock movement links</span>
                                    </div>
                                    <div className='settings-accounting-fields'>
                                        {renderAccountingSelect('Inventory Account', modules.inventory?.inventoryAccount, (value) => updateAccountingField('inventory', 'inventoryAccount', value))}
                                        {renderAccountingSelect('Inventory Payable', modules.inventory?.payableAccount, (value) => updateAccountingField('inventory', 'payableAccount', value))}
                                        {renderAccountingSelect('Cost of Sales', modules.inventory?.costOfSalesAccount, (value) => updateAccountingField('inventory', 'costOfSalesAccount', value))}
                                        {renderAccountingSelect('Adjustment Account', modules.inventory?.adjustmentAccount, (value) => updateAccountingField('inventory', 'adjustmentAccount', value))}
                                        {renderAccountingSelect('Production WIP', modules.inventory?.workInProgressAccount, (value) => updateAccountingField('inventory', 'workInProgressAccount', value))}
                                        {renderAccountingSelect('Production Variance', modules.inventory?.productionVarianceAccount, (value) => updateAccountingField('inventory', 'productionVarianceAccount', value))}
                                    </div>
                                </div>

                                <div className='settings-accounting-card'>
                                    <div className='settings-accounting-card-header'>
                                        <h3>Direct Purchase</h3>
                                        <span>Default purchase links</span>
                                    </div>
                                    <div className='settings-accounting-fields'>
                                        {renderAccountingSelect('Default Purchase Account', modules.purchase?.directExpenseAccount, (value) => updateAccountingField('purchase', 'directExpenseAccount', value))}
                                        {renderAccountingSelect('Purchase Payable', modules.purchase?.payableAccount, (value) => updateAccountingField('purchase', 'payableAccount', value))}
                                    </div>
                                </div>

                                <div className='settings-accounting-card'>
                                    <div className='settings-accounting-card-header'>
                                        <h3>Vendors</h3>
                                        <span>AP subsidiary ledger links</span>
                                    </div>
                                    <div className='settings-accounting-fields'>
                                        {renderAccountingSelect('Vendor Payable', modules.vendors?.payableAccount, (value) => updateAccountingField('vendors', 'payableAccount', value))}
                                        {renderAccountingSelect('Default Bill Expense', modules.vendors?.expenseAccount, (value) => updateAccountingField('vendors', 'expenseAccount', value))}
                                    </div>
                                </div>

                                <div className='settings-accounting-card'>
                                    <div className='settings-accounting-card-header'>
                                        <h3>Expenses</h3>
                                        <span>Default expense liabilities</span>
                                    </div>
                                    <div className='settings-accounting-fields'>
                                        {renderAccountingSelect('Expense Payable', modules.expenses?.payableAccount, (value) => updateAccountingField('expenses', 'payableAccount', value))}
                                    </div>
                                </div>

                                <div className='settings-accounting-card'>
                                    <div className='settings-accounting-card-header'>
                                        <h3>Sales and Recovery</h3>
                                        <span>Credit sales and employee debt</span>
                                    </div>
                                    <div className='settings-accounting-fields'>
                                        {renderAccountingSelect('Product Revenue', modules.sales?.productRevenueAccount, (value) => updateAccountingField('sales', 'productRevenueAccount', value))}
                                        {renderAccountingSelect('Service Revenue', modules.sales?.serviceRevenueAccount, (value) => updateAccountingField('sales', 'serviceRevenueAccount', value))}
                                        {renderAccountingSelect('Employee Receivable', modules.sales?.employeeReceivableAccount, (value) => updateAccountingField('sales', 'employeeReceivableAccount', value))}
                                        {renderAccountingSelect('Salary Payable', modules.sales?.salaryPayableAccount, (value) => updateAccountingField('sales', 'salaryPayableAccount', value))}
                                    </div>
                                </div>

                                <div className='settings-accounting-card'>
                                    <div className='settings-accounting-card-header'>
                                        <h3>Corporate Sales</h3>
                                        <span>Customer AR and invoice revenue</span>
                                    </div>
                                    <div className='settings-accounting-fields'>
                                        {renderAccountingSelect('Invoice Revenue', modules.corporateSales?.revenueAccount, (value) => updateAccountingField('corporateSales', 'revenueAccount', value))}
                                        {renderAccountingSelect('Customer Receivable', modules.corporateSales?.receivableAccount, (value) => updateAccountingField('corporateSales', 'receivableAccount', value))}
                                    </div>
                                </div>

                                <div className='settings-accounting-card'>
                                    <div className='settings-accounting-card-header'>
                                        <h3>Accommodation</h3>
                                        <span>Room revenue and receivables</span>
                                    </div>
                                    <div className='settings-accounting-fields'>
                                        {renderAccountingSelect('Default Revenue', modules.accommodations?.revenueAccount, (value) => updateAccountingField('accommodations', 'revenueAccount', value))}
                                        {renderAccountingSelect('Receivable Account', modules.accommodations?.receivableAccount, (value) => updateAccountingField('accommodations', 'receivableAccount', value))}
                                    </div>
                                </div>

                                <div className='settings-accounting-card'>
                                    <div className='settings-accounting-card-header'>
                                        <h3>Rentals</h3>
                                        <span>Rental revenue and receivables</span>
                                    </div>
                                    <div className='settings-accounting-fields'>
                                        {renderAccountingSelect('Default Revenue', modules.rentals?.revenueAccount, (value) => updateAccountingField('rentals', 'revenueAccount', value))}
                                        {renderAccountingSelect('Receivable Account', modules.rentals?.receivableAccount, (value) => updateAccountingField('rentals', 'receivableAccount', value))}
                                    </div>
                                </div>

                                <div className='settings-accounting-card'>
                                    <div className='settings-accounting-card-header'>
                                        <h3>Payroll</h3>
                                        <span>Attendance and salary flows</span>
                                    </div>
                                    <div className='settings-accounting-fields'>
                                        {renderAccountingSelect('Salary Expense', modules.payroll?.salaryExpenseAccount, (value) => updateAccountingField('payroll', 'salaryExpenseAccount', value))}
                                        {renderAccountingSelect('Salary Payable', modules.payroll?.salaryPayableAccount, (value) => updateAccountingField('payroll', 'salaryPayableAccount', value))}
                                        {renderAccountingSelect('Employee Receivable', modules.payroll?.employeeReceivableAccount, (value) => updateAccountingField('payroll', 'employeeReceivableAccount', value))}
                                    </div>
                                </div>

                                <div className='settings-accounting-card'>
                                    <div className='settings-accounting-card-header'>
                                        <h3>Assets</h3>
                                        <span>Register, depreciation, and disposal links</span>
                                    </div>
                                    <div className='settings-accounting-fields'>
                                        {renderAccountingSelect('Fixed Asset Account', modules.assets?.fixedAssetAccount, (value) => updateAccountingField('assets', 'fixedAssetAccount', value))}
                                        {renderAccountingSelect('Accumulated Depreciation', modules.assets?.accumulatedDepreciationAccount, (value) => updateAccountingField('assets', 'accumulatedDepreciationAccount', value))}
                                        {renderAccountingSelect('Depreciation Expense', modules.assets?.depreciationExpenseAccount, (value) => updateAccountingField('assets', 'depreciationExpenseAccount', value))}
                                        {renderAccountingSelect('Asset Payable', modules.assets?.payableAccount, (value) => updateAccountingField('assets', 'payableAccount', value))}
                                        {renderAccountingSelect('Disposal Gain', modules.assets?.disposalGainAccount, (value) => updateAccountingField('assets', 'disposalGainAccount', value))}
                                        {renderAccountingSelect('Disposal Loss', modules.assets?.disposalLossAccount, (value) => updateAccountingField('assets', 'disposalLossAccount', value))}
                                    </div>
                                </div>

                                {renderAccountingList('Payment Methods G/L Links', modules.paymentMethods || [], 'accountCode', (index, value) => {
                                    setAccountingMappings((prev) => {
                                        const list = [...(prev?.modules?.paymentMethods || [])]
                                        list[index] = { ...list[index], accountCode: value }
                                        return { ...prev, modules: { ...(prev?.modules || {}), paymentMethods: list } }
                                    })
                                })}
                                {renderAccountingList('Sales Points', modules.sales?.salesPointMappings || [], 'revenueAccount', (index, value) => updateAccountingListField('sales', 'salesPointMappings', index, 'revenueAccount', value))}
                                {renderAccountingList('Purchase Categories', modules.purchase?.categoryMappings || [], 'accountCode', (index, value) => updateAccountingListField('purchase', 'categoryMappings', index, 'accountCode', value))}
                                {renderAccountingList('Expense Categories', modules.expenses?.categoryMappings || [], 'accountCode', (index, value) => updateAccountingListField('expenses', 'categoryMappings', index, 'accountCode', value))}
                                {renderAccountingList('Accommodation Rooms', modules.accommodations?.roomMappings || [], 'revenueAccount', (index, value) => updateAccountingListField('accommodations', 'roomMappings', index, 'revenueAccount', value))}
                                {renderAccountingList('Rental Spaces', modules.rentals?.spaceMappings || [], 'revenueAccount', (index, value) => updateAccountingListField('rentals', 'spaceMappings', index, 'revenueAccount', value))}
                            </div>
                        )}
                    </div>
                </div>
            </motion.div>
        )
    }

    const renderView = () => {
        const variants = {
            initial: { opacity: 0, x: 20 },
            animate: { opacity: 1, x: 0 },
            exit: { opacity: 0, x: -20 }
        }

        switch (currentView) {
            case 'employees':
                return (
                    <motion.div 
                        className='employee-settings'
                        initial="initial" animate="animate" exit="exit" variants={variants}
                        transition={{ duration: 0.4 }}
                    >
                        <div className='sidebar'>
                            <div className='sidebar-header'>
                                <div className="sidebar-title">
                                    <IoPerson /> Employees
                                </div>
                                <button className='add-profile-btn' onClick={addProfile}>
                                    <IoAdd /> Add Profile
                                </button>
                            </div>
                            <div className='team-tools'>
                                <input
                                    className='forminp'
                                    type='search'
                                    placeholder='Search team by name or ID'
                                    aria-label='Search team by name or ID'
                                    value={teamQuery}
                                    onChange={(e) => setTeamQuery(e.target.value)}
                                />
                                <select className='forminp' aria-label='Sort team' value={teamSort} onChange={(e) => setTeamSort(e.target.value)}>
                                    <option value='name-asc'>Name, A to Z</option>
                                    <option value='name-desc'>Name, Z to A</option>
                                    <option value='id-asc'>ID, ascending</option>
                                    <option value='id-desc'>ID, descending</option>
                                </select>
                            </div>
                            <div className='profile-list'>
                                {teamRows.length === 0 && <div className='team-empty'>{teamQuery ? 'No one on the team matches that search.' : 'No team members yet.'}</div>}
                                {teamRows.map(({ profile, employee, isSuperAdmin }, index) => {
                                    return (
                                        <motion.div 
                                            whileHover={{ x: 5 }}
                                            key={profile.emailid || index}
                                            className={'profile-item ' + (selectedEmployee?.emailid === profile.emailid ? 'profile-item-active' : '')}
                                            onClick={() => handleProfileSelect(profile)}
                                        >
                                            <div className="profile-item-info">
                                                <span className="profile-name">
                                                    {employee ? `${employee.firstName} ${employee.lastName}` : (isSuperAdmin ? 'Super Admin' : profile.emailid)}
                                                </span>
                                                <span className="profile-id">{profile.emailid}</span>
                                            </div>
                                        </motion.div>
                                    );
                                })}
                            </div>
                        </div>
                        <div className='employee-details'>
                            <AnimatePresence mode='wait'>
                                <motion.div 
                                    key={selectedEmployee?.emailid || 'new'}
                                    initial={{ opacity: 0, y: 10 }}
                                    animate={{ opacity: 1, y: 0 }}
                                    className='employee-form'
                                >
                                    <div className='formtitle'>
                                        <IoSettings /> {selectedEmployee ? 'Employee Permissions' : 'Create New Profile'}
                                    </div>
                                    
                                    <div className="form-grid">
                                        <div className='inpcov'>
                                            <div>Employee Selection</div>
                                            <select
                                                className='forminp'
                                                name='email'
                                                disabled={!!selectedEmployee}
                                                value={loginDetails.email}
                                                onChange={handleLoginDetailsChange}
                                            >
                                                {!selectedEmployee && <option value={''}>Select Employee</option>}
                                                {!selectedEmployee && <option value={'admin'}>Global Admin</option>}
                                                
                                                {selectedEmployee ? (
                                                    <option value={loginDetails.email}>
                                                        {employees.find(e => e.i_d === loginDetails.email) 
                                                            ? `${employees.find(e => e.i_d === loginDetails.email).firstName} ${employees.find(e => e.i_d === loginDetails.email).lastName}`
                                                            : (selectedEmployee.status === 'admin' || selectedEmployee.access === 'admin' ? 'Super Admin' : loginDetails.email)}
                                                    </option>
                                                ) : (
                                                    employees.map((employee, index) => {
                                                        if (!currentProfiles.includes(employee.i_d) && !employee.dismissalDate) {
                                                            return (
                                                                <option key={index} value={employee.i_d}>
                                                                    {employee.firstName} {employee.lastName} ({employee.i_d})
                                                                </option>
                                                            )
                                                        }
                                                        return null
                                                    })
                                                )}
                                            </select>
                                        </div>

                                         <div className='inpcov'>
                                            <div>Access Password</div>
                                            <div className="input-with-action">
                                                <input
                                                    className='forminp'
                                                    name='password'
                                                    type={showPass ? 'text' : 'password'}
                                                    // Without this the browser fills in the admin's own saved
                                                    // password, which then gets saved as this user's password.
                                                    autoComplete='new-password'
                                                    placeholder={selectedEmployee ? 'Leave blank to keep the current password' : '••••••••'}
                                                    value={loginDetails.password}
                                                    onChange={handleLoginDetailsChange}
                                                />
                                                {selectedEmployee && (
                                                    <button className="view-pass-btn" onClick={() => setShowPass(!showPass)}>
                                                        {showPass ? <IoEyeOff /> : <IoEye />}
                                                    </button>
                                                )}
                                            </div>
                                            {selectedEmployee && (
                                                // Passwords are stored hashed and can't be shown. A
                                                // forgotten one is replaced by typing a new one.
                                                <div className="pass-display-section">
                                                    <span className="pass-toggle-text">Passwords can't be viewed. Type a new one above to replace it.</span>
                                                </div>
                                            )}
                                            <div className="pass-display-section">
                                                <span className="pass-toggle-text">{PASSWORD_HINT}</span>
                                            </div>
                                            {selectedEmployee && isAdminProfile(selectedEmployee) && (() => {
                                                const login = (DBProfiles || []).find((p) => String(p.emailid).toLowerCase() === String(selectedEmployee.emailid).toLowerCase())
                                                const isSelf = String(selectedEmployee.emailid).toLowerCase() === String(companyRecord?.emailid).toLowerCase()
                                                return (
                                                    <div className="pass-display-section two-step-row">
                                                        <span className="pass-toggle-text">Two-step sign-in: {login?.twoStepEnabled ? 'on' : 'set up at next sign-in'}</span>
                                                        {login?.twoStepEnabled && !isSelf ? (
                                                            <button type="button" className="two-step-reset-btn" onClick={() => resetTwoStepFor(selectedEmployee.emailid)}>Reset for a new phone</button>
                                                        ) : null}
                                                    </div>
                                                )
                                            })()}
                                            {ownPasswordPrompt ? (
                                                <div className="own-password-overlay" role="dialog" aria-modal="true" aria-label="Confirm with your password">
                                                    <form className="own-password-card" onSubmit={(e) => { e.preventDefault(); if (ownPasswordValue) closeOwnPasswordPrompt(ownPasswordValue) }}>
                                                        <h3>Confirm it is you</h3>
                                                        <p>{ownPasswordPrompt.message}</p>
                                                        <input type="password" autoComplete="current-password" value={ownPasswordValue} onChange={(e) => setOwnPasswordValue(e.target.value)} autoFocus aria-label="Your password" />
                                                        <div className="own-password-actions">
                                                            <button type="button" onClick={() => closeOwnPasswordPrompt(null)}>Cancel</button>
                                                            <button type="submit" disabled={!ownPasswordValue}>Confirm</button>
                                                        </div>
                                                    </form>
                                                </div>
                                            ) : null}
                                         </div>

                                        <div className='inpcov'>
                                            <div>Access Level</div>
                                            <select
                                                className='forminp'
                                                name='accessLevel'
                                                value={loginDetails.accessLevel || 'user'}
                                                disabled={!!selectedEmployee && (isOwnerProfile(selectedEmployee) || sameEmail(selectedEmployee.emailid, companyRecord?.emailid))}
                                                onChange={handleLoginDetailsChange}
                                            >
                                                <option value='user'>User (only the permissions ticked below)</option>
                                                <option value='admin'>Admin (everything, including Settings)</option>
                                            </select>
                                            {selectedEmployee && isOwnerProfile(selectedEmployee) && <small className='settings-hint'>The workspace owner is always an admin.</small>}
                                            {selectedEmployee && !isOwnerProfile(selectedEmployee) && sameEmail(selectedEmployee.emailid, companyRecord?.emailid) && <small className='settings-hint'>Another admin has to change your own access level.</small>}
                                            {selectedEmployee && !isOwnerProfile(selectedEmployee) && !sameEmail(selectedEmployee.emailid, companyRecord?.emailid) && loginDetails.accessLevel !== (isAdminProfile(selectedEmployee) ? 'admin' : 'user') && <small className='settings-hint'>Saving signs this user out, so the new level applies when they sign in again.</small>}
                                        </div>

                                        {selectedEmployee && <SignInDevices userId={selectedEmployee.emailid} />}

                                        <div className='inpcov'>
                                            <div>Opens On</div>
                                            <select
                                                className='forminp'
                                                name='defaultModule'
                                                value={loginDetails.defaultModule || ''}
                                                onChange={handleLoginDetailsChange}
                                            >
                                                <option value=''>Automatic (as before)</option>
                                                {landingChoices.map((page) => <option key={page.key} value={page.key}>{page.label}</option>)}
                                                {loginDetails.defaultModule && !landingChoices.some((page) => page.key === loginDetails.defaultModule) && (
                                                    <option value={loginDetails.defaultModule}>{loginDetails.defaultModule} (no longer permitted, ignored)</option>
                                                )}
                                            </select>
                                            <small className='settings-hint'>The page this user sees first after signing in. Only modules they are allowed to open are listed.</small>
                                        </div>
                                    </div>



                                    <div className='permission-search'>
                                        <input
                                            className='forminp'
                                            type='search'
                                            placeholder='Search permissions'
                                            aria-label='Search permissions'
                                            value={permissionQuery}
                                            onChange={(e) => setPermissionQuery(e.target.value)}
                                        />
                                        {permissionQuery.trim() && ![modulePermissions, salesPostsPermissions, deliveryPostsPermissions, postingPermissions, approvalPermissions, editDeletePermissions, posAdminPermissions, stockTransferPermissions, importExportPermissions].some((list) => list.some(permissionMatches)) && (
                                            <small className='settings-hint'>No permission matches that search.</small>
                                        )}
                                    </div>
                                    <div className="permissions-container">
                                        <div className="permission-group" style={modulePermissions.some(permissionMatches) ? undefined : { display: 'none' }}>
                                            <div className="group-label">Module Access</div>
                                            <div className='permissions'>
                                                {modulePermissions.filter(permissionMatches).map((p, i) => (
                                                    <label key={i} className='permission-label'>
                                                        <input type='checkbox' value={p} checked={loginDetails.permissions.includes(p) || loginDetails.permissions.includes('all')} onChange={handlePermissionsChange} />
                                                        <span className='permission-text'>{p}</span>
                                                    </label>
                                                ))}
                                            </div>
                                        </div>

                                        <div className="permission-grid">
                                            <div className="permission-group" style={salesPostsPermissions.some(permissionMatches) ? undefined : { display: 'none' }}>
                                                <div className="group-label">Sales Channels</div>
                                                <div className='permissions'>
                                                    {salesPostsPermissions.filter(permissionMatches).map((p, i) => (
                                                        <label key={i} className='permission-label'>
                                                            <input type='checkbox' value={p} checked={loginDetails.permissions.includes(p) || loginDetails.permissions.includes('all')} onChange={handlePermissionsChange} />
                                                            <span className='permission-text'>{p}</span>
                                                        </label>
                                                    ))}
                                                </div>
                                            </div>

                                            <div className="permission-group" style={deliveryPostsPermissions.some(permissionMatches) ? undefined : { display: 'none' }}>
                                                <div className="group-label">Delivery Control</div>
                                                <div className='permissions'>
                                                    {deliveryPostsPermissions.filter(permissionMatches).map((p, i) => (
                                                        <label key={i} className='permission-label'>
                                                            <input type='checkbox' value={p} checked={loginDetails.permissions.includes(p) || loginDetails.permissions.includes('all')} onChange={handlePermissionsChange} />
                                                            <span className='permission-text'>{p}</span>
                                                        </label>
                                                    ))}
                                                </div>
                                            </div>
                                        </div>

                                        <div className="permission-grid">
                                            <div className="permission-group" style={postingPermissions.some(permissionMatches) ? undefined : { display: 'none' }}>
                                                <div className="group-label">Operational Posting</div>
                                                <div className='permissions'>
                                                    {postingPermissions.filter(permissionMatches).map((p, i) => (
                                                        <label key={i} className='permission-label'>
                                                            <input type='checkbox' value={p} checked={loginDetails.permissions.includes(p) || loginDetails.permissions.includes('all')} onChange={handlePermissionsChange} />
                                                            <span className='permission-text'>{p}</span>
                                                        </label>
                                                    ))}
                                                </div>
                                                {loginDetails.permissions.includes('allowBacklogs') && !loginDetails.permissions.includes('all') && (() => {
                                                    // The grant on record, if this profile already holds it and it has not run out.
                                                    const stored = selectedEmployee && (selectedEmployee.permissions || []).includes('allowBacklogs') && Number(selectedEmployee.backlogExpiresAt) > Date.now() ? selectedEmployee : null
                                                    const hours = Number(loginDetails.backlogAccessHours) > 0 ? Number(loginDetails.backlogAccessHours) : backlogHours
                                                    const ends = stored ? Number(stored.backlogGrantedAt || 0) + hours * 60 * 60 * 1000 : null
                                                    return (
                                                        <div className='inpcov backlog-hours'>
                                                            <div>Backlog access lasts (hours)</div>
                                                            <input
                                                                className='forminp'
                                                                type='number'
                                                                min='1'
                                                                max='720'
                                                                name='backlogAccessHours'
                                                                placeholder={`${backlogHours} (workspace default)`}
                                                                value={loginDetails.backlogAccessHours || ''}
                                                                onChange={handleLoginDetailsChange}
                                                            />
                                                            <small>
                                                                {stored && ends
                                                                    ? `Ends ${new Date(ends).toLocaleString()}, then allowBacklogs is unticked by itself. Change the hours to shorten or extend it.`
                                                                    : `Ends ${hours} hours after you save, then allowBacklogs is unticked by itself.`}
                                                            </small>
                                                        </div>
                                                    )
                                                })()}
                                            </div>

                                            <div className="permission-group" style={approvalPermissions.some(permissionMatches) ? undefined : { display: 'none' }}>
                                                <div className="group-label">Approval Authority</div>
                                                <div className='permissions'>
                                                    {approvalPermissions.filter(permissionMatches).map((p, i) => (
                                                        <label key={i} className='permission-label'>
                                                            <input type='checkbox' value={p} checked={loginDetails.permissions.includes(p) || loginDetails.permissions.includes('all')} onChange={handlePermissionsChange} />
                                                            <span className='permission-text'>{p}</span>
                                                        </label>
                                                    ))}
                                                </div>
                                            </div>
                                        </div>

                                        <div className="permission-grid">
                                            <div className="permission-group" style={editDeletePermissions.some(permissionMatches) ? undefined : { display: 'none' }}>
                                                <div className="group-label">System Security</div>
                                                <div className='permissions'>
                                                    {editDeletePermissions.filter(permissionMatches).map((p, i) => (
                                                        <label key={i} className='permission-label'>
                                                            <input type='checkbox' value={p} checked={loginDetails.permissions.includes(p) || loginDetails.permissions.includes('all')} onChange={handlePermissionsChange} />
                                                            <span className='permission-text'>{p}</span>
                                                        </label>
                                                    ))}
                                                </div>
                                            </div>

                                            <div className="permission-group" style={posAdminPermissions.some(permissionMatches) ? undefined : { display: 'none' }}>
                                                <div className="group-label">POS Management</div>
                                                {permissionMatches('see_open_session_sales') && <p style={{ margin: '0 0 8px', fontSize: '0.8rem' }}>see_open_session_sales shows the sales of sessions that are still open, in View Reports and Payment Receipts. Give it only to people who do not close sessions: anyone who does could copy the figures into their count.</p>}
                                                <div className='permissions'>
                                                    {posAdminPermissions.filter(permissionMatches).map((p, i) => (
                                                        <label key={i} className='permission-label'>
                                                            <input type='checkbox' value={p} checked={loginDetails.permissions.includes(p) || loginDetails.permissions.includes('all')} onChange={handlePermissionsChange} />
                                                            <span className='permission-text'>{p}</span>
                                                        </label>
                                                    ))}
                                                </div>
                                            </div>
                                        </div>

                                        <div className="permission-grid">
                                            <div className="permission-group" style={stockTransferPermissions.some(permissionMatches) ? undefined : { display: 'none' }}>
                                                <div className="group-label">Inventory Logistics</div>
                                                <div className='permissions'>
                                                    {stockTransferPermissions.filter(permissionMatches).map((p, i) => (
                                                        <label key={i} className='permission-label'>
                                                            <input type='checkbox' value={p} checked={loginDetails.permissions.includes(p) || loginDetails.permissions.includes('all')} onChange={handlePermissionsChange} />
                                                            <span className='permission-text'>{p}</span>
                                                        </label>
                                                    ))}
                                                </div>
                                            </div>

                                            <div className="permission-group" style={importExportPermissions.some(permissionMatches) ? undefined : { display: 'none' }}>
                                                <div className="group-label">Data Handling</div>
                                                <div className='permissions'>
                                                    {importExportPermissions.filter(permissionMatches).map((p, i) => (
                                                        <label key={i} className='permission-label'>
                                                            <input type='checkbox' value={p} checked={loginDetails.permissions.includes(p) || loginDetails.permissions.includes('all')} onChange={handlePermissionsChange} />
                                                            <span className='permission-text'>{p}</span>
                                                        </label>
                                                    ))}
                                                </div>
                                            </div>

                                            {/* Only the owner hands this out, only to admins, and 'all'
                                                does not include it (the server enforces all three). */}
                                            {isWorkspaceOwner && !window.electronAPI?.isElectron && !(selectedEmployee && isOwnerProfile(selectedEmployee)) && permissionMatches('manage_two_step') && (
                                                <div className="permission-group">
                                                    <div className="group-label">Security (owner only)</div>
                                                    <div className='permissions'>
                                                        <label className='permission-label'>
                                                            <input type='checkbox' value='manage_two_step' checked={loginDetails.permissions.includes('manage_two_step')} disabled={loginDetails.accessLevel !== 'admin'} onChange={handlePermissionsChange} />
                                                            <span className='permission-text'>manage_two_step</span>
                                                        </label>
                                                    </div>
                                                    <small className='settings-hint'>{loginDetails.accessLevel === 'admin' ? 'Lets this admin turn two-step sign-in on or off for others in Settings.' : 'Only for admins. Make this login an admin to give it.'}</small>
                                                </div>
                                            )}
                                        </div>
                                    </div>

                                    <div className="form-toggles">
                                        <div className='inpcov'>
                                            <div>Login Access</div>
                                            <label className='toggle-switch'>
                                                <input type='checkbox' name='enableLogin' checked={loginDetails.enableLogin} onChange={handleLoginDetailsChange} />
                                                <span className='slider'></span>
                                            </label>
                                        </div>
                                        <div className='inpcov'>
                                            <div>Debt Recovery</div>
                                            <label className='toggle-switch'>
                                                <input type='checkbox' name='enableDebtRecovery' checked={loginDetails.enableDebtRecovery} onChange={handleLoginDetailsChange} />
                                                <span className='slider'></span>
                                            </label>
                                        </div>
                                        {/* Epsilon is online-only, its backend needs a live Anthropic
                                            API key, which the desktop build deliberately never ships
                                            with (see the .env exclusion in the electron package build).
                                            Showing a toggle for a feature that can't work on this
                                            platform at all is just confusing, so it's hidden outright
                                            here rather than shown disabled with an explanation. */}
                                        {!window.electronAPI?.isElectron && (
                                            <div className='inpcov'>
                                                <div>
                                                    Epsilon AI Access
                                                    {epsilonSeatInfo.epsilonSeats > 0 && (
                                                        <span className='ai-seat-usage'> ({epsilonSeatInfo.usedSeats} of {epsilonSeatInfo.epsilonSeats} seats used)</span>
                                                    )}
                                                </div>
                                                <label className='toggle-switch'>
                                                    <input
                                                        type='checkbox'
                                                        name='aiAccess'
                                                        checked={loginDetails.aiAccess}
                                                        disabled={
                                                            epsilonSeatInfo.epsilonSeats <= 0 ||
                                                            (!selectedEmployee?.aiAccess && epsilonSeatInfo.usedSeats >= epsilonSeatInfo.epsilonSeats)
                                                        }
                                                        onChange={handleLoginDetailsChange}
                                                    />
                                                    <span className='slider'></span>
                                                </label>
                                                {epsilonSeatInfo.epsilonSeats <= 0 && (
                                                    <div className='settings-toggle-hint'>
                                                        No Epsilon AI seats yet. Purchase seats from Settings &gt; Billing, or ask the platform admin to grant some.
                                                    </div>
                                                )}
                                                {epsilonSeatInfo.epsilonSeats > 0 && !selectedEmployee?.aiAccess && epsilonSeatInfo.usedSeats >= epsilonSeatInfo.epsilonSeats && (
                                                    <div className='settings-toggle-hint'>
                                                        All {epsilonSeatInfo.epsilonSeats} seat(s) are in use. Free one up or purchase more before granting this employee access.
                                                    </div>
                                                )}
                                                {selectedEmployee?.aiAccess && (
                                                    <div className='settings-toggle-hint'>
                                                        Locked out of Epsilon until the usage window resets? Only the platform admin can reset that early (Central Admin). This is a deliberate cost control, not something a workspace can bypass on its own.
                                                    </div>
                                                )}
                                            </div>
                                        )}
                                    </div>

                                    <div className="form-actions">
                                        {(selectedEmployee?.access !== 'admin' || !selectedEmployee) && (
                                            <button className='savebtn' onClick={saveLoginDetails}>
                                                <IoSave /> Save Changes
                                            </button>
                                        )}
                                        {selectedEmployee && selectedEmployee.status !== 'admin' && (
                                            <button className='deletebtn' onClick={deleteProfile}>
                                                <IoTrash /> {deleteCount === selectedEmployee.emailid ? 'Confirm Delete' : 'Remove Profile'}
                                            </button>
                                        )}
                                    </div>
                                </motion.div>
                            </AnimatePresence>
                        </div>
                    </motion.div>
                )
            case 'billing':
                return window.electronAPI?.isElectron
                    ? <DesktopLicensePanel variants={variants} />
                    : (
                        // Tab-switched rather than stacked, Plan & Billing and
                        // Epsilon are unrelated billing concerns with their own
                        // stat grids; showing both at once meant scrolling past
                        // one to reach the other. Only the active one renders.
                        <div className='settings-billing-stack'>
                            <div className='settings-billing-tabs'>
                                <button
                                    type='button'
                                    className={`settings-billing-tab ${billingTab === 'billing' ? 'active' : ''}`}
                                    onClick={() => setBillingTab('billing')}
                                >
                                    Plan &amp; Billing
                                </button>
                                <button
                                    type='button'
                                    className={`settings-billing-tab ${billingTab === 'epsilon' ? 'active' : ''}`}
                                    onClick={() => setBillingTab('epsilon')}
                                >
                                    Epsilon AI
                                </button>
                                <button
                                    type='button'
                                    className='settings-billing-refresh'
                                    title='Refresh billing data'
                                    onClick={() => {
                                        refreshSettingsData(window.localStorage.getItem('sessn-cmp'), false)
                                        setBillingRefreshKey((prev) => prev + 1)
                                    }}
                                >
                                    <IoRefresh />
                                </button>
                            </div>
                            {/* Both panels stay mounted the whole time the Billing view is
                                active, only their visibility toggles with billingTab. Each
                                panel fetches its own data once (with IndexedDB caching that
                                paints instantly on future mounts, plus its own periodic
                                background auto-refresh), so switching between "Plan & Billing"
                                and "Epsilon AI" no longer unmounts/remounts the other panel
                                and re-triggers a network fetch. key={billingRefreshKey} still
                                forces a true remount (and refetch) of BOTH panels when the
                                refresh button is clicked. */}
                            <div className={`settings-billing-panel-slot ${billingTab === 'billing' ? '' : 'settings-billing-panel-hidden'}`}>
                                <BillingSettingsPanel key={billingRefreshKey} variants={variants} />
                            </div>
                            <div className={`settings-billing-panel-slot ${billingTab === 'epsilon' ? '' : 'settings-billing-panel-hidden'}`}>
                                <EpsilonBillingCard key={billingRefreshKey} variants={variants} />
                            </div>
                        </div>
                    )
            case 'accounting':
                return renderAccountingView(variants)
            case 'approvals':
                return (
                    <motion.div
                        className='settings-accounting'
                        initial="initial" animate="animate" exit="exit" variants={variants}
                    >
                        <div className='settings-accounting-hero'>
                            <div>
                                <span>Approval Control</span>
                                <h2>Workflow Approvals</h2>
                                <p>Configure approvers, approval ranks, and protected sections per module. Sections are comma-separated, for example: <b>posttransfer, all</b>.</p>
                            </div>
                            <button className='settings-accounting-save' onClick={saveApprovalConfig} disabled={!canConfigureApprovals}>
                                <IoSave /> Save Approval Rules
                            </button>
                        </div>
                        {!canConfigureApprovals && (
                            <div className='settings-accounting-card'>
                                <div className='settings-accounting-card-header'>
                                    <h3>Restricted Area</h3>
                                    <span>Only admins or users with configure_approvals can edit this section.</span>
                                </div>
                            </div>
                        )}
                        <div className='settings-accounting-grid'>
                            {Object.entries(approvalConfig.modules || {}).map(([moduleName, moduleConfig]) => (
                                <div className='settings-accounting-card' key={moduleName}>
                                    <div className='settings-accounting-card-header'>
                                        <h3>{moduleName.toUpperCase()}</h3>
                                        <span>{Object.keys(moduleConfig.approverIds || {}).length} approver{Object.keys(moduleConfig.approverIds || {}).length === 1 ? '' : 's'}</span>
                                    </div>
                                    <div className='settings-accounting-fields'>
                                        <div className='inpcov settings-accounting-field'>
                                            <div>Approval Type</div>
                                            <select className='forminp' value={moduleConfig.type || 'rank'} onChange={(e) => updateApprovalModule(moduleName, 'type', e.target.value)} disabled={!canConfigureApprovals}>
                                                <option value='rank'>Rank</option>
                                            </select>
                                        </div>
                                        <div className='inpcov settings-accounting-field'>
                                            <div>Final Level</div>
                                            <input className='forminp' type='number' value={moduleConfig.finalLevel ?? 0} onChange={(e) => updateApprovalModule(moduleName, 'finalLevel', e.target.value)} disabled={!canConfigureApprovals} />
                                        </div>
                                    </div>
                                    {AUTO_POST_MODULES[moduleName] && (
                                        <div className='inpcov toggle-row'>
                                            <div>
                                                Post automatically after final approval
                                                <div className='settings-toggle-hint'>{`On: ${AUTO_POST_MODULES[moduleName]} are posted the moment the final approver approves them, recorded as the requester's own post, and leave every pending list. If posting fails (for example, not enough funds on the payment method), the approval stays approved with the reason and can be posted by hand. Off: once approved, the requester, an admin or someone with the posting permission posts it.`}</div>
                                            </div>
                                            <label className='toggle-switch'>
                                                <input
                                                    type='checkbox'
                                                    aria-label={`Post ${moduleName} automatically after final approval`}
                                                    checked={moduleConfig.autoPostOnFinalApproval === true}
                                                    onChange={(e) => updateApprovalModule(moduleName, 'autoPostOnFinalApproval', e.target.checked)}
                                                    disabled={!canConfigureApprovals}
                                                />
                                                <span className='slider'></span>
                                            </label>
                                        </div>
                                    )}
                                    <div className='settings-accounting-list'>
                                        {Object.entries(moduleConfig.approverIds || {}).map(([approverId, approver]) => (
                                            <div className='settings-accounting-list-row' key={approverId}>
                                                <strong>{approverId}</strong>
                                                <input className='forminp' type='number' value={approver.rank ?? 0} onChange={(e) => updateApprovalApprover(moduleName, approverId, 'rank', e.target.value)} disabled={!canConfigureApprovals} />
                                                <input className='forminp' value={(approver.sections || []).join(', ')} onChange={(e) => updateApprovalApprover(moduleName, approverId, 'sections', e.target.value)} disabled={!canConfigureApprovals} />
                                                {canConfigureApprovals && <button className='deletebtn' onClick={() => removeApprovalApprover(moduleName, approverId)}><IoTrash /></button>}
                                            </div>
                                        ))}
                                    </div>
                                    {canConfigureApprovals && <button className='general-propSet-add' onClick={() => addApprovalApprover(moduleName)}><IoAdd /> Add Approver</button>}
                                </div>
                            ))}
                        </div>
                    </motion.div>
                )
            case 'payroll':
                return (
                    <motion.div 
                        className='payroll-settings'
                        initial="initial" animate="animate" exit="exit" variants={variants}
                    >
                        <div className="form-card">
                            <div className='formtitle'><IoCard /> Column Management</div>
                            <div className='inpcov'>
                                <div>New Column Name</div>
                                <div className='addsection'>
                                    <input
                                        className='forminp'
                                        name='colname'
                                        type='text'
                                        placeholder='Enter label name...'
                                        value={colname}
                                        onChange={(e) => setColname(e.target.value)}
                                    />
                                    <button className='addcolumn' onClick={addColumn}>
                                        {writeStatus === 'Edit' ? 'Update' : 'Add Column'}
                                    </button>
                                    {writeStatus === 'Edit' && (
                                        <button className='addcolumn dcol' onClick={() => { setEditCol(null); setColname(''); setWriteStatus('Add'); }}>
                                            Cancel
                                        </button>
                                    )}
                                </div>
                            </div>
                            <div className='columnsbox'>
                                {colSettings.import_columns?.map((col, id) => (
                                    <motion.div 
                                        whileHover={{ scale: 1.02 }}
                                        className='col' 
                                        key={id} 
                                        onClick={() => { setWriteStatus('Edit'); setColname(col); setEditCol(col); }}
                                    >
                                        {col}
                                        <div className='delcol' onClick={(e) => { e.stopPropagation(); delColumn({ target: { getAttribute: () => id } }); }}>
                                            <IoTrash />
                                        </div>
                                    </motion.div>
                                ))}
                            </div>
                        </div>
                    </motion.div>
                )
            case 'general':
                return (
                    <motion.div 
                        className='general-settings'
                        initial="initial" animate="animate" exit="exit" variants={variants}
                    >
                        <div className='sidebar'>
                            <div className='sidebar-header'>
                                <div className="sidebar-title"><IoOptions /> Categories</div>
                            </div>
                            <div className='profile-list'>
                                {settingGroups.map((setting, index) => (
                                    <div key={index} className={'profile-item ' + (currentSetting?.name === setting.name ? 'profile-item-active' : '')} onClick={() => handleSettingSelect(setting)}>
                                        {setting.desc}
                                    </div>
                                ))}
                                {/* Singleton config, not a list, always shown rather than
                                    only once a matching Settings doc happens to already exist. */}
                                <div
                                    className={'profile-item ' + (currentSetting?.name === 'posReconciliation' ? 'profile-item-active' : '')}
                                    onClick={() => handleSettingSelect({ name: 'posReconciliation', desc: 'POS Reconciliation', prop: 'locations' })}
                                >
                                    POS Reconciliation
                                </div>
                                <div
                                    className={'profile-item ' + (currentSetting?.name === 'backlogAccess' ? 'profile-item-active' : '')}
                                    onClick={() => handleSettingSelect({ name: 'backlogAccess', desc: 'Backlog Access', prop: 'hours' })}
                                >
                                    Backlog Access
                                </div>
                            </div>
                        </div>
                        <div className='general-details'>
                            <div className="form-card">
                                <div className='formtitle'><IoSettings /> {currentSetting?.desc} Configuration</div>

                                {currentSetting?.name === 'backlogAccess' ? (
                                    <div className="form-fields-container">
                                        <p className='settings-accounting-copy'>
                                            Backlog access (allowBacklogs in Team Access) lets someone see and work on earlier days, for example to make a debt recovery request. It ends by itself this many hours after it is given, so it does not stay on if nobody takes it back. A different length can be set for one person when it is given.
                                        </p>
                                        <div className='inpcov'>
                                            <div>Backlog access lasts (hours)</div>
                                            <input
                                                className='forminp'
                                                type='number'
                                                min='1'
                                                max='720'
                                                value={backlogHoursDraft}
                                                disabled={!canConfigurePosReconciliation}
                                                onChange={(e) => setBacklogHoursDraft(e.target.value)}
                                            />
                                        </div>
                                        <p className='settings-accounting-copy'>Currently {backlogHours} hours. Changing this applies to grants given from now on, and to anyone who already has backlog access without a length of their own.</p>
                                        <div className="form-actions" style={{ marginTop: '24px' }}>
                                            <button className='savebtn' onClick={saveBacklogHours} disabled={!canConfigurePosReconciliation}><IoSave /> Save Configuration</button>
                                        </div>
                                    </div>
                                ) : currentSetting?.name === 'posReconciliation' ? (
                                    <div className="form-fields-container">
                                        <p className='settings-accounting-copy'>
                                            When enabled, POS agents must save a closing-stock reconciliation for every selected location before that session manager's session can be ended. Only the locations selected below appear in the Reconciliation add-stock screen.
                                        </p>
                                        <div className='inpcov toggle-row'>
                                            <div>Require Reconciliation Before Ending Session</div>
                                            <label className='toggle-switch'>
                                                <input
                                                    type='checkbox'
                                                    checked={!!posReconciliationConfig.enabled}
                                                    disabled={!canConfigurePosReconciliation}
                                                    onChange={(e) => setPosReconciliationConfig((prev) => ({ ...prev, enabled: e.target.checked }))}
                                                />
                                                <span className='slider'></span>
                                            </label>
                                        </div>
                                        <div className="section-divider">Locations Included in Reconciliation Validation</div>
                                        <div className='permissions'>
                                            {wrhs.filter((wrh) => !wrh.purchase).map((wrh, i) => (
                                                <label key={i} className='permission-label'>
                                                    <input
                                                        type='checkbox'
                                                        checked={(posReconciliationConfig.locations || []).includes(wrh.name)}
                                                        disabled={!canConfigurePosReconciliation}
                                                        onChange={() => togglePosReconciliationLocation(wrh.name)}
                                                    />
                                                    <span className='permission-text'>{wrh.name}</span>
                                                </label>
                                            ))}
                                            {!wrhs.filter((wrh) => !wrh.purchase).length && (
                                                <div className='settings-accounting-empty'>No non-purchase warehouses configured yet.</div>
                                            )}
                                        </div>
                                        <div className="form-actions" style={{ marginTop: '40px' }}>
                                            <button className='savebtn' onClick={savePosReconciliationConfig} disabled={!canConfigurePosReconciliation}><IoSave /> Save Configuration</button>
                                        </div>
                                    </div>
                                ) : (
                                <>
                                <div className='general-body'>
                                    {!['posSettings'].includes(currentSetting.name) && (
                                        <button className='general-propSet-add' onClick={() => resetToDefault(currentSetting)}>
                                            <IoAdd /> Create New
                                        </button>
                                    )}
                                    {currentSetting[currentSetting.prop]?.map((propSet, id) => (
                                        <div
                                            className={`general-propSet ${curPropSet?.name === propSet.name ? 'active-propSet' : ''}`}
                                            key={id}
                                            onClick={() => {
                                                if (currentSetting.name === 'warehouses') {
                                                    setSelectedCategories(propSet.productCategories || [])
                                                    setSelectedPaymentMethods(propSet.paymentMethods || [])
                                                }
                                                setPropState('view')
                                                setCurPropSet(propSet)
                                            }}
                                        >
                                            {propSet.name}
                                        </div>
                                    ))}
                                </div>

                                <div className="form-fields-container">
                                    {['paymentMethods'].includes(currentSetting.name) && (
                                        <div className='inpcov'>
                                            <div>Payment ID</div>
                                            <input className='forminp' name='i_d' value={curPropSet?.i_d} onChange={handlePropSetChange} />
                                        </div>
                                    )}
                                    {['uom', 'product_categories'].includes(currentSetting.name) && (
                                        <div className='inpcov'>
                                            <div>Reference Code</div>
                                            <input className='forminp' name='code' value={curPropSet?.code} onChange={handlePropSetChange} />
                                        </div>
                                    )}
                                    <div className='inpcov'>
                                        <div>Display Name</div>
                                        <input className='forminp' name='name' value={curPropSet.name} onChange={handlePropSetChange} />
                                    </div>

                                    {/* Type Specific Fields */}
                                    <div className="type-options-grid">
                                        {['uom', 'product_categories', 'paymentMethods', 'posSettings'].includes(currentSetting.name) && (
                                            <div className='inpcov'>
                                                <div>Classification Type</div>
                                                <select className='forminp' name='type' value={curPropSet.type} onChange={handlePropSetChange}>
                                                    <option value=''>Select Type</option>
                                                    {currentSetting?.types?.map((t, i) => <option key={i} value={t}>{t}</option>)}
                                                </select>
                                            </div>
                                        )}
                                        {['uom'].includes(currentSetting.name) && (
                                            <>
                                                <div className='inpcov'>
                                                    <div>Base Unit</div>
                                                    <select className='forminp' name='base' value={curPropSet.base} onChange={handlePropSetChange}>
                                                        <option value=''>Fixed Base</option>
                                                        {currentSetting?.bases?.map((b, i) => <option key={i} value={b}>{b}</option>)}
                                                    </select>
                                                </div>
                                                <div className='inpcov'>
                                                    <div>Multiplier</div>
                                                    <input className='forminp' name='multiple' type="number" value={curPropSet.multiple} onChange={handlePropSetChange} />
                                                </div>
                                            </>
                                        )}
                                    </div>

                                    {/* Warehouse Specific */}
                                    {['warehouses'].includes(currentSetting.name) && (
                                        <>
                                            <div className='inpcov toggle-row'>
                                                <div>
                                                    Primary Purchase Location
                                                    {curPropSet.purchase && wrhs.some((wrh) => wrh.purchase && wrh.name !== curPropSet.name) && (
                                                        <div className='settings-toggle-hint'>Saving will turn this off for the current primary purchase location.</div>
                                                    )}
                                                </div>
                                                <label className='toggle-switch'>
                                                    <input type='checkbox' name='purchase' checked={curPropSet.purchase} onChange={handlePropSetChange} />
                                                    <span className='slider'></span>
                                                </label>
                                            </div>
                                            <div className="section-divider">Allowed Categories</div>
                                            <div className='permissions'>
                                                {categories.map((cat, i) => (
                                                    <label key={i} className='permission-label'>
                                                        <input type='checkbox' checked={selectedCategories.includes(cat.code)} onChange={() => setSelectedCategories(prev => prev.includes(cat.code) ? prev.filter(c => c !== cat.code) : [...prev, cat.code])} />
                                                        <span className='permission-text'>{cat.name}</span>
                                                    </label>
                                                ))}
                                            </div>
                                            <div className="section-divider">Allowed Payment Methods</div>
                                            <div className='permissions'>
                                                {paymentMethods.map((pay, i) => (
                                                    <label key={i} className='permission-label'>
                                                        <input type='checkbox' checked={selectedPaymentMethods.includes(pay.name)} onChange={() => setSelectedPaymentMethods(prev => prev.includes(pay.name) ? prev.filter(p => p !== pay.name) : [...prev, pay.name])} />
                                                        <span className='permission-text'>{pay.name}</span>
                                                    </label>
                                                ))}
                                            </div>
                                        </>
                                    )}

                                    {/* Payment Method Specific */}
                                    {['paymentMethods'].includes(currentSetting.name) && (
                                        <>
                                            <div className="type-options-grid" style={{ marginTop: '20px' }}>
                                                <div className='inpcov' style={{ gridColumn: 'span 2' }}>
                                                    <div>Bank/Account Number</div>
                                                    <input
                                                        className='forminp'
                                                        name='account'
                                                        value={curPropSet.account}
                                                        placeholder='Enter bank account number or wallet reference'
                                                        onChange={handlePropSetChange}
                                                    />
                                                </div>
                                            </div>
                                            <div className="section-divider">Assign To</div>
                                            <div className='permissions'>
                                                {PAYMENT_METHOD_MODULES.map((mod) => (
                                                    <label key={mod.value} className='permission-label'>
                                                        <input
                                                            type='checkbox'
                                                            checked={(curPropSet.modules || []).includes(mod.value)}
                                                            onChange={() => toggleCurPropSetModule(mod.value)}
                                                        />
                                                        <span className='permission-text'>{mod.label}</span>
                                                    </label>
                                                ))}
                                            </div>
                                            {!(curPropSet.modules || []).length && (
                                                <div className='settings-toggle-hint'>Not assigned to any module yet, so it won't be selectable anywhere until you check at least one above.</div>
                                            )}
                                            <div className='inpcov toggle-row' style={{ marginTop: '16px' }}>
                                                <div>
                                                    Allow payment without enough money
                                                    <div className='settings-toggle-hint'>When off, Purchase, Expenses, and Corporate Vendor payments from this account are blocked once its balance can't cover the amount. Manual Journal postings are never affected either way.</div>
                                                </div>
                                                <label className='toggle-switch'>
                                                    <input
                                                        type='checkbox'
                                                        name='allowOverdraft'
                                                        checked={curPropSet.allowOverdraft !== false}
                                                        onChange={handlePropSetChange}
                                                    />
                                                    <span className='slider'></span>
                                                </label>
                                            </div>
                                            <div className='inpcov toggle-row' style={{ marginTop: '16px' }}>
                                                <div>
                                                    Automatic Account Clearing
                                                    <div className='settings-toggle-hint'>When on, after Session Manager closes and automatic sales posting runs, this method's account balance is swept to the receiving account below (Dr receiving account, Cr this account) so it starts the next day at zero.</div>
                                                </div>
                                                <label className='toggle-switch'>
                                                    <input
                                                        type='checkbox'
                                                        name='autoClearEnabled'
                                                        checked={!!curPropSet.autoClearEnabled}
                                                        onChange={handlePropSetChange}
                                                    />
                                                    <span className='slider'></span>
                                                </label>
                                            </div>
                                            {curPropSet.autoClearEnabled && renderAccountingSelect(
                                                'Auto-Clear Receiving Account',
                                                curPropSet.clearingAccountCode,
                                                (value) => setCurPropSet((prev) => ({ ...prev, clearingAccountCode: value }))
                                            )}
                                        </>
                                    )}

                                    {/* POS Settings Specific */}
                                    {['posSettings'].includes(currentSetting.name) && (
                                        <div className="pos-settings-grid">
                                            <div className='inpcov toggle-row'>
                                                <div>
                                                    Active Status
                                                    {curPropSet.active && posSettings.some((pos) => pos.active && pos.name !== curPropSet.name) && (
                                                        <div className='settings-toggle-hint'>Saving will turn off the currently active POS mode ({posSettings.find((pos) => pos.active && pos.name !== curPropSet.name)?.name}).</div>
                                                    )}
                                                </div>
                                                <label className='toggle-switch'>
                                                    <input type='checkbox' name='active' checked={curPropSet.active} onChange={handlePropSetChange} />
                                                    <span className='slider'></span>
                                                </label>
                                            </div>
                                            <div className="form-grid">
                                                <div className='inpcov'>
                                                    <div>Terminal Size</div>
                                                    <input className='forminp' name='size' type="number" value={curPropSet.size} onChange={handlePropSetChange} />
                                                </div>
                                                <div className='inpcov'>
                                                    <div>Terminal Capacity</div>
                                                    <input className='forminp' name='capacity' type="number" value={curPropSet.capacity} onChange={handlePropSetChange} />
                                                </div>
                                                <div className='inpcov' style={{ gridColumn: 'span 2' }}>
                                                    <div>Session-End Hour (Auto)</div>
                                                    <select className='forminp' name='sessHour' value={curPropSet.sessHour} onChange={handlePropSetChange}>
                                                        <option>Select Session-End Hour</option>
                                                        {sessionPeriods.map((hour, id) => <option key={id} value={hour}>{hour}</option>)}
                                                    </select>
                                                </div>
                                            </div>

                                            <div className='inpcov toggle-row'>
                                                <div>
                                                    Require Session Manager
                                                    <div className='settings-toggle-hint'>When on, the Session Manager has to be started before anyone can start a session, and stopped before a session can be ended. When off, users start and end their sessions at any time, and the Session Manager is not shown on the All Sessions page.</div>
                                                </div>
                                                <label className='toggle-switch'>
                                                    {/* Off unless a POS mode turns it on. */}
                                                    <input type='checkbox' name='requireSessionManager' checked={curPropSet.requireSessionManager === true} onChange={handlePropSetChange} />
                                                    <span className='slider'></span>
                                                </label>
                                            </div>

                                            {curPropSet.requireSessionManager === true && <div className='inpcov toggle-row'>
                                                <div>
                                                    Stop the Session Manager before sessions end
                                                    <div className='settings-toggle-hint'>When on, a user's session can only be ended once the Session Manager has been stopped. When off, users with permission to end or start sessions can do so while the Session Manager is still running. This is the only place it can be changed.</div>
                                                </div>
                                                <label className='toggle-switch'>
                                                    {/* On unless switched off, which is how it always behaved. */}
                                                    <input type='checkbox' name='stopManagerBeforeEnd' aria-label='Stop the Session Manager before sessions end' checked={curPropSet.stopManagerBeforeEnd !== false} onChange={handlePropSetChange} />
                                                    <span className='slider'></span>
                                                </label>
                                            </div>}

                                            <div className="section-divider">Operation & Printing</div>
                                            <div className="toggles-grid">
                                                <div className='inpcov toggle-row'>
                                                    <div>
                                                        Enable Sales Mark-Up
                                                        {/* Products and Purchase read mark-up from the active POS mode
                                                            only, so a change on another mode looked like it did nothing. */}
                                                        {!curPropSet.active && (
                                                            <div className='settings-toggle-hint'>
                                                                {`Mark-up only applies to the active POS mode. ${posSettings.find((pos) => pos.active)?.name ? `${posSettings.find((pos) => pos.active).name} is active now, so` : 'No POS mode is active now, so'} the Mark Up field on products and the mark-up on purchases will not show until ${curPropSet.name || 'this mode'} is made active.`}
                                                            </div>
                                                        )}
                                                    </div>
                                                    <label className='toggle-switch'>
                                                        <input type='checkbox' name='useMarkUp' checked={curPropSet.useMarkUp} onChange={handlePropSetChange} />
                                                        <span className='slider'></span>
                                                    </label>
                                                </div>
                                                <div className='inpcov toggle-row'>
                                                    <div>Print Payment Receipts</div>
                                                    <label className='toggle-switch'>
                                                        <input type='checkbox' name='printPaymentReceipt' checked={curPropSet.printPaymentReceipt} onChange={handlePropSetChange} />
                                                        <span className='slider'></span>
                                                    </label>
                                                </div>
                                                {curPropSet.type === 'restaurant' && (
                                                    <>
                                                        <div className='inpcov toggle-row'>
                                                            <div>Print Kitchen Receipts</div>
                                                            <label className='toggle-switch'>
                                                                <input type='checkbox' name='printKitchenReceipt' checked={curPropSet.printKitchenReceipt} onChange={handlePropSetChange} />
                                                                <span className='slider'></span>
                                                            </label>
                                                        </div>
                                                        <div className='inpcov toggle-row'>
                                                            <div>Print Bar Receipts</div>
                                                            <label className='toggle-switch'>
                                                                <input type='checkbox' name='printBarReceipt' checked={curPropSet.printBarReceipt} onChange={handlePropSetChange} />
                                                                <span className='slider'></span>
                                                            </label>
                                                        </div>
                                                        <div className='inpcov toggle-row'>
                                                            <div>Print Customer Order</div>
                                                            <label className='toggle-switch'>
                                                                <input type='checkbox' name='printCustomerOrder' checked={curPropSet.printCustomerOrder} onChange={handlePropSetChange} />
                                                                <span className='slider'></span>
                                                            </label>
                                                        </div>
                                                    </>
                                                )}
                                                <div className='inpcov toggle-row'>
                                                    <div>Automate Order Delivery</div>
                                                    <label className='toggle-switch'>
                                                        <input type='checkbox' name='automateOrderDelivery' checked={curPropSet.automateOrderDelivery} onChange={handlePropSetChange} />
                                                        <span className='slider'></span>
                                                    </label>
                                                </div>
                                                <div className='inpcov toggle-row'>
                                                    <div>
                                                        Use Order Date for Inventory Posting
                                                        <div className='settings-toggle-hint'>When on, Sales Shipment/Return transactions from the POS and Delivery modules post to the order's own date. When off, they post to whatever date they're processed on.</div>
                                                    </div>
                                                    <label className='toggle-switch'>
                                                        <input type='checkbox' name='useOrderDateForPosting' checked={curPropSet.useOrderDateForPosting !== false} onChange={handlePropSetChange} />
                                                        <span className='slider'></span>
                                                    </label>
                                                </div>
                                                {curPropSet.type === 'restaurant' && (
                                                    <div className='inpcov toggle-row'>
                                                        <div>Automate Kitchen Delivery</div>
                                                        <label className='toggle-switch'>
                                                            <input type='checkbox' name='automateKitchenDelivery' checked={curPropSet.automateKitchenDelivery} onChange={handlePropSetChange} />
                                                            <span className='slider'></span>
                                                        </label>
                                                    </div>
                                                )}
                                            </div>
                                        </div>
                                    )}

                                    <div className="form-actions" style={{ marginTop: '40px' }}>
                                        <button className='savebtn' onClick={saveSettings}><IoSave /> Save Configuration</button>
                                        {companyRecord?.access === 'admin' && propState !== 'new' && (
                                            <button className='deletebtn' onClick={deleteSettingsProp}><IoTrash /> Delete</button>
                                        )}
                                    </div>
                                </div>
                                </>
                                )}
                            </div>
                        </div>
                    </motion.div>
                )
            case 'company':
                return (
                    <motion.div className='general-settings' initial="initial" animate="animate" exit="exit" variants={variants}>
                        <div className='general-details'>
                            <div className='form-card'>
                            <div className='formtitle'><IoSettings /> Company Profile</div>
                                            <div className='form-grid'>
                                                <div className='inpcov'>
                                                    <div>Subdomain</div>
                                                    <input className='forminp' name='subdomain' value={companyProfile?.subdomain || ''} onChange={handleCompanyFieldChange} disabled />
                                                </div>
                                                <div className='inpcov'>
                                                    <div>Database</div>
                                                    <input className='forminp' name='db' value={companyProfile?.db || ''} onChange={handleCompanyFieldChange} disabled />
                                                </div>
                                                <div className='inpcov'>
                                                    <div>Company Name</div>
                                                    <input className='forminp' name='name' value={companyProfile?.name || ''} onChange={handleCompanyFieldChange} />
                                                </div>
                                                <div className='inpcov'>
                                                    <div>Email</div>
                                                    <input className='forminp' name='email' value={companyProfile?.email || ''} onChange={handleCompanyFieldChange} />
                                                </div>
                                                <div className='inpcov'>
                                                    <div>Phone</div>
                                                    <input className='forminp' name='phone' value={companyProfile?.phone || ''} onChange={handleCompanyFieldChange} />
                                                </div>
                                                <div className='inpcov'>
                                                    <div>Address</div>
                                                    <input className='forminp' name='address' value={companyProfile?.address || ''} onChange={handleCompanyFieldChange} />
                                                </div>
                                                <div className='inpcov'>
                                                    <div>City</div>
                                                    <input className='forminp' name='city' value={companyProfile?.city || ''} onChange={handleCompanyFieldChange} />
                                                </div>
                                                <div className='inpcov'>
                                                    <div>State</div>
                                                    <input className='forminp' name='state' value={companyProfile?.state || ''} onChange={handleCompanyFieldChange} />
                                                </div>
                                                <div className='inpcov'>
                                                    <div>Country</div>
                                                    <input className='forminp' name='country' value={companyProfile?.country || ''} onChange={handleCompanyFieldChange} />
                                                </div>
                                                <div className='inpcov'>
                                                    <div>Company Logo</div>
                                                    <input className='forminp' type='file' accept='image/*' onChange={(e) => handleCompanyFileChange(e, 'logo')} />
                                                    {companyProfile?.logoUrl && <div style={{ marginTop: 8 }}><img src={companyProfile.logoUrl} alt='logo' style={{ maxWidth: 160, maxHeight: 80 }} /></div>}
                                                </div>
                                                <div className='inpcov'>
                                                    <div>Management Signature</div>
                                                    <input className='forminp' type='file' accept='image/*' onChange={(e) => handleCompanyFileChange(e, 'signature')} />
                                                    {companyProfile?.signatureUrl && <div style={{ marginTop: 8 }}><img src={companyProfile.signatureUrl} alt='signature' style={{ maxWidth: 260, maxHeight: 120 }} /></div>}
                                                </div>
                                                <div className='inpcov'>
                                                    <div>Pause DB</div>
                                                    <input className='forminp' type='checkbox' style={{ width: 'auto' }} checked={!!companyProfile?.pauseDB} disabled />
                                                </div>
                                                <div className='inpcov'>
                                                    <div>Manual Pause</div>
                                                    <input className='forminp' type='checkbox' style={{ width: 'auto' }} checked={!!companyProfile?.manualPauseDB} disabled />
                                                </div>
                                                <div className='inpcov' style={{ gridColumn: '1 / -1' }}>
                                                    <div style={{ fontWeight: 700, marginBottom: 8 }}>Subscription / Trial (read-only)</div>
                                                    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 12 }}>
                                                        <div>
                                                            <div>Subscription Status</div>
                                                            <input className='forminp' value={companyProfile?.subscriptionStatus || ''} disabled />
                                                        </div>
                                                        <div>
                                                            <div>Plan Name</div>
                                                            <input className='forminp' value={companyProfile?.subscriptionPlanName || ''} disabled />
                                                        </div>
                                                        <div>
                                                            <div>Reference</div>
                                                            <input className='forminp' value={companyProfile?.subscriptionReference || ''} disabled />
                                                        </div>
                                                    </div>
                                                </div>
                                            </div>
                            <div className='form-actions'>
                                <button className='savebtn' onClick={saveCompanyProfile}><IoSave /> Save Company Profile</button>
                            </div>
                            </div>
                            {/* Kept in the same state as the profile form, because Save Company Profile writes the whole document back. */}
                            {companyProfile && <ReportAddresses saved={companyProfile.reportAddresses} onSaved={(reportAddresses) => setCompanyProfile((prev) => ({ ...prev, reportAddresses }))} />}
                        </div>
                    </motion.div>
                )
            case 'twostep':
                return (
                    <motion.div
                        className='general-settings'
                        initial="initial" animate="animate" exit="exit" variants={variants}
                        transition={{ duration: 0.4 }}
                    >
                        <div className='sidebar-title'><IoShieldCheckmark /> Two-step sign-in</div>
                        <TwoStepSettings fetchServer={fetchServer} server={server} />
                    </motion.div>
                )
            case 'history':
                return (
                    <motion.div
                        className='general-settings'
                        initial="initial" animate="animate" exit="exit" variants={variants}
                        transition={{ duration: 0.4 }}
                    >
                        <div className='sidebar-title'><IoTime /> Change history</div>
                        <ChangeHistory fetchServer={fetchServer} server={server} />
                    </motion.div>
                )
            case 'about':
                return (
                    <motion.div
                        className='general-settings'
                        initial="initial" animate="animate" exit="exit" variants={variants}
                        transition={{ duration: 0.4 }}
                    >
                        <div className='sidebar-title'><IoInformationCircle /> About</div>
                        {window.electronAPI?.isElectron && (
                            <div style={{ margin: '16px 0' }}>
                                <div>App Version</div>
                                <input className='forminp' value={appVersion || 'Loading...'} disabled />
                            </div>
                        )}
                        <div style={{ display: 'flex', gap: '10px', marginTop: '10px' }}>
                            <button className='savebtn' onClick={() => Navigate('/privacy')}>Privacy Policy</button>
                            <button className='savebtn' onClick={() => Navigate('/terms')}>Terms of Service</button>
                        </div>
                    </motion.div>
                )
            case 'databases':
                return (
                    <motion.div
                        className='general-settings'
                        initial="initial" animate="animate" exit="exit" variants={variants}
                        transition={{ duration: 0.4 }}
                    >
                        <div className='sidebar-title'><IoServer /> Databases</div>
                        <p>
                            This install can hold more than one local database (e.g. a
                            separate company, or a branch under the same license). You're
                            currently in <strong>{companyProfile?.name || company}</strong>.
                        </p>
                        <p>
                            Switching requires the master password set up for this
                            installation. Databases you don't explicitly log out of, and
                            whose session hasn't expired, resume instantly without logging
                            in again. Switching here never logs out any other database.
                        </p>
                        <div style={{ display: 'flex', gap: '10px', marginTop: '10px' }}>
                            <button className='savebtn' onClick={() => Navigate('/?desktopSwitch=1')}>
                                Switch or Create Database
                            </button>
                        </div>
                    </motion.div>
                )
            default:
                return null
        }
    }

    // Billing and team changes are for an admin; anyone else on an expired
    // workspace sees the expired screen.
    if (workspacePaused && !isTenantAdmin) return <LicenseExpired />

    return (
        <div className='settings'>
            {workspacePaused && (
                <div className='settings-paused-banner' role='status'>
                    <div>
                        <strong>Subscription expired</strong>
                        <span>Only the company profile, team access and billing can be changed until the subscription is renewed.</span>
                    </div>
                    <button className='savebtn' onClick={() => Navigate('/renew')}>Renew Subscription</button>
                </div>
            )}
            <AnimatePresence>
                {saveStatus && (
                    <motion.div 
                        initial={{ opacity: 0, y: -20 }}
                        animate={{ opacity: 1, y: 0 }}
                        exit={{ opacity: 0, scale: 0.95 }}
                        className='save-status'
                    >
                        {saveStatus}
                    </motion.div>
                )}
            </AnimatePresence>

            <header className="settings-header">
                <div className="settings-nav">
                    <div className={`settings-nav-item ${currentView === 'employees' ? 'active' : ''}`} onClick={() => setCurrentView('employees')}>
                         <IoPerson /> Team Access
                    </div>
                    {!workspacePaused && (
                        <div className={`settings-nav-item ${currentView === 'general' ? 'active' : ''}`} onClick={() => setCurrentView('general')}>
                            <IoOptions /> General Config
                        </div>
                    )}
                    {!workspacePaused && (
                        <div className={`settings-nav-item ${currentView === 'accounting' ? 'active' : ''}`} onClick={() => setCurrentView('accounting')}>
                            <IoSettings /> Accounting Links
                        </div>
                    )}
                    {canConfigureApprovals && !workspacePaused && (
                        <div className={`settings-nav-item ${currentView === 'approvals' ? 'active' : ''}`} onClick={() => setCurrentView('approvals')}>
                            <IoSettings /> Approval Rules
                        </div>
                    )}
                    {isTenantAdmin && (
                        <div className={`settings-nav-item ${currentView === 'billing' ? 'active' : ''}`} onClick={() => setCurrentView('billing')}>
                            <IoCard /> {window.electronAPI?.isElectron ? 'License' : 'Billing & Plan'}
                        </div>
                    )}
                    {isTenantAdmin && (
                        <div className={`settings-nav-item ${currentView === 'company' ? 'active' : ''}`} onClick={() => setCurrentView('company')}>
                            <IoPerson /> Company Profile
                        </div>
                    )}
                    {window.electronAPI?.isElectron && isTenantAdmin && !workspacePaused && (
                        <div className={`settings-nav-item ${currentView === 'databases' ? 'active' : ''}`} onClick={() => setCurrentView('databases')}>
                            <IoServer /> Databases
                        </div>
                    )}
                    {!workspacePaused && (
                        <div className={`settings-nav-item ${currentView === 'payroll' ? 'active' : ''}`} onClick={() => setCurrentView('payroll')}>
                            <IoCard /> Payroll Labels
                        </div>
                    )}
                    {canManageTwoStep && (
                        <div className={`settings-nav-item ${currentView === 'twostep' ? 'active' : ''}`} onClick={() => setCurrentView('twostep')}>
                            <IoShieldCheckmark /> Two-step sign-in
                        </div>
                    )}
                    {isTenantAdmin && !window.electronAPI?.isElectron && (
                        <div className={`settings-nav-item ${currentView === 'history' ? 'active' : ''}`} onClick={() => setCurrentView('history')}>
                            <IoTime /> Change history
                        </div>
                    )}
                    <div className={`settings-nav-item ${currentView === 'about' ? 'active' : ''}`} onClick={() => setCurrentView('about')}>
                        <IoInformationCircle /> About
                    </div>
                </div>
            </header>

            <main className="settings-content">
                <AnimatePresence mode='wait'>
                    {renderView()}
                </AnimatePresence>
            </main>

            {approverModal && (
                <div className='approver-modal-overlay' onClick={() => setApproverModal(null)}>
                    <div className='approver-modal-content' onClick={(e) => e.stopPropagation()}>
                        <div className='approver-modal-header'>
                            <h3>Add Approver</h3>
                            <button className='approver-modal-close' onClick={() => setApproverModal(null)} aria-label='Close'>×</button>
                        </div>
                        <div className='approver-modal-body'>
                            <label>Employee ID or email</label>
                            <input
                                type='text'
                                autoFocus
                                value={approverModal.value}
                                onChange={(e) => setApproverModal((prev) => ({ ...prev, value: e.target.value }))}
                                onKeyDown={(e) => { if (e.key === 'Enter') confirmAddApprover() }}
                                placeholder='e.g. jane@company.com'
                            />
                        </div>
                        <div className='approver-modal-actions'>
                            <button className='approver-modal-cancel' onClick={() => setApproverModal(null)}>Cancel</button>
                            <button className='approver-modal-add' onClick={confirmAddApprover} disabled={!approverModal.value.trim()}>Add</button>
                        </div>
                    </div>
                </div>
            )}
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
