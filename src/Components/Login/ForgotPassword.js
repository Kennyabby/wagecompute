import { useState, useContext, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import ContextProvider from '../../Resources/ContextProvider';
import { Button, Field } from '../Shared/ui/kit';
import SignShell from './SignShell';
import applogo from '../../Resources/assets/images/enterprisecompute.png'
import AuthNotify from '../../Resources/Notify/AuthNotify';
import { fetchPublicCompanyLogo } from '../../Resources/ClientServerAPIConn/fetchServer';
import { passwordProblem } from '../../Resources/passwordRule'
import { HumanCheck, useHumanCheck } from '../Shared/HumanCheck/HumanCheck'

const ForgotPassword = () => {
  const { server, storePath } = useContext(ContextProvider)
  const Navigate = useNavigate()

  const [companyLogo, setCompanyLogo] = useState(null);
  const resolveDisplayLogo = () => companyLogo || applogo;
  const [emailid, setEmailid] = useState("");
  // On a workspace's own address the workspace is already known, so only the
  // owner's email is asked for. On the root site (and in the desktop app)
  // there is no subdomain and the server finds the workspace from the email.
  const subdomain = (() => {
    if (window.electronAPI?.isElectron) return ''
    const match = window.location.hostname.toLowerCase().match(/^([a-z0-9-]+)\.(epxcentral\.com|localhost)$/)
    return match && !['www', 'admin'].includes(match[1]) ? match[1] : ''
  })()
  const [otp, setOtp] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  
  const [step, setStep] = useState(1); // 1: Email, 2: OTP, 3: Password
  const [message, setMessage] = useState("")
  const [messageType, setMessageType] = useState("error") // 'success' | 'info' | 'error'
  const [loading, setLoading] = useState(false)
  const [resending, setResending] = useState(false)
  // Sending a code emails someone, so it needs the human check each time.
  const human = useHumanCheck('forgot-password')

  const showMsg = (msg, type = 'error') => {
    setMessage(msg)
    setMessageType(type)
  }

  const handleRequestOTP = async () => {
    if (loading) return
    if (!emailid) {
      showMsg("Please enter the owner's email.", 'error')
      return
    }
    if (!human.ready) {
      showMsg('Please complete the human check first.', 'error')
      return
    }

    setLoading(true)
    setResending(true)
    try {
      const response = await fetch(`${server}/requestPasswordReset`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(human.withToken({ emailid, subdomain }))
      })
      human.reset()
      const data = await response.json()
      
      if (response.ok) {
        setStep(2)
        showMsg(data.mess || "A code has been sent if this is the owner's email.", 'info')
      } else {
        showMsg(data.error || data.mess || "Failed to send code.", 'error')
      }
    } catch (err) {
      showMsg("Network error. Please try again.", 'error')
    } finally {
      setLoading(false)
      // Holds "Send it again" for a few seconds; the message stays until closed.
      setTimeout(() => setResending(false), 3000)
    }
  }

  const handleVerifyOTP = async () => {
    if (loading) return
    if (!otp) {
      showMsg("Please enter the 6-digit code.", 'error')
      return
    }

    setLoading(true)
    setMessage("")
    try {
      const response = await fetch(`${server}/verifyOTP`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ emailid, otp, subdomain })
      })
      const data = await response.json()
      
      if (data.ok) {
        setStep(3)
        showMsg("Code verified. Please set your new password.", 'success')
      } else {
        showMsg(data.error || "Invalid verification code.", 'error')
      }
    } catch (err) {
      showMsg("Network error. Please try again.", 'error')
    } finally {
      setLoading(false)
    }
  }

  const handleFinalReset = async () => {
    const passwordIssue = passwordProblem(newPassword, { email: emailid })
    if (passwordIssue) {
      showMsg(passwordIssue, 'error')
      return
    }
    if (newPassword !== confirmPassword) {
      showMsg("Passwords do not match.", 'error')
      return
    }

    setLoading(true)
    setMessage("")
    try {
      const response = await fetch(`${server}/resetPassword`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ emailid, otp, newPassword, subdomain })
      })
      const data = await response.json()
      
      if (data.ok) {
        showMsg("Password saved. Taking you to sign in...", 'success')
        setTimeout(() => Navigate('/login'), 2000)
      } else {
        showMsg(data.error || "Failed to reset password.", 'error')
      }
    } catch (err) {
      showMsg("Network error. Please try again.", 'error')
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    storePath('forgot-password')
    document.title = 'Reset password | Enterprise Compute Central'
    ;(async () => {
      const logoUrl = await fetchPublicCompanyLogo(server);
      if (logoUrl) setCompanyLogo(logoUrl);
    })();
  }, [storePath, server])
  
  const STEPS = {
    1: ['Reset your password', subdomain
      ? `For the owner of ${subdomain}. Enter the email the workspace was registered with.`
      : 'For workspace owners. Enter the email your workspace was registered with.'],
    2: ['Enter your code', subdomain
      ? `We sent a 6-digit code to ${emailid}.`
      : `If ${emailid} owns a workspace, we sent a 6-digit code to it. If it owns more than one, the email lists them so you can choose.`],
    3: ['Choose a new password', 'Use something you do not use anywhere else.'],
  }

  return (
    <>
      <SignShell logo={resolveDisplayLogo()} onLogo={() => Navigate('/')} statement="Only the workspace owner resets a password here." note="Everyone else asks an admin to reset theirs in Team Access.">
        <div>
          <p className="sign-note">Step {step} of 3</p>
          <h1>{STEPS[step][0]}</h1>
          <p className="sign-muted">{STEPS[step][1]}</p>
        </div>

        {step === 1 && (
          <form className="sign-stack" onSubmit={(e) => { e.preventDefault(); handleRequestOTP() }}>
            <Field label="Owner email">
              <input type="email" autoComplete="email" value={emailid} onChange={(e) => setEmailid(e.target.value)} autoFocus />
            </Field>
            <HumanCheck check={human} />
            <Button variant="primary" type="submit" className="sign-submit" disabled={loading || !human.ready}>{loading ? "Sending..." : "Send code"}</Button>
          </form>
        )}

        {step === 2 && (
          <form className="sign-stack" onSubmit={(e) => { e.preventDefault(); handleVerifyOTP() }}>
            <Field label="Six-digit code">
              <input
                className="sign-otp"
                inputMode="numeric"
                autoComplete="one-time-code"
                maxLength={6}
                value={otp}
                onChange={(e) => setOtp(e.target.value.replace(/[^0-9]/g, ''))}
                autoFocus
              />
            </Field>
            <Button variant="primary" type="submit" className="sign-submit" disabled={loading || otp.length < 6}>
              {(loading && !resending) ? "Checking..." : "Check code"}
            </Button>
            <p className="sign-note">
              No code yet? <button type="button" className="sign-link" onClick={handleRequestOTP} disabled={resending || !human.ready}>{resending ? "Sending again..." : "Send it again"}</button>
            </p>
            <HumanCheck check={human} />
          </form>
        )}

        {step === 3 && (
          <form className="sign-stack" onSubmit={(e) => { e.preventDefault(); handleFinalReset() }}>
            <Field label="New password">
              <input type="password" autoComplete="new-password" value={newPassword} onChange={(e) => setNewPassword(e.target.value)} />
            </Field>
            <Field label="Confirm new password">
              <input type="password" autoComplete="new-password" value={confirmPassword} onChange={(e) => setConfirmPassword(e.target.value)} />
            </Field>
            <Button variant="primary" type="submit" className="sign-submit" disabled={loading}>
              {loading ? "Saving..." : "Save new password"}
            </Button>
          </form>
        )}

        <p className="sign-note">
          Remember it? <button type="button" className="sign-link" onClick={() => Navigate('/login')}>Back to sign in</button>
        </p>
      </SignShell>

      <AuthNotify
        message={message}
        type={messageType}
        onClose={() => setMessage("")}
      />
    </>
  );
};

export default ForgotPassword;
