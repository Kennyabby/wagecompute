/* ============================================================================
   Pricing page.
   ----------------------------------------------------------------------------
   The billing logic (live plans and module prices from the server, the
   dependency-aware module picker, workspace lookup, the redirect into the
   tenant's own billing page and the in-tenant Paystack start) is unchanged
   from the previous page. The layout is rebuilt on the home page's styles
   (Home.css, .hp) with the page's own parts in Pricing.css (.pp).

   The calculator total is the amount checkout charges, because it is summed
   from the same per-module prices the server bills with. The server prices
   the order again at checkout and its figure is the one charged.
   ========================================================================= */

import { useState, useEffect, useContext, useMemo } from 'react'
import { useNavigate } from 'react-router-dom'
import ContextProvider from '../../Resources/ContextProvider'
import MODULE_ICONS from '../../Resources/moduleIcons'
import PageShell from './ds/PageShell'
import { Accordion, Button } from './ds/DS'
import MonthsPicker from '../Shared/Billing/MonthsPicker'
import { withDependencies, toggleModuleSelection, neededByNote, freeModulesFor } from '../../Resources/moduleSelection'
import './ds/ds.css'
import './Home.css'
import './Pricing.css'

const PRICING_SECTIONS = [
  { id: 'plans', label: 'Plans' },
  { id: 'pricing-checkout', label: 'Plan calculator' },
  { id: 'epsilon', label: 'Epsilon AI' },
  { id: 'compare', label: 'Compare' },
  { id: 'faq', label: 'FAQ' },
]

const FALLBACK_STANDARD_PRICE = 92000
const FREE_TRIAL_DAYS = 14

const formatCurrency = (value) => `NGN ${Number(value || 0).toLocaleString()}`

const EpsilonIcon = MODULE_ICONS.epsilon

// Headings for the server catalogue's categories, in the order a business
// usually adds them. A category the server adds later still shows, under
// its own key, after these.
const CATEGORY_NAMES = {
  sales: 'Selling',
  ops: 'Stock and buying',
  accounting: 'Accounting',
  hr: 'People and pay',
  services: 'Hospitality',
  integrations: 'Connections',
}
const CATEGORY_ORDER = Object.keys(CATEGORY_NAMES)

const RESERVED_SUBDOMAINS = new Set(['www', 'api', 'app', 'server', 'wcdatabase', 'docs', 'doc', 'admin', 'localhost'])

const detectWorkspaceSubdomain = () => {
  const hostname = window.location.hostname || ''
  if (!hostname) return ''

  if (hostname.endsWith('.localhost')) {
    const root = hostname.replace(/\.localhost$/, '')
    return RESERVED_SUBDOMAINS.has(root) ? '' : root
  }

  const hostParts = hostname.split('.').filter(Boolean)
  if (hostParts.length >= 3) {
    const candidate = hostParts[0].toLowerCase()
    return RESERVED_SUBDOMAINS.has(candidate) ? '' : candidate
  }

  return ''
}

const buildWorkspacePricingUrl = (subdomain, modules = [], months = 1) => {
  if (!subdomain) return ''
  const protocol = window.location.protocol
  const hostname = window.location.hostname
  const port = window.location.port ? `:${window.location.port}` : ''
  // Redirect into tenant's public pricing route so checkout can continue inside the tenant.
  // Carry the module selection across so it isn't silently lost on this
  // cross-domain redirect, the tenant-side page re-selects (and the server
  // always re-resolves/re-prices) from this, never trusting it directly.
  const modulesParam = Array.isArray(modules) && modules.length
    ? `&modules=${encodeURIComponent(modules.join(','))}`
    : ''
  const monthsParam = Number(months) > 1 ? `&months=${Number(months)}` : ''
  const query = `?billing=1&src=public_pricing${modulesParam}${monthsParam}`

  if (hostname === 'localhost' || hostname === '127.0.0.1' || hostname.endsWith('.localhost')) {
    return `${protocol}//${subdomain}.localhost${port}/pricing${query}`
  }

  const hostParts = hostname.split('.').filter(Boolean)
  const rootDomain = hostParts.length >= 2 ? hostParts.slice(-2).join('.') : hostname
  return `${protocol}//${subdomain}.${rootDomain}/pricing${query}`
}

// The part after the workspace name in its address, shown beside the field
// so people type only their own part.
const addressSuffix = () => {
  const hostname = window.location.hostname || ''
  if (hostname === 'localhost' || hostname === '127.0.0.1' || hostname.endsWith('.localhost')) return '.localhost'
  const parts = hostname.split('.').filter(Boolean)
  return `.${parts.length >= 2 ? parts.slice(-2).join('.') : hostname}`
}

const getAppInitials = (name) => {
  if (!name) return ''
  const parts = name.split(' ').filter(Boolean)
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase()
  return (parts[0][0] + (parts[1][0] || '')).toUpperCase()
}

const PricingPage = () => {
  const { storePath, fetchServer, server } = useContext(ContextProvider)
  const navigate = useNavigate()
  const [selectedPlan, setSelectedPlan] = useState('standard')
  // Months paid for up front, 1 to 12, sent with the checkout.
  const [months, setMonths] = useState(1)
  // Planning only. Every plan has unlimited users, and the panel says the
  // price is the same at any size, which is the point of showing it.
  const [teamSize, setTeamSize] = useState(8)
  const [checkoutForm, setCheckoutForm] = useState({
    workspaceSubdomain: '',
  })

  const [message, setMessage] = useState('')
  const [messageType, setMessageType] = useState('error') // 'success' | 'info' | 'error' | 'warning'

  const showMsg = (msg, type = 'error') => {
    setMessage(msg)
    setMessageType(type)
    setTimeout(() => setMessage(''), 5000)
  }
  const [selectedOptionalApps, setSelectedOptionalApps] = useState([])
  const [checkoutState, setCheckoutState] = useState({
    loading: false,
    verifying: false,
    type: '',
    message: '',
    reference: '',
    paystackMode: '',
  })
  const [disablePaystackPayment, setDisablePaystackPayment] = useState(false)
  const [liveStandardPlan, setLiveStandardPlan] = useState(null)
  const [liveTrialDays, setLiveTrialDays] = useState(FREE_TRIAL_DAYS)
  // Real module catalog + per-module pricing, fetched from the server (see
  // wageserver/UserModule/Billing/moduleCatalog.js).
  const [moduleCatalog, setModuleCatalog] = useState([])
  const [modulePricing, setModulePricing] = useState({})
  // Loading, failed and loaded are shown differently, so a slow or failed
  // price list never reads as "no modules" or "NGN 0".
  const [catalogState, setCatalogState] = useState('loading')
  const [catalogTry, setCatalogTry] = useState(0)
  const [workspaceCheck, setWorkspaceCheck] = useState({
    checking: false,
    exists: null,
    companyName: '',
    detectedFromHost: false,
    resolvedUrl: '',
  })

  useEffect(() => {
    const loadPlatformConfig = async () => {
      try {
        const response = await fetch(`${server}/platform-plans`)
        const data = await response.json()
        if (data.ok) {
          const standard = (data.plans || []).find(p => p.key === 'standard-monthly')
          if (standard) setLiveStandardPlan(standard)
          if (data.settings?.defaultFreeTrialDays) setLiveTrialDays(data.settings.defaultFreeTrialDays)
          if (data.disablePaystackPayment) setDisablePaystackPayment(true)
        }
      } catch (err) {
        console.error('Failed to load platform config', err)
      }
    }
    loadPlatformConfig()
  }, [server])

  useEffect(() => {
    let cancelled = false
    const loadModuleCatalog = async () => {
      setCatalogState('loading')
      try {
        const response = await fetch(`${server}/platform-modules`)
        const data = await response.json()
        if (cancelled) return
        if (data.ok) {
          setModuleCatalog(Array.isArray(data.catalog) ? data.catalog : [])
          setModulePricing(data.pricing || {})
          setCatalogState('ready')
        } else {
          setCatalogState('failed')
        }
      } catch (err) {
        console.error('Failed to load module catalog', err)
        if (!cancelled) setCatalogState('failed')
      }
    }
    loadModuleCatalog()
    return () => { cancelled = true }
  }, [server, catalogTry])

  // Cheapest single standard-tier module, used as the "From" floor on the
  // Standard plan card. Modular pricing has no single price, so the card
  // points at the calculator rather than quoting a figure most tenants would
  // not pay. Epsilon is excluded because it is priced per seat.
  const standardTierPrices = moduleCatalog.filter(a => a.tier === 'standard' && a.key !== 'epsilon').map(a => Number(modulePricing[a.key]) || 0).filter(Boolean)
  const cheapestModuleNaira = standardTierPrices.length ? Math.min(...standardTierPrices) : (liveStandardPlan?.amountNaira ?? FALLBACK_STANDARD_PRICE)

  const plans = useMemo(() => ([
    {
      key: 'free',
      name: 'Free trial',
      priceLabel: 'NGN 0',
      period: `for ${liveTrialDays} days`,
      desc: 'The modules for your industry, open while you set up and test the workspace.',
      features: [
        `${liveTrialDays} days of the modules for your industry`,
        'Unlimited users in the same workspace',
        'Core apps, accounting, approvals, dashboard and offline sync',
        'Choose which modules to keep before your first payment',
      ],
      cta: 'Start the free trial',
      action: () => navigate('/signup'),
    },
    {
      key: 'standard',
      name: liveStandardPlan?.name || 'Standard',
      priceLabel: `From ${formatCurrency(cheapestModuleNaira)}`,
      period: 'a month, per module',
      desc: 'Core apps are free forever. Add only the operational and accounting modules your business needs.',
      highlight: true,
      features: [
        'Unlimited users in one workspace',
        'Always free: Dashboard, Employees, Departments, Positions, Attendance, Settings',
        'Add modules one by one: POS, Sales, Inventory, Payroll, Purchase, Accounting and more',
        'Add modules at any time; the new price applies from your next renewal',
      ],
      cta: 'Build your plan',
      action: () => {
        setSelectedPlan('standard')
        document.getElementById('pricing-checkout')?.scrollIntoView({ behavior: 'smooth', block: 'start' })
      },
    },
    {
      key: 'enterprise',
      name: 'Enterprise',
      priceLabel: 'Custom',
      period: '',
      desc: 'For large rollouts, implementation partnerships and specialised ways of operating.',
      features: [
        'Custom onboarding and rollout order',
        'Commercial terms for large teams and special deployments',
        'Implementation support and a named account manager',
        'Scoping for bespoke integrations and extensions',
      ],
      cta: 'Talk to sales',
      action: () => navigate('/contact'),
    },
  ]), [navigate, liveStandardPlan, liveTrialDays, cheapestModuleNaira])

  const faqs = [
    {
      q: 'What does the Standard subscription include?',
      a: 'Six core apps are free on every workspace, forever: Dashboard, Employees, Departments, Positions, Attendance and Settings. Everything else is priced per module, so you only pay for what your business actually uses. That covers POS, Sales, Inventory, Payroll, Purchase, Delivery, Accommodations, Business Partners, and the full accounting suite of journals, COA, ledgers, Trial Balance, Balance Sheet, Profit & Loss and Reports.',
    },
    {
      q: 'What is the difference between Payroll and HRM?',
      a: 'Payroll is the basic HR module: employees, attendance from clock files and pay for days worked. HRM is the advanced one, priced as one module: everything in Payroll plus leave with approvals, loans and salary advances, payslips by email, PAYE and pension, salary history, a dashboard, and self-service for staff. A workspace has one or the other. An existing workspace moves from Payroll to HRM in Settings, Billing, with every employee, salary, slip and debt carried over and nobody\'s pay changed. The move is one way.',
    },
    {
      q: 'Can I start with a free trial first?',
      a: `Yes. New tenants get a ${liveTrialDays}-day free trial of the modules for the industry you pick when you sign up, or the general set if you pick none. Any other module with a price can be added in Settings, Billing. The platform shows a warning banner as the trial approaches its end, and you choose your modules the first time you pay.`,
    },
    {
      q: 'How is billing handled?',
      a: 'Existing tenants are routed into their own workspace billing flow, where Paystack checkout is verified against the tenant order and can still be reconciled later if a network issue delayed the first update.',
    },
    {
      q: 'Do I need a separate license for each module?',
      a: 'Pricing is per module rather than one flat platform fee. Each operational or accounting module beyond the free core apps has its own price, dependencies are added automatically (e.g. enabling Sales also enables Inventory), and you can add more modules at any time from Settings. The higher price applies starting your next renewal, with no extra charge the day you add them.',
    },
  ]

  const comparison = [
    { feature: 'Users', free: 'Unlimited', standard: 'Unlimited', enterprise: 'Custom' },
    { feature: 'Core apps', free: 'Included', standard: 'Always free', enterprise: 'Always free' },
    { feature: 'Operational and accounting modules', free: 'Your industry\'s modules during the trial', standard: 'Pay per module chosen', enterprise: 'All modules plus bespoke scope' },
    { feature: 'Trial and billing', free: `${liveTrialDays}-day trial`, standard: 'Monthly, or up to 12 months ahead', enterprise: 'Custom quote' },
    { feature: 'Dashboard summaries', free: 'Live', standard: 'Live', enterprise: 'Live, with a tailored rollout' },
    { feature: 'Offline support', free: 'Included', standard: 'Included', enterprise: 'Included' },
    { feature: 'Approvals and workflow', free: 'Included', standard: 'Included', enterprise: 'Included' },
    { feature: 'Commercial model', free: 'Nothing up front', standard: 'Pay only for modules chosen', enterprise: 'Custom quote' },
  ]

  const calculator = useMemo(() => {
    const activePlan = selectedPlan === 'free' ? 'free' : 'standard'

    if (activePlan === 'free') {
      const freeApps = freeModulesFor(moduleCatalog, [])
      return {
        activePlan,
        monthlyTotal: 0,
        billedTotal: 0,
        appCount: freeApps.length,
        appsList: freeApps.map(a => a.name),
        selectedApps: [],
      }
    }

    // Standard tier: real per-module pricing (server-provided), the actual
    // amount charged at checkout is this same sum. Epsilon is excluded, it is
    // a per-seat add-on bought inside the workspace.
    const standardApps = moduleCatalog.filter(a => a.tier === 'standard' && a.key !== 'epsilon')
    // The free HR modules are the ones of the family picked: HRM brings its
    // own in place of basic Employees, Departments, Positions and Attendance.
    const coreApps = [...moduleCatalog.filter(a => a.tier === 'core'), ...freeModulesFor(moduleCatalog, selectedOptionalApps)]
    const selectedStandardApps = standardApps.filter(a => selectedOptionalApps.includes(a.key))

    const monthlyTotal = selectedStandardApps.reduce((sum, app) => sum + (Number(modulePricing[app.key]) || 0), 0)
    const billedTotal = monthlyTotal * months

    const allSelectedApps = [...coreApps, ...selectedStandardApps]

    return {
      activePlan,
      monthlyTotal,
      billedTotal,
      appCount: allSelectedApps.length,
      appsList: allSelectedApps.map(a => a.name),
      selectedApps: selectedStandardApps.map(a => a.key),
      selectedStandard: selectedStandardApps,
      freeApps: coreApps,
      standardAppCount: standardApps.length,
      selectedStandardCount: selectedStandardApps.length,
    }
  }, [months, selectedPlan, selectedOptionalApps, modulePricing, moduleCatalog])

  // Priced modules grouped under the catalogue's own categories.
  const groupedModules = useMemo(() => {
    const priced = moduleCatalog.filter(a => a.tier === 'standard' && a.key !== 'epsilon')
    const keys = [...CATEGORY_ORDER, ...new Set(priced.map(a => a.category).filter(c => !CATEGORY_ORDER.includes(c)))]
    return keys
      .map((key) => ({ key, name: CATEGORY_NAMES[key] || key.charAt(0).toUpperCase() + key.slice(1), apps: priced.filter(a => (a.category || 'other') === key) }))
      .filter((g) => g.apps.length)
  }, [moduleCatalog])

  // Title and hash scrolling are both handled by PageShell, including the
  // /pricing#epsilon links in the header and on the home page.
  useEffect(() => {
    storePath('pricing')
  }, [storePath])

  useEffect(() => {
    const detectedSubdomain = detectWorkspaceSubdomain()
    if (!detectedSubdomain) return
    setCheckoutForm((current) => (
      current.workspaceSubdomain ? current : { ...current, workspaceSubdomain: detectedSubdomain }
    ))
    setWorkspaceCheck((current) => ({
      ...current,
      detectedFromHost: true,
      resolvedUrl: buildWorkspacePricingUrl(detectedSubdomain),
    }))
  }, [])

  // Re-select whatever module selection was carried across from the public
  // pricing page's redirect (see buildWorkspacePricingUrl). Needs the
  // catalogue loaded first to check the keys. The months come across too,
  // within what checkout allows.
  useEffect(() => {
    const carried = Math.floor(Number(new URLSearchParams(window.location.search).get('months')))
    if (carried >= 1 && carried <= 12) setMonths(carried)
  }, [])

  useEffect(() => {
    if (!moduleCatalog.length) return
    const requested = new URLSearchParams(window.location.search).get('modules')
    if (!requested) return
    const validKeys = requested.split(',').map((k) => k.trim()).filter((k) => moduleCatalog.some((app) => app.key === k))
    if (validKeys.length) {
      setSelectedOptionalApps(resolveSelectionWithDeps(validKeys))
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [moduleCatalog])

  useEffect(() => {
    const subdomain = String(checkoutForm.workspaceSubdomain || '').trim().toLowerCase()
    if (!subdomain || subdomain.length < 3) {
      setWorkspaceCheck((current) => ({
        ...current,
        checking: false,
        exists: null,
        companyName: '',
        resolvedUrl: subdomain ? buildWorkspacePricingUrl(subdomain) : '',
      }))
      return
    }

    let cancelled = false
    const timer = setTimeout(async () => {
      setWorkspaceCheck((current) => ({
        ...current,
        checking: true,
        resolvedUrl: buildWorkspacePricingUrl(subdomain),
      }))
      const response = await fetchServer('POST', { subdomain }, 'checkCompanyExists', server)
      if (cancelled) return
      setWorkspaceCheck((current) => ({
        ...current,
        checking: false,
        exists: response?.err ? null : !!response?.exists,
        companyName: response?.companyName || '',
        resolvedUrl: buildWorkspacePricingUrl(subdomain),
      }))
    }, 350)

    return () => {
      cancelled = true
      clearTimeout(timer)
    }
  }, [checkoutForm.workspaceSubdomain, fetchServer, server])

  const handleInputChange = (event) => {
    const { name, value } = event.target
    setCheckoutForm((current) => ({
      ...current,
      [name]: name === 'workspaceSubdomain' ? value.toLowerCase().replace(/[^a-z0-9-]/g, '') : value,
    }))
  }

  const handleSubscribe = async (event) => {
    event.preventDefault()
    if (selectedPlan !== 'standard') {
      navigate('/signup')
      return
    }

    const subdomain = String(checkoutForm.workspaceSubdomain || '').trim().toLowerCase()
    if (disablePaystackPayment) {
      const msg = 'Paystack automated checkout is temporarily suspended. Contact the Enterprise Compute Central Admin for Manual activation of subscription after proof payment is sent to them.'
      showMsg(msg, 'warning')
      setCheckoutState({
        loading: false,
        verifying: false,
        type: 'error',
        message: msg,
        reference: '',
        paystackMode: '',
      })
      return
    }

    if (!subdomain) {
      setCheckoutState({
        loading: false,
        verifying: false,
        type: 'error',
        message: 'Enter your workspace address first, so you are taken to the right workspace to pay.',
        reference: '',
        paystackMode: '',
      })
      return
    }

    setCheckoutState({
      loading: true,
      verifying: false,
      type: 'info',
      message: 'Checking the workspace and preparing the move to its billing page...',
      reference: '',
      paystackMode: '',
    })

    const response = await fetchServer('POST', { subdomain }, 'checkCompanyExists', server)
    if (response?.err || !response?.exists) {
      setCheckoutState({
        loading: false,
        verifying: false,
        type: 'error',
        message: 'There is no workspace at that address. Check the spelling, or start a free trial instead.',
        reference: '',
        paystackMode: '',
      })
      return
    }

    // Create an order on the tenant and redirect to the returned checkout URL.
    setCheckoutState({
      loading: true,
      verifying: false,
      type: 'info',
      message: 'Workspace found. Creating the order and opening checkout...',
      reference: '',
      paystackMode: '',
    })

    try {
      // Already on the tenant host: start the subscription here (the tenant endpoint requires sign-in).
      const currentHostSubdomain = detectWorkspaceSubdomain()
      if (currentHostSubdomain && currentHostSubdomain === subdomain) {
        const payload = {
          months,
          modules: selectedOptionalApps,
        }
        const initResp = await fetchServer('POST', payload, 'billing/initializeTenantSubscription', server)
        if (initResp?.err || !initResp?.authorizationUrl) {
          setCheckoutState({ loading: false, verifying: false, type: 'error', message: initResp?.mess || initResp?.message || 'Could not start checkout.', reference: '', paystackMode: '' })
          return
        }
        window.location.href = initResp.authorizationUrl
        return
      }

      // Otherwise send the visitor to the tenant's own pricing page, where checkout starts.
      const targetUrl = buildWorkspacePricingUrl(subdomain, selectedOptionalApps, months)
      setCheckoutState({ loading: true, verifying: false, type: 'info', message: `Workspace found. Taking you to ${targetUrl} so payment happens inside the workspace billing settings.`, reference: '', paystackMode: '' })
      window.location.href = targetUrl
      return
    } catch (err) {
      setCheckoutState({ loading: false, verifying: false, type: 'error', message: err?.message || 'Something went wrong creating the order.', reference: '', paystackMode: '' })
    }
  }

  const resolveSelectionWithDeps = (selection) => {
    // Client-side expansion only, so the checkboxes respond at once. The
    // server (moduleCatalog.js's resolveModuleDependencies) always resolves
    // again and its result is the one billed. Only standard modules are kept:
    // free ones are always included.
    return withDependencies(moduleCatalog, selection).filter((k) => {
      const app = moduleCatalog.find(x => x.key === k)
      return app && app.tier === 'standard'
    })
  }

  const toggleOptionalApp = (key) => {
    setSelectedOptionalApps((prev) => resolveSelectionWithDeps(toggleModuleSelection(moduleCatalog, prev, key)))
  }

  const nameOf = (key) => (moduleCatalog.find(x => x.key === key) || {}).name || key
  const toCalculator = () => document.getElementById('pricing-checkout')?.scrollIntoView({ behavior: 'smooth', block: 'start' })

  const workspaceStatus = workspaceCheck.checking
    ? { tone: '', title: 'Checking the workspace...', text: '' }
    : workspaceCheck.exists === true
      ? { tone: 'is-good', title: 'Workspace found', text: workspaceCheck.companyName ? `This is the workspace for ${workspaceCheck.companyName}.` : 'Payment continues inside this workspace.' }
      : workspaceCheck.exists === false
        ? { tone: 'is-bad', title: 'No workspace at this address', text: 'Check the spelling, or start a free trial to create one.' }
        : workspaceCheck.detectedFromHost
          ? { tone: 'is-good', title: 'Filled in from this address', text: 'You are already on a workspace address, so payment can continue here.' }
          : { tone: '', title: '', text: 'Type the first part of your workspace address. You will be taken to its billing page to pay.' }

  const renderPicker = () => {
    if (catalogState === 'loading') {
      return (
        <div className='pp-state' role='status'>
          <span className='pp-spinner' aria-hidden='true' />
          Loading modules and prices...
        </div>
      )
    }
    if (catalogState === 'failed') {
      return (
        <div className='pp-state is-bad' role='alert'>
          <div>
            <strong>The module prices did not load.</strong>
            <span>Check your connection, then try again.</span>
          </div>
          <button type='button' className='ds-btn secondary sm' onClick={() => setCatalogTry((n) => n + 1)}>Load the prices again</button>
        </div>
      )
    }
    if (!groupedModules.length) {
      return <div className='pp-state'>No priced modules are on sale right now. Contact sales to set up a plan.</div>
    }
    return (
      <div className='pp-groups'>
        {groupedModules.map((group) => (
          <fieldset key={group.key} className='pp-group'>
            <legend>{group.name}</legend>
            <ul>
              {group.apps.map((app) => {
                const Icon = MODULE_ICONS[app.key]
                const lockedNote = neededByNote(moduleCatalog, selectedOptionalApps, app.key)
                const checked = selectedOptionalApps.includes(app.key)
                return (
                  <li key={app.key}>
                    <label className={`pp-mod${checked ? ' is-on' : ''}${lockedNote ? ' is-locked' : ''}`}>
                      <input
                        type='checkbox'
                        checked={checked}
                        disabled={!!lockedNote}
                        onChange={() => toggleOptionalApp(app.key)}
                      />
                      <span className='pp-mod-icon' aria-hidden='true'>{Icon ? <Icon /> : getAppInitials(app.name)}</span>
                      <span className='pp-mod-main'>
                        <span className='pp-mod-top'><span className='pp-mod-name'>{app.name}</span><span className='pp-mod-price'>{formatCurrency(modulePricing[app.key])}<small> a month</small></span></span>
                        {app.deps && app.deps.length > 0 && <span className='pp-mod-note'>Needs {app.deps.map(nameOf).join(', ')}</span>}
                        {lockedNote && <span className='pp-mod-note is-lock'>{lockedNote}</span>}
                      </span>
                    </label>
                  </li>
                )
              })}
            </ul>
            {group.key === 'hr' && <p className='pp-group-note'>Payroll and HRM are alternatives. Picking one takes the other off.</p>}
            {group.key === 'accounting' && <p className='pp-group-note'>Journals and Reports give you the chart of accounts, ledgers, trial balance, balance sheet and profit and loss.</p>}
          </fieldset>
        ))}
      </div>
    )
  }

  const statusMessage = checkoutState.message || message
  // A total of NGN 0 while the prices are missing would read as free.
  const pricesMissing = selectedPlan === 'standard' && catalogState !== 'ready'

  return (
    <PageShell
      title='Pricing | Enterprise Compute'
      description='Per-module pricing with unlimited users on every plan. Six core modules free permanently, a 14-day trial of the modules for your industry, and a calculator that shows the exact checkout amount.'
      breadcrumbs={[{ name: 'Home', to: '/' }, { name: 'Pricing' }]}
      subnavTitle='Pricing'
      sections={PRICING_SECTIONS}
      subnavCta={{ label: 'Start free trial', to: '/signup' }}
    >
      <div className='hp pp'>
        {/* ---------------------------------------------------------- hero -- */}
        <section className='pp-hero'>
          <div className='hp-wrap pp-hero-grid'>
            <div>
              <p className='hp-eyebrow'>Pricing</p>
              <h1 className='hp-h1'>Pay for the modules you run. Every user is included.</h1>
              <p className='hp-lede'>
                Core apps are free on every workspace, permanently. Try the whole catalogue free for {liveTrialDays} days,
                then keep only the operational and accounting modules you need. Add more at any time, and the new price
                applies from your next renewal.
              </p>
              <div className='hp-actions'>
                <Button variant='primary' size='lg' to='/signup' navigate={navigate}>Start the free trial</Button>
                <Button variant='secondary' size='lg' onClick={toCalculator}>Build your plan</Button>
              </div>
            </div>
            <ol className='pp-steps' aria-label='How paying works'>
              <li>
                <strong>Try it for {liveTrialDays} days</strong>
                <span>The modules for your industry are open. No card needed to begin.</span>
              </li>
              <li>
                <strong>Choose what to keep</strong>
                <span>Core apps stay free. You pick the priced modules before your first payment.</span>
              </li>
              <li>
                <strong>Pay for 1 to 12 months</strong>
                <span>Through Paystack, inside your own workspace. The payment is confirmed against your workspace order.</span>
              </li>
            </ol>
          </div>
        </section>

        {/* --------------------------------------------------------- plans -- */}
        <section className='hp-section pp-plans-section' id='plans' aria-label='Plans'>
          <div className='hp-wrap'>
            <div className='pp-plans'>
              {plans.map((plan) => (
                <article
                  key={plan.key}
                  className={`pp-plan${plan.highlight ? ' is-main' : ''}${selectedPlan === plan.key ? ' is-picked' : ''}`}
                  onClick={() => { if (plan.key !== 'enterprise') setSelectedPlan(plan.key) }}
                >
                  {plan.highlight && <span className='pp-plan-flag'>Most workspaces</span>}
                  <h2 className='hp-h4'>{plan.name}</h2>
                  <div className='pp-price'>
                    {plan.key === 'standard' && catalogState === 'loading'
                      ? <span className='pp-price-wait'>Loading price...</span>
                      : <strong>{plan.priceLabel}</strong>}
                    {plan.period && <span>{plan.period}</span>}
                  </div>
                  <p className='pp-plan-desc'>{plan.desc}</p>
                  <button type='button' className={`ds-btn ${plan.highlight ? 'primary' : 'secondary'} pp-plan-cta`} onClick={(e) => { e.stopPropagation(); plan.action() }}>
                    {plan.cta}
                  </button>
                  <ul className='hp-ticks is-plain'>
                    {plan.features.map((feature) => <li key={feature}>{feature}</li>)}
                  </ul>
                </article>
              ))}
            </div>
          </div>
        </section>

        {/* ---------------------------------------------------- calculator -- */}
        <section className='hp-section is-soft' id='pricing-checkout' aria-labelledby='pp-calc'>
          <div className='hp-wrap'>
            <div className='hp-head'>
              <div>
                <p className='hp-eyebrow'>Plan calculator</p>
                <h2 className='hp-h2' id='pp-calc'>Build your plan and see the exact monthly cost</h2>
              </div>
              <div className='hp-head-side'>
                <p className='hp-sub'>
                  Tick the modules you need and the total updates as you go. It is the amount charged at checkout,
                  not an estimate. Modules another one needs are added for you, so picking Sales also adds Inventory.
                </p>
              </div>
            </div>

            <div className='pp-calc'>
              <div className='pp-calc-main'>
                <div className='pp-calc-bar'>
                  <div className='pp-seg' role='group' aria-label='Plan'>
                    <button type='button' aria-pressed={selectedPlan === 'free'} className={selectedPlan === 'free' ? 'is-on' : ''} onClick={() => setSelectedPlan('free')}>Free trial</button>
                    <button type='button' aria-pressed={selectedPlan === 'standard'} className={selectedPlan === 'standard' ? 'is-on' : ''} onClick={() => setSelectedPlan('standard')}>Standard</button>
                  </div>
                  {selectedPlan === 'standard' && <MonthsPicker months={months} onChange={setMonths} label='Pay for' />}
                </div>

                {/* On narrow screens the summary sits below the list, so the running
                    total follows the list down the screen. */}
                {selectedPlan === 'standard' && catalogState === 'ready' && (
                  <div className='pp-dock'>
                    <span><b>{formatCurrency(calculator.billedTotal)}</b> {months === 1 ? 'a month' : `for ${months} months`}</span>
                    <button type='button' className='ds-btn primary sm' onClick={() => document.getElementById('pp-summary')?.scrollIntoView({ behavior: 'smooth', block: 'start' })}>Review and pay</button>
                  </div>
                )}
                {selectedPlan === 'standard' ? renderPicker() : (
                  <div className='pp-trial'>
                    <h3 className='hp-h4'>The trial opens the modules for your industry</h3>
                    <p className='hp-body'>
                      Set up the workspace, invite your team, test your own workflows and confirm the fit before any payment.
                      Warning banners appear before the trial ends, and you can move to a paid plan at any time before the
                      workspace is paused.
                    </p>
                    <button type='button' className='ds-btn secondary' onClick={() => setSelectedPlan('standard')}>See module prices</button>
                  </div>
                )}
              </div>

              <aside className='pp-summary' aria-labelledby='pp-summary'>
                <h3 className='pp-summary-title' id='pp-summary'>Your plan</h3>
                <div className='pp-total'>
                  <span>{calculator.activePlan === 'free' ? 'During the trial' : (months === 1 ? 'Monthly cost' : `Total for ${months} months`)}</span>
                  <strong aria-live='polite' className={pricesMissing ? 'is-wait' : ''}>{pricesMissing ? (catalogState === 'failed' ? 'Prices not loaded' : 'Loading prices...') : formatCurrency(calculator.billedTotal)}</strong>
                  <small>
                    {calculator.activePlan === 'free'
                      ? `Nothing to pay for ${liveTrialDays} days.`
                      : (months === 1 ? 'The Paystack checkout amount for the modules ticked.' : `${months} months paid ahead at ${formatCurrency(calculator.monthlyTotal)} a month.`)}
                  </small>
                </div>

                {calculator.activePlan === 'standard' && (
                  <div className='pp-lines'>
                    {calculator.selectedStandard.length ? (
                      <ul>
                        {calculator.selectedStandard.map((app) => (
                          <li key={app.key}><span>{app.name}</span><span>{formatCurrency(modulePricing[app.key])}</span></li>
                        ))}
                      </ul>
                    ) : (
                      <p className='pp-empty'>No priced modules ticked yet. The free core apps below are always included.</p>
                    )}
                    <div className='pp-free'>
                      <span>Free, always included</span>
                      <p>{calculator.freeApps.map(a => a.name).join(', ') || (catalogState === 'failed' ? 'Not loaded. Use the button on the left to try again.' : 'Loading...')}</p>
                    </div>
                  </div>
                )}

                <dl className='pp-facts'>
                  <div><dt>Modules</dt><dd>{calculator.appCount}</dd></div>
                  <div><dt>Users</dt><dd>Unlimited</dd></div>
                </dl>

                <label className='pp-team'>
                  <span>Planning for <b>{teamSize} {teamSize === 1 ? 'person' : 'people'}</b>. The price is the same at any team size.</span>
                  <input type='range' min='1' max='120' step='1' value={teamSize} onChange={(event) => setTeamSize(Number(event.target.value))} aria-label='Team size for planning' />
                </label>

                {selectedPlan === 'free' ? (
                  <div className='pp-pay'>
                    <button className='ds-btn primary pp-wide' type='button' onClick={() => navigate('/signup')}>Create a workspace and start the trial</button>
                  </div>
                ) : (
                  <form className='pp-pay' onSubmit={handleSubscribe}>
                    <label className='pp-field'>
                      <span>Your workspace address</span>
                      <span className='pp-address'>
                        <input
                          type='text'
                          name='workspaceSubdomain'
                          value={checkoutForm.workspaceSubdomain}
                          onChange={handleInputChange}
                          placeholder='your-workspace'
                          autoComplete='off'
                          spellCheck='false'
                          required
                        />
                        <em>{addressSuffix()}</em>
                      </span>
                    </label>
                    <div className={`pp-check ${workspaceStatus.tone}`} aria-live='polite'>
                      {workspaceStatus.title && <strong>{workspaceStatus.title}</strong>}
                      {workspaceStatus.text && <span>{workspaceStatus.text}</span>}
                    </div>
                    {disablePaystackPayment && (
                      <p className='pp-note is-warn'>Card checkout is paused at the moment. Contact the Enterprise Compute Central Admin to activate a subscription manually after sending proof of payment.</p>
                    )}
                    <button className='ds-btn primary pp-wide' type='submit' disabled={checkoutState.loading || checkoutState.verifying}>
                      {checkoutState.loading ? 'Working...' : 'Proceed to payment'}
                    </button>
                    <button className='ds-btn tertiary' type='button' onClick={() => navigate('/signup')}>No workspace yet? Start a free trial</button>
                    {statusMessage && (
                      <div className={`pp-note is-${checkoutState.message ? (checkoutState.type || 'info') : messageType}`} role={checkoutState.type === 'error' ? 'alert' : 'status'}>
                        {statusMessage}
                        {checkoutState.reference ? <span>Reference: {checkoutState.reference}</span> : null}
                        {checkoutState.paystackMode ? <span>Paystack mode: {checkoutState.paystackMode}</span> : null}
                      </div>
                    )}
                    {workspaceCheck.resolvedUrl && <p className='pp-small'>Payment opens at {workspaceCheck.resolvedUrl.split('?')[0]}</p>}
                  </form>
                )}
              </aside>
            </div>
          </div>
        </section>

        {/* ------------------------------------------------------- epsilon -- */}
        <section className='hp-section is-deep ds-on-deep' id='epsilon' aria-labelledby='pp-eps'>
          <div className='hp-wrap pp-eps'>
            <div>
              <p className='hp-eyebrow'>AI assistant, a paid add-on</p>
              <h2 className='hp-h2' id='pp-eps'>Epsilon: an assistant that knows your data</h2>
              <p className='hp-lede'>
                Epsilon is built into every workspace but is never part of a plan or the free trial. It is bought per seat
                from inside your workspace. It reads your real records, so it can say why a transaction is blocked, trace
                why a balance is what it is, and name the person who can approve something.
              </p>
              <ul className='hp-ticks'>
                <li>Explains blockers and traces the transaction history behind any number, across every module</li>
                <li>Reads your accounting trends and writes reports from your live figures</li>
                <li>Suggests reorders and flags profit opportunities from your own revenue and expenses</li>
                <li>Can draft a purchase order or a correction, but only proposes it. Nothing changes until you confirm</li>
              </ul>
            </div>
            <div className='pp-eps-card'>
              <span className='pp-eps-mark' aria-hidden='true'>{EpsilonIcon && <EpsilonIcon size={40} color='#173829' />}</span>
              <span className='pp-eps-label'>Per seat, per month</span>
              <strong className='pp-eps-price'>
                {catalogState === 'loading' ? 'Loading...' : catalogState === 'failed' ? 'Price not loaded' : formatCurrency(modulePricing.epsilon)}
              </strong>
              <p>
                Plus a usage balance charged per 1,000 tokens. Epsilon has no free trial of its own: create a workspace,
                then add seats from Settings, Billing. It is left out of the calculator above because it is priced differently.
              </p>
              <button type='button' className='ds-btn primary pp-wide' onClick={() => navigate('/signup')}>Create your workspace</button>
            </div>
          </div>
        </section>

        {/* ------------------------------------------------------- compare -- */}
        <section className='hp-section' id='compare' aria-labelledby='pp-compare'>
          <div className='hp-wrap'>
            <div className='hp-head'>
              <div>
                <p className='hp-eyebrow'>Plan comparison</p>
                <h2 className='hp-h2' id='pp-compare'>The three plans side by side</h2>
              </div>
            </div>
            <div className='pp-table-room'>
              <table className='pp-table'>
                <thead>
                  <tr>
                    <th scope='col'>Feature</th>
                    <th scope='col'>Free trial</th>
                    <th scope='col' className='is-main'>Standard</th>
                    <th scope='col'>Enterprise</th>
                  </tr>
                </thead>
                <tbody>
                  {comparison.map((row) => (
                    <tr key={row.feature}>
                      <th scope='row'>{row.feature}</th>
                      <td>{row.free}</td>
                      <td className='is-main'>{row.standard}</td>
                      <td>{row.enterprise}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </section>

        {/* ----------------------------------------------------------- faq -- */}
        <section className='hp-section is-cream' id='faq' aria-labelledby='pp-faq'>
          <div className='hp-wrap pp-faq'>
            <div>
              <p className='hp-eyebrow'>FAQ</p>
              <h2 className='hp-h2' id='pp-faq'>Questions before you subscribe</h2>
            </div>
            <Accordion items={faqs} />
          </div>
        </section>

        {/* ----------------------------------------------------------- cta -- */}
        <section className='hp-cta ds-on-deep' aria-labelledby='pp-cta'>
          <div className='hp-wrap'>
            <p className='hp-eyebrow'>Get started</p>
            <h2 className='hp-h2' id='pp-cta'>Ready to roll out the platform?</h2>
            <p className='hp-lede'>
              Start with a free trial of the modules for your industry, or go straight to the Standard plan when your team is
              ready for production billing.
            </p>
            <div className='hp-actions'>
              <Button variant='primary' size='lg' to='/signup' navigate={navigate}>Start free trial</Button>
              <Button variant='secondary' size='lg' onClick={toCalculator}>Review the calculator</Button>
              <Button variant='tertiary' to='/roi-calculator' navigate={navigate}>Model the payback</Button>
            </div>
          </div>
        </section>
      </div>
    </PageShell>
  )
}

export default PricingPage
