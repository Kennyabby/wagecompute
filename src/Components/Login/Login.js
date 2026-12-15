import "./Login.css";
import TwoStepPrompt from './TwoStepPrompt'
import { useState, useEffect, useContext, useRef, useCallback } from 'react';
import { useNavigate, useLocation } from 'react-router-dom';
import { IoEyeOutline, IoEyeOffOutline, IoFingerPrintOutline } from 'react-icons/io5';
import { HiLogin, HiLogout, HiClock, HiArrowRight, HiShieldCheck } from 'react-icons/hi';
import { MdOutlineKeyboardAlt, MdBackspace } from 'react-icons/md';
import ContextProvider from '../../Resources/ContextProvider';
import { motion, AnimatePresence } from "framer-motion";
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
  const [signinStatus, setSigninStatus] = useState("Sign In")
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
      setSigninStatus('Completing Sign In...')
      const resp = await fetchServer('POST', { handoffCode }, 'redeemTenantAdminHandoff', server)
      if (resp.err || !resp.ok || !resp.sessionId || !resp.db) {
        window.sessionStorage.removeItem(redeemKey)
        handoffRedeemRef.current = ''
        setLoginMessage(resp.mess || 'Admin login handoff expired. Please sign in again.')
        setSigninStatus('Sign In')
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
      setSigninStatus('Sign In')
      loadPage(resp.sessionId, requestedNext, { fresh: requestedNext === 'dashboard' })
    }

    redeemHandoff()
  }, [location.search, fetchServer, server, loadPage, requestedNext, setLoginMessage])

  const validateLogin = async () => {
    setSigninStatus("Signing In...")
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
      setSigninStatus("Sign In")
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
        setSigninStatus("Sign In")
        setTimeout(() => {
          setLoginMessage("")
        }, 5000)
      } else if (resp.twoStep && resp.challenge) {
        setTwoStep({ step: resp.step, challenge: resp.challenge, enrolment: resp.enrolment || null, endpoint: `${endpoint}TwoStep` })
        setTwoStepMessage('')
        setField((field) => ({ ...field, password: '' }))
        setSigninStatus("Sign In")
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
    setSigninStatus("Sign In")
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
  const pressable = (action) => ({ role: 'button', tabIndex: 0, onClick: action, onKeyDown: (event) => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); action() } } });



  // Virtual keyboard component
  const VirtualKeyboard = () => (
    <div className="virtual-keypad">
      {/* Number row - always visible */}
      <div className="keypad-row">
        {numberRow.map(num => (
          <button key={num} className="key" onClick={() => handleKeyPress(num)}>{num}</button>
        ))}
      </div>

      {!showSymbols ? (
        <>
          {/* Letter rows */}
          {letterRows.map((row, rowIndex) => (
            <div className="keypad-row" key={`row-${rowIndex}`}>
              {rowIndex === 2 && (
                <button
                  className={`key ctrl-key ${capsLock ? 'active-ctrl' : ''}`}
                  onClick={() => handleKeyPress('caps')}
                >
                  {capsLock ? '⬆ ABC' : '⬆ abc'}
                </button>
              )}
              {row.map(char => (
                <button
                  key={char}
                  className="key"
                  onClick={() => handleKeyPress(getDisplayChar(char))}
                >
                  {getDisplayChar(char)}
                </button>
              ))}
              {rowIndex === 2 && (
                <button className="key ctrl-key delete" onClick={() => handleKeyPress('backspace')}>
                  <MdBackspace />
                </button>
              )}
            </div>
          ))}
        </>
      ) : (
        <>
          {/* Symbol rows */}
          {symbolRows.map((row, rowIndex) => (
            <div className="keypad-row" key={`sym-${rowIndex}`}>
              {row.map((sym, i) => (
                <button key={`${sym}-${i}`} className="key" onClick={() => handleKeyPress(sym)}>{sym}</button>
              ))}
              {rowIndex === 2 && (
                <button className="key ctrl-key delete" onClick={() => handleKeyPress('backspace')}>
                  <MdBackspace />
                </button>
              )}
            </div>
          ))}
        </>
      )}

      {/* Bottom row */}
      <div className="keypad-row bottom-row">
        <button
          className={`key symbol-key ${showSymbols ? 'active-ctrl' : ''}`}
          onClick={() => handleKeyPress('symbols')}
        >
          {showSymbols ? 'ABC' : '#+='}
        </button>
        <button className="key tab-key" onClick={() => handleKeyPress('tab')}>TAB</button>
        <button className="key space-key" onClick={() => handleKeyPress('space')}>SPACE</button>
        <button className="key dot-key" onClick={() => handleKeyPress('.')}>.</button>
        <button className="key dot-key" onClick={() => handleKeyPress('@')}>@</button>
        <button className="key clear-key" onClick={() => handleKeyPress('clear')}>CLR</button>
      </div>
    </div>
  );

  const renderUserView = () => (
    <div className="user-login-container">
      <motion.div
        className="user-login-content"
        initial={{ opacity: 0, scale: 0.95 }}
        animate={{ opacity: 1, scale: 1 }}
        transition={{ duration: 0.6 }}
      >
        <div className="user-header">
          <motion.div className="logo-link" onClick={() => Navigate('/')}>
            <motion.img
              src={resolveDisplayLogo()}
              alt="Company Logo"
              className="user-app-logo"
              initial={{ y: -20, opacity: 0 }}
              animate={{ y: 0, opacity: 1 }}
              transition={{ delay: 0.2 }}
            />
          </motion.div>
          <motion.h1
            initial={{ y: -10, opacity: 0 }}
            animate={{ y: 0, opacity: 1 }}
            transition={{ delay: 0.3 }}
          >
            Enterprise Compute
          </motion.h1>
          <motion.p
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            transition={{ delay: 0.4 }}
          >
            System Terminal • Premium Business Solutions
          </motion.p>
        </div>

        <div className="user-login-grid">
          {/* Status Card */}
          <div className="user-card info-card">
            <div className="card-icon-box">
              <HiClock className="card-icon" />
            </div>
            <div className="card-text">
              <span className="card-label">Current Time</span>
              <span className="card-value primary">{formatTime(currentTime)}</span>
              <span className="card-subvalue">{formatDate(currentTime)}</span>
            </div>
          </div>

          {/* Action Card */}
          {!isLoggedIn ? (
            <motion.div
              className="user-card action-card login-card"
              {...pressable(() => setShowKeypad(true))}
              whileHover={{ scale: 1.02 }}
              whileTap={{ scale: 0.98 }}
            >
              <div className="card-icon-box primary">
                <HiLogin className="card-icon" />
              </div>
              <div className="card-text">
                <span className="card-label">Security Access</span>
                <span className="card-value">Login to Terminal</span>
                <span className="card-subvalue">Requires Security Pin</span>
              </div>
            </motion.div>
          ) : (
            <>
            <motion.div
              className={'user-card action-card resume-card' + (resuming ? ' is-busy' : '')}
              aria-busy={resuming}
              {...pressable(resumeWork)}
              whileHover={{ scale: 1.02 }}
              whileTap={{ scale: 0.98 }}
            >
              <div className="card-icon-box primary">
                <HiArrowRight className="card-icon" />
              </div>
              <div className="card-text">
                <span className="card-label">Your session is open</span>
                <span className="card-value">{resuming ? 'Opening...' : 'Resume work'}</span>
                <span className="card-subvalue">Back to where you left off</span>
              </div>
            </motion.div>
            <motion.div
              className="user-card action-card logout-card"
              {...pressable(handleLogout)}
              whileHover={{ scale: 1.02 }}
              whileTap={{ scale: 0.98 }}
            >
              <div className="card-icon-box danger">
                <HiLogout className="card-icon" />
              </div>
              <div className="card-text">
                <span className="card-label">Finished for now</span>
                <span className="card-value">Sign out</span>
                <span className="card-subvalue">Ends your session on this terminal</span>
              </div>
            </motion.div>
            </>
          )}

        </div>
      </motion.div>

      <AnimatePresence>
        {showKeypad && (
          <motion.div
            className="keypad-modal"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
          >
            <motion.div
              className="keypad-content"
              initial={{ scale: 0.9, y: 20 }}
              animate={{ scale: 1, y: 0 }}
              exit={{ scale: 0.9, y: 20 }}
            >
              <div className="keypad-header">
                <div className="header-title">
                  <MdOutlineKeyboardAlt />
                  <h3>Security Terminal</h3>
                </div>
                <button
                  className="close-btn"
                  onClick={() => setShowKeypad(false)}
                >
                  ×
                </button>
              </div>

              <div className="keypad-fields">
                <div className={`input-field-wrapper ${activeInput === 'emailid' ? 'focused' : ''}`}>
                  <label>User Identity</label>
                  <input
                    ref={emailRef}
                    type="text"
                    name="emailid"
                    value={field.emailid || ''}
                    onFocus={() => handleInputFocus('emailid')}
                    onChange={handleExternalInput}
                    placeholder="Enter ID Number"
                    autoComplete="off"
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        setActiveInput('password');
                        passwordRef.current?.focus();
                      }
                    }}
                  />
                </div>

                <div className={`input-field-wrapper ${activeInput === 'password' ? 'focused' : ''}`}>
                  <label>Security Pin</label>
                  <div className="pin-input-box">
                    <input
                      ref={passwordRef}
                      type={showpass ? "text" : "password"}
                      name="password"
                      value={field.password || ''}
                      onFocus={() => handleInputFocus('password')}
                      onChange={handleExternalInput}
                      placeholder="••••••••"
                      autoComplete="off"
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') validateLogin();
                      }}
                    />
                    <button className="pin-toggle" onClick={() => SetShowpass(!showpass)}>
                      {showpass ? <IoEyeOffOutline /> : <IoEyeOutline />}
                    </button>
                  </div>
                </div>
              </div>

              <VirtualKeyboard />

              <div className="keypad-actions">
                <button className="cancel-action" onClick={() => setShowKeypad(false)}>Cancel</button>
                <button
                  className="submit-action"
                  onClick={validateLogin}
                  disabled={!field.emailid || !field.password}
                >
                  {signinStatus}
                </button>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );

  if (viewType === 'user') {
    return (
      <div className="login-wrapper">
        {renderUserView()}
        {twoStep ? (
          <TwoStepPrompt
            step={twoStep.step}
            enrolment={twoStep.enrolment}
            busy={twoStepBusy}
            message={twoStepMessage}
            onSubmit={submitTwoStepCode}
            onCancel={() => { setTwoStep(null); setTwoStepMessage('') }}
          />
        ) : null}
        <AuthNotify 
          message={loginMessage} 
          type={loginMessage.toLowerCase().includes('success') || loginMessage.toLowerCase().includes('welcome') ? 'success' : 'error'}
          onClose={() => setLoginMessage("")} 
        />
      </div>
    )
  }

  return (
    <div className="login-page">
      {twoStep ? (
          <TwoStepPrompt
            step={twoStep.step}
            enrolment={twoStep.enrolment}
            busy={twoStepBusy}
            message={twoStepMessage}
            onSubmit={submitTwoStepCode}
            onCancel={() => { setTwoStep(null); setTwoStepMessage('') }}
          />
        ) : null}
      <div className="login-container">
        <div className="login-side-form">
          <motion.div
            className="form-header"
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: 0.1 }}
          >
            <div className="mobile-logo">
              <div className="logo-link" onClick={() => Navigate('/')}>
                <img src={resolveDisplayLogo()} alt="Logo" />
              </div>
            </div>
            <h2>Welcome Back</h2>
            <p>Access your enterprise dashboard with secure credentials.</p>
          </motion.div>

          <div className="login-form">
            <motion.div
              className="input-group"
              initial={{ opacity: 0, x: -10 }}
              animate={{ opacity: 1, x: 0 }}
              transition={{ delay: 0.2 }}
            >
              <label>User Identity</label>
              <div className="input-with-icon">
                <HiShieldCheck className="icon" />
                <input
                  name="emailid"
                  placeholder="ID Number / Email"
                  type="text"
                  value={field.emailid}
                  onChange={getFieldInput}
                />
              </div>
            </motion.div>

            <motion.div
              className="input-group"
              initial={{ opacity: 0, x: -10 }}
              animate={{ opacity: 1, x: 0 }}
              transition={{ delay: 0.3 }}
            >
              <label>Password</label>
              <div className="input-with-icon">
                <IoFingerPrintOutline className="icon" />
                <input
                  name="password"
                  placeholder="Your password"
                  type={showpass ? "text" : "password"}
                  value={field.password}
                  onChange={getFieldInput}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") validateLogin()
                  }}
                />
                <button className="toggle-pass" onClick={() => SetShowpass(!showpass)}>
                  {showpass ? <IoEyeOffOutline /> : <IoEyeOutline />}
                </button>
              </div>
            </motion.div>

            <div className="form-options">
              <div className="forgot-pass" onClick={() => Navigate('/forgot-password')} style={{ cursor: 'pointer' }}>Forgot Password?</div>
            </div>

            <motion.button
              className="main-login-btn"
              onClick={validateLogin}
              whileHover={{ scale: 1.01 }}
              whileTap={{ scale: 0.99 }}
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: 0.4 }}
            >
              {signinStatus}
            </motion.button>

            <div className="form-footer-note">
              <p><b>Security Note:</b> Never share your security pin or password with anyone. We'll never ask for your private data via email or call.</p>
            </div>
            
            <div className="form-footer-note" style={{ textAlign: 'center', marginTop: '16px' }}>
              <p>Don't have an account? <span onClick={() => Navigate('/signup')} style={{ color: 'var(--ec-secondary)', cursor: 'pointer', fontWeight: 'bold' }}>Sign up</span></p>
            </div>
          </div>
        </div>

        <div className="login-side-visual">
          <div className="visual-overlay"></div>
          <motion.div
            className="visual-content"
            initial={{ opacity: 0, scale: 0.9 }}
            animate={{ opacity: 1, scale: 1 }}
            transition={{ duration: 1 }}
          >
            <div className="visual-logo-box">
              <div className="logo-link" onClick={() => Navigate('/')}>
                <img src={resolveDisplayLogo()} alt="Enterprise Compute" />
              </div>
            </div>
            <h1>Enterprise Compute</h1>
            <div className="visual-divider"></div>
            <p>Advanced Wage Computation & Resource Management System. Powered by The Light Rays Technologies.</p>

            <div className="visual-stats">
              <div className="stat-item">
                <span className="stat-num">99.9%</span>
                <span className="stat-label">Uptime</span>
              </div>
              <div className="stat-item">
                <span className="stat-num">AES-256</span>
                <span className="stat-label">Security</span>
              </div>
            </div>
          </motion.div>
        </div>
      </div>

      <AuthNotify 
        message={loginMessage} 
        type={loginMessage.toLowerCase().includes('success') || loginMessage.toLowerCase().includes('welcome') ? 'success' : 'error'}
        onClose={() => setLoginMessage("")} 
      />
    </div>
  );
};

export default Login;
