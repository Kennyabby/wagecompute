import TwoStepPrompt from './TwoStepPrompt'
import { useState, useEffect, useContext, useRef, useCallback } from 'react';
import { useNavigate, useLocation } from 'react-router-dom';
import { IoEyeOutline, IoEyeOffOutline } from 'react-icons/io5';
import { HiLogin, HiLogout, HiArrowRight } from 'react-icons/hi';
import { MdBackspace } from 'react-icons/md';
import ContextProvider from '../../Resources/ContextProvider';
import { Button, Dialog, Field } from '../Shared/ui/kit';
import SignShell from './SignShell';
import applogo from '../../Resources/assets/images/enterprisecompute.png'
import AuthNotify from '../../Resources/Notify/AuthNotify';
import { fetchPublicCompanyLogo } from '../../Resources/ClientServerAPIConn/fetchServer';
import { getTerminalId } from '../../Resources/clientTxnId';
import { deviceHints } from '../../Resources/deviceInfo';

const Login = () => {
  const { server, fetchServer, storePath,
    loginMessage, setLoginMessage, loadPage
  } = useContext(ContextProvider)
  const [viewType, setViewType] = useState('')
  // Read before storePath('login') below overwrites it, so Resume work can
  // reopen the page the cashier left.
  const [resumePath] = useState(() => {
    const kept = window.localStorage.getItem('curr-path') || ''
    return ['', 'login', 'signup', 'forgot-password', 'loading'].includes(kept) ? '' : kept
  })
  const [resuming, setResuming] = useState(false)
  const [currentTime, setCurrentTime] = useState(new Date());
  const [field, setField] = useState({
    emailid: "",
    password: "",
  });
  const [signinStatus, setSigninStatus] = useState("Sign in")
  // Admins confirm sign-in with an authenticator code (TwoStepPrompt).
  const [twoStep, setTwoStep] = useState(null) // { step, challenge, enrolment, endpoint }
  const [twoStepBusy, setTwoStepBusy] = useState(false)
  const [twoStepMessage, setTwoStepMessage] = useState('')
  const [showpass, SetShowpass] = useState(false);
  const [activeInput, setActiveInput] = useState('emailid');
  const [capsLock, setCapsLock] = useState(false);
  const [showSymbols, setShowSymbols] = useState(false);
  const [loginLogo, setLoginLogo] = useState(null);
  const resolveDisplayLogo = () => loginLogo || applogo;

  const Navigate = useNavigate()
  const location = useLocation()
  const emailRef = useRef(null);
  const passwordRef = useRef(null);
  const handoffRedeemRef = useRef('');
  // 'renew': the renew page sends a signed-out visitor here first, so the
  // renewal is made by a known user and back on the renew page after login.
  const requestedNext = ['settings', 'renew'].includes(new URLSearchParams(location.search).get('next')) ? new URLSearchParams(location.search).get('next') : 'dashboard'
  const hostname = window.location.hostname
  const isLocalRootLogin = ['localhost', '127.0.0.1'].includes(hostname)
  const isProductionRootLogin = ['epxcentral.com', 'www.epxcentral.com'].includes(hostname)
  // Electron always loads http://127.0.0.1:5001, that hostname is
  // indistinguishable from the web build's real root-domain login by
  // hostname alone, but the desktop app already knows exactly which tenant
  // it means (x-desktop-tenant, set by TenantSetup's picker) and should
  // never go through the root-domain admin-lookup + cross-origin handoff
  // redirect (that flow exists so a web user who doesn't know their
  // subdomain can be found by email; Electron never has that ambiguity).
  const isRootDomainLogin = !window.electronAPI?.isElectron && (isProductionRootLogin || isLocalRootLogin)

  const buildTenantRedirectUrl = (subdomain, handoffCode) => {
    const protocol = window.location.protocol
    const port = window.location.port ? `:${window.location.port}` : ''
    const next = encodeURIComponent(requestedNext || 'dashboard')
    if (isLocalRootLogin) {
      return `${protocol}//${subdomain}.localhost${port}/login?adminHandoff=${encodeURIComponent(handoffCode)}&next=${next}`
    }
    return `${protocol}//${subdomain}.epxcentral.com/login?adminHandoff=${encodeURIComponent(handoffCode)}&next=${next}`
  }

  // Update current time every second
  useEffect(() => {
    const timer = setInterval(() => {
      setCurrentTime(new Date());
    }, 1000);
    return () => clearInterval(timer);
  }, []);

  // Keyboard letter rows
  const letterRows = [
    ['q', 'w', 'e', 'r', 't', 'y', 'u', 'i', 'o', 'p'],
    ['a', 's', 'd', 'f', 'g', 'h', 'j', 'k', 'l'],
    ['z', 'x', 'c', 'v', 'b', 'n', 'm']
  ];

  // Symbol rows
  const symbolRows = [
    ['!', '@', '#', '$', '%', '^', '&', '*', '(', ')'],
    ['-', '_', '=', '+', '[', ']', '{', '}', '|', '\\'],
    [';', ':', "'", '"', ',', '.', '/', '?', '~']
  ];

  const numberRow = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '0'];

  // Get display character based on capsLock state
  const getDisplayChar = (char) => {
    return capsLock ? char.toUpperCase() : char;
  };

  // Handle virtual keypad press
  const handleKeyPress = useCallback((key) => {
    if (!activeInput) return;

    if (key === 'caps') {
      setCapsLock(prev => !prev);
      return;
    }

    if (key === 'symbols') {
      setShowSymbols(prev => !prev);
      return;
    }

    if (key === 'backspace') {
      setField(prev => ({
        ...prev,
        [activeInput]: (prev[activeInput] || "").slice(0, -1)
      }));
      return;
    }

    if (key === 'space') {
      key = ' ';
    } else if (key === 'clear') {
      setField(prev => ({
        ...prev,
        [activeInput]: ''
      }));
      return;
    } else if (key === 'tab') {
      // Switch between inputs
      setActiveInput(prev => prev === 'emailid' ? 'password' : 'emailid');
      return;
    }

    setField(prev => ({
      ...prev,
      [activeInput]: (prev[activeInput] || '') + key
    }));
  }, [activeInput]);

  // Handle external keyboard input change
  const handleExternalInput = (e) => {
    const name = e.target.getAttribute("name");
    const value = e.target.value;
    setField(prev => ({ ...prev, [name]: value }));
  };

  // Handle input focus
  const handleInputFocus = (fieldName) => {
    setActiveInput(fieldName);
  };

  // Format date as "Day, Month DD, YYYY"
  const formatDate = (date) => {
    return date.toLocaleDateString('en-US', {
      weekday: 'long',
      year: 'numeric',
      month: 'long',
      day: 'numeric'
    });
  };

  // Format time as "HH:MM:SS AM/PM"
  const formatTime = (date) => {
    return date.toLocaleTimeString('en-US', {
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: true
    });
  };

  useEffect(() => {
    // Signup.js appends ?epsilonSeats=1 to this tenant's own /login URL when
    // the new admin opted in to Epsilon during registration (signupNewCompany
    // never grants seats for free, this is only an intent signal). Stashed
    // in localStorage HERE, on this subdomain's own origin, because a flag
    // set on the central signup page's origin would never be visible here.
    // LocalStorage doesn't cross subdomains. Settings.js reads and clears it.
    if (new URLSearchParams(location.search).get('epsilonSeats') === '1') {
      try { window.localStorage.setItem('wantsEpsilonSeats', '1') } catch (e) { /* ignore */ }
    }
    storePath('login');
    // set page title
    document.title = "Login | Enterprise Compute Central";
    // Fetch public company profile for pre-login logo.
    (async () => {
      const logoUrl = await fetchPublicCompanyLogo(server);
      if (logoUrl) setLoginLogo(logoUrl);
    })();
  }, [storePath, server, location.search])

  useEffect(() => {
    if (loginMessage) {
      setTimeout(() => {
        setLoginMessage("")
      }, 7000)
    }
  }, [loginMessage, setLoginMessage])

  useEffect(() => {
    const logoutMessage = window.localStorage.getItem('lgt-mess')
    if (logoutMessage) setLoginMessage(logoutMessage)
    window.localStorage.removeItem('lgt-mess')
    setViewType(window.localStorage.getItem('lgt-vw') || '')
  }, [setLoginMessage])

  useEffect(() => {
    const params = new URLSearchParams(location.search)
    const handoffCode = params.get('adminHandoff')
    if (!handoffCode) return
    const redeemKey = `tenant-admin-handoff-${handoffCode}`
    if (handoffRedeemRef.current === handoffCode || window.sessionStorage.getItem(redeemKey) === 'redeeming') return
    handoffRedeemRef.current = handoffCode
    window.sessionStorage.setItem(redeemKey, 'redeeming')

    const redeemHandoff = async () => {
      setSigninStatus('Completing sign-in...')
      const resp = await fetchServer('POST', { handoffCode }, 'redeemTenantAdminHandoff', server)
      if (resp.err || !resp.ok || !resp.sessionId || !resp.db) {
        window.sessionStorage.removeItem(redeemKey)
        handoffRedeemRef.current = ''
        setLoginMessage(resp.mess || 'Admin login handoff expired. Please sign in again.')
        setSigninStatus('Sign in')
        return
      }

      var now = Date.now()
      var sess = 0
      resp.sessionId.split('').forEach((chr) => {
        sess += chr.codePointAt(0)
      })
      window.localStorage.setItem('sessn-cmp', resp.db)
      window.localStorage.setItem('sess-recg-id', now + '-' + sess)
      window.localStorage.setItem('idt-curr-usr', now + '')
      window.localStorage.setItem('sessn-id', resp.sessionId)
      window.sessionStorage.removeItem(redeemKey)
      window.history.replaceState(null, '', '/login')
      setSigninStatus('Sign in')
      loadPage(resp.sessionId, requestedNext, { fresh: requestedNext === 'dashboard' })
    }

    redeemHandoff()
  }, [location.search, fetchServer, server, loadPage, requestedNext, setLoginMessage])

  const validateLogin = async () => {
    setSigninStatus("Signing in...")
    setLoginMessage("")
    const endpoint = isRootDomainLogin ? "authenticateTenantAdmin" : "authenticateUser"
    const resp = await fetchServer("POST", {
      pass: field.password,
      prop: { 'emailid': field.emailid },
      // Which device this is, for the sign-in device list in Team Access.
      deviceId: getTerminalId(),
      device: deviceHints(),
    }, endpoint, server)

    if (resp.err) {
      setLoginMessage(resp.mess)
      setSigninStatus("Sign in")
      setTimeout(() => {
        setLoginMessage("")
      }, 5000)
    } else {
      if (resp.mess) {
        if (resp.mess === 'Invalid Tenant'){
          setLoginMessage("Invalid User ID or Password")
        }else{
          setLoginMessage(resp.mess)
        }
        setSigninStatus("Sign in")
        setTimeout(() => {
          setLoginMessage("")
        }, 5000)
      } else if (resp.twoStep && resp.challenge) {
        setTwoStep({ step: resp.step, challenge: resp.challenge, enrolment: resp.enrolment || null, endpoint: `${endpoint}TwoStep` })
        setTwoStepMessage('')
        setField((field) => ({ ...field, password: '' }))
        setSigninStatus("Sign in")
      } else {
        finishSignIn(resp)
      }
    }
  }

  const submitTwoStepCode = async (code, authenticatorName = '') => {
    if (!twoStep) return
    setTwoStepBusy(true)
    setTwoStepMessage('')
    const resp = await fetchServer("POST", {
      challenge: twoStep.challenge,
      code,
      authenticatorName,
      deviceId: getTerminalId(),
      device: deviceHints(),
    }, twoStep.endpoint, server)
    setTwoStepBusy(false)
    if (resp.err || resp.mess || !resp.confirmed) {
      const message = resp.mess || 'That code was not accepted.'
      // An expired challenge needs the password again.
      if (/took too long|password again/i.test(message)) {
        setTwoStep(null)
        setLoginMessage(message)
        return
      }
      setTwoStepMessage(message)
      return
    }
    setTwoStep(null)
    finishSignIn(resp)
  }

  // A completed sign-in, from the password alone or after the code.
  const finishSignIn = (resp) => {
    if (isRootDomainLogin && resp.handoffCode && resp.subdomain) {
      window.location.href = buildTenantRedirectUrl(resp.subdomain, resp.handoffCode)
      return
    }
    var idVal = resp.id
    var company = resp.db
    var now = Date.now()
    var sess = 0
    idVal.split('').forEach((chr) => {
      sess += chr.codePointAt(0)
    })
    window.localStorage.setItem('sessn-cmp', company)
    window.localStorage.setItem('sess-recg-id', now + "-" + sess)
    window.localStorage.setItem('idt-curr-usr', now + "")
    window.localStorage.setItem('sessn-id', idVal)
    // Electron desktop build only: tells main.js it's now safe to show
    // an update-available prompt, if one was found and held, see
    // checkForAppUpdates in electron/main.js. No-op on the web build
    // (window.electronAPI is only ever defined inside the desktop shell).
    window.electronAPI?.notifyUserLoggedIn?.()
    // Electron desktop build only: authenticateUser only includes
    // refreshToken in the body for desktop clients (see the matching
    // comment server-side), hand it to the main process for encrypted,
    // per-database safekeeping so Settings > Databases can silently
    // resume back into this database later without a password.
    if (resp.refreshToken && company) window.electronAPI?.saveTenantRefreshToken?.(company, resp.refreshToken)
    setField((field) => {
      return ({ ...field, emailid: "", password: "" })
    })
    setSigninStatus("Sign in")
    loadPage(idVal, requestedNext, { fresh: requestedNext === 'dashboard' })
  }

  const getFieldInput = (e) => {
    const name = e.target.getAttribute("name");
    const value = e.target.value;
    setField((field) => {
      return { ...field, [name]: value };
    });
  };

  // Handle logout
  const handleLogout = () => {
    // Electron only: this database must not be silently resumable from
    // Settings > Databases after an explicit sign-out. No-op on web.
    const outgoingDb = window.localStorage.getItem('sessn-cmp')
    if (outgoingDb) window.electronAPI?.clearTenantRefreshToken?.(outgoingDb)
    window.localStorage.removeItem('sessn-cmp');
    window.localStorage.removeItem('sess-recg-id');
    window.localStorage.removeItem('idt-curr-usr');
    window.localStorage.removeItem('sessn-id');
    window.localStorage.removeItem('curr-path');
    window.localStorage.removeItem('ps-vw');
    window.localStorage.removeItem('acc-vw');
    window.localStorage.setItem('lgt-mess', 'Logged Out Successfully!');
    window.location.reload();
  };

  const [showKeypad, setShowKeypad] = useState(false);
  const isLoggedIn = window.localStorage.getItem('sessn-cmp') !== null;

  // The session is checked again by loadPage, which signs out a session the
  // server no longer knows and sends anyone who may not open the old page to
  // their own start page.
  const resumeWork = async () => {
    const sessionId = window.localStorage.getItem('sessn-id')
    if (!sessionId || resuming) return
    setResuming(true)
    try {
      await loadPage(sessionId, resumePath || 'dashboard', { fresh: !resumePath })
    } finally {
      setResuming(false)
    }
  };



  // On-screen keyboard for touch terminals. Every key is type='button' so a
  // press never submits the form it sits in.
  const key = (label, action, className = '', aria) => (
    <button type="button" key={`${label}-${action}`} className={`term-key ${className}`} aria-label={aria} onClick={() => handleKeyPress(action)}>{label}</button>
  )
  const VirtualKeyboard = () => (
    <div className="term-keys" aria-label="On-screen keyboard">
      <div className="term-keys-row">{numberRow.map((num) => key(num, num))}</div>
      {(showSymbols ? symbolRows : letterRows).map((row, rowIndex) => (
        <div className="term-keys-row" key={`row-${rowIndex}`}>
          {!showSymbols && rowIndex === 2 ? key('Caps', 'caps', `is-wide ${capsLock ? 'is-on' : ''}`, 'Caps lock') : null}
          {row.map((char) => (showSymbols ? key(char, char) : key(getDisplayChar(char), getDisplayChar(char))))}
          {rowIndex === 2 ? key(<MdBackspace />, 'backspace', 'is-wide', 'Delete one character') : null}
        </div>
      ))}
      <div className="term-keys-row">
        {key(showSymbols ? 'ABC' : '#+=', 'symbols', `is-wide ${showSymbols ? 'is-on' : ''}`, showSymbols ? 'Letters' : 'Symbols')}
        {key('Next', 'tab', 'is-wide', 'Next field')}
        {key('Space', 'space', 'is-space')}
        {key('.', '.')}
        {key('@', '@')}
        {key('Clear', 'clear', 'is-wide', 'Clear this field')}
      </div>
    </div>
  );

  const passwordToggle = (
    <Button variant="quiet" small iconOnly className="sign-pass-toggle" aria-label={showpass ? 'Hide password' : 'Show password'} onClick={() => SetShowpass(!showpass)}>
      {showpass ? <IoEyeOffOutline /> : <IoEyeOutline />}
    </Button>
  )

  const twoStepPrompt = twoStep ? (
    <TwoStepPrompt
      step={twoStep.step}
      enrolment={twoStep.enrolment}
      busy={twoStepBusy}
      message={twoStepMessage}
      onSubmit={submitTwoStepCode}
      onCancel={() => { setTwoStep(null); setTwoStepMessage('') }}
    />
  ) : null

  const notify = (
    <AuthNotify
      message={loginMessage}
      type={loginMessage.toLowerCase().includes('success') || loginMessage.toLowerCase().includes('welcome') ? 'success' : 'error'}
      onClose={() => setLoginMessage("")}
    />
  )

  // A shared terminal: a cashier signs in with their ID and security PIN,
  // often on a touch screen, and leaves the session open between sales.
  if (viewType === 'user') {
    return (
      <>
        {/* A lock screen that fills the display: the terminal sits idle between
            sales, so it should read from across the counter and offer one obvious
            next step. The split sign-in layout is for desks, not tills. */}
        <main className="ux term">
          <button type="button" className="term-brand" onClick={() => Navigate('/')}>
            <img src={resolveDisplayLogo()} alt="" />
            <span>Enterprise Compute</span>
          </button>
          <div className="term-center">
            <div className="term-clock" aria-live="off">
              <strong>{formatTime(currentTime)}</strong>
              <span>{formatDate(currentTime)}</span>
            </div>
            <p className="term-status">{isLoggedIn ? 'Your session on this terminal is still open.' : 'Sign in with your staff ID and security PIN.'}</p>
            <div className="term-actions">
              {!isLoggedIn ? (
                <button type="button" className="term-action is-primary" onClick={() => setShowKeypad(true)}>
                  <HiLogin aria-hidden="true" />
                  <span><strong>Sign in to this terminal</strong><small>Staff ID and security PIN</small></span>
                </button>
              ) : (
                <>
                  <button type="button" className="term-action is-primary" aria-busy={resuming} disabled={resuming} onClick={resumeWork}>
                    <HiArrowRight aria-hidden="true" />
                    <span><strong>{resuming ? 'Opening...' : 'Resume work'}</strong><small>Back to where you left off</small></span>
                  </button>
                  <button type="button" className="term-action is-danger" onClick={handleLogout}>
                    <HiLogout aria-hidden="true" />
                    <span><strong>Sign out</strong><small>Ends your session on this terminal</small></span>
                  </button>
                </>
              )}
            </div>
          </div>
          <p className="term-foot">This terminal keeps your session until you sign out.</p>
        </main>

        {showKeypad ? (
          <Dialog
            title="Sign in to this terminal"
            onClose={() => setShowKeypad(false)}
            onSubmit={() => { if (field.emailid && field.password) validateLogin() }}
            footer={(
              <>
                <Button onClick={() => setShowKeypad(false)}>Cancel</Button>
                <Button variant="primary" type="submit" disabled={!field.emailid || !field.password}>{signinStatus}</Button>
              </>
            )}
          >
            <div className="sign-stack">
              <div className={`term-field ${activeInput === 'emailid' ? 'is-active' : ''}`}>
                <Field label="Staff ID">
                  <input
                    ref={emailRef}
                    type="text"
                    name="emailid"
                    value={field.emailid || ''}
                    onFocus={() => handleInputFocus('emailid')}
                    onChange={handleExternalInput}
                    placeholder="Your ID number"
                    autoComplete="off"
                    onKeyDown={(e) => {
                      // Enter moves on to the PIN here, it does not submit.
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        setActiveInput('password');
                        passwordRef.current?.focus();
                      }
                    }}
                  />
                </Field>
              </div>
              <div className={`ux-field term-field ${activeInput === 'password' ? 'is-active' : ''}`}>
                <label htmlFor="term-pin">Security PIN</label>
                <div className="sign-pass">
                  <input
                    id="term-pin"
                    className="ux-input"
                    ref={passwordRef}
                    type={showpass ? "text" : "password"}
                    name="password"
                    value={field.password || ''}
                    onFocus={() => handleInputFocus('password')}
                    onChange={handleExternalInput}
                    autoComplete="off"
                  />
                  {passwordToggle}
                </div>
              </div>
              <VirtualKeyboard />
            </div>
          </Dialog>
        ) : null}
        {twoStepPrompt}
        {notify}
      </>
    )
  }

  return (
    <>
      <SignShell logo={resolveDisplayLogo()} onLogo={() => Navigate('/')}>
        <div>
          <h1>Sign in</h1>
          <p className="sign-muted">
            {isRootDomainLogin
              ? 'For workspace owners and admins. You will be taken to your workspace.'
              : 'Use your staff ID or email address.'}
          </p>
        </div>
        <form className="sign-stack" onSubmit={(e) => { e.preventDefault(); validateLogin() }}>
          <Field label="Staff ID or email">
            <input
              name="emailid"
              type="text"
              autoComplete="username"
              value={field.emailid}
              onChange={getFieldInput}
            />
          </Field>
          <div className="ux-field">
            <label htmlFor="login-password">Password</label>
            <div className="sign-pass">
              <input
                id="login-password"
                className="ux-input"
                name="password"
                type={showpass ? "text" : "password"}
                autoComplete="current-password"
                value={field.password}
                onChange={getFieldInput}
              />
              {passwordToggle}
            </div>
          </div>
          <Button variant="primary" type="submit" className="sign-submit" disabled={signinStatus !== 'Sign in'}>{signinStatus}</Button>
        </form>
        <div className="sign-row">
          <button type="button" className="sign-link" onClick={() => Navigate('/forgot-password')}>Forgot password</button>
          <button type="button" className="sign-link" onClick={() => Navigate('/signup')}>Create an account</button>
        </div>
        <p className="sign-note">Never share your password or security PIN. Enterprise Compute will never ask for them by email or phone.</p>
      </SignShell>
      {twoStepPrompt}
      {notify}
    </>
  );
};

export default Login;
