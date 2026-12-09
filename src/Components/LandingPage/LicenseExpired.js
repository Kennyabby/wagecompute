import { useEffect, useContext, useState } from 'react';
import { motion } from 'framer-motion';
import { useNavigate } from 'react-router-dom';
import { HiOutlineClock, HiArrowLeft, HiOutlineShieldExclamation } from 'react-icons/hi';
import ContextProvider from '../../Resources/ContextProvider';
import './ErrorPages.css';
import MonthsPicker from '../Shared/Billing/MonthsPicker';
import InvoiceViewer from '../Shared/Billing/InvoiceViewer';
import { usePlatformCompany } from '../../Resources/platformCompany';
import RenewalModulesPicker, { renewalMonthlyNaira } from '../Shared/Billing/RenewalModulesPicker';

const LicenseExpired = () => {
  const navigate = useNavigate();
  const { storePath, companyRecord, fetchServer, server } = useContext(ContextProvider)
  // Signed in, the subscription can be paid from here: billing routes stay
  // open to a suspended workspace (wageserver InitializeApp.js).
  const signedIn = !!companyRecord?.emailid
  const company = usePlatformCompany()
  const [months, setMonths] = useState(1)
  const [quote, setQuote] = useState(null)
  const [busy, setBusy] = useState('')
  const [message, setMessage] = useState('')
  const [invoiceView, setInvoiceView] = useState(null)
  const [selected, setSelected] = useState([])

  // This screen is for a paused workspace only. Opened by address (or left
  // open in a tab) after the subscription is active again, it moves on.
  useEffect(() => {
    let cancelled = false
    fetchServer('POST', {}, 'getActivationDetails', server).catch(() => null).then((resp) => {
      if (cancelled || !resp || resp.err) return
      if (resp.isActive && !resp.currentStatus?.isSuspended) navigate(signedIn ? '/dashboard' : '/login', { replace: true })
    })
    return () => { cancelled = true }
  }, [fetchServer, server, navigate, signedIn])

  useEffect(() => {
    if (!signedIn) return
    fetchServer('POST', {}, 'billing/invoice/quote', server).catch(() => null).then((resp) => {
      if (!resp?.ok) return
      setQuote(resp)
      setSelected(resp.currentModules || [])
    })
  }, [signedIn, fetchServer, server])

  const planModules = quote?.modules ? { planModules: selected } : {}
  const monthlyNaira = renewalMonthlyNaira(quote, selected)
  const nothingChosen = !!quote?.modules && !selected.length

  const payWithPaystack = async () => {
    setBusy('paystack')
    setMessage('')
    const resp = await fetchServer('POST', { months, paymentChannel: 'card', ...planModules }, 'billing/initializeTenantSubscription', server).catch(() => null)
    if (resp?.authorizationUrl) {
      window.location.href = resp.authorizationUrl
      return
    }
    setBusy('')
    setMessage(resp?.mess || 'Could not open the Paystack checkout.')
  }
  const getInvoice = async () => {
    setBusy('invoice')
    setMessage('')
    const resp = await fetchServer('POST', { months, source: 'license-expired', ...planModules }, 'billing/invoice/create', server).catch(() => null)
    setBusy('')
    if (!resp?.ok) {
      setMessage(resp?.mess || 'Could not prepare the invoice.')
      return
    }
    setInvoiceView({ invoice: resp.invoice, html: resp.html, emailedTo: resp.emailedTo || (resp.isNew ? '' : resp.invoice?.customer?.email || '') })
  }
  const emailInvoice = async (invoice) => {
    const resp = await fetchServer('POST', { invoiceNumber: invoice.invoiceNumber }, 'billing/invoice/email', server).catch(() => null)
    if (!resp?.ok) { setMessage(resp?.mess || 'Could not email the invoice.'); return '' }
    return resp.sentTo
  }

  useEffect(() => {
    storePath('license-expired')
    document.title = 'License Expired | Enterprise Compute Central'
  }, [storePath])
  
  return (
    <div className="error-page">
      <div className="error-container">
        <motion.div 
          className="error-icon-box license-error"
          initial={{ scale: 0 }}
          animate={{ scale: 1 }}
          transition={{ type: 'spring', damping: 12 }}
        >
          <HiOutlineShieldExclamation />
          <motion.div 
            className="error-pulse"
            animate={{ scale: [1, 1.2, 1], opacity: [0.5, 0.2, 0.5] }}
            transition={{ duration: 2, repeat: Infinity }}
          />
        </motion.div>

        <motion.h1
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.2 }}
        >
          Subscription Inactive
        </motion.h1>

        <motion.p
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.3 }}
        >
          Your workspace has been temporarily paused. This usually happens when a subscription expires or needs manual activation.
        </motion.p>

        <motion.div 
          className="error-info-card"
          initial={{ opacity: 0, scale: 0.95 }}
          animate={{ opacity: 1, scale: 1 }}
          transition={{ delay: 0.4 }}
        >
          <HiOutlineClock className="info-icon" />
          <div>
            <h4>Immediate Action Required</h4>
            <p>Please contact your administrator or our billing department to resume access to your business data.</p>
          </div>
        </motion.div>

        {signedIn && (
          <motion.div
            className="error-info-card license-pay"
            initial={{ opacity: 0, scale: 0.95 }}
            animate={{ opacity: 1, scale: 1 }}
            transition={{ delay: 0.45 }}
          >
            <div style={{ width: '100%' }}>
              <h4>Renew the subscription</h4>
              <RenewalModulesPicker quote={quote} selected={selected} onChange={setSelected} disabled={!!busy} />
              <MonthsPicker months={months} onChange={setMonths} monthlyNaira={monthlyNaira} vatRatePercent={quote?.vatRatePercent ?? null} maxMonths={quote?.maxMonths || 12} label='Renew for' />
              {nothingChosen && <p className="license-pay-message">Choose at least one module to renew.</p>}
              <div className="license-pay-actions">
                <button className="error-btn-primary" onClick={payWithPaystack} disabled={!!busy || nothingChosen}>
                  {busy === 'paystack' ? 'Opening Paystack...' : 'Pay with Paystack'}
                </button>
                <button className="error-btn-back" onClick={getInvoice} disabled={!!busy || nothingChosen}>
                  {busy === 'invoice' ? 'Preparing invoice...' : 'Pay by bank transfer (get invoice)'}
                </button>
              </div>
              {message && <p className="license-pay-message">{message}</p>}
            </div>
          </motion.div>
        )}

        <motion.div 
          className="error-actions"
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.5 }}
        >
          <button className="error-btn-primary" onClick={() => navigate(companyRecord?.emailid ? '/settings' : '/renew')}>
            Manage Subscription
          </button>
          <button className="error-btn-back" onClick={() => navigate('/')}>
            <HiArrowLeft /> Back to Home
          </button>
          <button className="error-btn-primary" onClick={() => window.location.href = `mailto:${company.supportEmail}`}>
            Contact Support
          </button>
        </motion.div>
      </div>
      
      {invoiceView && (
        <InvoiceViewer
          invoice={invoiceView.invoice}
          html={invoiceView.html}
          emailedTo={invoiceView.emailedTo}
          onEmail={emailInvoice}
          onClose={() => setInvoiceView(null)}
        />
      )}

      <div className="error-bg-elements">
        <div className="blob blob-1 license"></div>
        <div className="blob blob-2 license"></div>
      </div>
    </div>
  );
};

export default LicenseExpired;
