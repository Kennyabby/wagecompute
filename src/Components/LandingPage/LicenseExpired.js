import { useEffect, useContext } from 'react';
import { motion } from 'framer-motion';
import { useNavigate } from 'react-router-dom';
import { HiOutlineClock, HiArrowLeft, HiOutlineShieldExclamation } from 'react-icons/hi';
import ContextProvider from '../../Resources/ContextProvider';
import './ErrorPages.css';
import { usePlatformCompany } from '../../Resources/platformCompany';

const LicenseExpired = () => {
  const navigate = useNavigate();
  const { storePath, companyRecord, fetchServer, server } = useContext(ContextProvider)
  const signedIn = !!companyRecord?.emailid
  // The same test Settings.js uses for its admin-only sections.
  const isAdmin = signedIn && (companyRecord?.access === 'admin' || companyRecord?.status === 'admin' || companyRecord?.permissions?.includes('all'))
  const company = usePlatformCompany()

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
    storePath('license-expired')
    document.title = 'License Expired | Enterprise Compute Central'
  }, [storePath])

  // Renewing happens on one page, /renew, signed in. Signed out, the login
  // comes first and brings the user back to it.
  const renew = () => navigate(signedIn ? '/renew' : '/login?next=renew')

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
            <h4>Renew to restore access</h4>
            <p>{signedIn
              ? 'Renew the subscription with Paystack or a bank transfer invoice to open the workspace again.'
              : 'Sign in to renew the subscription with Paystack or a bank transfer invoice. You will be taken to the renewal page straight after.'}</p>
          </div>
        </motion.div>

        <motion.div
          className="error-actions"
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.5 }}
        >
          <button className="error-btn-primary" onClick={renew}>
            {signedIn ? 'Renew Subscription' : 'Sign In to Renew'}
          </button>
          {isAdmin && (
            // The account part of Settings (company profile, team access,
            // billing) stays open while the subscription is expired.
            <button className="error-btn-back" onClick={() => navigate('/settings')}>
              Open Settings
            </button>
          )}
          <button className="error-btn-back" onClick={() => navigate('/')}>
            <HiArrowLeft /> Back to Home
          </button>
          <button className="error-btn-primary" onClick={() => window.location.href = `mailto:${company.supportEmail}`}>
            Contact Support
          </button>
        </motion.div>
      </div>

      <div className="error-bg-elements">
        <div className="blob blob-1 license"></div>
        <div className="blob blob-2 license"></div>
      </div>
    </div>
  );
};

export default LicenseExpired;
