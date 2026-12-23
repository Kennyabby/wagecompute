import "./Login.css";
import { useState, useContext, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { IoEyeOutline, IoEyeOffOutline, IoPersonOutline, IoBusinessOutline } from 'react-icons/io5';
import { HiShieldCheck, HiMail } from 'react-icons/hi';
import ContextProvider from '../../Resources/ContextProvider';
import { motion, AnimatePresence } from "framer-motion";
import applogo from '../../Resources/assets/images/enterprisecompute.png'
import AuthNotify from '../../Resources/Notify/AuthNotify';
import MODULE_ICONS from '../../Resources/moduleIcons';
import { toggleModuleSelection, neededByNote, desktopModules } from '../../Resources/moduleSelection';
import { passwordProblem } from '../../Resources/passwordRule'
import { twoDp } from '../../Resources/twoDp';

const Signup = () => {
  const { server, fetchServer, storePath } = useContext(ContextProvider)
  const Navigate = useNavigate()
  
  const [field, setField] = useState({
    companyName: "",
    subdomain: "",
    fullName: "",
    emailid: "",
    password: "",
    address: "",
    city: "",
    country: "Nigeria",
    state: ""
  });
  // Epsilon is a paid, per-seat add-on, never bundled into signup for free.
  // Opting in here only carries the requested seat count to signupNewCompany
  // as an intent signal; the account is created with epsilonSeats: 0
  // regardless, and (when requested) the new admin is sent to the dedicated
  // Epsilon purchase flow (Settings > Billing) right after their first login
  // to actually pay for it.
  const [wantsEpsilon, setWantsEpsilon] = useState(false)
  // Basic Payroll or HRM. A workspace has one or the other (wageserver
  // moduleCatalog.js); basic is the default, as before this question existed.
  const [hrFamily, setHrFamily] = useState('basic')
  const [epsilonSeatsRequested, setEpsilonSeatsRequested] = useState(1)
  const [isCheckingSubdomain, setIsCheckingSubdomain] = useState(false)
  const [subdomainAvailable, setSubdomainAvailable] = useState(null)
  const [, setSubdomainError] = useState("")
  const [signupStatus, setSignupStatus] = useState("Create Account")
  const [showpass, SetShowpass] = useState(false);
  const [signupMessage, setSignupMessage] = useState("")
  const [signupMessageType, setSignupMessageType] = useState("error") // 'success' | 'info' | 'error' | 'warning'

  const showMsg = (msg, type = 'error') => {
    setSignupMessage(msg)
    setSignupMessageType(type)
  }

  const getFieldInput = (e) => {
    const name = e.target.getAttribute("name");
    const value = e.target.value;
    setField((field) => {
      const updated = { ...field, [name]: value };
      // Auto-suggest subdomain from company name if it's empty
      if (name === "companyName" && !field.subdomain) {
        updated.subdomain = value.toLowerCase().replace(/[^a-z0-9]/g, '');
      }
      return updated;
    });
  };

  useEffect(() => {
    const checkSubdomain = async () => {
      if (!field.subdomain || field.subdomain.length < 3) {
        setSubdomainAvailable(null);
        setSubdomainError("");
        return;
      }

      setIsCheckingSubdomain(true);
      const resp = await fetchServer("POST", { subdomain: field.subdomain }, "checkCompanyExists", server);
      setIsCheckingSubdomain(false);

      if (resp.err) {
        setSubdomainAvailable(null);
        return;
      }

      if (resp.exists) {
        setSubdomainAvailable(false);
        setSubdomainError("This subdomain is already taken");
      } else {
        setSubdomainAvailable(true);
        setSubdomainError("");
      }
    };

    const timer = setTimeout(checkSubdomain, 500);
    return () => clearTimeout(timer);
  }, [field.subdomain, server, fetchServer]);

  const [isEmailVerified, setIsEmailVerified] = useState(false);
  const [showOtpStep, setShowOtpStep] = useState(false);
  const [signupOtp, setSignupOtp] = useState("");
  const [isVerifying, setIsVerifying] = useState(false);

  // 'online' (existing flow, unchanged below) vs 'offline' (purchases a
  // desktop-app license instead of creating a hosted tenant, see
  // /offline-license/register in wageserver/UserModule/OfflineLicense).
  const [usageType, setUsageType] = useState('online');
  const [moduleCatalog, setModuleCatalog] = useState([]);
  const [offlinePricing, setOfflinePricing] = useState({});
  const [selectedModules, setSelectedModules] = useState([]);
  const [isSubmittingOffline, setIsSubmittingOffline] = useState(false);

  useEffect(() => {
    fetch(`${server}/platform-modules`).then(r => r.json()).then((data) => {
      if (data?.ok) {
        setModuleCatalog(data.catalog || []);
        setOfflinePricing(data.offlinePricing || {});
      }
    }).catch(() => {});
  }, [server]);

  // Client-side dependency expansion for snappy checkbox UX only, the
  // server (resolveModuleDependencies, called from offlineLicense.js) always
  // re-resolves and is authoritative for what's actually billed/granted.
  const toggleModule = (key) => {
    setSelectedModules((prev) => toggleModuleSelection(moduleCatalog, prev, key));
  };

  const offlineTotalNaira = selectedModules.reduce((sum, key) => sum + (Number(offlinePricing[key]) || 0), 0);

  const handleOfflineRegister = async () => {
    if (!field.emailid || !field.password || !field.companyName || !field.subdomain || !field.fullName) {
      showMsg("Please fill in all fields", 'error')
      return
    }
    const passwordIssue = passwordProblem(field.password, { email: field.emailid, name: field.fullName, company: field.companyName })
    if (passwordIssue) {
      showMsg(passwordIssue, 'error')
      return
    }
    if (!selectedModules.length) {
      showMsg("Select at least one module.", 'error')
      return
    }

    setIsSubmittingOffline(true)
    try {
      const response = await fetch(`${server}/offline-license/register`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: field.emailid,
          password: field.password,
          fullName: field.fullName,
          companyName: field.companyName,
          primarySubdomain: field.subdomain,
          modules: selectedModules,
        }),
      })
      const data = await response.json()
      if (!data.ok) {
        showMsg(data.mess || "Could not start your offline license purchase.", 'error')
        setIsSubmittingOffline(false)
        return
      }
      showMsg("Redirecting you to payment...", 'success')
      window.location.href = data.authorizationUrl
    } catch (err) {
      showMsg("Network error. Please try again.", 'error')
      setIsSubmittingOffline(false)
    }
  }

  const handleSendSignupOTP = async () => {
    if (!field.emailid || !field.emailid.includes('@')) {
      showMsg("Please enter a valid email address.", 'error')
      return
    }

    setSignupStatus("Sending Code...")
    try {
      const response = await fetch(`${server}/requestSignupOTP`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ emailid: field.emailid })
      })
      const data = await response.json()
      
      if (data.ok) {
        setShowOtpStep(true)
        showMsg("Verification code sent to your email.", 'info')
      } else {
        showMsg(data.error || "Failed to send code.", 'error')
      }
    } catch (err) {
      showMsg("Network error. Please try again.", 'error')
    } finally {
      setSignupStatus("Create Account")
    }
  }

  const handleVerifySignupOTP = async () => {
    if (!signupOtp) {
      showMsg("Please enter the 6-digit code.", 'error')
      return
    }

    setIsVerifying(true)
    try {
      const response = await fetch(`${server}/verifySignupOTP`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ emailid: field.emailid, otp: signupOtp })
      })
      const data = await response.json()
      
      if (data.ok) {
        setIsEmailVerified(true)
        setShowOtpStep(false)
        showMsg("Email verified successfully! Please complete your registration.", 'success')
      } else {
        showMsg(data.error || "Invalid code.", 'error')
      }
    } catch (err) {
      showMsg("Network error. Please try again.", 'error')
    } finally {
      setIsVerifying(false)
    }
  }

  const validateSignup = async () => {
    if (!isEmailVerified) {
      showMsg("Please verify your email first.", 'error')
      return
    }
    
    if (!field.emailid || !field.password || !field.companyName || !field.subdomain || !field.fullName || !field.address || !field.city || !field.state) {
      showMsg("Please fill in all fields", 'error')
      setTimeout(() => setSignupMessage(""), 5000)
      return
    }

    const passwordIssue = passwordProblem(field.password, { email: field.emailid, name: field.fullName, company: field.companyName })
    if (passwordIssue) {
      showMsg(passwordIssue, 'error')
      setTimeout(() => setSignupMessage(""), 5000)
      return
    }

    if (subdomainAvailable === false) {
      showMsg("Please choose an available subdomain", 'error')
      setTimeout(() => setSignupMessage(""), 5000)
      return
    }

    setSignupStatus("Creating Account...")
    
    const signupResp = await fetchServer("POST", {
      ...field,
      hrFamily,
      otp: signupOtp,
      epsilonSeatsRequested: wantsEpsilon ? Math.max(1, Math.floor(Number(epsilonSeatsRequested) || 1)) : 0
    }, "signupNewCompany", server)

    if (signupResp.err || !signupResp.success) {
      showMsg(signupResp.mess || "Failed to create account. Please try again.", 'error')
      setTimeout(() => setSignupMessage(""), 5000)
      setSignupStatus("Create Account")
      return
    }

    showMsg("Account created successfully! Redirecting to your workspace...", 'success')
    setTimeout(() => {
      const protocol = window.location.protocol;
      let targetUrl;

      if (window.location.hostname === 'localhost' || window.location.hostname.includes('127.0.0.1')) {
        const port = window.location.port ? `:${window.location.port}` : '';
        targetUrl = `${protocol}//${field.subdomain}.localhost${port}/login`;
      } else {
        const rootDomain = 'epxcentral.com';
        targetUrl = `${protocol}//${field.subdomain}.${rootDomain}/login`;
      }

      // localStorage is per-origin, a flag set here (the central signup
      // origin) would never be visible on the tenant's own subdomain, so
      // this is carried as a query param instead; the tenant's own Login
      // page (same-origin as its own Settings page) is what actually
      // stashes it into localStorage, right before the post-login redirect.
      if (wantsEpsilon) {
        targetUrl += '?epsilonSeats=1&next=settings';
      }

      window.location.href = targetUrl;
    }, 2000)
  }

  useEffect(() => {
    storePath('signup')
    // set page title
    document.title = "Signup | Enterprise Compute Central"
  }, [storePath])

  return (
    <div className="login-page">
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
                <img src={applogo} alt="Logo" />
              </div>
            </div>
            <h2>Create an Account</h2>
            <p>
              {!isEmailVerified && !showOtpStep && "Verify your email to start your free trial."}
              {showOtpStep && !isEmailVerified && "Enter the verification code sent to your email."}
              {isEmailVerified && "Complete your profile to transform your business today."}
            </p>
          </motion.div>

          <div className="login-form">
            {/* Step 1: Email Verification */}
            <motion.div
              className="input-group"
              initial={{ opacity: 0, x: -10 }}
              animate={{ opacity: 1, x: 0 }}
              transition={{ delay: 0.3 }}
              style={{ width: '100%' }}
            >
              <label>Email Address</label>
              <div className="input-with-icon">
                <HiMail className="icon" />
                <input
                  name="emailid"
                  placeholder="work@company.com"
                  type="email"
                  readOnly={isEmailVerified}
                  style={isEmailVerified ? { backgroundColor: 'rgba(23,56,41,0.05)', color: '#555' } : {}}
                  value={field.emailid}
                  onChange={getFieldInput}
                />
                {isEmailVerified && <span style={{ position: 'absolute', right: '12px', top: '50%', transform: 'translateY(-50%)', color: '#2b6a4b', fontWeight: 'bold', fontSize: '0.8rem' }}>Verified ✓</span>}
              </div>
              {!isEmailVerified && !showOtpStep && (
                <button className="main-login-btn" onClick={handleSendSignupOTP} style={{ marginTop: '16px' }}>
                  {signupStatus === "Sending Code..." ? "Sending..." : "Verify Email Address"}
                </button>
              )}
            </motion.div>

            {/* Step 2: OTP Entry */}
            {showOtpStep && !isEmailVerified && (
              <motion.div
                className="recovery-card-wrap"
                initial={{ opacity: 0, scale: 0.95 }}
                animate={{ opacity: 1, scale: 1 }}
              >
                <label style={{ display: 'block', marginBottom: '15px', fontWeight: 700, fontSize: '13px', color: 'var(--login-primary)' }}>
                  Enter 6-Digit Verification Code
                </label>
                <div className="otp-input-container">
                  <input
                    className="otp-field"
                    placeholder="000000"
                    type="text"
                    maxLength={6}
                    value={signupOtp}
                    onChange={(e) => setSignupOtp(e.target.value.replace(/[^0-9]/g, ''))}
                    autoFocus
                  />
                </div>
                <button 
                  className="main-login-btn" 
                  onClick={handleVerifySignupOTP} 
                  disabled={isVerifying || signupOtp.length < 6} 
                  style={{ marginTop: '20px' }}
                >
                  {isVerifying ? "Verifying..." : "Confirm Verification Code"}
                </button>
                <div className="resend-box">
                  Didn't get the code? <span className="resend-link" onClick={handleSendSignupOTP}>Resend Code</span>
                </div>
              </motion.div>
            )}

            {/* Step 2.5: Online vs Offline usage choice */}
            {isEmailVerified && (
              <div className="input-group" style={{ marginTop: '20px' }}>
                <label>How will you use Enterprise Compute?</label>
                <div style={{ display: 'flex', gap: '10px' }}>
                  <button type="button" className="main-login-btn" onClick={() => setUsageType('online')}
                    style={{ background: usageType === 'online' ? undefined : '#888' }}>
                    Online (Hosted)
                  </button>
                  <button type="button" className="main-login-btn" onClick={() => setUsageType('offline')}
                    style={{ background: usageType === 'offline' ? undefined : '#888' }}>
                    Offline (Desktop App)
                  </button>
                </div>
              </div>
            )}

            {/* Step 3: Full Registration Details */}
            <AnimatePresence>
              {isEmailVerified && usageType === 'online' && (
                <motion.div
                  initial={{ opacity: 0, height: 0 }}
                  animate={{ opacity: 1, height: 'auto' }}
                  transition={{ duration: 0.4 }}
                  style={{ overflow: 'hidden' }}
                >
                  <div className="form-grid" style={{ marginTop: '20px' }}>
                    <div className="input-group">
                      <label>Company Name</label>
                      <div className="input-with-icon">
                        <IoBusinessOutline className="icon" />
                        <input
                          name="companyName"
                          placeholder="Your Business Name"
                          type="text"
                          value={field.companyName}
                          onChange={getFieldInput}
                        />
                      </div>
                    </div>

                    <div className="input-group">
                      <label>Workspace URL (Subdomain)</label>
                      <div className="input-with-icon">
                        <div className="icon" style={{ fontSize: '14px', fontWeight: 'bold' }}>ec/</div>
                        <input
                          name="subdomain"
                          placeholder="my-company"
                          type="text"
                          style={{ paddingLeft: '45px', paddingRight: '40px' }}
                          value={field.subdomain}
                          onChange={(e) => {
                            const val = e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, '');
                            setField(f => ({ ...f, subdomain: val }));
                          }}
                        />
                        <div className="input-status-icon" style={{ position: 'absolute', right: '12px', top: '50%', transform: 'translateY(-50%)', display: 'flex' }}>
                          {isCheckingSubdomain && <div className="spinner-small" />}
                          {!isCheckingSubdomain && subdomainAvailable === true && <span style={{ color: '#2b6a4b' }}>✓</span>}
                          {!isCheckingSubdomain && subdomainAvailable === false && <span style={{ color: '#d11212' }}>✕</span>}
                        </div>
                      </div>
                    </div>
                  </div>

                  <div className="form-grid">
                    <div className="input-group">
                      <label>Full Name</label>
                      <div className="input-with-icon">
                        <IoPersonOutline className="icon" />
                        <input
                          name="fullName"
                          placeholder="Your Full Name"
                          type="text"
                          value={field.fullName}
                          onChange={getFieldInput}
                        />
                      </div>
                    </div>

                    <div className="input-group">
                      <label>Password</label>
                      <div className="input-with-icon">
                        <HiShieldCheck className="icon" />
                        <input
                          name="password"
                          placeholder="Create a secure password"
                          type={showpass ? "text" : "password"}
                          value={field.password}
                          onChange={getFieldInput}
                        />
                        <button className="toggle-pass" onClick={() => SetShowpass(!showpass)}>
                          {showpass ? <IoEyeOffOutline /> : <IoEyeOutline />}
                        </button>
                      </div>
                    </div>
                  </div>

                  <div className="input-group">
                    <label>Office Address</label>
                    <div className="input-with-icon">
                      <input
                        name="address"
                        style={{ padding: '0 20px' }}
                        placeholder="Street, Suite, Unit"
                        type="text"
                        value={field.address}
                        onChange={getFieldInput}
                      />
                    </div>
                  </div>

                  <div className="form-grid triple">
                    <div className="input-group">
                      <label>City</label>
                      <div className="input-with-icon">
                        <input
                          name="city"
                          style={{ padding: '0 20px' }}
                          placeholder="Port Harcourt"
                          type="text"
                          value={field.city}
                          onChange={getFieldInput}
                        />
                      </div>
                    </div>

                    <div className="input-group">
                      <label>State</label>
                      <div className="input-with-icon">
                        <input
                          name="state"
                          style={{ padding: '0 20px' }}
                          placeholder="Rivers"
                          type="text"
                          value={field.state}
                          onChange={getFieldInput}
                        />
                      </div>
                    </div>

                    <div className="input-group">
                      <label>Country</label>
                      <div className="input-with-icon">
                        <input
                          name="country"
                          style={{ padding: '0 20px' }}
                          placeholder="Nigeria"
                          type="text"
                          value={field.country}
                          onChange={getFieldInput}
                        />
                      </div>
                    </div>
                  </div>

                  <fieldset className="input-group signup-hr-choice" style={{ marginTop: '16px', border: 0, padding: 0 }}>
                    <legend style={{ fontWeight: 600, marginBottom: '8px' }}>People and pay</legend>
                    <label style={{ display: 'flex', alignItems: 'flex-start', gap: '10px', cursor: 'pointer', marginBottom: '8px' }}>
                      <input type="radio" name="hrFamily" value="basic" checked={hrFamily === 'basic'} onChange={() => setHrFamily('basic')} />
                      <span><strong>Basic Payroll</strong>: employees, attendance from clock files, and pay for days worked.</span>
                    </label>
                    <label style={{ display: 'flex', alignItems: 'flex-start', gap: '10px', cursor: 'pointer' }}>
                      <input type="radio" name="hrFamily" value="advanced" checked={hrFamily === 'advanced'} onChange={() => setHrFamily('advanced')} />
                      <span><strong>HRM</strong>: everything in basic, plus leave, loans, payslips by email, pension, PAYE, salary history and approvals by role. A workspace stays on HRM once it has it.</span>
                    </label>
                  </fieldset>

                  {/* Epsilon is a paid, per-seat add-on, this signup form has
                      no general module picker (that's an intentional, narrow
                      scope decision, see the Epsilon plan), just this one
                      opt-in. Checking it never grants seats for free; it only
                      sends a seat-count intent to signupNewCompany, which the
                      new admin then pays for from Settings > Billing right
                      after their first login (auto-redirected there). */}
                  <div className="input-group epsilon-signup-optin" style={{ marginTop: '16px' }}>
                    <label style={{ display: 'flex', alignItems: 'center', gap: '10px', cursor: 'pointer' }}>
                      <input
                        type="checkbox"
                        checked={wantsEpsilon}
                        onChange={(e) => setWantsEpsilon(e.target.checked)}
                      />
                      <span>Add Epsilon AI Assistant (paid, billed per seat, and you'll pay after signup)</span>
                    </label>
                    {wantsEpsilon && (
                      <div className="input-with-icon" style={{ marginTop: '10px', maxWidth: '160px' }}>
                        <input
                          type="number"
                          min="1"
                          max="500"
                          style={{ padding: '0 20px' }}
                          value={twoDp(epsilonSeatsRequested)}
                          onChange={(e) => setEpsilonSeatsRequested(Math.max(1, Math.floor(Number(e.target.value) || 1)))}
                        />
                        <span style={{ marginLeft: '8px', fontSize: '13px', color: '#667' }}>seat(s)</span>
                      </div>
                    )}
                  </div>

                  <button className="main-login-btn" onClick={validateSignup} style={{ marginTop: '24px' }}>
                    {signupStatus}
                  </button>
                </motion.div>
              )}

              {isEmailVerified && usageType === 'offline' && (
                <motion.div
                  initial={{ opacity: 0, height: 0 }}
                  animate={{ opacity: 1, height: 'auto' }}
                  transition={{ duration: 0.4 }}
                  style={{ overflow: 'hidden' }}
                >
                  <div className="form-grid" style={{ marginTop: '20px' }}>
                    <div className="input-group">
                      <label>Company Name</label>
                      <input name="companyName" type="text" placeholder="Your Business Name" value={field.companyName} onChange={getFieldInput} />
                    </div>
                    <div className="input-group">
                      <label>Primary Workspace Subdomain</label>
                      <input name="subdomain" type="text" placeholder="my-company"
                        value={field.subdomain}
                        onChange={(e) => {
                          const val = e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, '');
                          setField(f => ({ ...f, subdomain: val }));
                        }} />
                      <p style={{ fontSize: '12px', color: '#777', marginTop: '4px' }}>
                        Must match exactly what you enter when creating your first workspace in the desktop app.
                      </p>
                    </div>
                  </div>
                  <div className="form-grid">
                    <div className="input-group">
                      <label>Full Name</label>
                      <input name="fullName" type="text" placeholder="Your Full Name" value={field.fullName} onChange={getFieldInput} />
                    </div>
                    <div className="input-group">
                      <label>Password</label>
                      <input name="password" type={showpass ? "text" : "password"} placeholder="Create a secure password" value={field.password} onChange={getFieldInput} />
                    </div>
                  </div>

                  <div className="input-group" style={{ marginTop: '10px' }}>
                    <label>Select Modules (yearly)</label>
                    {/* Epsilon excluded, it's never available on the offline/
                        desktop build at all (no Anthropic key, no per-seat
                        billing there), so it can't be offered as a yearly
                        desktop license module. */}
                    <div className='module-picker-grid'>
                      {desktopModules(moduleCatalog).filter(m => m.tier === 'standard' && m.key !== 'epsilon').map((m) => {
                        const Icon = MODULE_ICONS[m.key]
                        return (
                          <label key={m.key} className='module-picker-chip'>
                            <input type="checkbox" checked={selectedModules.includes(m.key)} disabled={!!neededByNote(moduleCatalog, selectedModules, m.key)} title={neededByNote(moduleCatalog, selectedModules, m.key)} onChange={() => toggleModule(m.key)} />
                            {Icon && <span className='module-picker-icon'><Icon /></span>}
                            <span className='module-picker-name'>{m.name}{neededByNote(moduleCatalog, selectedModules, m.key) && <small className='module-needed-note'>{neededByNote(moduleCatalog, selectedModules, m.key)}</small>}</span>
                            <span className='module-picker-price'>₦{(Number(offlinePricing[m.key]) || 0).toLocaleString()}/yr</span>
                          </label>
                        )
                      })}
                    </div>
                    <div style={{ marginTop: '12px', fontWeight: 'bold', textAlign: 'right' }}>
                      Total: ₦{offlineTotalNaira.toLocaleString()}/yr
                    </div>
                  </div>

                  <button className="main-login-btn" onClick={handleOfflineRegister} disabled={isSubmittingOffline} style={{ marginTop: '24px' }}>
                    {isSubmittingOffline ? 'Redirecting to payment...' : 'Continue to Payment'}
                  </button>
                </motion.div>
              )}
            </AnimatePresence>

            <div className="form-footer-note" style={{ textAlign: 'center', marginTop: '20px' }}>
              <p>Already have an account? <span onClick={() => Navigate('/login')} style={{ color: 'var(--ec-secondary)', cursor: 'pointer', fontWeight: 'bold' }}>Sign in instead</span></p>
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
                <img src={applogo} alt="Enterprise Compute" />
              </div>
            </div>
            <h1>Join Enterprise Compute</h1>
            <div className="visual-divider"></div>
            <p>Run sales, stock, people and your accounts in one place, on records that agree with each other.</p>

            <div className="visual-stats">
              <div className="stat-item">
                <span className="stat-num">14 Days</span>
                <span className="stat-label">Free Trial</span>
              </div>
              <div className="stat-item">
                <span className="stat-num">0 CC</span>
                <span className="stat-label">Required</span>
              </div>
            </div>
          </motion.div>
        </div>
      </div>

      <AuthNotify 
        message={signupMessage} 
        type={signupMessageType} 
        onClose={() => setSignupMessage("")} 
      />
    </div>
  );
};

export default Signup;
