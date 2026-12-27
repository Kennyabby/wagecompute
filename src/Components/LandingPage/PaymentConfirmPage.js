import { useState, useEffect, useContext } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { HiOutlineRefresh, HiOutlineCheckCircle, HiOutlineExclamationCircle, HiOutlineClock } from 'react-icons/hi'
import ContextProvider from '../../Resources/ContextProvider'
import { Button, Tag } from '../Shared/ui/kit'
import StatusPage from '../Shared/ui/StatusPage'

// Where Paystack sends people back after paying. The checkout parameter says
// which payment this was, and so which route confirms it.
const KIND = {
  'tenant-settings': { label: 'Workspace subscription', next: 'Return to Settings > Billing to see the subscription, payments and invoices.', button: 'Back to Billing settings', to: '/settings' },
  'tenant-renewal': { label: 'Workspace renewal', next: 'The workspace should now be open again. Sign in to continue.', button: 'Go to sign in', to: '/login' },
  'epsilon-seats': { label: 'Epsilon seats', next: 'Settings > Billing shows the new seat count. Grant seats to people in Team Access.', button: 'Back to Settings', to: '/settings' },
  public: { label: 'Subscription checkout', next: 'Go back to pricing to continue, or start a free trial workspace instead.', button: 'Back to pricing', to: '/pricing' },
}

const PaymentConfirmPage = () => {
  const { fetchServer, server, storePath } = useContext(ContextProvider)
  const location = useLocation()
  const navigate = useNavigate()
  const [state, setState] = useState({ verifying: false, type: '', message: '', reference: '' })
  const checkout = new URLSearchParams(location.search).get('checkout') || ''
  const kind = KIND[checkout] || KIND.public

  useEffect(() => {
    storePath('payment-confirm')
    document.title = 'Payment Confirmation | Enterprise Compute Central'
    const params = new URLSearchParams(location.search)
    const reference = params.get('reference') || params.get('trxref') || ''
    const checkout = params.get('checkout') || (params.get('paystack') === 'callback' ? 'public-pricing' : '')
    if (!reference || !checkout) return

    let cancelled = false
    const verify = async () => {
      setState({ verifying: true, type: '', message: 'Verifying payment...', reference })
      try {
        const endpoint = checkout === 'tenant-settings'
          ? 'billing/verifyTenantSubscription'
          : checkout === 'tenant-renewal'
            ? 'public/tenant/renewal/verify'
            : checkout === 'epsilon-seats'
              ? 'billing/epsilon/verify-purchase'
              : 'public/payments/paystack/verify'
        const response = await fetchServer('GET', { reference }, endpoint, server)
        if (cancelled) return
        if (!response || !response.ok) {
          setState({ verifying: false, type: 'error', message: response?.message || response?.mess || 'Could not verify payment.', reference })
          return
        }
        const successMessage = checkout === 'epsilon-seats'
          ? `Epsilon seats confirmed. This workspace now has ${response.epsilonSeats ?? '?'} seat(s).${response.grantedSelfAccess ? ' You have been granted one of them, so log out and back in for it to take effect.' : ''}`
          : (response.message || 'Verification complete.')
        setState({
          verifying: false,
          type: checkout === 'epsilon-seats' ? 'success' : (response.status === 'active' ? 'success' : 'info'),
          message: successMessage,
          reference,
        })
      } catch (err) {
        if (cancelled) return
        setState({ verifying: false, type: 'error', message: err.message || 'Verification failed.', reference })
      }
    }

    verify()
    return () => { cancelled = true }
  }, [location.search, fetchServer, server, storePath])

  const view = state.type === 'success'
    ? { icon: <HiOutlineCheckCircle />, tone: 'good', title: 'Payment confirmed' }
    : state.type === 'error'
      ? { icon: <HiOutlineExclamationCircle />, tone: 'bad', title: 'Payment not confirmed yet' }
      : state.type === 'info'
        ? { icon: <HiOutlineClock />, tone: 'warn', title: 'Payment received' }
        : { icon: <HiOutlineRefresh />, tone: '', busy: true, title: 'Checking your payment' }
  const statusTag = state.verifying ? ['', 'Checking'] : state.type === 'success' ? ['good', 'Confirmed'] : state.type === 'error' ? ['bad', 'Not confirmed'] : state.type === 'info' ? ['warn', 'Pending'] : ['', 'Waiting']

  return (
    <StatusPage
      icon={view.icon}
      tone={view.tone}
      busy={view.busy}
      title={view.title}
      lead={state.message || 'Checking with Paystack and matching the payment to the right order.'}
    >
      <p className='st-tags'><Tag>{kind.label}</Tag> <Tag tone={statusTag[0]}>{statusTag[1]}</Tag></p>

      {state.reference ? (
        <div className='st-detail'>
          <span>Transaction reference</span>
          <strong>{state.reference}</strong>
        </div>
      ) : null}

      <p className='st-lead'>
        {state.type === 'error'
          ? 'If the payment went through, it is matched to your order automatically once Paystack confirms it, even if this page could not finish.'
          : kind.next}
      </p>

      <div className='st-actions'>
        <Button variant='primary' className='st-main' onClick={() => navigate(kind.to)}>{kind.button}</Button>
        {kind === KIND.public ? <Button onClick={() => navigate('/signup')}>Start a free trial instead</Button> : null}
      </div>
    </StatusPage>
  )
}

export default PaymentConfirmPage
