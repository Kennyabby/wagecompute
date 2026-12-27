import './TenantRenewal.css'
import { useEffect, useState, useContext, useRef } from 'react'
import { useNavigate } from 'react-router-dom'
import ContextProvider from '../../Resources/ContextProvider'
import applogo from '../../Resources/assets/images/enterprisecompute.png'
import { fetchPublicCompanyLogo } from '../../Resources/ClientServerAPIConn/fetchServer'
import MonthsPicker from '../Shared/Billing/MonthsPicker'
import InvoiceViewer from '../Shared/Billing/InvoiceViewer'
import RenewalModulesPicker, { renewalMonthlyNaira } from '../Shared/Billing/RenewalModulesPicker'
import { Button, Notice, Tag, Loading } from '../Shared/ui/kit'

const naira = (n) => `₦${Number(n || 0).toLocaleString('en-NG', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`

// How long to wait for a saved session to finish loading before treating
// the visitor as signed out.
const SESSION_WAIT_MS = 8000

// Renewal page for a workspace whose subscription has expired. A user signs
// in first (anyone else is sent to /login?next=renew and comes back here),
// so the page uses the same signed-in billing routes as Settings > Billing:
// the invoice is complete, with the tenant's address and contacts, and can
// be downloaded or printed. Billing routes stay open to a suspended workspace
// (wageserver InitializeApp.js). An active workspace has nothing to renew
// here and goes to the dashboard; it renews from Settings > Billing.
const TenantRenewal = () => {
  const { fetchServer, server, storePath, companyRecord } = useContext(ContextProvider)
  const navigate = useNavigate()
  const signedIn = !!companyRecord?.emailid
  const [status, setStatus] = useState({ loading: true, type: 'info', message: 'Loading workspace status...' })
  const [currentStatus, setCurrentStatus] = useState(null)
  const [submitting, setSubmitting] = useState(false)
  const [companyLogo, setCompanyLogo] = useState(null)
  const [months, setMonths] = useState(1)
  const [quote, setQuote] = useState(null)
  const [selected, setSelected] = useState([])
  const [invoiceLoading, setInvoiceLoading] = useState(false)
  const [invoiceView, setInvoiceView] = useState(null)
  const resolveDisplayLogo = () => companyLogo || applogo
  // App hands down a new fetchServer and storePath on every render. Listed
  // as effect dependencies they restarted the status load on each render,
  // cancelling it before the price came back, so the page never left
  // loading. Read through refs, the load runs once per sign-in.
  const fetchRef = useRef(fetchServer)
  fetchRef.current = fetchServer
  const storePathRef = useRef(storePath)
  storePathRef.current = storePath

  useEffect(() => {
    storePathRef.current('renew')
    document.title = 'Renew Subscription | Enterprise Compute Central'
    ;(async () => {
      const logoUrl = await fetchPublicCompanyLogo(server);
      if (logoUrl) setCompanyLogo(logoUrl);
    })();
  }, [server])

  // Signed out: to the login, which brings the user back here. A saved
  // session gets a moment to load first, so a page refresh does not bounce.
  useEffect(() => {
    if (signedIn) return undefined
    const toLogin = () => navigate('/login?next=renew', { replace: true })
    if (!window.localStorage.getItem('sessn-id')) { toLogin(); return undefined }
    const timer = setTimeout(toLogin, SESSION_WAIT_MS)
    return () => clearTimeout(timer)
  }, [signedIn, navigate])

  useEffect(() => {
    if (!signedIn) return undefined
    let cancelled = false
    const load = async () => {
      const resp = await fetchRef.current('POST', {}, 'getActivationDetails', server)
      if (cancelled) return
      if (resp?.err || !resp?.currentStatus) {
        setStatus({ loading: false, type: 'error', message: resp?.mess || "Could not load this workspace's billing status." })
        return
      }
      if (resp.isActive && !resp.currentStatus.isSuspended) { navigate('/dashboard', { replace: true }); return }
      setCurrentStatus(resp.currentStatus)
      const quoted = await fetchRef.current('POST', {}, 'billing/invoice/quote', server).catch(() => null)
      if (cancelled) return
      if (quoted?.ok) {
        setQuote(quoted)
        setSelected(quoted.currentModules || [])
        setStatus({ loading: false, type: 'info', message: '' })
      } else {
        setStatus({ loading: false, type: 'error', message: quoted?.mess || 'Could not load the renewal price.' })
      }
    }
    load()
    return () => { cancelled = true }
  }, [signedIn, server, navigate])

  const planModules = quote?.modules ? { planModules: selected } : {}

  const handleRenew = async () => {
    if (submitting) return
    setSubmitting(true)
    setStatus({ loading: false, type: 'info', message: 'Preparing your Paystack checkout...' })
    const resp = await fetchServer('POST', { months, ...planModules }, 'billing/initializeTenantSubscription', server).catch(() => null)
    if (resp?.authorizationUrl) {
      window.location.href = resp.authorizationUrl
      return
    }
    setStatus({ loading: false, type: 'error', message: resp?.mess || 'Could not start the renewal checkout.' })
    setSubmitting(false)
  }

  // Paying by bank transfer: the invoice is emailed to the billing email on
  // file and opens here to download or print.
  const handleInvoice = async () => {
    if (invoiceLoading) return
    setInvoiceLoading(true)
    const resp = await fetchServer('POST', { months, source: 'tenant-renewal', ...planModules }, 'billing/invoice/create', server).catch(() => null)
    setInvoiceLoading(false)
    if (!resp?.ok) {
      setStatus({ loading: false, type: 'error', message: resp?.mess || 'Could not prepare the invoice.' })
      return
    }
    setStatus({ loading: false, type: 'info', message: '' })
    setInvoiceView({ invoice: resp.invoice, html: resp.html, emailedTo: resp.emailedTo || (resp.isNew ? '' : resp.invoice?.customer?.email || '') })
  }
  const emailInvoice = async (invoice) => {
    const resp = await fetchServer('POST', { invoiceNumber: invoice.invoiceNumber }, 'billing/invoice/email', server).catch(() => null)
    if (!resp?.ok) {
      setStatus({ loading: false, type: 'error', message: resp?.mess || 'Could not email the invoice.' })
      return ''
    }
    return resp.sentTo
  }

  const companyName = currentStatus?.companyName || ''
  const planName = currentStatus?.planName || 'Standard'
  const amountNaira = renewalMonthlyNaira(quote, selected)
  const statusLabel = String(currentStatus?.statusLabel || 'expired').replace(/_/g, ' ')
  const nothingChosen = !!quote?.modules && !selected.length
  const busy = submitting || invoiceLoading || status.loading

  if (!signedIn) {
    return (
      <div className='ux rn-page'>
        <div className='rn-wrap'>
          <Notice title='Sign in to renew'>Taking you to the login. You will come back here once signed in.</Notice>
        </div>
      </div>
    )
  }

  return (
    <div className='ux rn-page'>
      <main className='rn-wrap'>
        <header className='rn-head'>
          <img src={resolveDisplayLogo()} alt='Company logo' className='rn-logo' />
          <div>
            <h1>Renew your subscription</h1>
            <p>{companyName ? `${companyName}'s` : 'Your'} workspace subscription is <strong>{statusLabel}</strong>. Renew below to restore access.</p>
          </div>
        </header>

        {status.message && !status.loading && (
          <div role={status.type === 'error' ? 'alert' : 'status'}>
            <Notice tone={status.type === 'error' ? 'warn' : ''} title={status.type === 'error' ? 'Renewal problem' : undefined}>{status.message}</Notice>
          </div>
        )}

        {status.loading ? (
          <div className='rn-card'><Loading label='Loading the workspace status' rows={4} /></div>
        ) : (
          <section className='rn-card'>
            <div className='rn-grid'>
              <div className='rn-choose'>
                <div className='rn-pills'>
                  <Tag>{planName} plan</Tag>
                  {amountNaira != null && <Tag>{`${naira(amountNaira)} a month`}</Tag>}
                </div>
                <h2>Restore access to your workspace</h2>
                <p>
                  Choose the modules and how many months to pay for, then pay with Paystack or by bank transfer. Paystack checkout takes card, bank transfer, USSD and Pay with OPay. A Paystack payment opens the workspace as soon as it is confirmed. A bank transfer invoice is emailed to the billing address on file and opens here to download or print; the workspace opens once the transfer is confirmed.
                </p>
                <RenewalModulesPicker quote={quote} selected={selected} onChange={setSelected} disabled={busy} />
              </div>

              <div className='rn-pay'>
                <MonthsPicker months={months} onChange={setMonths} monthlyNaira={amountNaira} vatRatePercent={quote?.vatRatePercent ?? null} maxMonths={quote?.maxMonths || 12} label='Renew for' />
                {nothingChosen && <p className='ux-note rn-warn'>Choose at least one module to renew.</p>}
                <Button variant='primary' className='rn-main' onClick={handleRenew} disabled={busy || nothingChosen}>
                  {submitting ? 'Opening Paystack...' : 'Pay with Paystack'}
                </Button>
                <Button onClick={handleInvoice} disabled={busy || nothingChosen}>
                  {invoiceLoading ? 'Preparing invoice...' : 'Pay by bank transfer (get invoice)'}
                </Button>
                <p className='ux-note'>Invoices you have already received are listed in Settings &gt; Billing once the workspace is active again.</p>
              </div>
            </div>
          </section>
        )}
      </main>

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

export default TenantRenewal
