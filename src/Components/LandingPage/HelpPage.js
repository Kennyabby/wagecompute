/* ============================================================================
   /help, help centre.
   ----------------------------------------------------------------------------
   Built on the public design system. The message form shares the contact
   page's look and checks (Contact.css), and posts to the same
   /public/support/enquiry endpoint with the same payload, including tenant
   and visitorUserEmail. The server caps and cleans every field again, so the
   limits here only save the visitor a failed send.
   ========================================================================= */

import { useContext, useEffect, useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import ContextProvider from '../../Resources/ContextProvider'
import { HumanCheck, useHumanCheck } from '../Shared/HumanCheck/HumanCheck'
import PageShell from './ds/PageShell'
import {
  Accordion, Button, Card, Container, FastFacts, Grid, Hero,
  Section, TextLink, Tile, Tiles,
} from './ds/DS'
import { img, heroImg } from './ds/landingImages'
import { PRODUCTS } from './content/products'
import { RESOURCES } from './content/resources'
import './Home.css'
import './Contact.css'
import ContactDetails from './ContactDetails'
import { MODULE_COUNT } from './content/counts'

const CATEGORIES = [
  { title: 'Getting started', desc: 'First steps, setup and data loading', image: 'businessTraining', to: '/docs' },
  { title: 'Point of Sale', desc: 'Tills, sessions, cash and receipts', image: 'posTerminal', to: '/products/pos' },
  { title: 'Inventory', desc: 'Stock, transfers, counts and production', image: 'warehouseRacks', to: '/products/inventory' },
  { title: 'Sales & purchasing', desc: 'Orders, invoicing, receipts and payables', image: 'posCard', to: '/products/sales' },
  { title: 'HR & payroll', desc: 'Employees, attendance, pay runs and payslips', image: 'workingOffice', to: '/products/payroll' },
  { title: 'Accounting', desc: 'Chart of accounts, journals and closings', image: 'accountantDesk', to: '/products/journals' },
  { title: 'Reports', desc: 'Trial balance, P&L, balance sheet and exports', image: 'financialAnalysis', to: '/products/reports' },
  { title: 'Settings & access', desc: 'Permissions, approvals and configuration', image: 'cyberSecurity', to: '/products/settings' },
  { title: 'Epsilon AI', desc: 'Asking questions and reading the answers', image: 'dataAnalytics', to: '/products/epsilon' },
]

// Same limits and address check as the contact page and the server.
const LIMITS = { name: 120, email: 254, subject: 200, message: 5000 }
const ONE_EMAIL = /^[^\s@,;<>"]+@[^\s@,;<>"]+\.[^\s@,;<>"]+$/
const EMPTY = { name: '', email: '', subject: '', category: 'General Support', message: '' }

const FAQS = [
  { q: 'How do I add a new employee?', a: 'Open the Employees module, choose Add Employee, complete the required fields including employment terms and bank details, then save. Place them in a department and position, and assign the access profile that matches their role. That profile is what governs everything they can do in the platform.' },
  { q: 'How do I open a POS session?', a: 'Go to the POS module, select the warehouse the till sells from, choose Open Session and enter your opening cash float. The session is what ties the day’s sales and the closing count to you, so it has to be opened under your own login rather than a shared one.' },
  { q: 'Can I use the system offline?', a: 'Yes. Operational screens switch to local-first working when the connection drops: sales continue, changes are queued in the browser’s local storage, and the queue replays in order when connectivity returns. Each queued change carries a transaction id, so a retry after a partly failed upload cannot post the same sale twice.' },
  { q: 'How do I run payroll?', a: 'Make sure the period’s attendance has been approved by supervisors first, because the pay run reads approved hours directly. Then open Payroll, select the period and employees, generate the run, review it, and approve. Payslips issue and the cost, deduction liabilities and net pay post to the ledger as part of the run.' },
  { q: 'How do I move from Payroll to HRM?', a: 'An admin opens Settings, Billing and presses Check what moves over under Move to HRM. The check lists what carries over and changes nothing. Move to HRM now asks for your password, carries every employee, salary, pay slip and unpaid debt over, and keeps paying by the same rule as Payroll, so nobody\'s pay changes until HR changes a setting. A workspace on HRM stays on HRM.' },
  { q: 'How do I set user permissions?', a: 'Settings → Employee Settings. Permissions are granted per action rather than per screen, so you can let someone sell without letting them discount, or transfer stock without letting them post adjustments.' },
  { q: 'Why can I not see a module I expected?', a: 'Either it is not enabled for your workspace, or your access profile does not include it. A workspace administrator can check both from Settings. Enabling a module takes effect immediately and the new price applies from your next renewal, not the day you turn it on.' },
  { q: 'How do I correct a posted transaction?', a: 'Posted entries are corrected with a reversing entry rather than being edited or deleted, so the original and the correction both remain visible. That is deliberate. It is what makes the audit trail worth having.' },
  { q: 'My stock count does not match the system. What now?', a: 'Open the item’s movement history: every sale, purchase, transfer, production consumption, wastage and adjustment is recorded with a date, a document and a person. The gap is almost always one of those. Once you have found it, post the correction as an adjustment with a reason code rather than silently overwriting the figure.' },
]

const HelpPage = () => {
  const { storePath, server, company, viewAccess } = useContext(ContextProvider)
  const navigate = useNavigate()

  const [query, setQuery] = useState('')
  const [form, setForm] = useState(EMPTY)
  const [submitting, setSubmitting] = useState(false)
  const human = useHumanCheck('enquiry')
  // A notice sits beside the button it is about. The old toast floated in a
  // corner and vanished after six seconds, which is easy to miss on a form.
  const [notice, setNotice] = useState(null)
  const [sentTo, setSentTo] = useState('')
  const [touched, setTouched] = useState(false)

  useEffect(() => { storePath('help') }, [storePath])

  useEffect(() => {
    if (!viewAccess) return
    setForm((previous) => ({
      ...previous,
      name: previous.name || viewAccess.name || '',
      email: previous.email || viewAccess.emailid || viewAccess.username || '',
    }))
  }, [viewAccess])

  const set = (key) => (event) => setForm((previous) => ({ ...previous, [key]: event.target.value }))
  const emailBad = touched && form.email.trim() && !ONE_EMAIL.test(form.email.trim())

  // Searches the guides and module pages that already exist, rather than a
  // knowledge base that does not.
  const results = useMemo(() => {
    const q = query.trim().toLowerCase()
    if (q.length < 2) return null
    const fromResources = RESOURCES
      .filter((r) => `${r.title} ${r.text} ${r.topic}`.toLowerCase().includes(q))
      .map((r) => ({ kind: r.type, title: r.title, text: r.text, to: r.to }))
    const fromProducts = PRODUCTS
      .filter((p) => `${p.name} ${p.summary} ${p.eyebrow}`.toLowerCase().includes(q))
      .map((p) => ({ kind: 'Module', title: p.name, text: p.summary, to: `/products/${p.slug}` }))
    return [...fromProducts, ...fromResources].slice(0, 9)
  }, [query])

  const submit = async (event) => {
    event.preventDefault()
    setTouched(true)
    setNotice(null)
    if (!form.name.trim() || !form.email.trim() || !form.message.trim()) {
      setNotice({ tone: 'warn', text: 'Please fill in your name, email address and message.' })
      return
    }
    if (!ONE_EMAIL.test(form.email.trim())) {
      setNotice({ tone: 'warn', text: 'Please enter one valid email address, so the reply reaches you.' })
      return
    }
    if (!human.ready) {
      setNotice({ tone: 'warn', text: 'Please complete the human check above the Send button.' })
      return
    }
    setSubmitting(true)
    try {
      const response = await fetch(`${server}/public/support/enquiry`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(human.withToken({
          ...form,
          tenant: company || '',
          visitorUserEmail: viewAccess?.emailid || viewAccess?.username || '',
        })),
      })
      human.reset()
      let data = {}
      try { data = await response.json() } catch (e) { /* a non-JSON answer, such as a rate limit page */ }
      if (data.ok) {
        setSentTo(form.email.trim())
        setForm({ ...EMPTY, name: form.name, email: form.email })
        setTouched(false)
      } else if (response.status === 429) {
        setNotice({ tone: 'bad', text: 'Too many messages have been sent from this connection. Please wait a few minutes, or email us directly.' })
      } else {
        setNotice({ tone: 'bad', text: data.error || data.mess || 'We could not send that. Please try again, or email us directly.' })
      }
    } catch (error) {
      console.error(error)
      setNotice({ tone: 'bad', text: 'The message did not send because the connection failed. Please try again, or email us directly.' })
    } finally {
      setSubmitting(false)
    }
  }

  const SECTIONS = [
    { id: 'categories', label: 'Browse by area' },
    { id: 'faq', label: 'Common questions' },
    { id: 'contact', label: 'Ask us' },
  ]

  return (
    <PageShell
      title="Help & support | Enterprise Compute"
      description="Search the guides, browse help by module, read the common questions, or send the support team a message."
      breadcrumbs={[{ name: 'Home', to: '/' }, { name: 'Help' }]}
      subnavTitle="Help"
      sections={SECTIONS}
      subnavCta={{ label: 'Contact support', to: '/contact' }}
    >
      <Hero
        eyebrow="Help & support"
        title="What are you trying to do?"
        lede="Search the guides and module reference, browse by area, or send us a message. Most answers are faster than waiting for a reply."
        image={heroImg('supportAgent')}
      >
        <div className="ds-search">
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search guides and module reference"
            aria-label="Search help"
          />
          <button type="button" onClick={() => document.getElementById('categories')?.scrollIntoView({ behavior: 'smooth' })}>
            Search
          </button>
        </div>
      </Hero>

      {results && (
        <Section tight eyebrow="Search results" title={`${results.length} ${results.length === 1 ? 'match' : 'matches'} for "${query.trim()}"`}>
          {results.length === 0 ? (
            <p className="ds-body">
              Nothing matched. Try a module name or a task such as &ldquo;stock count&rdquo;, or{' '}
              <button type="button" className="ds-link" onClick={() => document.getElementById('contact')?.scrollIntoView({ behavior: 'smooth' })}>
                <span>ask us directly</span>
              </button>.
            </p>
          ) : (
            <Tiles cols={3}>
              {results.map((result) => (
                <Tile
                  key={`${result.kind}-${result.title}`}
                  eyebrow={result.kind}
                  title={result.title}
                  text={result.text}
                  link="Open"
                  to={result.to}
                  navigate={navigate}
                />
              ))}
            </Tiles>
          )}
        </Section>
      )}

      <Section variant="alt" tight>
        <FastFacts
          cols={4}
          items={[
            { value: String(MODULE_COUNT), label: 'Modules documented end to end' },
            { value: 'Free', label: 'Support on every plan, including the trial' },
            { value: 'Fortnightly', label: 'Open office hours with the product team' },
            { value: 'Templates', label: 'For catalogue, stock, rooms and opening balances' },
          ]}
        />
      </Section>

      {/* ----------------------------------------------------- categories -- */}
      <Section
        id="categories"
        eyebrow="Browse by area"
        title="Find the part of the platform you are in"
        subtitle="Each area links to its module page, which explains what it does, what it depends on and what it posts to the ledger."
        rail
        split
      >
        <Grid cols={3}>
          {CATEGORIES.map((category) => (
            <Card
              key={category.title}
              flat
              image={img(category.image, 'card')}
              title={category.title}
              text={category.desc}
              link="Open guide"
              to={category.to}
              navigate={navigate}
            />
          ))}
        </Grid>
        <div className="ds-section-foot">
          <div className="ds-link-list">
            <TextLink to="/docs" navigate={navigate}>Full documentation</TextLink>
            <TextLink to="/resources" navigate={navigate}>Resource library</TextLink>
            <TextLink to="/training" navigate={navigate}>Training paths</TextLink>
            <TextLink to="/community" navigate={navigate}>Community forums</TextLink>
          </div>
        </div>
      </Section>

      {/* ------------------------------------------------------------ FAQ -- */}
      <Section
        rail id="faq" variant="cream" eyebrow="Common questions" title="The ones we are asked most">
        <Container width="narrow">
          <Accordion items={FAQS} />
        </Container>
      </Section>

      {/* -------------------------------------------------------- contact -- */}
      <Section
        rail id="contact" eyebrow="Ask us" title="Send the support team a message">
        <div className="hp">
          {sentTo ? (
            <div className="cp-sent" role="status">
              <span className="cp-sent-mark" aria-hidden="true" />
              <h3 className="hp-h3">Your message is with the support team</h3>
              <p className="hp-body">
                We sent a confirmation to <b>{sentTo}</b>, and the reply will come to that address. If it does not
                arrive, check the spam folder.
              </p>
              <div className="hp-actions">
                <button type="button" className="ds-btn secondary" onClick={() => { setSentTo(''); setNotice(null) }}>Send another message</button>
                <Button variant="tertiary" to="/docs" navigate={navigate}>Read the documentation</Button>
              </div>
            </div>
          ) : (
            <form className="cp-form" onSubmit={submit} noValidate>
              <ContactDetails title="Or reach support directly" compact />
              <div className="cp-fields">
                <div className="cp-row">
                  <label className="cp-field">
                    <span>Your name</span>
                    <input type="text" value={form.name} onChange={set('name')} placeholder="Full name" autoComplete="name" maxLength={LIMITS.name} required aria-invalid={touched && !form.name.trim() ? 'true' : undefined} />
                  </label>
                  <label className="cp-field">
                    <span>Email address</span>
                    <input type="email" value={form.email} onChange={set('email')} onBlur={() => form.email && setTouched(true)} placeholder="you@company.com" autoComplete="email" maxLength={LIMITS.email} required aria-invalid={emailBad ? 'true' : undefined} aria-describedby={emailBad ? 'help-email-bad' : undefined} />
                    {emailBad && <em className="cp-bad" id="help-email-bad">Enter one address, such as you@company.com.</em>}
                  </label>
                </div>
                <label className="cp-field">
                  <span>Area</span>
                  <select value={form.category} onChange={set('category')}>
                    <option value="General Support">General support</option>
                    {CATEGORIES.map((category) => (
                      <option key={category.title} value={category.title}>{category.title}</option>
                    ))}
                    <option value="Other">Something else</option>
                  </select>
                </label>
                <label className="cp-field">
                  <span>Subject <small>(optional)</small></span>
                  <input type="text" value={form.subject} onChange={set('subject')} placeholder="A one-line summary" maxLength={LIMITS.subject} />
                </label>
                <label className="cp-field">
                  <span>Message</span>
                  <textarea
                    value={form.message}
                    onChange={set('message')}
                    placeholder="What you were doing, what you expected, and what happened instead."
                    maxLength={LIMITS.message}
                    rows={7}
                    required
                    aria-invalid={touched && !form.message.trim() ? 'true' : undefined}
                  />
                  <span className="cp-hint">
                    <span>If it relates to a specific transaction, include the document reference.</span>
                    <span className={form.message.length > LIMITS.message - 200 ? 'is-near' : ''}>{form.message.length.toLocaleString()} / {LIMITS.message.toLocaleString()}</span>
                  </span>
                </label>
                {notice && <p className={`cp-notice is-${notice.tone}`} role={notice.tone === 'bad' ? 'alert' : 'status'}>{notice.text}</p>}
                <HumanCheck check={human} />
                <div className="cp-send">
                  <button type="submit" className="ds-btn primary lg" disabled={submitting}>{submitting ? 'Sending...' : 'Send message'}</button>
                </div>
              </div>
            </form>
          )}
        </div>
      </Section>
    </PageShell>
  )
}

export default HelpPage
