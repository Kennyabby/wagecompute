import { useState, useEffect, useContext } from 'react'
import { useNavigate } from 'react-router-dom'
import { HiOutlineKey, HiOutlineRefresh, HiOutlineExclamationCircle } from 'react-icons/hi'
import ContextProvider from '../../Resources/ContextProvider'
import { Button } from '../Shared/ui/kit'
import StatusPage from '../Shared/ui/StatusPage'

// Landing page Paystack redirects back to after an offline-license purchase
// (see buildOfflineCallbackUrl in wageserver/UserModule/OfflineLicense).
// Verifies the reference and shows the license key exactly once. The key is
// also always retrievable afterwards from the license portal login.
const OfflineLicensePaymentComplete = () => {
  const { server } = useContext(ContextProvider)
  const navigate = useNavigate()
  const [status, setStatus] = useState('checking') // checking | success | failed
  const [licenseKey, setLicenseKey] = useState('')
  const [message, setMessage] = useState('')

  useEffect(() => {
    document.title = "License Purchase | Enterprise Compute Central"
    const params = new URLSearchParams(window.location.search)
    const reference = params.get('reference') || params.get('trxref')
    if (!reference) {
      setStatus('failed')
      setMessage('No payment reference found.')
      return
    }
    fetch(`${server}/offline-license/paystack/verify?reference=${encodeURIComponent(reference)}`)
      .then(r => r.json())
      .then((data) => {
        if (data.ok && data.licenseKey) {
          setLicenseKey(data.licenseKey)
          setStatus('success')
        } else {
          setStatus('failed')
          setMessage(data.mess || 'Payment could not be confirmed.')
        }
      })
      .catch(() => {
        setStatus('failed')
        setMessage('Network error while confirming payment.')
      })
  }, [server])

  const view = {
    checking: { icon: <HiOutlineRefresh />, tone: '', busy: true, title: 'Confirming your payment', lead: 'Checking with Paystack. This takes a few seconds.' },
    failed: { icon: <HiOutlineExclamationCircle />, tone: 'bad', title: 'Payment not confirmed', lead: message },
    success: { icon: <HiOutlineKey />, tone: 'good', title: 'Your offline licence is ready', lead: 'Enter this key in the Enterprise Compute desktop app to activate it. You can also find it again later in the licence portal.' },
  }[status]

  return (
    <StatusPage icon={view.icon} tone={view.tone} busy={view.busy} title={view.title} lead={view.lead}>
      {status === 'success' && (
        <div className='st-detail is-key'>
          <span>Licence key</span>
          <strong>{licenseKey}</strong>
        </div>
      )}
      <div className='st-actions'>
        <Button variant={status === 'checking' ? 'secondary' : 'primary'} className='st-main' onClick={() => navigate('/offline-license-portal/login')}>
          Go to the licence portal
        </Button>
      </div>
    </StatusPage>
  )
}

export default OfflineLicensePaymentComplete
