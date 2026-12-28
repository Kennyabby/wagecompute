/* ============================================================================
   /contact, one form, routed by category.
   ----------------------------------------------------------------------------
   Submits to the same public endpoint the help centre uses
   (/public/support/enquiry), so there is no second inbox to watch. The
   category chosen is what routes it inside the team. The server checks every
   field again (one valid address, lengths, no line breaks in the subject)
   and limits how often one network address can send.

   The fastest ways to reach a person (email, phone, WhatsApp) sit at the
   top, from the Central Admin's Company details. Only what is filled in
   there is shown.
   ========================================================================= */

import { useContext, useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { FaWhatsapp } from 'react-icons/fa6'
import { HiOutlineEnvelope, HiOutlinePhone, HiOutlineMapPin } from 'react-icons/hi2'
import ContextProvider from '../../Resources/ContextProvider'
import { HumanCheck, useHumanCheck } from '../Shared/HumanCheck/HumanCheck'
import { usePlatformCompany, registrationLine } from '../../Resources/platformCompany'
import PageShell from './ds/PageShell'
import { Button, TextLink } from './ds/DS'
import { img } from './ds/landingImages'
import { CONTACT_ROUTES } from './content/company'
import { SocialLinks } from './ContactDetails'
import './ds/ds.css'
import './Home.css'
import './Contact.css'

const SECTIONS = [
  { id: 'direct', label: 'Reach us directly' },
  { id: 'form', label: 'Send a message' },
  { id: 'other', label: 'Other ways' },
]

// The same limits the server applies, so a visitor learns about them while
// typing rather than after pressing Send.
const LIMITS = { name: 120, email: 254, subject: 200, message: 5000 }
const ONE_EMAIL = /^[^\s@,;<>"]+@[^\s@,;<>"]+\.[^\s@,;<>"]+$/

const EMPTY = { name: '', email: '', subject: '', category: CONTACT_ROUTES[0].category, message: '' }

const OTHER_WAYS = [
  { image: 'officeLaptop', title: 'Documentation', text: 'Setup, configuration and module reference, including the data-loading templates.', link: 'Read the docs', to: '/docs' },
  { image: 'supportAgent', title: 'Help centre', text: 'Searchable articles by module, plus the enquiry form for live workspaces.', link: 'Open the help centre', to: '/help' },
  { image: 'teamCollaboration', title: 'Community', text: 'Forums and user groups where other operators have usually hit it first.', link: 'Join the community', to: '/community' },
  { image: 'businessPresentation', title: 'Office hours', text: 'Open sessions with the product team every other week. Bring a configuration problem.', link: 'See the schedule', to: '/events' },
]

const ContactPage = () => {
  const { storePath, server, company: tenant, viewAccess } = useContext(ContextProvider)
  const navigate = useNavigate()
  const platform = usePlatformCompany()

  const [form, setForm] = useState(EMPTY)
  const [submitting, setSubmitting] = useState(false)
  const human = useHumanCheck('enquiry')
  // { tone: 'good' | 'bad' | 'warn', text } shown beside the Send button.
  const [notice, setNotice] = useState(null)
  // The confirmation replaces the form once a message is accepted, so there
  // is no doubt it went, and it says where the reply will come.
  const [sentTo, setSentTo] = useState('')
  const [touched, setTouched] = useState(false)

  useEffect(() => { storePath('contact') }, [storePath])

  // Prefill from the visitor's session if there is one, so a signed-in
  // customer is not retyping details we already hold.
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
          tenant: tenant || '',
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

  const pickRoute = (category) => setForm((previous) => ({ ...previous, category }))
  const route = CONTACT_ROUTES.find((r) => r.category === form.category) || CONTACT_ROUTES[0]
  const tel = String(platform.supportPhone || '').replace(/[^0-9+]/g, '')
  const registration = registrationLine(platform)
  const toForm = () => document.getElementById('form')?.scrollIntoView({ behavior: 'smooth', block: 'start' })

  return (
    <PageShell
      title='Contact us | Enterprise Compute'
      description='Talk to sales about a rollout, get support on a live workspace, discuss a partnership, request a security review, or make a press enquiry.'
      breadcrumbs={[{ name: 'Home', to: '/' }, { name: 'Contact' }]}
      subnavTitle='Contact'
      sections={SECTIONS}
      subnavCta={{ label: 'Start free trial', to: '/signup' }}
    >
      <div className='hp cp'>
        {/* ---------------------------------------------------------- hero -- */}
        <section className='cp-hero' id='direct' aria-labelledby='cp-title'>
          <div className='hp-wrap cp-hero-grid'>
            <div>
              <p className='hp-eyebrow'>Contact us</p>
              <h1 className='hp-h1' id='cp-title'>Tell us what you need. A person will answer.</h1>
              <p className='hp-lede'>
                Pick what your message is about and it goes to the team that can answer it, not a general inbox.
                For something urgent on a live workspace, call or message us.
              </p>
              <div className='hp-actions'>
                <Button variant='primary' size='lg' onClick={toForm}>Send a message</Button>
                <Button variant='secondary' size='lg' to='/help' navigate={navigate}>Search the help centre first</Button>
              </div>
              <ul className='hp-ticks cp-ticks'>
                <li>The free trial needs no call with anyone</li>
                <li>Security questionnaires answered in detail on request</li>
                <li>We will say so when another product fits you better</li>
              </ul>
            </div>

            <aside className='cp-direct' aria-labelledby='cp-direct'>
              <h2 className='hp-h4' id='cp-direct'>Reach us directly</h2>
              <ul>
                {platform.supportEmail && (
                  <li>
                    <span className='cp-ico' aria-hidden='true'><HiOutlineEnvelope /></span>
                    <span className='cp-what'>Email</span>
                    <a href={`mailto:${platform.supportEmail}`}>{platform.supportEmail}</a>
                  </li>
                )}
                {platform.supportPhone && (
                  <li>
                    <span className='cp-ico' aria-hidden='true'><HiOutlinePhone /></span>
                    <span className='cp-what'>Phone</span>
                    <a href={`tel:${tel}`}>{platform.supportPhone}</a>
                  </li>
                )}
                {platform.whatsappLink && (
                  <li>
                    <span className='cp-ico' aria-hidden='true'><FaWhatsapp /></span>
                    <span className='cp-what'>WhatsApp</span>
                    <a href={platform.whatsappLink} target='_blank' rel='noopener noreferrer'>{platform.whatsapp || 'Open a chat'}</a>
                  </li>
                )}
                {platform.address && (
                  <li>
                    <span className='cp-ico' aria-hidden='true'><HiOutlineMapPin /></span>
                    <span className='cp-what'>Office</span>
                    <span className='cp-val'>{platform.address}</span>
                  </li>
                )}
              </ul>
              <SocialLinks company={platform} className='cp-social' />
              {registration && <p className='cp-reg'>{`${platform.businessName} | ${registration}`}</p>}
            </aside>
          </div>
        </section>

        {/* ---------------------------------------------------------- form -- */}
        <section className='hp-section is-soft' id='form' aria-labelledby='cp-form'>
          <div className='hp-wrap'>
            <div className='hp-head'>
              <div>
                <p className='hp-eyebrow'>Send a message</p>
                <h2 className='hp-h2' id='cp-form'>One form, straight to a person</h2>
              </div>
              <div className='hp-head-side'>
                <p className='hp-sub'>
                  The topic you choose decides who picks it up. You get an email confirming it arrived, and the reply
                  comes to the same address.
                </p>
              </div>
            </div>

            {sentTo ? (
              <div className='cp-sent' role='status'>
                <span className='cp-sent-mark' aria-hidden='true' />
                <h3 className='hp-h3'>Your message is with us</h3>
                <p className='hp-body'>
                  We sent a confirmation to <b>{sentTo}</b>, and the reply will come to that address. If it does not
                  arrive, check the spam folder.
                </p>
                <div className='hp-actions'>
                  <button type='button' className='ds-btn secondary' onClick={() => { setSentTo(''); setNotice(null) }}>Send another message</button>
                  <Button variant='tertiary' to='/help' navigate={navigate}>Browse the help centre</Button>
                </div>
              </div>
            ) : (
              <form className='cp-form' onSubmit={submit} noValidate>
                <fieldset className='cp-routes'>
                  <legend>What is this about?</legend>
                  {CONTACT_ROUTES.map((r) => (
                    <label key={r.category} className={`cp-route${form.category === r.category ? ' is-on' : ''}`}>
                      <input type='radio' name='category' value={r.category} checked={form.category === r.category} onChange={() => pickRoute(r.category)} />
                      <span className='cp-route-title'>{r.title}</span>
                      <span className='cp-route-text'>{r.text}</span>
                    </label>
                  ))}
                </fieldset>

                <div className='cp-fields'>
                  <p className='cp-to'>Going to: <b>{route.title}</b></p>
                  <div className='cp-row'>
                    <label className='cp-field'>
                      <span>Your name</span>
                      <input type='text' value={form.name} onChange={set('name')} placeholder='Full name' autoComplete='name' maxLength={LIMITS.name} required aria-invalid={touched && !form.name.trim() ? 'true' : undefined} />
                    </label>
                    <label className='cp-field'>
                      <span>Email address</span>
                      <input type='email' value={form.email} onChange={set('email')} onBlur={() => form.email && setTouched(true)} placeholder='you@company.com' autoComplete='email' maxLength={LIMITS.email} required aria-invalid={emailBad ? 'true' : undefined} aria-describedby={emailBad ? 'cp-email-bad' : undefined} />
                      {emailBad && <em className='cp-bad' id='cp-email-bad'>Enter one address, such as you@company.com.</em>}
                    </label>
                  </div>
                  <label className='cp-field'>
                    <span>Subject <small>(optional)</small></span>
                    <input type='text' value={form.subject} onChange={set('subject')} placeholder='A one-line summary' maxLength={LIMITS.subject} />
                  </label>
                  <label className='cp-field'>
                    <span>Message</span>
                    <textarea
                      value={form.message}
                      onChange={set('message')}
                      placeholder='How many sites, what you are moving from, and when you need to be live. Or just the question.'
                      maxLength={LIMITS.message}
                      rows={7}
                      required
                      aria-invalid={touched && !form.message.trim() ? 'true' : undefined}
                    />
                    <span className='cp-hint'>
                      <span>The more context you give, the more useful the first reply will be.</span>
                      <span className={form.message.length > LIMITS.message - 200 ? 'is-near' : ''}>{form.message.length.toLocaleString()} / {LIMITS.message.toLocaleString()}</span>
                    </span>
                  </label>
                  {notice && <p className={`cp-notice is-${notice.tone}`} role={notice.tone === 'bad' ? 'alert' : 'status'}>{notice.text}</p>}
                  <HumanCheck check={human} />
                  <div className='cp-send'>
                    <button type='submit' className='ds-btn primary lg' disabled={submitting}>{submitting ? 'Sending...' : 'Send message'}</button>
                    {platform.supportEmail && <span>Or email <a href={`mailto:${platform.supportEmail}`}>{platform.supportEmail}</a></span>}
                  </div>
                </div>
              </form>
            )}
          </div>
        </section>

        {/* ---------------------------------------------------------- other -- */}
        <section className='hp-section' id='other' aria-labelledby='cp-other'>
          <div className='hp-wrap'>
            <div className='hp-head'>
              <div>
                <p className='hp-eyebrow'>Other ways</p>
                <h2 className='hp-h2' id='cp-other'>You may not need to wait for a reply</h2>
              </div>
              <div className='hp-head-side'>
                <p className='hp-sub'>Most questions have a faster answer in the docs, the help centre or the community.</p>
              </div>
            </div>
            <div className='hp-grid is-4'>
              {OTHER_WAYS.map((way) => (
                <button key={way.title} type='button' className='hp-card is-compact' onClick={() => navigate(way.to)}>
                  <img {...img(way.image, 'card')} alt={img(way.image, 'card').alt} />
                  <span className='hp-card-body'>
                    <strong className='hp-card-title'>{way.title}</strong>
                    <span className='hp-card-text'>{way.text}</span>
                    <span className='hp-card-link'>{way.link} <span aria-hidden='true'>{'\u203a'}</span></span>
                  </span>
                </button>
              ))}
            </div>
            <div className='cp-links'>
              <TextLink to='/pricing' navigate={navigate}>Pricing and plan calculator</TextLink>
              <TextLink to='/trust-center' navigate={navigate}>Security and compliance</TextLink>
              <TextLink to='/partners' navigate={navigate}>Find an implementation partner</TextLink>
              <TextLink to='/careers' navigate={navigate}>Open roles</TextLink>
            </div>
          </div>
        </section>
      </div>
    </PageShell>
  )
}

export default ContactPage
