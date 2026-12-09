import { useContext, useEffect, useState } from 'react'
import { motion } from 'framer-motion'
import ContextProvider from '../../Resources/ContextProvider'
import MODULE_ICONS from '../../Resources/moduleIcons'
import StatCardGrid from '../Shared/ui/StatCardGrid'
import StatCard from '../Shared/ui/StatCard'
import { getAppCache, setAppCache } from '../../Resources/offlineDb'
import MonthsPicker from '../Shared/Billing/MonthsPicker'
import InvoiceViewer from '../Shared/Billing/InvoiceViewer'
import RenewalModulesPicker, { renewalMonthlyNaira } from '../Shared/Billing/RenewalModulesPicker'
import { toggleModuleSelection, neededByNote } from '../../Resources/moduleSelection'

const BILLING_SNAPSHOT_CACHE_KEY = 'billingSettingsSnapshot'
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

const BillingSettingsPanel = ({ variants }) => {
  const {
    company,
    companyRecord,
    fetchServer,
    server,
    subscriptionState,
    refreshSubscriptionState,
    refreshCentralCompany,
    enabledModules,
    setAlert,
    setAlertState,
    setAlertTimeout,
  } = useContext(ContextProvider)

  const [moduleCatalog, setModuleCatalog] = useState([])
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
  const [isCheckoutLoading, setIsCheckoutLoading] = useState(false)
  const [disablePaystackPayment, setDisablePaystackPayment] = useState(false)
  const [subscriptionMode, setSubscriptionMode] = useState(true)
  const [paymentChannel, setPaymentChannel] = useState('card')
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
      setDisablePaystackPayment(!!response.disablePaystackPayment)
      if (response.currentStatus && typeof refreshSubscriptionState === 'function') {
        refreshSubscriptionState(response.currentStatus)
      }
      setAppCache(company, companyRecord.emailid, BILLING_SNAPSHOT_CACHE_KEY, {
        snapshot: nextSnapshot,
        disablePaystackPayment: !!response.disablePaystackPayment,
      })
    } catch (error) {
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
  }, [company, companyRecord?.emailid])

  // Periodic silent auto-refresh, keeps the snapshot from going stale
  // without ever clearing what's displayed; state only changes once new
  // data actually arrives (see loadTenantSnapshot's success branch above).
  useEffect(() => {
    if (!company || !companyRecord?.emailid) return
    const intervalId = setInterval(() => loadTenantSnapshot(false), BILLING_AUTO_REFRESH_MS)
    return () => clearInterval(intervalId)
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
      } catch (err) {
        console.error('Failed to load module catalog', err)
      }
    }
    loadModuleCatalog()
  }, [server])

  // Modules already enabled are left out of this selection: they are not
  // being added, and the server keeps them whatever is sent.
  const toggleNewModule = (key) => {
    setSelectedNewModules((prev) => toggleModuleSelection(moduleCatalog, prev, key).filter((k) => !(enabledModules || []).includes(k)))
  }

  // Epsilon is deliberately excluded from this general grid, it's a
  // per-seat add-on with its own dedicated purchase flow and pricing model
  // (see EpsilonBillingCard, rendered separately on this same billing view),
  // not a flat per-tenant module like everything else here.
  const addableModules = moduleCatalog.filter((app) => app.tier === 'standard' && app.key !== 'epsilon' && !(enabledModules || []).includes(app.key))
  const currentMonthlyNaira = moduleCatalog
    // Epsilon excluded here too, its real per-seat cost (seats × price) is
    // shown in EpsilonBillingCard, not this flat-per-module total.
    .filter((app) => app.tier === 'standard' && app.key !== 'epsilon' && (enabledModules || []).includes(app.key))
    .reduce((sum, app) => sum + (Number(modulePricing[app.key]) || 0), 0)
  const addedMonthlyNaira = selectedNewModules.reduce((sum, key) => sum + (Number(modulePricing[key]) || 0), 0)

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
    if (listResp?.ok) setInvoices(listResp.invoices || [])
  }
  // The modules this payment renews: those working now unless changed in
  // the picker. Sent as `planModules`, which the server prices again.
  const planModulesBody = quote?.modules ? { planModules } : {}
  const renewalMonthly = renewalMonthlyNaira(quote, planModules)
  const noModulesChosen = !!quote?.modules && !planModules.length
  useEffect(() => {
    if (company && companyRecord?.emailid) loadInvoices()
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
    const response = await fetchServer('POST', { invoiceNumber }, 'billing/invoice/view', server).catch(() => null)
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
      // one-month payment (wageserver attaches the Paystack plan only then).
      const payload = { months, subscriptionMode: subscriptionMode && months === 1, paymentChannel, ...planModulesBody }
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

  const handleRemoveCard = async (authorizationCode = '') => {
    setCardActionLoading('remove')
    try {
      const response = await fetchServer('POST', { authorizationCode }, 'billing/requestCardRemoval', server)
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
    const response = await fetchServer('POST', { reference }, `billing/document/${kind}`, server).catch(() => null)
    if (!response?.ok) {
      setAlertState('error')
      setAlert(response?.mess || 'Could not open the document.')
      setAlertTimeout(4000)
      return
    }
    setDocumentView({ html: response.html, fileName: response.fileName, title: label })
  }
  const receiptNumber = (payment) => `RCT-${String(payment?.invoiceNumber || payment?.reference || '').replace(/^INV-/, '')}`

  return (
    <motion.div
      className='billing-settings'
      initial='initial'
      animate='animate'
      exit='exit'
      variants={variants}
      transition={{ duration: 0.4 }}
    >
      <div className='settings-billing-shell'>
        <div className='settings-billing-hero'>
          <div>
            <div className='settings-billing-kicker'>Billing & subscription control</div>
            <h2>Keep this workspace active without leaving settings</h2>
            <p className='settings-billing-copy'>
              Review your current plan, renew directly with Paystack, and keep a clean record of this tenant's subscription orders and invoices.
            </p>
          </div>
          <div className='settings-billing-actions'>
            <div className='settings-billing-payment-methods'>
              <label className='settings-billing-payment-method'>
                <input type='radio' name='paymentChannel' value='card' checked={paymentChannel === 'card'} onChange={() => { setPaymentChannel('card'); }} />
                <span>Pay with Card (store card for auto-renewal)</span>
              </label>
              <label className='settings-billing-payment-method'>
                <input type='radio' name='paymentChannel' value='bank' checked={paymentChannel === 'bank'} onChange={() => { setPaymentChannel('bank'); setSubscriptionMode(false); }} />
                <span>Bank transfer / USSD (no card saved)</span>
              </label>
              <label className='settings-billing-autorenew'>
                <input
                  type='checkbox'
                  checked={subscriptionMode}
                  onChange={(event) => setSubscriptionMode(event.target.checked)}
                  disabled={paymentChannel === 'bank' || months > 1}
                />
                <span>{months > 1 ? 'Auto-renewal is available with a one-month payment' : 'Save card for monthly auto-renewal'}</span>
              </label>
            </div>
            {dedicatedAccount ? (
              <div className='settings-billing-transfer-panel'>
                <div className='settings-billing-transfer-inner'>
                  <h4>Transfer {formatMoney(renewalMonthly != null ? renewalMonthly * months : (snapshot.plan?.amountNaira || 0))}</h4>
                  <div className='transfer-row'>
                    <div><strong>Bank</strong></div>
                    <div>{dedicatedAccount.bank || dedicatedAccount.bank_name || 'Paystack Bank'}</div>
                  </div>
                  <div className='transfer-row'>
                    <div><strong>Account Number</strong></div>
                    <div>{dedicatedAccount.accountNumber || dedicatedAccount.account_number || ''} <button className='settings-billing-inline-btn' onClick={() => handleCopy(dedicatedAccount.accountNumber || dedicatedAccount.account_number)}>Copy</button></div>
                  </div>
                  <div className='transfer-row'>
                    <div><strong>Account Name</strong></div>
                    <div>{dedicatedAccount.accountName || dedicatedAccount.account_name || ''}</div>
                  </div>
                  <div className='transfer-actions'>
                    <button className='savebtn' onClick={handleVerifyNow} disabled={isCheckoutLoading}>I've paid, verify now</button>
                    <button className='settings-billing-secondary-btn' onClick={() => { setDedicatedAccount(null); setCheckoutReference('') }}>Close</button>
                  </div>
                </div>
              </div>
            ) : null}
            <RenewalModulesPicker quote={quote} selected={planModules} onChange={setPlanModules} disabled={isCheckoutLoading || isInvoiceLoading} />
            <MonthsPicker months={months} onChange={setMonths} monthlyNaira={renewalMonthly} vatRatePercent={quote?.vatRatePercent ?? null} maxMonths={quote?.maxMonths || 12} />
            {noModulesChosen && <span className='settings-billing-copy'>Choose at least one module to renew.</span>}
            <button className='savebtn' onClick={handleSubscribe} disabled={isCheckoutLoading || noModulesChosen}>
              {isCheckoutLoading ? 'Opening Paystack...' : (currentStatus?.trialActive ? 'Upgrade Before Trial Ends' : 'Subscribe with Paystack')}
            </button>
            <button className='settings-billing-secondary-btn' onClick={handleInvoice} disabled={isInvoiceLoading || noModulesChosen}>
              {isInvoiceLoading ? 'Preparing invoice...' : 'Pay by bank transfer (get invoice)'}
            </button>
            <button className='settings-billing-secondary-btn' onClick={() => loadTenantSnapshot()} disabled={isSnapshotLoading}>
              {isSnapshotLoading ? 'Refreshing...' : 'Refresh Snapshot'}
            </button>
          </div>
        </div>

        <StatCardGrid min={230}>
          <StatCard
            label="Current status"
            value={formatStatus(currentStatus?.statusLabel || currentStatus?.computedStatus)}
            tone={currentStatus?.isSuspended ? 'error' : 'success'}
            description={
              currentStatus?.trialActive
                ? `Free trial active. ${currentStatus?.trialDaysRemaining ?? '--'} day(s) remaining before payment is required.`
                : (currentStatus?.isSuspended
                  ? 'This workspace is currently suspended until subscription issues are cleared.'
                  : 'This workspace is presently available for use.')
            }
          />
          <StatCard
            label="Plan"
            value={snapshot.plan?.name || 'Standard Monthly'}
            description={(
              <>
                {formatMoney(snapshot.plan?.amountNaira || 92000)} / {snapshot.plan?.interval || 'monthly'}
                <br />
                Paystack mode: <strong>{String(snapshot.plan?.paystackMode || 'live').toUpperCase()}</strong>
              </>
            )}
          />
          <StatCard
            label="Next expiry"
            value={formatDate(currentStatus?.trialActive ? currentStatus?.trialExpiresAt : currentStatus?.expiresAt)}
            description={
              currentStatus?.trialActive
                ? `${currentStatus?.trialDaysRemaining ?? '--'} day(s) left on free trial.`
                : (currentStatus?.daysToExpiry === null || currentStatus?.daysToExpiry === undefined
                  ? 'No active billing window yet.'
                  : `${currentStatus.daysToExpiry} day(s) remaining.`)
            }
          />
          <StatCard
            label="Latest invoice"
            value={currentStatus?.lastInvoiceNumber || '--'}
            description={currentStatus?.lastPaymentAt ? `Paid ${formatDate(currentStatus.lastPaymentAt)}` : 'No subscription payment recorded yet.'}
          />
        </StatCardGrid>

        <section className='settings-billing-panel settings-billing-card-panel'>
          <div className='settings-billing-panel-header'>
            <div>
              <h3>Card subscription</h3>
              <p>Auto-renewal is optional. You can still use normal Paystack checkout or bank transfer for future renewals.</p>
            </div>
            {currentStatus?.subscriptionAutoRenew && (
              <button className='settings-billing-secondary-btn' onClick={handleCancelAutoRenewal} disabled={cardActionLoading === 'cancel'}>
                {cardActionLoading === 'cancel' ? 'Cancelling...' : 'Cancel Auto-renewal'}
              </button>
            )}
          </div>
          <div className='settings-billing-card-list'>
            {snapshot.cards?.length ? snapshot.cards.map((card) => (
              <div className='settings-billing-card-token' key={card.authorizationCode}>
                <div>
                  <strong>{card.bank || 'Paystack Card'} {card.last4 ? `•••• ${card.last4}` : ''}</strong>
                  <span>{card.cardType || 'card'} · {formatStatus(card.status)} · {card.autoRenew ? 'Auto-renewal on' : 'Auto-renewal off'}</span>
                </div>
                <button className='settings-billing-inline-btn' onClick={() => handleRemoveCard(card.authorizationCode)} disabled={cardActionLoading === 'remove'}>
                  {cardActionLoading === 'remove' ? 'Removing...' : 'Remove Card'}
                </button>
              </div>
            )) : (
              <div className='settings-billing-empty'>No reusable Paystack card is linked yet.</div>
            )}
          </div>
        </section>

        <section className='settings-billing-panel settings-billing-modules-panel'>
          <div className='settings-billing-panel-header'>
            <div>
              <h3>Add modules</h3>
              <p>
                Currently enabled: {formatMoney(currentMonthlyNaira)}/month.
                {' '}Adding modules unlocks them right away. The higher price applies starting your next renewal, with no extra charge today.
              </p>
            </div>
          </div>
          {addableModules.length ? (
            <>
              <div className='settings-billing-module-grid'>
                {addableModules.map((app) => {
                  const Icon = MODULE_ICONS[app.key]
                  return (
                  <label key={app.key} className='settings-billing-module-chip'>
                    <input
                      type='checkbox'
                      checked={selectedNewModules.includes(app.key)}
                      disabled={!!neededByNote(moduleCatalog, selectedNewModules, app.key)}
                      title={neededByNote(moduleCatalog, selectedNewModules, app.key)}
                      onChange={() => toggleNewModule(app.key)}
                    />
                    {Icon && <span className='settings-billing-module-icon'><Icon /></span>}
                    <span className='settings-billing-module-name'>{app.name}{neededByNote(moduleCatalog, selectedNewModules, app.key) && <small className='module-needed-note'>{neededByNote(moduleCatalog, selectedNewModules, app.key)}</small>}</span>
                    <span className='settings-billing-module-price'>{formatMoney(modulePricing[app.key])}/mo</span>
                  </label>
                  )
                })}
              </div>
              <div className='settings-billing-module-footer'>
                <span>
                  {selectedNewModules.length
                    ? `New monthly total: ${formatMoney(currentMonthlyNaira + addedMonthlyNaira)} (+${formatMoney(addedMonthlyNaira)})`
                    : 'Select modules above to see the new monthly total.'}
                </span>
                <button className='savebtn' onClick={handleAddModules} disabled={!selectedNewModules.length || isSavingModules}>
                  {isSavingModules ? 'Adding...' : 'Add Selected Modules'}
                </button>
              </div>
            </>
          ) : (
            <div className='settings-billing-empty'>Every available module is already enabled for this workspace.</div>
          )}
        </section>

        <div className='settings-billing-panels'>
          <section className='settings-billing-panel'>
            <div className='settings-billing-panel-header'>
              <div>
                <h3>Tenant subscription orders</h3>
                <p>Every renewal request from this workspace is logged here with its invoice and checkout reference.</p>
              </div>
            </div>
            <div className='settings-billing-table-wrap'>
              <table className='settings-billing-table'>
                <thead>
                  <tr>
                    <th>Order</th>
                    <th>Reference</th>
                    <th>Status</th>
                    <th>Created</th>
                    <th>Amount</th>
                    <th></th>
                  </tr>
                </thead>
                <tbody>
                  {snapshot.orders.length ? snapshot.orders.map((order) => (
                    <tr key={order.reference}>
                      <td>
                        <strong>{order.orderNumber || '--'}</strong>
                        <span>{order.invoiceNumber || '--'}</span>
                      </td>
                      <td>{order.reference || '--'}</td>
                      <td><span className={`settings-billing-badge ${String(order.status || '').toLowerCase()}`}>{formatStatus(order.status)}</span></td>
                      <td>{formatDateTime(order.createdAt)}</td>
                      <td>{formatMoney(order.amountNaira)}</td>
                      <td><button className='settings-billing-inline-btn' onClick={() => openDocument('order', order.reference, `Order ${order.orderNumber}`)}>View</button></td>
                    </tr>
                  )) : (
                    <tr>
                      <td colSpan='6' className='settings-billing-empty'>No subscription orders yet.</td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </section>

          <section className='settings-billing-panel'>
            <div className='settings-billing-panel-header'>
              <div>
                <h3>Bank transfer invoices</h3>
                <p>Invoices for paying by bank transfer. Each one starts the subscription once the payment is confirmed, and you get an automated email when it is.</p>
              </div>
            </div>
            <div className='settings-billing-table-wrap'>
              <table className='settings-billing-table'>
                <thead>
                  <tr>
                    <th>Invoice</th>
                    <th>Status</th>
                    <th>Issued</th>
                    <th>Period</th>
                    <th>Total</th>
                    <th></th>
                  </tr>
                </thead>
                <tbody>
                  {invoices.length ? invoices.map((inv) => (
                    <tr key={inv.invoiceNumber}>
                      <td><strong>{inv.invoiceNumber}</strong><span>{`Valid until ${formatDate(inv.dueAt)}`}</span></td>
                      <td><span className={`settings-billing-badge ${inv.status === 'paid' ? 'paid' : inv.status === 'cancelled' ? 'failed' : 'pending'}`}>{inv.status === 'unpaid' && Number(inv.dueAt) < Date.now() ? 'expired' : formatStatus(inv.status)}</span></td>
                      <td>{formatDateTime(inv.issuedAt)}</td>
                      <td>{`${inv.months} month${inv.months === 1 ? '' : 's'}`}</td>
                      <td>{formatMoney(inv.totalNaira)}</td>
                      <td><button className='settings-billing-inline-btn' onClick={() => viewInvoice(inv.invoiceNumber)}>View</button></td>
                    </tr>
                  )) : (
                    <tr>
                      <td colSpan='6' className='settings-billing-empty'>No bank transfer invoices yet.</td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </section>

          <section className='settings-billing-panel'>
            <div className='settings-billing-panel-header'>
              <div>
                <h3>Payments and receipts</h3>
                <p>Every confirmed subscription payment, with its receipt to view, download or print.</p>
              </div>
            </div>
            <div className='settings-billing-table-wrap'>
              <table className='settings-billing-table'>
                <thead>
                  <tr>
                    <th>Receipt</th>
                    <th>Method</th>
                    <th>Paid</th>
                    <th>Amount</th>
                    <th>Channel</th>
                    <th></th>
                  </tr>
                </thead>
                <tbody>
                  {snapshot.payments.length ? snapshot.payments.map((payment) => (
                    <tr key={payment.reference}>
                      <td>
                        <strong>{receiptNumber(payment)}</strong>
                        <span>{payment.reference || '--'}</span>
                      </td>
                      <td>{payment.paymentMethod || '--'}</td>
                      <td>{formatDateTime(payment.paidAt || payment.createdAt)}</td>
                      <td>{formatMoney(payment.amountNaira)}</td>
                      <td>{payment.channel || '--'}</td>
                      <td><button className='settings-billing-inline-btn' onClick={() => openDocument('receipt', payment.reference, `Receipt ${receiptNumber(payment)}`)}>View</button></td>
                    </tr>
                  )) : (
                    <tr>
                      <td colSpan='6' className='settings-billing-empty'>No subscription payments recorded yet.</td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </section>
        </div>
      </div>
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
    </motion.div>
  )
}

export default BillingSettingsPanel
