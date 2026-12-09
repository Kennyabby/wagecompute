import './SubPages.css'
import { useEffect, useState, useContext } from 'react'
import { useNavigate } from 'react-router-dom'
import ContextProvider from '../../Resources/ContextProvider'
import applogo from '../../Resources/assets/images/enterprisecompute.png'
import { fetchPublicCompanyLogo } from '../../Resources/ClientServerAPIConn/fetchServer'
import MonthsPicker from '../Shared/Billing/MonthsPicker'

const naira = (n) => `₦${Number(n || 0).toLocaleString('en-NG', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`

// Public (no-login) self-service renewal page for a suspended/expired tenant.
// The tenant is resolved server-side from the request's host, exactly like
// every other request in the app, nothing here is client-supplied. See
// `public/tenant/renewal/initialize|verify` in wageserver/UserModule/Billing/billing.js.
const TenantRenewal = () => {
  const { fetchServer, server, storePath } = useContext(ContextProvider)
  const navigate = useNavigate()
  const [status, setStatus] = useState({ loading: true, type: 'info', message: 'Loading workspace status...' })
  const [currentStatus, setCurrentStatus] = useState(null)
  const [submitting, setSubmitting] = useState(false)
  const [companyLogo, setCompanyLogo] = useState(null)
  const [months, setMonths] = useState(1)
  const [quote, setQuote] = useState(null)
  const [transfer, setTransfer] = useState(null)
  const [invoiceLoading, setInvoiceLoading] = useState(false)
  const resolveDisplayLogo = () => companyLogo || applogo

  useEffect(() => {
    storePath('renew')
    document.title = 'Renew Subscription | Enterprise Compute Central'
    ;(async () => {
      const logoUrl = await fetchPublicCompanyLogo(server);
      if (logoUrl) setCompanyLogo(logoUrl);
    })();
  }, [storePath])

  useEffect(() => {
    let cancelled = false
    const load = async () => {
      const resp = await fetchServer('POST', {}, 'getActivationDetails', server)
      if (cancelled) return
      if (resp?.err || !resp?.currentStatus) {
        setStatus({ loading: false, type: 'error', message: resp?.mess || "Could not load this workspace's billing status." })
        return
      }
      setCurrentStatus(resp.currentStatus)
      setStatus({ loading: false, type: 'info', message: '' })
      const quoted = await fetchServer('POST', {}, 'public/tenant/renewal/quote', server).catch(() => null)
      if (!cancelled && quoted?.ok) setQuote(quoted)
    }
    load()
    return () => { cancelled = true }
  }, [fetchServer, server])

  const handleRenew = async () => {
    if (submitting) return
    setSubmitting(true)
    setStatus({ loading: false, type: 'info', message: 'Preparing your Paystack checkout...' })
    try {
      const resp = await fetchServer('POST', { months }, 'public/tenant/renewal/initialize', server)
      if (resp?.err || !resp?.authorizationUrl) {
        setStatus({ loading: false, type: 'error', message: resp?.error || resp?.mess || 'Could not start the renewal checkout.' })
        setSubmitting(false)
        return
      }
      window.location.href = resp.authorizationUrl
    } catch (err) {
      setStatus({ loading: false, type: 'error', message: 'Network error while starting checkout.' })
      setSubmitting(false)
    }
  }

  // Paying by bank transfer: the invoice goes to the billing email on file,
  // and this page shows what is needed to make the transfer.
  const handleInvoice = async () => {
    if (invoiceLoading) return
    setInvoiceLoading(true)
    const resp = await fetchServer('POST', { months }, 'public/tenant/renewal/invoice', server).catch(() => null)
    setInvoiceLoading(false)
    if (!resp?.ok) {
      setStatus({ loading: false, type: 'error', message: resp?.mess || 'Could not prepare the invoice.' })
      return
    }
    setTransfer({ ...resp.invoice, emailedTo: resp.emailedTo })
  }

  const companyName = currentStatus?.companyName || ''
  const planName = currentStatus?.planName || 'Standard'
  const amountNaira = Number(quote?.monthlyNaira ?? currentStatus?.amountNaira ?? 92000)
  const statusLabel = String(currentStatus?.statusLabel || 'expired').replace(/_/g, ' ')

  return (
    <div className="ec-landing">
      <section className="sp-hero">
        <div className="sp-hero-inner">
          <img src={resolveDisplayLogo()} alt="Company logo" className="sp-hero-logo" />
          <div className="ec-hero-kicker">Workspace Renewal</div>
          <h1>Renew your subscription</h1>
          <p>
            {companyName ? `${companyName}'s` : 'Your'} workspace subscription is currently <strong>{statusLabel}</strong>. Renew below to restore access immediately. No login required.
          </p>
        </div>
      </section>

      {status.message && (
        <section className="ec-section">
          <div className={`sp-status-banner ${status.type || 'info'}`}>
            <strong>{status.type === 'error' ? 'Renewal Issue' : 'Status'}</strong>
            <p>{status.message}</p>
          </div>
        </section>
      )}

      <section className="ec-section">
        <div className="sp-confirm-shell">
          <div className="sp-confirm-card sp-confirm-card-info">
            <div className="sp-confirm-pill-row">
              <span className="sp-confirm-pill">{planName} Plan</span>
              <span className="sp-confirm-pill">₦{amountNaira.toLocaleString()}/month</span>
            </div>

            <div className="sp-confirm-grid">
              <div className="sp-confirm-summary">
                <h2>Restore access to your workspace</h2>
                <p>
                  Renewing reactivates every user's login and unlocks your business data immediately after payment is confirmed. You'll be redirected to Paystack's secure checkout to complete payment.
                </p>
              </div>

              <div className="sp-confirm-actions">
                <MonthsPicker months={months} onChange={(n) => { setMonths(n); setTransfer(null) }} monthlyNaira={amountNaira} vatRatePercent={quote?.bankTransferAvailable ? quote.vatRatePercent : null} maxMonths={quote?.maxMonths || 12} label='Renew for' />
                <div className="sp-input-help">Already have a working login? You can also manage billing from the full settings panel instead.</div>
                <button className="sp-checkout-submit" onClick={handleRenew} disabled={submitting || status.loading}>
                  {submitting ? 'Redirecting to Paystack...' : 'Renew Now with Paystack'}
                </button>
                {quote?.bankTransferAvailable && !transfer && (
                  <button className="sp-confirm-secondary-btn" onClick={handleInvoice} disabled={invoiceLoading || status.loading}>
                    {invoiceLoading ? 'Preparing invoice...' : 'Pay by bank transfer instead'}
                  </button>
                )}
                {transfer && (
                  <div className="billing-transfer-summary">
                    <strong>{`Invoice ${transfer.invoiceNumber}: ${naira(transfer.totalNaira)}`}</strong>
                    <p>{`${transfer.billingPeriod}. Includes VAT at ${transfer.vatRatePercent}%. Valid until ${new Date(transfer.dueAt).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' })}.`}</p>
                    <dl>
                      <dt>Bank</dt><dd>{transfer.bank.bankName}</dd>
                      <dt>Account name</dt><dd>{transfer.bank.accountName}</dd>
                      <dt>Account number</dt><dd>{transfer.bank.accountNumber}</dd>
                      <dt>Amount</dt><dd>{naira(transfer.totalNaira)}</dd>
                      <dt>Narration</dt><dd>{transfer.invoiceNumber}</dd>
                    </dl>
                    <p>{transfer.emailedTo ? `The full invoice was emailed to ${transfer.emailedTo}.` : 'The invoice could not be emailed just now; the details above are all you need to pay.'} Once the payment is confirmed you will get an automated email and the workspace opens again straight away.</p>
                  </div>
                )}
                <button className="sp-confirm-secondary-btn" onClick={() => navigate('/login')}>
                  Return to Login
                </button>
              </div>
            </div>
          </div>
        </div>
      </section>
    </div>
  )
}

export default TenantRenewal
