import './SubPages.css'
import { useEffect, useState, useContext } from 'react'
import { useNavigate } from 'react-router-dom'
import ContextProvider from '../../Resources/ContextProvider'
import applogo from '../../Resources/assets/images/enterprisecompute.png'
import { fetchPublicCompanyLogo } from '../../Resources/ClientServerAPIConn/fetchServer'
import MonthsPicker from '../Shared/Billing/MonthsPicker'
import InvoiceViewer from '../Shared/Billing/InvoiceViewer'
import RenewalModulesPicker, { renewalMonthlyNaira } from '../Shared/Billing/RenewalModulesPicker'

const naira = (n) => `₦${Number(n || 0).toLocaleString('en-NG', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`

// Public (no-login) self-service renewal page for a suspended/expired tenant.
// The tenant is resolved server-side from the request's host, exactly like
// every other request in the app, nothing here is client-supplied. See
// `public/tenant/renewal/*` in wageserver/UserModule/Billing/billing.js and
// invoices.js. A workspace that is active has no business here: it renews
// signed in, from Settings > Billing, so the page sends it to the login and
// the server refuses these routes for it too.
const TenantRenewal = () => {
  const { fetchServer, server, storePath } = useContext(ContextProvider)
  const navigate = useNavigate()
  const [status, setStatus] = useState({ loading: true, type: 'info', message: 'Loading workspace status...' })
  const [currentStatus, setCurrentStatus] = useState(null)
  const [submitting, setSubmitting] = useState(false)
  const [companyLogo, setCompanyLogo] = useState(null)
  const [months, setMonths] = useState(1)
  const [quote, setQuote] = useState(null)
  const [selected, setSelected] = useState([])
  const [transfer, setTransfer] = useState(null)
  const [invoiceLoading, setInvoiceLoading] = useState(false)
  const [invoiceView, setInvoiceView] = useState(null)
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
    const leaveActive = () => navigate('/login', { replace: true })
    const load = async () => {
      const resp = await fetchServer('POST', {}, 'getActivationDetails', server)
      if (cancelled) return
      if (resp?.err || !resp?.currentStatus) {
        setStatus({ loading: false, type: 'error', message: resp?.mess || "Could not load this workspace's billing status." })
        return
      }
      if (resp.isActive && !resp.currentStatus.isSuspended) { leaveActive(); return }
      setCurrentStatus(resp.currentStatus)
      setStatus({ loading: false, type: 'info', message: '' })
      const quoted = await fetchServer('POST', {}, 'public/tenant/renewal/quote', server).catch(() => null)
      if (cancelled) return
      if (quoted?.active) { leaveActive(); return }
      if (quoted?.ok) {
        setQuote(quoted)
        setSelected(quoted.currentModules || [])
      }
    }
    load()
    return () => { cancelled = true }
  }, [fetchServer, server, navigate])

  const handleRenew = async () => {
    if (submitting) return
    setSubmitting(true)
    setStatus({ loading: false, type: 'info', message: 'Preparing your Paystack checkout...' })
    try {
      const resp = await fetchServer('POST', { months, ...(quote?.modules ? { planModules: selected } : {}) }, 'public/tenant/renewal/initialize', server)
      if (resp?.active) { navigate('/login', { replace: true }); return }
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

  // Paying by bank transfer: the full invoice goes to the billing email on
  // file; this page shows what is needed to make the transfer and offers a
  // copy to download, with the contact details masked by the server.
  const handleInvoice = async () => {
    if (invoiceLoading) return
    setInvoiceLoading(true)
    const resp = await fetchServer('POST', { months, ...(quote?.modules ? { planModules: selected } : {}) }, 'public/tenant/renewal/invoice', server).catch(() => null)
    setInvoiceLoading(false)
    if (resp?.active) { navigate('/login', { replace: true }); return }
    if (!resp?.ok) {
      setStatus({ loading: false, type: 'error', message: resp?.mess || 'Could not prepare the invoice.' })
      return
    }
    setStatus({ loading: false, type: 'info', message: '' })
    setTransfer({ ...resp.invoice, emailedTo: resp.emailedTo, html: resp.html })
    if (resp.html) setInvoiceView({ invoice: resp.invoice, html: resp.html, emailedTo: resp.emailedTo })
  }

  const companyName = currentStatus?.companyName || ''
  const planName = currentStatus?.planName || 'Standard'
  const amountNaira = Number(renewalMonthlyNaira(quote, selected) ?? currentStatus?.amountNaira ?? 92000)
  const statusLabel = String(currentStatus?.statusLabel || 'expired').replace(/_/g, ' ')
  const nothingChosen = !!quote?.modules && !selected.length
  const busy = submitting || invoiceLoading || status.loading

  return (
    <div className="ec-landing">
      <section className="sp-hero">
        <div className="sp-hero-inner">
          <img src={resolveDisplayLogo()} alt="Company logo" className="sp-hero-logo" />
          <div className="ec-hero-kicker">Workspace Renewal</div>
          <h1>Renew your subscription</h1>
          <p>
            {companyName ? `${companyName}'s` : 'Your'} workspace subscription is currently <strong>{statusLabel}</strong>. Renew below to restore access. No login required.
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
              <span className="sp-confirm-pill">{`${naira(amountNaira)}/month`}</span>
            </div>

            <div className="sp-confirm-grid">
              <div className="sp-confirm-summary">
                <h2>Restore access to your workspace</h2>
                <p>
                  Choose the modules and how many months to pay for, then pay with Paystack or by bank transfer. Paystack payments open the workspace as soon as they are confirmed. A bank transfer invoice is emailed to the billing address on file and can be downloaded here; the workspace opens once the transfer is confirmed.
                </p>
                <RenewalModulesPicker quote={quote} selected={selected} onChange={(next) => { setSelected(next); setTransfer(null) }} disabled={busy} />
              </div>

              <div className="sp-confirm-actions">
                <MonthsPicker months={months} onChange={(n) => { setMonths(n); setTransfer(null) }} monthlyNaira={amountNaira} vatRatePercent={quote?.vatRatePercent ?? null} maxMonths={quote?.maxMonths || 12} label='Renew for' />
                {nothingChosen && <div className="sp-input-help">Choose at least one module to renew.</div>}
                <button className="sp-checkout-submit" onClick={handleRenew} disabled={busy || nothingChosen}>
                  {submitting ? 'Redirecting to Paystack...' : 'Renew Now with Paystack'}
                </button>
                {!transfer && (
                  <button className="sp-confirm-secondary-btn" onClick={handleInvoice} disabled={busy || nothingChosen}>
                    {invoiceLoading ? 'Preparing invoice...' : 'Pay by bank transfer (get invoice)'}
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
                    <p>{transfer.emailedTo ? `The full invoice was emailed to ${transfer.emailedTo}.` : 'The invoice could not be emailed just now; download it below, or use the details above to pay.'} Once the payment is confirmed you will get an automated email and the workspace opens again straight away.</p>
                    {transfer.html && (
                      <button className="sp-confirm-secondary-btn" onClick={() => setInvoiceView({ invoice: transfer, html: transfer.html, emailedTo: transfer.emailedTo })}>
                        View or download the invoice
                      </button>
                    )}
                  </div>
                )}
                <div className="sp-input-help">Can sign in? Billing can also be managed from Settings &gt; Billing.</div>
                <button className="sp-confirm-secondary-btn" onClick={() => navigate('/login')}>
                  Return to Login
                </button>
              </div>
            </div>
          </div>
        </div>
      </section>

      {invoiceView && (
        <InvoiceViewer
          invoice={invoiceView.invoice}
          html={invoiceView.html}
          emailedTo={invoiceView.emailedTo}
          note={invoiceView.emailedTo ? `The full invoice was emailed to ${invoiceView.emailedTo}. This copy hides the contact details. You will get an automated email once the payment is confirmed.` : 'This copy hides the contact details. You will get an automated email once the payment is confirmed.'}
          onClose={() => setInvoiceView(null)}
        />
      )}
    </div>
  )
}

export default TenantRenewal
