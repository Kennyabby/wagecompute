/* ============================================================================
   Home page.
   ----------------------------------------------------------------------------
   The page leads with the product itself. The hero shows a drawn copy of a
   real screen for each of the four things operators most often arrive
   wanting to know, and the rest of the page follows the order a buyer asks
   questions in: what does it do, why does it hold together, what does it
   cost, does it fit my sector, who else runs on it, where can I read more.

   Counts (modules, free modules, industries) are read from the content
   files so they cannot drift from the catalogue when a module is added.

   Styles live in Home.css under .hp so the other public pages, which still
   use the shared ds.css layouts, are not changed by this page.
   ========================================================================= */

import { useContext, useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import ContextProvider from '../../Resources/ContextProvider'
import LoadingPage from '../LoadingPage/LoadingPage'
import PageShell from './ds/PageShell'
import { Button, TextLink } from './ds/DS'
import { img } from './ds/landingImages'
import PRODUCTS, { PRODUCT_CATEGORIES, productsInCategory } from './content/products'
import { INDUSTRIES } from './content/industries'
import { RESOURCES, EVENTS } from './content/resources'
import { PARTNER_PROGRAMS } from './content/programs'
import { STORIES, ILLUSTRATIVE, PLACEHOLDER_NOTICE } from './content/customers'
import { POSTS, pillarName } from './content/blog'
import { HERO_VISUALS, EpsilonVisual } from './HomeVisuals'
import './ds/ds.css'
import './Home.css'

const TRIAL_DAYS = 14
const MODULE_COUNT = PRODUCTS.filter((p) => !p.perSeat).length
const FREE_COUNT = PRODUCTS.filter((p) => p.tier === 'free').length
const WORDS = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten',
  'eleven', 'twelve', 'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen', 'twenty']
const inWords = (n) => WORDS[n] || String(n)
const capital = (s) => s.charAt(0).toUpperCase() + s.slice(1)

const THEMES = [
  {
    key: 'ledger',
    tab: 'One ledger',
    eyebrow: 'One platform. One ledger.',
    title: 'Run the whole business on records you can actually trust',
    lede: 'Point of sale, inventory, sales, purchasing, delivery, payroll and real double-entry accounting in one system, where every number traces back to the transaction that caused it.',
  },
  {
    key: 'offline',
    tab: 'Keeps trading offline',
    eyebrow: 'Built to keep trading',
    title: 'A dropped connection should not close the till',
    lede: 'Selling carries on through an outage and reconciles once the network is back. Nothing sits queued in someone\u2019s head, and nothing gets keyed in twice.',
  },
  {
    key: 'stock',
    tab: 'Stock you can explain',
    eyebrow: 'Stock you can explain',
    title: 'Know what you hold, and know why you hold it',
    lede: 'Stock is a running position built from movements, each one attributed to a person and a reason. When a physical count disagrees, you get a list of transactions to work through.',
  },
  {
    key: 'pricing',
    tab: 'Priced per module',
    eyebrow: 'Priced per module',
    title: 'Pay for the modules you run. Every user is included.',
    lede: `Unlimited users on every plan, forever. ${capital(inWords(FREE_COUNT))} core modules are free permanently, and you add the rest only when the business needs them.`,
  },
]

const SHOWCASE = [
  {
    label: 'Point of sale',
    title: 'A till your team can run without thinking about it',
    body: 'Session-based cash handling ties the float, the sales and the closing count to a named operator. Stock moves as each sale completes, and the whole thing keeps working through a network outage.',
    image: 'posTerminal',
    points: ['Opening float, sales and closing count attributed per shift', 'Real-time stock deduction on every completed sale', 'Discounting and voids as permissions separate from selling', 'Tables, takeaway and delivery in one order flow'],
    to: '/products/pos',
    link: 'Explore Point of Sale',
  },
  {
    label: 'Inventory',
    title: 'Know exactly what you have, and why',
    body: 'Stock is never a stored number that gets overwritten. It is a running position derived from attributed movements, so a variance against a physical count is a list of transactions to check.',
    image: 'inventoryCount',
    points: ['Positions held per item, per location', 'Transfers tracked in transit, discrepancies raised on receipt', 'Adjustments require a reason code', 'Production converts components into finished goods at real cost'],
    to: '/products/inventory',
    link: 'Explore Inventory',
  },
  {
    label: 'Accounting',
    title: 'The general ledger is the foundation, and reports read from it',
    body: 'Sales, purchases, stock movement, payroll and expenses each generate real double-entry postings at the moment they happen. By the time anyone asks for a trial balance, it already exists.',
    image: 'accountantDesk',
    points: ['Chart of accounts you design, mapped to operations once', 'Incremental period closings that compute forward from a snapshot', 'Drill from any statement figure to its source document', 'Corrections are reversing entries, never deletions'],
    to: '/products/journals',
    link: 'Explore the accounting engine',
  },
  {
    label: 'People and payroll',
    title: 'Payroll that reads attendance directly',
    body: 'Hours are captured, reviewed and approved by a supervisor, and the pay run reads them. No export step, no second spreadsheet, and no payday argument about who worked which Saturday.',
    image: 'budgetPlanning',
    points: ['Statutory and custom deductions applied consistently', 'Salary advances with the outstanding balance tracked for you', 'Itemised payslips every run', 'Gross cost, liabilities and net pay posted to the ledger'],
    to: '/products/payroll',
    link: 'Explore Payroll',
  },
  {
    label: 'Sales and delivery',
    title: 'Every order followed through to the money',
    body: 'A quote becomes an order, an invoice, a dispatch and a receipt, each step linked to the last. Cash collected on delivery is reconciled per rider, per run.',
    image: 'deliveryDriver',
    points: ['Credit limits enforced at the point of order', 'Proof of delivery captured at handover', 'Goods in transit stay visible the whole time they are out', 'Receivables and ageing per customer, kept in step with the ledger'],
    to: '/products/sales',
    link: 'Explore Sales',
  },
  {
    label: 'Reporting',
    title: 'Trial balance, P&L and balance sheet, from the actual ledger',
    body: 'Every figure opens into the entries behind it, and from there into the sale, receipt or pay run that produced them. A report that cannot be traced is an opinion.',
    image: 'financialAnalysis',
    points: ['Statutory statements plus management reporting by branch and department', 'Closed periods locked to their signed-off figures', 'Export to spreadsheet and PDF for external advisers', 'Scoped read-only access for your accountant'],
    to: '/products/reports',
    link: 'Explore Reports',
  },
]

const DECISIONS = [
  {
    image: 'bookkeeping',
    title: 'The ledger is written as you trade',
    text: 'Operational transactions generate their own balanced double-entry postings, so month-end becomes a review of figures that already exist.',
    to: '/products/journals',
    link: 'Inside the accounting engine',
  },
  {
    image: 'shopkeeper',
    title: 'Offline is a normal state',
    text: 'A durable local queue, transaction ids that make retries safe, and clashing changes raised for a person to settle so nothing is quietly overwritten.',
    to: '/products/offline-sync',
    link: 'How offline operation works',
  },
  {
    image: 'teamWorking',
    title: 'Permissions and the audit trail are per action',
    text: 'A cashier can sell without discounting. A storekeeper can transfer without adjusting. Every posted record says who did it, when, and under whose approval.',
    to: '/products/settings',
    link: 'Governance and access control',
  },
]

const usePrefersReducedMotion = () => {
  const [reduce, setReduce] = useState(false)
  useEffect(() => {
    if (typeof window.matchMedia !== 'function') return undefined
    const query = window.matchMedia('(prefers-reduced-motion: reduce)')
    const update = () => setReduce(query.matches)
    update()
    query.addEventListener('change', update)
    return () => query.removeEventListener('change', update)
  }, [])
  return reduce
}

/* The four themes advance on their own so a visitor who only looks at the
   first screen still sees all of them. It stops for good once someone picks
   a tab, pauses while the pointer or focus is inside the hero or the tab is
   hidden, and never starts for anyone who asked for less motion. */
const HERO_INTERVAL = 8000

const Hero = ({ navigate }) => {
  const [active, setActive] = useState(0)
  const [held, setHeld] = useState(false)
  const [chosen, setChosen] = useState(false)
  const reduceMotion = usePrefersReducedMotion()
  const tabRefs = useRef([])

  useEffect(() => {
    if (chosen || held || reduceMotion) return undefined
    const timer = setInterval(() => {
      if (document.visibilityState === 'visible') setActive((i) => (i + 1) % THEMES.length)
    }, HERO_INTERVAL)
    return () => clearInterval(timer)
  }, [chosen, held, reduceMotion])

  const pick = (i) => { setChosen(true); setActive(i) }
  const onTabKey = (event, i) => {
    const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[event.key]
    if (!step) return
    event.preventDefault()
    const next = (i + step + THEMES.length) % THEMES.length
    pick(next)
    tabRefs.current[next]?.focus()
  }

  const theme = THEMES[active]
  const Visual = HERO_VISUALS[theme.key]
  const running = !chosen && !held && !reduceMotion

  return (
    <section
      className='hp-hero'
      aria-label='What Enterprise Compute does'
      onMouseEnter={() => setHeld(true)}
      onMouseLeave={() => setHeld(false)}
      onFocus={() => setHeld(true)}
      onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget)) setHeld(false) }}
    >
      <div className='hp-wrap hp-hero-grid'>
        <div className='hp-hero-copy'>
          <div key={theme.key} className='hp-swap' id='hp-hero-panel' role='tabpanel' aria-live={running ? 'off' : 'polite'}>
            <p className='hp-eyebrow'>{theme.eyebrow}</p>
            <h1 className='hp-h1'>{theme.title}</h1>
            <p className='hp-lede'>{theme.lede}</p>
          </div>
          <div className='hp-actions'>
            <Button variant='primary' size='lg' to='/signup' navigate={navigate}>Start a free {TRIAL_DAYS}-day trial</Button>
            <Button variant='secondary' size='lg' to='/contact' navigate={navigate}>Request a demo</Button>
          </div>
          <ul className='hp-ticks'>
            <li>Your industry&apos;s modules open during the trial</li>
            <li>Unlimited users on every plan</li>
            <li>{capital(inWords(FREE_COUNT))} core modules free permanently</li>
          </ul>
        </div>
        <div className='hp-hero-visual'>
          <div key={theme.key} className='hp-swap'><Visual /></div>
        </div>
      </div>
      <div className='hp-wrap'>
        <div className='hp-themes' role='tablist' aria-label='Choose what to see'>
          {THEMES.map((t, i) => (
            <button
              key={t.key}
              ref={(el) => { tabRefs.current[i] = el }}
              type='button'
              role='tab'
              id={`hp-tab-${t.key}`}
              aria-selected={i === active}
              aria-controls='hp-hero-panel'
              tabIndex={i === active ? 0 : -1}
              className={`hp-theme${i === active ? ' is-on' : ''}`}
              onClick={() => pick(i)}
              onKeyDown={(e) => onTabKey(e, i)}
            >
              <span className='hp-theme-bar'>{i === active && running && <span key={active} className='hp-theme-fill' style={{ animationDuration: `${HERO_INTERVAL}ms` }} />}</span>
              <span className='hp-theme-num'>{String(i + 1).padStart(2, '0')}</span>
              <span className='hp-theme-name'>{t.tab}</span>
            </button>
          ))}
        </div>
        <p className='hp-hero-aside'>
          <TextLink to='/blog' navigate={navigate}>Read the blog: margin, stock, cash and the decisions behind them</TextLink>
        </p>
      </div>
    </section>
  )
}

const Head = ({ eyebrow, title, text, children, id }) => (
  <div className='hp-head'>
    <div>
      {eyebrow && <p className='hp-eyebrow'>{eyebrow}</p>}
      <h2 className='hp-h2' id={id}>{title}</h2>
    </div>
    {(text || children) && (
      <div className='hp-head-side'>
        {text && <p className='hp-sub'>{text}</p>}
        {children}
      </div>
    )}
  </div>
)

const Showcase = ({ navigate }) => {
  const [active, setActive] = useState(0)
  const item = SHOWCASE[active]
  return (
    <div className='hp-show'>
      <div className='hp-show-list' role='tablist' aria-label='Parts of the platform' aria-orientation='vertical'>
        {SHOWCASE.map((s, i) => (
          <button
            key={s.label}
            type='button'
            role='tab'
            aria-selected={i === active}
            aria-controls='hp-show-panel'
            className={`hp-show-tab${i === active ? ' is-on' : ''}`}
            onClick={() => setActive(i)}
          >
            {s.label}
          </button>
        ))}
        <button type='button' className='hp-show-tab is-link' onClick={() => navigate('/products/epsilon')}>Epsilon AI</button>
      </div>
      <div className='hp-show-panel' id='hp-show-panel' role='tabpanel' key={item.label}>
        <img className='hp-show-img' {...img(item.image, 'showcase')} alt={img(item.image, 'showcase').alt} />
        <div className='hp-show-copy'>
          <h3 className='hp-h3'>{item.title}</h3>
          <p className='hp-body'>{item.body}</p>
          <ul className='hp-ticks is-plain'>
            {item.points.map((p) => <li key={p}>{p}</li>)}
          </ul>
          <TextLink to={item.to} navigate={navigate}>{item.link}</TextLink>
        </div>
      </div>
    </div>
  )
}

const tierLabel = (product) => {
  if (product.tier === 'free') return <span className='hp-tag is-free'>Free</span>
  if (product.perSeat) return <span className='hp-tag is-seat'>Per seat</span>
  return <span className='hp-tag'>Priced</span>
}

const LandingPage = () => {
  const { storePath, showLoading, getViewAccess } = useContext(ContextProvider)
  const navigate = useNavigate()

  useEffect(() => {
    if (!showLoading) storePath('')
  }, [storePath, showLoading])

  useEffect(() => { getViewAccess() }, []) // eslint-disable-line react-hooks/exhaustive-deps

  if (showLoading) return <LoadingPage />

  const featuredStory = STORIES[0]
  const sideStories = STORIES.slice(1, 4)
  const featuredResources = RESOURCES.filter((r) => r.featured)
  const nextEvent = EVENTS.find((e) => e.featured)
  // The three newest posts, so the page always points at current writing.
  const homePosts = POSTS.slice(0, 3)

  return (
    <PageShell
      title='Enterprise Compute | One platform for operations, people and accounting'
      description='Run point of sale, inventory, sales, purchasing, delivery, payroll and a real double-entry ledger on one platform. Unlimited users, priced per module, built to keep working offline.'
    >
      <div className='hp'>
        <Hero navigate={navigate} />

        {/* Facts, and the sectors the product is set up for. These sit where
            the old strip of placeholder company names was: every item here is
            true and leads somewhere. */}
        <section className='hp-facts' aria-label='At a glance'>
          <div className='hp-wrap'>
            <dl className='hp-fact-row'>
              <div><dt>{MODULE_COUNT}</dt><dd>Modules across operations, people and accounting</dd></div>
              <div><dt>Unlimited</dt><dd>Users on every workspace, on every plan</dd></div>
              <div><dt>{FREE_COUNT}</dt><dd>Core modules free permanently</dd></div>
              <div><dt>{TRIAL_DAYS} days</dt><dd>Free trial with the modules for your industry</dd></div>
            </dl>
            <div className='hp-sectors'>
              <span>Set up for</span>
              {INDUSTRIES.slice(0, 8).map((industry) => (
                <button key={industry.slug} type='button' onClick={() => navigate(`/industries/${industry.slug}`)}>{industry.name}</button>
              ))}
              <button type='button' className='is-more' onClick={() => navigate('/industries')}>All {inWords(INDUSTRIES.length)}</button>
            </div>
          </div>
        </section>

        {/* ------------------------------------------------ the platform -- */}
        <section className='hp-section' aria-labelledby='hp-platform'>
          <div className='hp-wrap'>
            <Head
              id='hp-platform'
              eyebrow='The platform'
              title='Every part of the business writes to the same ledger'
              text='A sale, a goods receipt and a pay run all post to one chart of accounts at the moment they happen. Nothing is exported overnight from one product into another.'
            />
            <Showcase navigate={navigate} />
          </div>
        </section>

        {/* -------------------------------------------- design decisions -- */}
        <section className='hp-section is-cream' aria-labelledby='hp-why'>
          <div className='hp-wrap'>
            <Head
              id='hp-why'
              eyebrow='Why it holds together'
              title='Three design decisions everything else follows from'
              text='These are decisions about architecture. Business software that gets them wrong usually cannot fix them later, because architecture is hard to patch on afterwards.'
            />
            <div className='hp-grid is-3'>
              {DECISIONS.map((d, i) => (
                <button key={d.title} type='button' className='hp-card' onClick={() => navigate(d.to)}>
                  <img {...img(d.image, 'card')} alt={img(d.image, 'card').alt} />
                  <span className='hp-card-body'>
                    <span className='hp-card-num'>{String(i + 1).padStart(2, '0')}</span>
                    <strong className='hp-card-title'>{d.title}</strong>
                    <span className='hp-card-text'>{d.text}</span>
                    <span className='hp-card-link'>{d.link} <span aria-hidden='true'>{'\u203a'}</span></span>
                  </span>
                </button>
              ))}
            </div>
          </div>
        </section>

        {/* ------------------------------------------------------ epsilon -- */}
        <section className='hp-section is-deep ds-on-deep' aria-labelledby='hp-epsilon'>
          <div className='hp-wrap hp-split'>
            <div>
              <p className='hp-eyebrow'>Epsilon, the AI assistant</p>
              <h2 className='hp-h2' id='hp-epsilon'>An assistant that knows the business it is talking about</h2>
              <p className='hp-lede'>
                A general chatbot can tell you what a trial balance is. Epsilon can tell you why
                yours does not balance, which journal caused it, and who posted it.
              </p>
              <ul className='hp-ticks'>
                <li>Queries your live records at the moment you ask</li>
                <li>Answers inside the asking person{'\u2019'}s own permission scope</li>
                <li>Cites the transactions behind every answer, so it can be checked</li>
                <li>Proposes a purchase order or a correction, but never writes one alone</li>
              </ul>
              <div className='hp-actions'>
                <Button variant='primary' to='/products/epsilon' navigate={navigate}>How Epsilon works</Button>
                <Button variant='tertiary' to='/pricing#epsilon' navigate={navigate}>See per-seat pricing</Button>
              </div>
            </div>
            <EpsilonVisual />
          </div>
        </section>

        {/* ----------------------------------------------------- products -- */}
        <section className='hp-section' id='products' aria-labelledby='hp-products'>
          <div className='hp-wrap'>
            <Head
              id='hp-products'
              eyebrow='Products'
              title={`${capital(inWords(MODULE_COUNT))} modules. Pay for the ones you run.`}
              text='Core modules are free on every workspace forever. Everything else is priced on its own, so a two-module business is not paying for a twelve-module one.'
            >
              <div className='hp-actions'>
                <Button variant='secondary' to='/products' navigate={navigate}>Browse all products</Button>
                <Button variant='tertiary' to='/pricing' navigate={navigate}>Build your plan and see the cost</Button>
              </div>
            </Head>
            <div className='hp-catalog'>
              {PRODUCT_CATEGORIES.map((category) => (
                <div className='hp-cat' key={category.key}>
                  <div className='hp-cat-head'>
                    <h3 className='hp-h4'>{category.name}</h3>
                    <p>{category.blurb}</p>
                  </div>
                  <ul>
                    {productsInCategory(category.key).map((product) => (
                      <li key={product.slug}>
                        <button type='button' onClick={() => navigate(`/products/${product.slug}`)}>
                          <span className='hp-mod-top'>
                            <strong>{product.name}</strong>
                            {tierLabel(product)}
                          </span>
                          <span className='hp-mod-text'>{product.summary}</span>
                        </button>
                      </li>
                    ))}
                  </ul>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* --------------------------------------------------- industries -- */}
        <section className='hp-section is-soft' aria-labelledby='hp-industries'>
          <div className='hp-wrap'>
            <Head
              id='hp-industries'
              eyebrow='Industries'
              title='Configured for how your sector actually trades'
              text='The same engine underneath, set up around the operations, documents and controls each sector depends on.'
            >
              <TextLink to='/industries' navigate={navigate}>See all {inWords(INDUSTRIES.length)} industries</TextLink>
            </Head>
            <div className='hp-grid is-4'>
              {INDUSTRIES.slice(0, 8).map((industry) => (
                <button key={industry.slug} type='button' className='hp-card is-compact' onClick={() => navigate(`/industries/${industry.slug}`)}>
                  <img {...img(industry.cardImage, 'card')} alt={img(industry.cardImage, 'card').alt} />
                  <span className='hp-card-body'>
                    <strong className='hp-card-title'>{industry.name}</strong>
                    <span className='hp-card-text'>{industry.summary}</span>
                    <span className='hp-card-link'>Explore <span aria-hidden='true'>{'\u203a'}</span></span>
                  </span>
                </button>
              ))}
            </div>
          </div>
        </section>

        {/* ------------------------------------------------ offline story -- */}
        <section className='hp-section' aria-labelledby='hp-story'>
          <div className='hp-wrap hp-split is-photo'>
            <img className='hp-split-img' {...img('marketTrader', 'fifty')} alt={img('marketTrader', 'fifty').alt} />
            <div>
              <p className='hp-eyebrow'>Built where it is used</p>
              <h2 className='hp-h2' id='hp-story'>Designed for businesses that trade through outages</h2>
              <p className='hp-body'>
                Most business software assumes the network is always there, and treats being
                offline as an error screen. For a shop that loses connectivity on an ordinary
                Thursday afternoon, that assumption costs real revenue.
              </p>
              <p className='hp-body'>
                Enterprise Compute was built the other way round: naira amounts, local tax
                treatment, receipt formats operators recognise, and a client that keeps taking
                money when the connection drops. A desktop build with its own local database
                covers sites where poor connectivity is the normal condition.
              </p>
              <div className='hp-actions'>
                <Button variant='secondary' to='/about#story' navigate={navigate}>Read the full product story</Button>
                <Button variant='tertiary' to='/why-enterprise-compute' navigate={navigate}>Compare the alternatives</Button>
              </div>
            </div>
          </div>
        </section>

        {/* ------------------------------------------------------ stories -- */}
        <section className='hp-section is-cream' aria-labelledby='hp-stories'>
          <div className='hp-wrap'>
            <Head
              id='hp-stories'
              eyebrow='Customer stories'
              title='What changes when the numbers stop disagreeing'
              text='Operators who replaced disconnected tools with one ledger, and what they found when they could finally see the figures.'
            >
              <TextLink to='/customers' navigate={navigate}>All customer stories</TextLink>
            </Head>
            <div className='hp-stories'>
              <button type='button' className='hp-feature' onClick={() => navigate(`/customers/${featuredStory.slug}`)}>
                <img {...img(featuredStory.heroImage, 'fifty')} alt={img(featuredStory.heroImage, 'fifty').alt} />
                <span className='hp-feature-body'>
                  <span className='hp-tag'>{featuredStory.industryLabel}</span>
                  <strong className='hp-card-title'>{featuredStory.headline}</strong>
                  <span className='hp-quote'>{'\u201c'}{featuredStory.quote.text}{'\u201d'}</span>
                  <span className='hp-quote-by'>
                    <img {...img(featuredStory.quote.avatar, 'avatar')} alt='' />
                    <span><b>{featuredStory.quote.name}</b>{featuredStory.quote.role}, {featuredStory.company}</span>
                  </span>
                  <span className='hp-card-link'>Read the story <span aria-hidden='true'>{'\u203a'}</span></span>
                </span>
              </button>
              <div className='hp-story-list'>
                {sideStories.map((story) => (
                  <button key={story.slug} type='button' className='hp-story' onClick={() => navigate(`/customers/${story.slug}`)}>
                    <span className='hp-story-meta'>{story.company} · {story.industryLabel}</span>
                    <strong className='hp-card-title'>{story.headline}</strong>
                    <span className='hp-card-text'>{story.summary}</span>
                    <span className='hp-card-link'>Read the story <span aria-hidden='true'>{'\u203a'}</span></span>
                  </button>
                ))}
              </div>
            </div>
            {ILLUSTRATIVE && <p className='hp-note'>{PLACEHOLDER_NOTICE}</p>}
          </div>
        </section>

        {/* ----------------------------------------------------- partners -- */}
        <section className='hp-section' aria-labelledby='hp-partners'>
          <div className='hp-wrap'>
            <Head
              id='hp-partners'
              eyebrow='Partner ecosystem'
              title='Get live with help, or build on top of it'
              text='Implementation specialists, accounting practices, technology builders and referral partners.'
            >
              <TextLink to='/partners' navigate={navigate}>Explore the partner network</TextLink>
            </Head>
            <div className='hp-grid is-4'>
              {PARTNER_PROGRAMS.map((program) => (
                <button key={program.name} type='button' className='hp-card is-compact' onClick={() => navigate('/partners')}>
                  <img {...img(program.image, 'card')} alt={img(program.image, 'card').alt} />
                  <span className='hp-card-body'>
                    <strong className='hp-card-title'>{program.name}</strong>
                    <span className='hp-card-text'>{program.text}</span>
                    <span className='hp-card-link'>Learn more <span aria-hidden='true'>{'\u203a'}</span></span>
                  </span>
                </button>
              ))}
            </div>
          </div>
        </section>

        {/* ---------------------------------------------- reading -- */}
        <section className='hp-section is-soft' aria-labelledby='hp-read'>
          <div className='hp-wrap'>
            <Head
              id='hp-read'
              eyebrow='From the blog'
              title='Writing that is useful whether or not you ever buy anything'
              text='Margin, stock, cash, infrastructure and the decisions behind them, written for people running a business. Free to read, with no sign-up wall.'
            >
              <div className='hp-actions'>
                <Button variant='secondary' to='/blog' navigate={navigate}>Read the blog</Button>
                <Button variant='tertiary' to='/resources' navigate={navigate}>Resource library</Button>
              </div>
            </Head>
            <div className='hp-read'>
              <div className='hp-grid is-3'>
                {homePosts.map((post) => (
                  <button key={post.slug} type='button' className='hp-card is-compact' onClick={() => navigate(`/blog/${post.slug}`)}>
                    <img {...img(post.image, 'card')} alt={img(post.image, 'card').alt} />
                    <span className='hp-card-body'>
                      <span className='hp-story-meta'>{pillarName(post.pillar)}</span>
                      <strong className='hp-card-title'>{post.title}</strong>
                      <span className='hp-card-text'>{post.excerpt}</span>
                      <span className='hp-card-link'>Read it <span aria-hidden='true'>{'\u203a'}</span></span>
                    </span>
                  </button>
                ))}
              </div>
              <aside className='hp-new' aria-labelledby='hp-new'>
                <h3 className='hp-h4' id='hp-new'>Guides, sessions and tools</h3>
                <ul>
                  {nextEvent && (
                    <li>
                      <button type='button' onClick={() => navigate('/events')}>
                        <span className='hp-story-meta'>Live · {nextEvent.type}</span>
                        <strong>{nextEvent.title}</strong>
                        <span className='hp-card-link'>See upcoming dates <span aria-hidden='true'>{'\u203a'}</span></span>
                      </button>
                    </li>
                  )}
                  {featuredResources.map((resource) => (
                    <li key={resource.slug}>
                      <button type='button' onClick={() => navigate(resource.to)}>
                        <span className='hp-story-meta'>{resource.type} · {resource.minutes} min</span>
                        <strong>{resource.title}</strong>
                        <span className='hp-card-link'>Read it <span aria-hidden='true'>{'\u203a'}</span></span>
                      </button>
                    </li>
                  ))}
                  <li>
                    <button type='button' onClick={() => navigate('/roi-calculator')}>
                      <span className='hp-story-meta'>Tool</span>
                      <strong>Model your own payback before you commit</strong>
                      <span className='hp-card-link'>Open the ROI calculator <span aria-hidden='true'>{'\u203a'}</span></span>
                    </button>
                  </li>
                </ul>
              </aside>
            </div>
          </div>
        </section>

        {/* ---------------------------------------------------------- cta -- */}
        <section className='hp-cta ds-on-deep' aria-labelledby='hp-cta'>
          <div className='hp-wrap'>
            <p className='hp-eyebrow'>Get started</p>
            <h2 className='hp-h2' id='hp-cta'>Start with the modules for your industry, free for {inWords(TRIAL_DAYS)} days</h2>
            <p className='hp-lede'>
              No card required to begin. Choose which modules to keep before your first payment,
              and add more at any time. A higher price applies from your next renewal, not the day
              you switch a module on.
            </p>
            <div className='hp-actions'>
              <Button variant='primary' size='lg' to='/signup' navigate={navigate}>Start a free trial</Button>
              <Button variant='secondary' size='lg' to='/pricing' navigate={navigate}>Build your plan</Button>
              <Button variant='tertiary' to='/contact' navigate={navigate}>Talk to sales</Button>
            </div>
          </div>
        </section>
      </div>
    </PageShell>
  )
}

export default LandingPage
