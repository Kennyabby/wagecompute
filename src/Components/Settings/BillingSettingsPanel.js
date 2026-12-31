import { useContext, useEffect, useRef, useState } from 'react'
import ContextProvider from '../../Resources/ContextProvider'
import MODULE_ICONS from '../../Resources/moduleIcons'
import { Bone, Button, Card, Check, Empty, Loading, LoadFailed, Paged, Tag } from '../Shared/ui/kit'
import { getAppCache, setAppCache } from '../../Resources/offlineDb'
import MonthsPicker from '../Shared/Billing/MonthsPicker'
import InvoiceViewer from '../Shared/Billing/InvoiceViewer'
import RenewalModulesPicker, { renewalMonthlyNaira } from '../Shared/Billing/RenewalModulesPicker'
import { toggleModuleSelection, neededByNote, replacedBy } from '../../Resources/moduleSelection'
import { groupModules } from '../Shared/moduleGroups'
import HrmSwitchCard from './HrmSwitchCard'

const BILLING_SNAPSHOT_CACHE_KEY = 'billingSettingsSnapshot'
const BILLING_INVOICE_CACHE_KEY = 'billingSettingsInvoices'
// The server checks unconfirmed Paystack payments after it has answered; this
// is how long to give it before asking what it found.
const PAYMENT_CHECK_MS = 6000
// Silent background refresh only, never clears what's already on screen,
// just replaces it once fresh data actually arrives.
const BILLING_AUTO_REFRESH_MS = 5 * 60 * 1000

const currencyFormatter = new Intl.NumberFormat('en-NG', {
  style: 'currency',
  currency: 'NGN',
  maximumFractionDigits: 2,
})

const dateFormatter = new Intl.DateTimeFormat('en-NG', {
  year: 'numeric',
  month: 'short',
  day: 'numeric',
})

const dateTimeFormatter = new Intl.DateTimeFormat('en-NG', {
  year: 'numeric',
  month: 'short',
  day: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
})

const formatMoney = (value) => currencyFormatter.format(Number(value || 0))
const formatDate = (value) => (value ? dateFormatter.format(new Date(Number(value))) : '--')
const formatDateTime = (value) => (value ? dateTimeFormatter.format(new Date(Number(value))) : '--')
const formatStatus = (value) => String(value || 'unconfigured').replace(/_/g, ' ')

const BillingSettingsPanel = () => {
  const {
    company,
    companyRecord,
    fetchServer,
    server,
    subscriptionState,
    refreshSubscriptionState,
    refreshCentralCompany,
    enabledModules,
    centralCompany,
    setAlert,
    setAlertState,
    setAlertTimeout,
  } = useContext(ContextProvider)

  const [moduleCatalog, setModuleCatalog] = useState([])
  const [catalogLoad, setCatalogLoad] = useState('loading')
  const [catalogTry, setCatalogTry] = useState(0)
  const [modulePricing, setModulePricing] = useState({})
  const [selectedNewModules, setSelectedNewModules] = useState([])
  const [isSavingModules, setIsSavingModules] = useState(false)

  const [snapshot, setSnapshot] = useState({
    currentStatus: null,
    orders: [],
    payments: [],
    cards: [],
    companyProfile: null,
    plan: null,
  })
  const [isSnapshotLoading, setIsSnapshotLoading] = useState(false)
  // 'loading' until the first answer, so a list that has not arrived is never
  // shown as an empty one. Once there is something to show it stays 'ready'.
  const [snapshotLoad, setSnapshotLoad] = useState('loading')
  const [invoiceLoad, setInvoiceLoad] = useState('loading')
  const [opening, setOpening] = useState('')
  const recheck = useRef(null)
  useEffect(() => () => clearTimeout(recheck.current), [])
  const [isCheckoutLoading, setIsCheckoutLoading] = useState(false)
  const [disablePaystackPayment, setDisablePaystackPayment] = useState(false)
  const [subscriptionMode, setSubscriptionMode] = useState(true)
  const [dedicatedAccount, setDedicatedAccount] = useState(null)
  const [checkoutReference, setCheckoutReference] = useState('')
  const [cardActionLoading, setCardActionLoading] = useState('')
  // How many months this payment covers, for Paystack and for an invoice.
  const [months, setMonths] = useState(1)
  const [quote, setQuote] = useState(null)
  const [planModules, setPlanModules] = useState([])
  const [invoices, setInvoices] = useState([])
  const [invoiceView, setInvoiceView] = useState(null)
  const [isInvoiceLoading, setIsInvoiceLoading] = useState(false)

  const currentStatus = snapshot.currentStatus || subscriptionState || null

  const loadTenantSnapshot = async (showSpinner = true) => {
    if (!company || !companyRecord?.emailid) return
    if (showSpinner) setIsSnapshotLoading(true)
    try {
      const response = await fetchServer('POST', {}, 'billing/getTenantSubscriptionSnapshot', server)
      if (response.err || !response.ok) {
        throw new Error(response.mess || 'Unable to load subscription snapshot.')
      }
      const nextSnapshot = {
        currentStatus: response.currentStatus || null,
        orders: response.orders || [],
        payments: response.payments || [],
        cards: response.cards || [],
        companyProfile: response.companyProfile || null,
        plan: response.plan || null,
      }
      setSnapshot(nextSnapshot)
      setSnapshotLoad('ready')
      if (response.checkingPayments) {
        clearTimeout(recheck.current)
        recheck.current = setTimeout(() => loadTenantSnapshot(false), PAYMENT_CHECK_MS)
      }
      setDisablePaystackPayment(!!response.disablePaystackPayment)
      if (response.currentStatus && typeof refreshSubscriptionState === 'function') {
        refreshSubscriptionState(response.currentStatus)
      }
      setAppCache(company, companyRecord.emailid, BILLING_SNAPSHOT_CACHE_KEY, {
        snapshot: nextSnapshot,
        disablePaystackPayment: !!response.disablePaystackPayment,
      })
    } catch (error) {
      setSnapshotLoad((prev) => (prev === 'ready' ? prev : 'failed'))
      // A silent background/auto refresh failing shouldn't pop an error toast
      // over data that's still correctly on screen, only a user-visible
      // (spinner) refresh surfaces the failure.
      if (showSpinner) {
        setAlertState('error')
        setAlert(error.message || 'Unable to load subscription snapshot.')
        setAlertTimeout(3000)
      } else {
        console.error('Background billing snapshot refresh failed', error)
      }
    } finally {
      if (showSpinner) setIsSnapshotLoading(false)
    }
  }

  // Cache-first mount: paint whatever was last cached (IndexedDB, survives
  // tab switches, Settings navigation, and full page reloads) instantly with
  // no spinner, then silently revalidate in the background. Only when there
  // is no cache yet do we fall back to the original spinner-blocking fetch.
  useEffect(() => {
    if (!company || !companyRecord?.emailid) return
    let cancelled = false
    ;(async () => {
      try {
        const cached = await getAppCache(company, companyRecord.emailid, BILLING_SNAPSHOT_CACHE_KEY)
        if (!cancelled && cached?.data) {
          setSnapshot(cached.data.snapshot || {})
          if (cached.data.snapshot) setSnapshotLoad('ready')
          setDisablePaystackPayment(!!cached.data.disablePaystackPayment)
          loadTenantSnapshot(false)
          return
        }
      } catch (error) {
        console.error('Error reading billing snapshot cache', error)
      }
      if (!cancelled) loadTenantSnapshot(true)
    })()
    return () => { cancelled = true }
    // loadTenantSnapshot is remade on every render, so listing it would rerun
    // this each render. The listed values are the real triggers.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [company, companyRecord?.emailid])

  // Periodic silent auto-refresh, keeps the snapshot from going stale
  // without ever clearing what's displayed; state only changes once new
  // data actually arrives (see loadTenantSnapshot's success branch above).
  useEffect(() => {
    if (!company || !companyRecord?.emailid) return
    const intervalId = setInterval(() => loadTenantSnapshot(false), BILLING_AUTO_REFRESH_MS)
    return () => clearInterval(intervalId)
    // loadTenantSnapshot is remade on every render, so listing it would rerun
    // this each render. The listed values are the real triggers.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [company, companyRecord?.emailid])

  useEffect(() => {
    const loadModuleCatalog = async () => {
      try {
        const response = await fetch(`${server}/platform-modules`)
        const data = await response.json()
        if (data.ok) {
          setModuleCatalog(Array.isArray(data.catalog) ? data.catalog : [])
          setModulePricing(data.pricing || {})
        }
        setCatalogLoad(data.ok ? 'ready' : 'failed')
      } catch (err) {
        setCatalogLoad('failed')
        console.error('Failed to load module catalog', err)
      }
    }
    loadModuleCatalog()
  }, [server, catalogTry])

  // What the workspace has ordered. During a free trial enabledModules opens
  // every module of the workspace's family, so it cannot say what was ordered:
  // HRM, which is not in that list, stayed on offer after it had been added,
  // and the monthly total counted modules nobody chose.
  const ordered = Array.isArray(centralCompany?.enabledModules) ? centralCompany.enabledModules : (enabledModules || [])

  // Modules already ordered are left out of this selection: they are not
  // being added, and the server keeps them whatever is sent.
  const toggleNewModule = (key) => {
    setSelectedNewModules((prev) => toggleModuleSelection(moduleCatalog, prev, key).filter((k) => !ordered.includes(k)))
  }

  // Epsilon is deliberately excluded from this general grid, it's a
  // per-seat add-on with its own dedicated purchase flow and pricing model
  // (see EpsilonBillingCard, rendered separately on this same billing view),
  // not a flat per-tenant module like everything else here.
  // A workspace on HRM cannot take basic Payroll back, so it is not offered.
  const onHrm = centralCompany?.hrFamily === 'advanced' || ordered.some((key) => moduleCatalog.find((m) => m.key === key)?.variant === 'advanced')
  const addableModules = moduleCatalog.filter((app) => app.tier === 'standard' && app.key !== 'epsilon' && !ordered.includes(app.key) && !(onHrm && app.family === 'hr' && app.variant === 'basic'))
  const currentMonthlyNaira = moduleCatalog
    // Epsilon excluded here too, its real per-seat cost (seats × price) is
    // shown in EpsilonBillingCard, not this flat-per-module total.
    .filter((app) => app.tier === 'standard' && app.key !== 'epsilon' && ordered.includes(app.key))
    .reduce((sum, app) => sum + (Number(modulePricing[app.key]) || 0), 0)
  // HRM replaces basic Payroll, so Payroll's price leaves the total when HRM is added.
  const replacedModules = replacedBy(moduleCatalog, ordered, selectedNewModules)
  const addedMonthlyNaira = selectedNewModules.reduce((sum, key) => sum + (Number(modulePricing[key]) || 0), 0)
    - replacedModules.reduce((sum, key) => sum + (Number(modulePricing[key]) || 0), 0)

  const handleAddModules = async () => {
    if (!selectedNewModules.length) return
    setIsSavingModules(true)
    try {
      const response = await fetchServer('POST', { modules: selectedNewModules }, 'billing/addTenantModules', server)
      if (response.err || !response.ok) {
        throw new Error(response.mess || 'Unable to add modules.')
      }
      setAlertState('success')
      setAlert('Modules added. They\'re available now, and the higher price applies from your next renewal.')
      // The renewal picker starts from the modules working now.
      loadInvoices()
      setAlertTimeout(4000)
      setSelectedNewModules([])
      if (typeof refreshCentralCompany === 'function') await refreshCentralCompany()
    } catch (error) {
      setAlertState('error')
      setAlert(error.message || 'Unable to add modules.')
      setAlertTimeout(4000)
    } finally {
      setIsSavingModules(false)
    }
  }

  const loadInvoices = async () => {
    const [quoteResp, listResp] = await Promise.all([
      fetchServer('POST', {}, 'billing/invoice/quote', server).catch(() => null),
      fetchServer('POST', {}, 'billing/invoice/list', server).catch(() => null),
    ])
    if (quoteResp?.ok) {
      setQuote(quoteResp)
      setPlanModules(quoteResp.currentModules || [])
    }
    if (listResp?.ok) {
      setInvoices(listResp.invoices || [])
      setInvoiceLoad('ready')
      setAppCache(company, companyRecord.emailid, BILLING_INVOICE_CACHE_KEY, { invoices: listResp.invoices || [] })
    } else {
      setInvoiceLoad((prev) => (prev === 'ready' ? prev : 'failed'))
    }
  }
  // The modules this payment renews: those working now unless changed in
  // the picker. Sent as `planModules`, which the server prices again.
  const planModulesBody = quote?.modules ? { planModules } : {}
  const renewalMonthly = renewalMonthlyNaira(quote, planModules)
  const noModulesChosen = !!quote?.modules && !planModules.length
  useEffect(() => {
    if (!company || !companyRecord?.emailid) return
    // Last time's list first, then the current one over it. Prices are not
    // kept: a payment is never offered on an old one.
    let answered = false
    getAppCache(company, companyRecord.emailid, BILLING_INVOICE_CACHE_KEY).then((cached) => {
      if (answered || !cached?.data?.invoices) return
      setInvoices(cached.data.invoices)
      setInvoiceLoad('ready')
    }).catch(() => {})
    loadInvoices().finally(() => { answered = true })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [company, companyRecord?.emailid])

  // Paying outside Paystack: an invoice for the months chosen, emailed to the
  // workspace's billing email and shown here to print.
  const handleInvoice = async () => {
    setIsInvoiceLoading(true)
    const response = await fetchServer('POST', { months, ...planModulesBody }, 'billing/invoice/create', server).catch(() => null)
    setIsInvoiceLoading(false)
    if (!response?.ok) {
      setAlertState('error')
      setAlert(response?.mess || 'Could not prepare the invoice.')
      setAlertTimeout(5000)
      return
    }
    setInvoiceView({ invoice: response.invoice, html: response.html, emailedTo: response.emailedTo || (response.isNew ? '' : response.invoice?.customer?.email || '') })
    loadInvoices()
  }
  const viewInvoice = async (invoiceNumber) => {
    setOpening(invoiceNumber)
    const response = await fetchServer('POST', { invoiceNumber }, 'billing/invoice/view', server).catch(() => null)
    setOpening('')
    if (!response?.ok) {
      setAlertState('error')
      setAlert(response?.mess || 'Could not open the invoice.')
      setAlertTimeout(4000)
      return
    }
    setInvoiceView({ invoice: response.invoice, html: response.html, emailedTo: '' })
  }
  const emailInvoice = async (invoice) => {
    const response = await fetchServer('POST', { invoiceNumber: invoice.invoiceNumber }, 'billing/invoice/email', server).catch(() => null)
    if (!response?.ok) {
      setAlertState('error')
      setAlert(response?.mess || 'Could not email the invoice.')
      setAlertTimeout(5000)
      return ''
    }
    return response.sentTo
  }

  const handleSubscribe = async () => {
    if (disablePaystackPayment) {
      const msg = 'Paystack checkout is temporarily unavailable. Use "Pay by bank transfer (get invoice)" instead.'
      setAlertState('error')
      setAlert(msg)
      setAlertTimeout(7000)
      return
    }
    setIsCheckoutLoading(true)
    try {
      // Auto-renewal charges one month at a time, so it only goes with a
      // one-month payment. wageserver sets it up after the payment, and only
      // when the customer paid by card.
      const payload = { months, subscriptionMode: subscriptionMode && months === 1, ...planModulesBody }
      const response = await fetchServer('POST', payload, 'billing/initializeTenantSubscription', server)
      if (response.err || !response.ok || !response.authorizationUrl) {
        // If a dedicated account was created, backend returns dedicatedAccount without authorizationUrl
        if (response.dedicatedAccount) {
          setDedicatedAccount(response.dedicatedAccount)
          setCheckoutReference(response.reference || '')
          setIsCheckoutLoading(false)
          return
        }
        throw new Error(response.mess || 'Unable to initialize Paystack checkout.')
      }
      window.location.href = response.authorizationUrl
    } catch (error) {
      setAlertState('error')
      setAlert(error.message || 'Unable to initialize Paystack checkout.')
      setAlertTimeout(3500)
      setIsCheckoutLoading(false)
    }
  }

  const handleCopy = (text) => {
    try {
      navigator.clipboard.writeText(String(text || ''))
      setAlertState('success')
      setAlert('Copied to clipboard')
      setAlertTimeout(2000)
    } catch (err) {
      setAlertState('error')
      setAlert('Unable to copy')
      setAlertTimeout(2500)
    }
  }

  const handleVerifyNow = async () => {
    if (!checkoutReference) return
    setIsCheckoutLoading(true)
    try {
      const response = await fetchServer('GET', { reference: checkoutReference }, 'billing/verifyTenantSubscription', server)
      if (!response || !response.ok) throw new Error(response?.mess || response?.message || 'Verification failed')
      setAlertState('success')
      setAlert('Verification result: ' + (response.status || 'pending'))
      setAlertTimeout(4000)
      setDedicatedAccount(null)
      await loadTenantSnapshot(false)
    } catch (err) {
      setAlertState('error')
      setAlert(err.message || 'Verification failed')
      setAlertTimeout(4000)
    } finally {
      setIsCheckoutLoading(false)
    }
  }

  const handleCancelAutoRenewal = async () => {
    setCardActionLoading('cancel')
    try {
      const response = await fetchServer('POST', {}, 'billing/requestSubscriptionCancellation', server)
      if (response.err || !response.ok) throw new Error(response.mess || 'Unable to cancel auto-renewal.')
      setAlertState('success')
      setAlert('Subscription auto-renewal has been cancelled.')
      setAlertTimeout(2500)
      await loadTenantSnapshot(false)
    } catch (error) {
      setAlertState('error')
      setAlert(error.message || 'Unable to cancel auto-renewal.')
      setAlertTimeout(4000)
    } finally {
      setCardActionLoading('')
    }
  }

  const handleRemoveCard = async (cardId = '') => {
    setCardActionLoading('remove')
    try {
      const response = await fetchServer('POST', { cardId }, 'billing/requestCardRemoval', server)
      if (response.err || !response.ok) throw new Error(response.mess || 'Unable to remove card.')
      setAlertState('success')
      setAlert('Card removal request has been processed.')
      setAlertTimeout(2500)
      await loadTenantSnapshot(false)
    } catch (error) {
      setAlertState('error')
      setAlert(error.message || 'Unable to remove card.')
      setAlertTimeout(4000)
    } finally {
      setCardActionLoading('')
    }
  }

  // Orders and receipts are the platform's official documents, rendered by
  // the server in the same design as invoices (wageserver
  // subscriptionDocuments.js), so what is shown, downloaded and printed here
  // is the page that was emailed.
  const [documentView, setDocumentView] = useState(null)
  const openDocument = async (kind, reference, label) => {
    setOpening(`${kind} ${reference}`)
    const response = await fetchServer('POST', { reference }, `billing/document/${kind}`, server).catch(() => null)
    setOpening('')
    if (!response?.ok) {
      setAlertState('error')
      setAlert(response?.mess || 'Could not open the document.')
      setAlertTimeout(4000)
      return
    }
    setDocumentView({ html: response.html, fileName: response.fileName, title: label })
  }
  const receiptNumber = (payment) => `RCT-${String(payment?.invoiceNumber || payment?.reference || '').replace(/^INV-/, '')}`

  const transferAccountNumber = dedicatedAccount?.accountNumber || dedicatedAccount?.account_number || ''
  // Paid, waiting or failed. The word is always shown beside the colour.
  const toneOf = (status) => {
    const value = String(status || '').toLowerCase()
    if (['active', 'paid', 'success'].includes(value)) return 'good'
    if (['expiring_soon', 'pending', 'redirected', 'unpaid'].includes(value)) return 'warn'
    if (['suspended', 'expired', 'failed', 'inactive', 'cancelled'].includes(value)) return 'bad'
    return ''
  }

  // What a list with no rows shows: still coming, could not be read, or empty.
  const pending = (state, what, empty) => {
    if (state === 'loading') return <Loading label={`Loading ${what}`} />
    if (state !== 'failed') return empty
    return (
      <LoadFailed onRetry={() => {
        if (what === 'invoices') { setInvoiceLoad('loading'); loadInvoices() } else if (what === 'modules') { setCatalogLoad('loading'); setCatalogTry((n) => n + 1) } else { setSnapshotLoad('loading'); loadTenantSnapshot(false) }
      }}>
        {`Your ${what} could not be loaded. Check your connection.`}
      </LoadFailed>
    )
  }
  const planReady = snapshotLoad !== 'loading'

  return (
    <div>
      <div className='billing-figures'>
        <div className={`billing-figure ${currentStatus?.isSuspended ? 'is-bad' : 'is-good'}`}>
          <span>Current status</span>
          <strong>{currentStatus || planReady ? formatStatus(currentStatus?.statusLabel || currentStatus?.computedStatus) : <Bone />}</strong>
          <p>
            {!currentStatus && !planReady ? '' : currentStatus?.trialActive
              ? `Free trial active. ${currentStatus?.trialDaysRemaining ?? '--'} day(s) remaining before payment is required.`
              : (currentStatus?.isSuspended
                ? 'This workspace is currently suspended until subscription issues are cleared.'
                : 'This workspace is presently available for use.')}
          </p>
        </div>
        <div className='billing-figure is-name'>
          <span>Plan</span>
          <strong>{planReady ? (snapshot.plan?.name || 'Standard Monthly') : <Bone />}</strong>
          {planReady ? (
            <p>
              {formatMoney(snapshot.plan?.amountNaira || 92000)} / {snapshot.plan?.interval || 'monthly'}
              <br />
              Paystack mode: <b>{String(snapshot.plan?.paystackMode || 'live').toUpperCase()}</b>
            </p>
          ) : null}
        </div>
        <div className='billing-figure'>
          <span>Next expiry</span>
          <strong>{formatDate(currentStatus?.trialActive ? currentStatus?.trialExpiresAt : currentStatus?.expiresAt)}</strong>
          <p>
            {currentStatus?.trialActive
              ? `${currentStatus?.trialDaysRemaining ?? '--'} day(s) left on free trial.`
              : (currentStatus?.daysToExpiry === null || currentStatus?.daysToExpiry === undefined
                ? 'No active billing window yet.'
                : `${currentStatus.daysToExpiry} day(s) remaining.`)}
          </p>
        </div>
        <div className='billing-figure'>
          <span>Latest invoice</span>
          <strong>{planReady || currentStatus?.lastInvoiceNumber ? (currentStatus?.lastInvoiceNumber || '--') : <Bone />}</strong>
          <p>{!planReady && !currentStatus?.lastPaymentAt ? '' : currentStatus?.lastPaymentAt ? `Paid ${formatDate(currentStatus.lastPaymentAt)}` : 'No subscription payment recorded yet.'}</p>
        </div>
      </div>

      <Card
        title='Renew subscription'
        description="Review your current plan, renew directly with Paystack, and keep a clean record of this tenant's subscription orders and invoices."
        actions={<Button onClick={() => loadTenantSnapshot()} disabled={isSnapshotLoading}>{isSnapshotLoading ? 'Refreshing...' : 'Refresh Snapshot'}</Button>}
      >
        {dedicatedAccount ? (
          <div className='billing-transfer'>
            <h4 className='ux-section'>Transfer {formatMoney(renewalMonthly != null ? renewalMonthly * months : (snapshot.plan?.amountNaira || 0))}</h4>
            <dl className='settings-facts'>
              <div className='settings-fact'><dt>Bank</dt><dd>{dedicatedAccount.bank || dedicatedAccount.bank_name || 'Paystack Bank'}</dd></div>
              <div className='settings-fact'><dt>Account Number</dt><dd>{transferAccountNumber} <Button small onClick={() => handleCopy(transferAccountNumber)}>Copy</Button></dd></div>
              <div className='settings-fact'><dt>Account Name</dt><dd>{dedicatedAccount.accountName || dedicatedAccount.account_name || ''}</dd></div>
            </dl>
            <div className='ux-actions'>
              <Button variant='primary' onClick={handleVerifyNow} disabled={isCheckoutLoading}>I've paid, verify now</Button>
              <Button onClick={() => { setDedicatedAccount(null); setCheckoutReference('') }}>Close</Button>
            </div>
          </div>
        ) : null}
        <RenewalModulesPicker quote={quote} selected={planModules} onChange={setPlanModules} disabled={isCheckoutLoading || isInvoiceLoading} />
        <MonthsPicker months={months} onChange={setMonths} monthlyNaira={renewalMonthly} vatRatePercent={quote?.vatRatePercent ?? null} maxMonths={quote?.maxMonths || 12} />
        <Check
          label={months > 1 ? 'Auto-renewal is available with a one-month payment' : 'If I pay by card, save it for monthly auto-renewal'}
          checked={subscriptionMode}
          onChange={(event) => setSubscriptionMode(event.target.checked)}
          disabled={months > 1}
        />
        <div className='billing-pay'>
          <Button variant='primary' onClick={handleSubscribe} disabled={isCheckoutLoading || noModulesChosen}>
            {isCheckoutLoading ? 'Opening Paystack...' : (currentStatus?.trialActive ? 'Upgrade Before Trial Ends' : 'Subscribe with Paystack')}
          </Button>
          <Button onClick={handleInvoice} disabled={isInvoiceLoading || noModulesChosen}>
            {isInvoiceLoading ? 'Preparing invoice...' : 'Pay by bank transfer (get invoice)'}
          </Button>
        </div>
        <p className='ux-note settings-inset'>
          {noModulesChosen ? 'Choose at least one module to renew. ' : ''}
          Paystack checkout lets you pay by card, bank transfer, USSD or Pay with OPay.
        </p>
      </Card>

      <Card
        title='Card subscription'
        description='Auto-renewal is optional. You can still use normal Paystack checkout or bank transfer for future renewals.'
        actions={currentStatus?.subscriptionAutoRenew ? (
          <Button variant='danger' onClick={handleCancelAutoRenewal} disabled={cardActionLoading === 'cancel'}>
            {cardActionLoading === 'cancel' ? 'Cancelling...' : 'Cancel Auto-renewal'}
          </Button>
        ) : null}
        flush
      >
        {snapshot.cards?.length ? <Paged rows={snapshot.cards} label='saved cards' size={5}>{(shown) => shown.map((card) => (
          <div className='billing-saved-card' key={card.cardId}>
            <div>
              <strong>{card.bank || 'Paystack Card'} {card.last4 ? `•••• ${card.last4}` : ''}</strong>
              <span className='ux-note'>{card.cardType || 'card'} · {formatStatus(card.status)} · {card.autoRenew ? 'Auto-renewal on' : 'Auto-renewal off'}</span>
            </div>
            <Button small variant='danger' onClick={() => handleRemoveCard(card.cardId)} disabled={cardActionLoading === 'remove'}>
              {cardActionLoading === 'remove' ? 'Removing...' : 'Remove Card'}
            </Button>
          </div>
        ))}</Paged> : pending(snapshotLoad, 'saved cards', <Empty>No reusable Paystack card is linked yet.</Empty>)}
      </Card>

      {/* The server takes only workspace admins for the switch; others are not shown it. */}
      {centralCompany && centralCompany.hrFamily !== 'advanced' && (companyRecord?.status === 'admin' || companyRecord?.access === 'admin' || companyRecord?.permissions?.includes('all')) ? (
        <HrmSwitchCard
          fetchServer={fetchServer}
          server={server}
          say={(text) => { setAlertState('success'); setAlert(text); setAlertTimeout(4000) }}
          onMoved={async () => {
            if (typeof refreshCentralCompany === 'function') await refreshCentralCompany()
            // A full load, so the menu, the module list and every cached page start from HRM.
            window.location.assign('/hrm')
          }}
        />
      ) : null}

      <Card
        title='Add modules'
        description={`${catalogLoad === 'ready' ? `Currently enabled: ${formatMoney(currentMonthlyNaira)}/month. ` : ''}Adding modules unlocks them right away. The higher price applies starting your next renewal, with no extra charge today.`}
        footer={addableModules.length ? (
          <>
            <span className='ux-muted ux-push'>
              {selectedNewModules.length
                ? `New monthly total: ${formatMoney(currentMonthlyNaira + addedMonthlyNaira)} (${addedMonthlyNaira < 0 ? '-' : '+'}${formatMoney(Math.abs(addedMonthlyNaira))})`
                : 'Select modules above to see the new monthly total.'}
            </span>
            <Button variant='primary' onClick={handleAddModules} disabled={!selectedNewModules.length || isSavingModules}>
              {isSavingModules ? 'Adding...' : 'Add Selected Modules'}
            </Button>
          </>
        ) : null}
      >
        {addableModules.length ? (
          <>
            {groupModules(addableModules, { industry: centralCompany?.industryGuide?.industry, profiles: centralCompany?.industryGuide?.profiles }).map(({ title, about, rows }) => (
              <section key={title} className='billing-modules-group' aria-label={title}>
                <h4>{title}</h4>
                {about && <p>{about}</p>}
                <div className='billing-modules-picker'>
            {rows.map(({ app, note: madeFor }) => {
              const Icon = MODULE_ICONS[app.key]
              const note = neededByNote(moduleCatalog, selectedNewModules, app.key)
              return (
                <label key={app.key} className='billing-module'>
                  <input type='checkbox' checked={selectedNewModules.includes(app.key)} disabled={!!note} title={note} onChange={() => toggleNewModule(app.key)} />
                  {Icon && <Icon aria-hidden='true' />}
                  <span>{app.name}{madeFor && <small>{madeFor}</small>}{note && <small className='module-needed-note'>{note}</small>}</span>
                  <span>{formatMoney(modulePricing[app.key])}/mo</span>
                </label>
              )
            })}
                </div>
              </section>
            ))}
            {selectedNewModules.includes('hrm') && (
              <p className='ux-muted'>HRM replaces basic Payroll. Basic Payroll keeps working until you press Move to HRM above, and your pay slips, attendance and employee records all move over with nothing lost.</p>
            )}
          </>
        ) : pending(catalogLoad, 'modules', <Empty>Every available module is already enabled for this workspace.</Empty>)}
      </Card>

      <Card title='Tenant subscription orders' description='Every renewal request from this workspace is logged here with its invoice and checkout reference.' className='billing-log' flush>
        {snapshot.orders?.length ? (
          <Paged rows={snapshot.orders} label='orders' size={10}>{(shown) => 
            <table className='ux-table'>
              <thead><tr><th>Order</th><th>Reference</th><th>Status</th><th>Created</th><th className='is-num'>Amount</th><th aria-label='View' /></tr></thead>
              <tbody>
                {shown.map((order) => (
                  <tr key={order.reference}>
                    <td><strong>{order.orderNumber || '--'}</strong><small>{order.invoiceNumber || '--'}</small></td>
                    <td data-label='Reference'><span className='settings-long'>{order.reference || '--'}</span></td>
                    <td data-label='Status'><Tag tone={toneOf(order.status)}>{formatStatus(order.status)}</Tag></td>
                    <td data-label='Created'>{formatDateTime(order.createdAt)}</td>
                    <td data-label='Amount' className='is-num'>{formatMoney(order.amountNaira)}</td>
                    <td className='is-end'><Button small disabled={!!opening} onClick={() => openDocument('order', order.reference, `Order ${order.orderNumber}`)}>{opening === `order ${order.reference}` ? 'Opening...' : 'View'}</Button></td>
                  </tr>
                ))}
              </tbody>
            </table>}</Paged>
        ) : pending(snapshotLoad, 'orders', <Empty>No subscription orders yet.</Empty>)}
      </Card>

      <Card title='Bank transfer invoices' description='Invoices for paying by bank transfer. Each one starts the subscription once the payment is confirmed, and you get an automated email when it is.' className='billing-log' flush>
        {invoices.length ? (
          <Paged rows={invoices} label='invoices' size={10}>{(shown) => 
            <table className='ux-table'>
              <thead><tr><th>Invoice</th><th>Status</th><th>Issued</th><th>Period</th><th className='is-num'>Total</th><th aria-label='View' /></tr></thead>
              <tbody>
                {shown.map((inv) => {
                  const status = inv.status === 'unpaid' && Number(inv.dueAt) < Date.now() ? 'expired' : inv.status
                  return (
                    <tr key={inv.invoiceNumber}>
                      <td><strong>{inv.invoiceNumber}</strong><small>{`Valid until ${formatDate(inv.dueAt)}`}</small></td>
                      <td data-label='Status'><Tag tone={toneOf(status)}>{formatStatus(status)}</Tag></td>
                      <td data-label='Issued'>{formatDateTime(inv.issuedAt)}</td>
                      <td data-label='Period'>{`${inv.months} month${inv.months === 1 ? '' : 's'}`}</td>
                      <td data-label='Total' className='is-num'>{formatMoney(inv.totalNaira)}</td>
                      <td className='is-end'><Button small disabled={!!opening} onClick={() => viewInvoice(inv.invoiceNumber)}>{opening === inv.invoiceNumber ? 'Opening...' : 'View'}</Button></td>
                    </tr>
                  )
                })}
              </tbody>
            </table>}</Paged>
        ) : pending(invoiceLoad, 'invoices', <Empty>No bank transfer invoices yet.</Empty>)}
      </Card>

      <Card title='Payments and receipts' description='Every confirmed subscription payment, with its receipt to view, download or print.' className='billing-log' flush>
        {snapshot.payments?.length ? (
          <Paged rows={snapshot.payments} label='payments and receipts' size={10}>{(shown) => 
            <table className='ux-table'>
              <thead><tr><th>Receipt</th><th>Method</th><th>Paid</th><th className='is-num'>Amount</th><th>Channel</th><th aria-label='View' /></tr></thead>
              <tbody>
                {shown.map((payment) => (
                  <tr key={payment.reference}>
                    <td><strong>{receiptNumber(payment)}</strong><small>{payment.reference || '--'}</small></td>
                    <td data-label='Method'>{payment.paymentMethod || '--'}</td>
                    <td data-label='Paid'>{formatDateTime(payment.paidAt || payment.createdAt)}</td>
                    <td data-label='Amount' className='is-num'>{formatMoney(payment.amountNaira)}</td>
                    <td data-label='Channel'>{payment.channel || '--'}</td>
                    <td className='is-end'><Button small disabled={!!opening} onClick={() => openDocument('receipt', payment.reference, `Receipt ${receiptNumber(payment)}`)}>{opening === `receipt ${payment.reference}` ? 'Opening...' : 'View'}</Button></td>
                  </tr>
                ))}
              </tbody>
            </table>}</Paged>
        ) : pending(snapshotLoad, 'payments and receipts', <Empty>No subscription payments recorded yet.</Empty>)}
      </Card>

      {documentView && (
        <InvoiceViewer
          html={documentView.html}
          title={documentView.title}
          fileName={documentView.fileName}
          note='The same document that was emailed to you. Download or print it for your records.'
          onClose={() => setDocumentView(null)}
        />
      )}
      {invoiceView && (
        <InvoiceViewer
          invoice={invoiceView.invoice}
          html={invoiceView.html}
          emailedTo={invoiceView.emailedTo}
          onEmail={emailInvoice}
          onClose={() => setInvoiceView(null)}
        />
      )}
    </div>
  )
}

export default BillingSettingsPanel
