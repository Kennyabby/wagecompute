import { useEffect, useContext, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { HiArrowLeft, HiOutlineShieldExclamation, HiOutlineMail, HiOutlineCog } from 'react-icons/hi';
import ContextProvider from '../../Resources/ContextProvider';
import { Button, Notice } from '../Shared/ui/kit';
import './LicenseExpired.css';
import { usePlatformCompany } from '../../Resources/platformCompany';

const LicenseExpired = () => {
  const navigate = useNavigate();
  const { storePath, companyRecord, fetchServer, server } = useContext(ContextProvider)
  const signedIn = !!companyRecord?.emailid
  // The same test Settings.js uses for its admin-only sections.
  const isAdmin = signedIn && (companyRecord?.access === 'admin' || companyRecord?.status === 'admin' || companyRecord?.permissions?.includes('all'))
  const company = usePlatformCompany()
  // Read through refs: App passes new functions on every render, and as
  // effect dependencies they re-ran the status check each time.
  const fetchRef = useRef(fetchServer)
  fetchRef.current = fetchServer
  const storePathRef = useRef(storePath)
  storePathRef.current = storePath

  // This screen is for a paused workspace only. Opened by address (or left
  // open in a tab) after the subscription is active again, it moves on.
  useEffect(() => {
    let cancelled = false
    fetchRef.current('POST', {}, 'getActivationDetails', server).catch(() => null).then((resp) => {
      if (cancelled || !resp || resp.err) return
      if (resp.isActive && !resp.currentStatus?.isSuspended) navigate(signedIn ? '/dashboard' : '/login', { replace: true })
    })
    return () => { cancelled = true }
  }, [server, navigate, signedIn])

  useEffect(() => {
    storePathRef.current('license-expired')
    document.title = 'License Expired | Enterprise Compute Central'
  }, [])

  // Renewing happens on one page, /renew, signed in. Signed out, the login
  // comes first and brings the user back to it.
  const renew = () => navigate(signedIn ? '/renew' : '/login?next=renew')

  return (
    <div className='ux lx-page'>
      <main className='lx-card'>
        <div className='lx-icon' aria-hidden='true'><HiOutlineShieldExclamation /></div>
        <h1>Subscription inactive</h1>
        <p className='lx-lead'>
          Your workspace has been paused. This usually happens when a subscription expires or needs manual activation.
        </p>

        <Notice tone='warn' title='Renew to restore access'>
          <p>{signedIn
            ? 'Renew the subscription with Paystack or a bank transfer invoice to open the workspace again.'
            : 'Sign in to renew the subscription with Paystack or a bank transfer invoice. You will be taken to the renewal page straight after.'}</p>
        </Notice>

        <div className='lx-actions'>
          <Button variant='primary' className='lx-main' onClick={renew}>
            {signedIn ? 'Renew subscription' : 'Sign in to renew'}
          </Button>
          <div className='lx-more'>
            {isAdmin && (
              // The account part of Settings (company profile, team access,
              // billing) stays open while the subscription is expired.
              <Button onClick={() => navigate('/settings')}><HiOutlineCog /> Open Settings</Button>
            )}
            <Button onClick={() => { window.location.href = `mailto:${company.supportEmail}` }}><HiOutlineMail /> Email support</Button>
          </div>
          <Button variant='quiet' className='lx-home' onClick={() => navigate('/')}><HiArrowLeft /> Back to home</Button>
        </div>
      </main>
    </div>
  );
};

export default LicenseExpired;
