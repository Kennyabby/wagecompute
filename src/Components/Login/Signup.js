import { useState, useContext, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { IoEyeOutline, IoEyeOffOutline } from 'react-icons/io5';
import ContextProvider from '../../Resources/ContextProvider';
import { Button, Check, Field, Tag } from '../Shared/ui/kit';
import SignShell from './SignShell';
import applogo from '../../Resources/assets/images/enterprisecompute.png'
import AuthNotify from '../../Resources/Notify/AuthNotify';
import MODULE_ICONS from '../../Resources/moduleIcons';
import { toggleModuleSelection, neededByNote, desktopModules } from '../../Resources/moduleSelection';
import { passwordProblem } from '../../Resources/passwordRule'
import { twoDp } from '../../Resources/twoDp';
import { HumanCheck, useHumanCheck } from '../Shared/HumanCheck/HumanCheck';
import IndustrySelect from '../Shared/IndustrySelect';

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
  // What the business does (wageserver Billing/industryProfiles.js). Empty is
  // "Something else", the general workspace every earlier signup got.
  const [industry, setIndustry] = useState('')
  const [industries, setIndustries] = useState([])
  const [epsilonSeatsRequested, setEpsilonSeatsRequested] = useState(1)
  const [isCheckingSubdomain, setIsCheckingSubdomain] = useState(false)
  const [subdomainAvailable, setSubdomainAvailable] = useState(null)
  const [, setSubdomainError] = useState("")
  const [signupStatus, setSignupStatus] = useState("Create Account")
  // Sending a code emails someone, and the desktop purchase opens a payment,
  // so each needs the human check. The later steps depend on these.
  const human = useHumanCheck('sign-up')
  const humanDesktop = useHumanCheck('desktop-sign-up')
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
        setIndustries(Array.isArray(data.industries) ? data.industries : []);
      }
    }).catch(() => {});
  }, [server]);

  // Client-side dependency expansion for snappy checkbox UX only, the
  // server (resolveModuleDependencies, called from offlineLicense.js) always
  // re-resolves and is authoritative for what's actually billed/granted.
  const toggleModule = (key) => {
    setSelectedModules((prev) => toggleModuleSelection(moduleCatalog, prev, key));
  };

  // Picking an industry on the desktop licence ticks the modules it uses.
  // It only adds: anything already ticked stays ticked.
  const pickIndustry = (key) => {
    setIndustry(key);
    if (usageType !== 'offline') return;
    const suggested = (industries.find((entry) => entry.key === key)?.suggestedModules || [])
      .filter((moduleKey) => desktopModules(moduleCatalog).some((m) => m.key === moduleKey && m.tier === 'standard' && m.key !== 'epsilon'));
    setSelectedModules((prev) => suggested.reduce((selection, moduleKey) => (selection.includes(moduleKey) ? selection : toggleModuleSelection(moduleCatalog, selection, moduleKey)), prev));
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
    if (!humanDesktop.ready) {
      showMsg('Please complete the human check first.', 'error')
      return
    }

    setIsSubmittingOffline(true)
    try {
      const response = await fetch(`${server}/offline-license/register`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(humanDesktop.withToken({
          email: field.emailid,
          password: field.password,
          fullName: field.fullName,
          companyName: field.companyName,
          primarySubdomain: field.subdomain,
          modules: selectedModules,
        })),
      })
      humanDesktop.reset()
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
    if (!human.ready) {
      showMsg('Please complete the human check first.', 'error')
      return
    }

    setSignupStatus("Sending Code...")
    try {
      const response = await fetch(`${server}/requestSignupOTP`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(human.withToken({ emailid: field.emailid }))
      })
      human.reset()
      const data = await response.json()
      
      if (data.ok) {
        setShowOtpStep(true)
        showMsg("Verification code sent to your email.", 'info')
      } else {
        showMsg(data.error || data.mess || "Failed to send code.", 'error')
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
      industry,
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
    document.title = "Create a workspace | Enterprise Compute Central"
  }, [storePath])

  const stage = isEmailVerified ? 3 : (showOtpStep ? 2 : 1)
  const subdomainField = (hint) => (
    <Field label={usageType === 'offline' ? 'Primary workspace address' : 'Workspace address'} hint={hint}>
      <input
        name="subdomain"
        placeholder="my-company"
        type="text"
        value={field.subdomain}
        onChange={(e) => {
          const val = e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, '');
          setField(f => ({ ...f, subdomain: val }));
        }}
      />
    </Field>
  )
  const passwordField = (
    <div className="ux-field">
      <label htmlFor="signup-password">Password</label>
      <div className="sign-pass">
        <input
          id="signup-password"
          className="ux-input"
          name="password"
          autoComplete="new-password"
          type={showpass ? "text" : "password"}
          value={field.password}
          onChange={getFieldInput}
        />
        <Button variant="quiet" small iconOnly className="sign-pass-toggle" aria-label={showpass ? 'Hide password' : 'Show password'} onClick={() => SetShowpass(!showpass)}>
          {showpass ? <IoEyeOffOutline /> : <IoEyeOutline />}
        </Button>
      </div>
    </div>
  )
  // Shown under the address while it is checked, so the person knows before
  // they submit whether the name is free.
  const subdomainHint = !field.subdomain || field.subdomain.length < 3
    ? `Your team signs in at ${field.subdomain || 'yourname'}.epxcentral.com.`
    : isCheckingSubdomain ? 'Checking...'
      : subdomainAvailable === true ? `Available: ${field.subdomain}.epxcentral.com`
        : subdomainAvailable === false ? 'Already taken. Try another name.'
          : `Your team signs in at ${field.subdomain}.epxcentral.com.`

  return (
    <>
      <SignShell
        wide
        logo={applogo}
        onLogo={() => Navigate('/')}
        statement="Start with a 14-day free trial."
        note="No card is needed to start. The modules for your industry are open during the trial."
      >
        <div>
          <p className="sign-note">Step {stage} of 3</p>
          <h1>Create your workspace</h1>
          <p className="sign-muted">
            {stage === 1 && 'Start by confirming your email address.'}
            {stage === 2 && `Enter the 6-digit code we sent to ${field.emailid}.`}
            {stage === 3 && 'Tell us about your business.'}
          </p>
        </div>

        {stage < 3 ? (
          <form className="sign-stack" onSubmit={(e) => { e.preventDefault(); stage === 1 ? handleSendSignupOTP() : handleVerifySignupOTP() }}>
            <Field label="Work email">
              <input
                name="emailid"
                type="email"
                autoComplete="email"
                readOnly={stage === 2}
                value={field.emailid}
                onChange={getFieldInput}
              />
            </Field>
            {stage === 1 ? (
              <>
              <HumanCheck check={human} />
              <Button variant="primary" type="submit" className="sign-submit" disabled={signupStatus === "Sending Code..." || !human.ready}>
                {signupStatus === "Sending Code..." ? "Sending..." : "Send code"}
              </Button>
              </>
            ) : (
              <>
                <Field label="Six-digit code">
                  <input
                    className="sign-otp"
                    inputMode="numeric"
                    autoComplete="one-time-code"
                    maxLength={6}
                    value={signupOtp}
                    onChange={(e) => setSignupOtp(e.target.value.replace(/[^0-9]/g, ''))}
                    autoFocus
                  />
                </Field>
                <Button variant="primary" type="submit" className="sign-submit" disabled={isVerifying || signupOtp.length < 6}>
                  {isVerifying ? "Checking..." : "Confirm email"}
                </Button>
                <p className="sign-note">
                  No code yet? <button type="button" className="sign-link" onClick={handleSendSignupOTP} disabled={!human.ready}>Send it again</button>
                </p>
                <HumanCheck check={human} />
              </>
            )}
          </form>
        ) : (
          <form className="sign-stack" onSubmit={(e) => { e.preventDefault(); usageType === 'online' ? validateSignup() : handleOfflineRegister() }}>
            <div className="sign-verified">
              <span>{field.emailid}</span>
              <Tag tone="good">Email confirmed</Tag>
            </div>

            <fieldset className="sign-choice">
              <legend>How will you use Enterprise Compute?</legend>
              <div className="sign-options">
                <label className="sign-option">
                  <input type="radio" name="usageType" checked={usageType === 'online'} onChange={() => setUsageType('online')} />
                  <span><strong>Online</strong>Hosted for you. Sign in from any browser.</span>
                </label>
                <label className="sign-option">
                  <input type="radio" name="usageType" checked={usageType === 'offline'} onChange={() => setUsageType('offline')} />
                  <span><strong>Desktop app</strong>Runs on your own computer, paid yearly per module.</span>
                </label>
              </div>
            </fieldset>

            {usageType === 'online' ? (
              <>
                <div className="sign-grid">
                  <Field label="Business name">
                    <input name="companyName" type="text" autoComplete="organization" value={field.companyName} onChange={getFieldInput} />
                  </Field>
                  {subdomainField(subdomainHint)}
                  <Field label="Your full name">
                    <input name="fullName" type="text" autoComplete="name" value={field.fullName} onChange={getFieldInput} />
                  </Field>
                  {passwordField}
                  <Field label="Office address" wide>
                    <input name="address" type="text" autoComplete="street-address" placeholder="Street, suite, unit" value={field.address} onChange={getFieldInput} />
                  </Field>
                </div>
                <div className="sign-grid is-three">
                  <Field label="City">
                    <input name="city" type="text" placeholder="Port Harcourt" value={field.city} onChange={getFieldInput} />
                  </Field>
                  <Field label="State">
                    <input name="state" type="text" placeholder="Rivers" value={field.state} onChange={getFieldInput} />
                  </Field>
                  <Field label="Country">
                    <input name="country" type="text" value={field.country} onChange={getFieldInput} />
                  </Field>
                </div>

                <IndustrySelect value={industry} onChange={pickIndustry} hint="The trial opens the modules this business needs, with a dashboard, menu and settings to match. Other modules can be added in Settings, Billing." />

                <fieldset className="sign-choice">
                  <legend>People and pay</legend>
                  <div className="sign-options is-stacked">
                    <label className="sign-option">
                      <input type="radio" name="hrFamily" value="basic" checked={hrFamily === 'basic'} onChange={() => setHrFamily('basic')} />
                      <span><strong>Basic Payroll</strong>Employees, attendance from clock files, and pay for days worked.</span>
                    </label>
                    <label className="sign-option">
                      <input type="radio" name="hrFamily" value="advanced" checked={hrFamily === 'advanced'} onChange={() => setHrFamily('advanced')} />
                      <span><strong>HRM</strong>Everything in basic, plus leave, loans, payslips by email, pension, PAYE, salary history and approvals by role. A workspace stays on HRM once it has it.</span>
                    </label>
                  </div>
                </fieldset>

                {/* Epsilon is a paid, per-seat add-on, this signup form has
                    no general module picker (that's an intentional, narrow
                    scope decision, see the Epsilon plan), just this one
                    opt-in. Checking it never grants seats for free; it only
                    sends a seat-count intent to signupNewCompany, which the
                    new admin then pays for from Settings > Billing right
                    after their first login (auto-redirected there). */}
                <div className="sign-stack">
                  <Check
                    label="Add Epsilon, the AI assistant"
                    note="Paid per seat. You pay for it after sign-up, from Settings, Billing."
                    checked={wantsEpsilon}
                    onChange={(e) => setWantsEpsilon(e.target.checked)}
                  />
                  {wantsEpsilon && (
                    <div className="sign-seats">
                      <Field label="Seats">
                        <input
                          type="number"
                          min="1"
                          max="500"
                          value={twoDp(epsilonSeatsRequested)}
                          onChange={(e) => setEpsilonSeatsRequested(Math.max(1, Math.floor(Number(e.target.value) || 1)))}
                        />
                      </Field>
                    </div>
                  )}
                </div>

                <Button variant="primary" type="submit" className="sign-submit" disabled={signupStatus !== "Create Account"}>
                  {signupStatus === "Create Account" ? "Create workspace" : signupStatus === "Creating Account..." ? "Creating workspace..." : signupStatus}
                </Button>
              </>
            ) : (
              <>
                <div className="sign-grid">
                  <Field label="Business name">
                    <input name="companyName" type="text" autoComplete="organization" value={field.companyName} onChange={getFieldInput} />
                  </Field>
                  {subdomainField('Must match exactly what you enter when you create your first workspace in the desktop app.')}
                  <Field label="Your full name">
                    <input name="fullName" type="text" autoComplete="name" value={field.fullName} onChange={getFieldInput} />
                  </Field>
                  {passwordField}
                </div>

                <IndustrySelect value={industry} onChange={pickIndustry} hint="Ticks the modules that business usually needs. Untick any you do not want." />

                <fieldset className="sign-choice">
                  <legend>Modules, paid yearly</legend>
                  {/* Epsilon excluded, it's never available on the offline/
                      desktop build at all (no Anthropic key, no per-seat
                      billing there), so it can't be offered as a yearly
                      desktop license module. */}
                  <div className="sign-modules">
                    {desktopModules(moduleCatalog).filter(m => m.tier === 'standard' && m.key !== 'epsilon').map((m) => {
                      const Icon = MODULE_ICONS[m.key]
                      const needed = neededByNote(moduleCatalog, selectedModules, m.key)
                      return (
                        <label key={m.key} className="sign-module">
                          <input type="checkbox" checked={selectedModules.includes(m.key)} disabled={!!needed} title={needed} onChange={() => toggleModule(m.key)} />
                          {Icon ? <Icon className="sign-module-icon" aria-hidden="true" /> : null}
                          <span>
                            {m.name}
                            <small className="ux-note">₦{(Number(offlinePricing[m.key]) || 0).toLocaleString()} a year</small>
                            {needed ? <small className="ux-note">{needed}</small> : null}
                          </span>
                        </label>
                      )
                    })}
                  </div>
                  {!moduleCatalog.length ? <p className="sign-note">Loading modules...</p> : null}
                </fieldset>
                <div className="sign-total">
                  <span>Total a year</span>
                  <strong>₦{offlineTotalNaira.toLocaleString()}</strong>
                </div>

                <HumanCheck check={humanDesktop} />
                <Button variant="primary" type="submit" className="sign-submit" disabled={isSubmittingOffline || !humanDesktop.ready}>
                  {isSubmittingOffline ? 'Opening payment...' : 'Continue to payment'}
                </Button>
              </>
            )}
          </form>
        )}

        <p className="sign-note">
          Already have a workspace? <button type="button" className="sign-link" onClick={() => Navigate('/login')}>Sign in</button>
        </p>
      </SignShell>

      <AuthNotify
        message={signupMessage}
        type={signupMessageType}
        onClose={() => setSignupMessage("")}
      />
    </>
  );
};

export default Signup;
